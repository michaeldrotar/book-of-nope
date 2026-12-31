import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';

const modules = {
  '../convex/_generated/api.js': () => import('../convex/_generated/api.js'),
  '../convex/maps.js': () => import('../convex/maps.js'),
  '../convex/progress.js': () => import('../convex/progress.js'),
};
const { progress } = api, GAME = 'game', LIST = '7WHD2XQ';

function setUp() {
  const guest = convexTest(schema, modules), as = subject => guest.withIdentity({ subject });
  const add = (who, ...records) => who.mutation(progress.add, { records });
  const read = async who => Object.fromEntries((await who.query(progress.mine, {})).map(({ list, ...record }) => [list, record]));
  return { guest, ada: as('ada'), ben: as('ben'), add, read };
}
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data ?? error.message)));

test('an old or empty save never takes a finished level away', async () => {
  const { ada, add, read } = setUp();
  await add(ada, { list: GAME, done: ['one', 'two'], at: 'two', movedAt: 2000 }, { list: 'maps', done: ['abcdefgh12'] });
  await add(ada, { list: GAME, done: [] });
  await add(ada, { list: GAME, done: ['one'], at: 'one', movedAt: 1000 });
  assert.deepEqual(await read(ada), { [GAME]: { done: ['one', 'two'], at: 'two', movedAt: 2000 }, maps: { done: ['abcdefgh12'] } });
});

test('two devices end up with every win and the latest place', async () => {
  const { ada, add, read } = setUp();
  await add(ada, { list: LIST, done: ['one'], at: 'CDFHJMN-two', movedAt: 1000 });
  await add(ada, { list: LIST, done: ['two'], movedAt: 2000 });
  assert.deepEqual((await read(ada))[LIST], { done: ['one', 'two'], movedAt: 2000 }, 'finishing a list goes back to its start');
});

test('a clock that is ahead doesn’t hold on to the player’s place', async () => {
  const { ada, add, read } = setUp(), far = Date.now() + 86_400_000;
  await add(ada, { list: GAME, done: [], at: 'one', movedAt: far });
  assert.ok((await read(ada))[GAME].movedAt < far);
});

test('progress belongs to one player, and goes with their account', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, ada, ben, add, read } = setUp();
  await refuses(add(guest, { list: GAME, done: ['one'] }), /Sign in/);
  assert.deepEqual(await read(guest), {});
  await add(ada, { list: GAME, done: ['one'] });
  assert.deepEqual(await read(ben), {});
  for (const record of [{ list: 'anything', done: [] }, { list: GAME, done: ['<b>'] }, { list: GAME, done: [], at: 'x'.repeat(65) }]) await refuses(add(ada, record), /can’t be read/);

  const token = await guest.run(async ctx => (await ctx.db.query('players').first()).token);
  process.env.CLERK_JWT_ISSUER_DOMAIN = token.split('|')[0];
  await guest.mutation(internal.maps.accountDeleted, { subject: 'ada' });
  await guest.finishAllScheduledFunctions(() => t.mock.timers.tick(120_000));
  assert.deepEqual(await guest.run(ctx => ctx.db.query('progress').collect()), []);
});
