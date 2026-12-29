import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { packLevel, unpackLevel } from '../src/format.js';
import { ZONES } from '../src/routes.js';
import { sampleLevel } from '../src/starters.js';

const modules = Object.fromEntries(['_generated/api', 'game', 'maps'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
const { game, maps } = api;
const paginationOpts = { numItems: 24, cursor: null }, STAIRS = 'stairs0000';
const builtIn = ZONES.flatMap(({ levels }) => levels.map(({ id }) => id)), [first, second] = builtIn;
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data ?? error.message)));

function start() {
  process.env.OWNER_ID = 'user_owner';
  const guest = convexTest(schema, modules), as = subject => guest.withIdentity({ subject, tokenIdentifier: `https://clerk.test|${subject}` });
  const save = (player, page, name, base = 0) => player.mutation(maps.save, { page, data: packLevel({ ...sampleLevel(), name }).buffer, base, beaten: true });
  const publish = async (player, page, name, maker) => { const { revision } = await save(player, page, name); await player.mutation(maps.publish, { page, revision, maker }); };
  const order = async () => (await guest.query(game.levels)).map(({ id }) => id);
  return { guest, owner: as('user_owner'), ada: as('ada'), save, publish, order };
}

test('only the site’s owner changes the main game', async () => {
  const { guest, ada } = start();
  for (const as of [guest, ada]) for (const ask of [
    as.query(game.manage), as.mutation(game.setUp), as.mutation(game.add, { page: STAIRS }), as.mutation(game.remove, { level: first }), as.mutation(game.move, { level: first, to: second }),
  ]) await refuses(ask, /only for the site’s owner/);
});

test('bringing the main game into an account keeps its addresses and order', async () => {
  const { guest, owner, order } = start();
  assert.deepEqual(await order(), []);
  assert.deepEqual(await guest.query(game.level, { level: first }), { setUp: false, data: null });
  await owner.mutation(game.setUp);
  await owner.mutation(game.setUp);
  assert.deepEqual(await order(), builtIn);
  assert.equal((await owner.query(maps.mine)).maps.length, builtIn.length);
  assert.deepEqual((await guest.query(maps.gallery, { paginationOpts })).page, [], 'they are played at /play instead');
});

test('players get a change to the main game once it is published', async () => {
  const { guest, owner, save } = start();
  await owner.mutation(game.setUp);
  const { page } = (await owner.query(game.manage)).levels[0];
  const title = async () => unpackLevel(new Uint8Array((await guest.query(game.level, { level: first })).data)).name;
  const before = await title(), { revision } = await save(owner, page, 'Second thoughts', 1);
  assert.equal(await title(), before);
  await owner.mutation(maps.publish, { page, revision, maker: 'Owner' });
  assert.equal(await title(), 'Second thoughts');
  await refuses(owner.mutation(maps.unpublish, { page }), /in the main game/);
  await refuses(owner.mutation(maps.remove, { page }), /in the main game/);
});

test('maps join, move within and leave the main game', async () => {
  const { guest, owner, ada, publish, order } = start(), rest = builtIn.slice(2);
  await publish(owner, STAIRS, 'Stairs', 'Owner');
  await refuses(owner.mutation(game.add, { page: STAIRS }), /into your account first/);
  await owner.mutation(game.setUp);
  await publish(ada, 'ada0000000', 'Ada’s', 'Ada');
  await refuses(owner.mutation(game.add, { page: 'ada0000000' }), /your own published levels/);

  await owner.mutation(game.add, { page: STAIRS });
  assert.deepEqual(await order(), [first, second, ...rest, 'stairs']);
  await owner.mutation(game.move, { level: 'stairs', to: first });
  assert.deepEqual(await order(), ['stairs', first, second, ...rest]);
  await owner.mutation(game.move, { level: 'stairs', to: second });
  assert.deepEqual(await order(), [first, second, 'stairs', ...rest]);
  await owner.mutation(game.remove, { level: first });
  assert.deepEqual(await order(), [second, 'stairs', ...rest]);
  assert.deepEqual(await guest.query(game.level, { level: first }), { setUp: true, data: null });

  await owner.mutation(game.remove, { level: 'stairs' });
  const listed = (await guest.query(maps.gallery, { paginationOpts })).page.map(({ title }) => title);
  assert.ok(listed.includes('Stairs'), 'it is an ordinary published map again');
});

test('the main game goes back to the maps that come with the site when its owner’s account is deleted', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  process.env.CLERK_JWT_ISSUER_DOMAIN = 'https://clerk.test';
  const { guest, owner, ada, order } = start();
  await owner.mutation(game.setUp);
  const { page } = (await owner.query(game.manage)).levels[0];
  await ada.mutation(maps.setName, { name: 'Ada' });
  await owner.mutation(maps.share, { page, address: await ada.query(maps.myAddress), role: 'owner' });
  await refuses(owner.mutation(maps.leave, { page }), /in the main game/);
  await guest.mutation(internal.maps.accountDeleted, { subject: 'user_owner' });
  await guest.finishAllScheduledFunctions(() => t.mock.timers.tick(120_000));
  assert.deepEqual(await order(), []);
  assert.deepEqual(await guest.query(game.level, { level: first }), { setUp: false, data: null });
});
