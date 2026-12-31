import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { recordStroll, strollLevel } from '../e2e/stroll.js';
import { packLevel } from '../src/format.js';
import { TYPES, paintObject } from '../src/level.js';
import { decodeReplay, encodeReplay } from '../src/replay-format.js';
import { rerunAttempt } from '../src/replay.js';

const modules = Object.fromEntries(['_generated/api', 'maps', 'replays', 'replayUploads', 'replayShares'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
const PAGE = 'abcdefgh12', RIGHT = 2;

function setUp() {
  const guest = convexTest(schema, modules);
  return { guest, ada: guest.withIdentity({ subject: 'ada' }), ben: guest.withIdentity({ subject: 'ben' }) };
}
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data ?? error.message)));
const upload = (as, bytes, page) => as.action(api.replayUploads.upload, { data: bytes.buffer, page });
const open = (as, replay) => as.query(api.replays.shared, { replay });
const stored = guest => guest.run(async ctx => (await ctx.db.query('replays').collect()).length);

test('a winning run gets an ID that opens the same replay for anyone', async () => {
  const { guest, ada, ben } = setUp(), bytes = await recordStroll(strollLevel('Stroll'));
  await refuses(upload(guest, bytes), /Sign in/);
  const id = await upload(ada, bytes);
  assert.match(id, /^[A-Za-z0-9]{10}$/);
  // Exactly these fields, so nothing about the player is given away.
  assert.deepEqual(await open(guest, id), { data: bytes.buffer, page: null });
  assert.equal(await upload(ben, bytes), id, 'a replay that is already online keeps its link');

  await guest.mutation(internal.replays.takeDown, { replay: id });
  assert.equal(await open(guest, id), null);
  assert.deepEqual(await guest.run(ctx => ctx.db.query('bodies').collect()), []);
});

test('a faked win is refused', async () => {
  const { guest, ada } = setUp(), level = strollLevel('Fake'), win = rerunAttempt(level, [[RIGHT, 600]], 0, 1);
  // Claims the win, but the key presses stop short of the door.
  await refuses(upload(ada, await encodeReplay(level, [{ ...win, inputs: [[RIGHT, 10]] }])), /different version|invalid/);
  const short = rerunAttempt(level, [[RIGHT, 10]], 0, 1);
  await refuses(upload(ada, await encodeReplay(level, [{ ...short, outcome: 'won' }])), /different version|invalid/);
  // The same, from a tampered game that writes the honest fingerprint of how the run ended.
  let reads = 0;
  await refuses(upload(ada, await encodeReplay(level, [{ ...short, get outcome() { return reads++ ? short.outcome : 'won'; } }])), /invalid/);
  // Claims the win with positions alone.
  const { inputs, ...poses } = win;
  await refuses(upload(ada, await encodeReplay(level, [poses])), /key presses/);
  await refuses(upload(ada, new Uint8Array(50)), /Unsupported/);
  assert.equal(await stored(guest), 0);
});

test('a run counts for a map only on the version that is published', async () => {
  const { guest, ada, ben } = setUp();
  let revision = 0;
  const save = async level => { ({ revision } = await ada.mutation(api.maps.save, { page: PAGE, data: packLevel(level).buffer, base: revision, beaten: true })); };
  const publish = () => ada.mutation(api.maps.publish, { page: PAGE, revision, maker: 'Ada' });
  const countsFor = async level => (await open(guest, await upload(ben, await recordStroll(level), PAGE))).page;

  await save(strollLevel('Stroll'));
  assert.equal(await countsFor(strollLevel('Stroll')), null, 'the map is still private');
  await publish();
  assert.equal(await countsFor(strollLevel('Old title')), PAGE, 'a title does not change the run');
  const harder = strollLevel('Stroll');
  paintObject(harder, harder.layers[0].id, TYPES.COIN, 5, 7);
  assert.equal(await countsFor(harder), null, 'nobody can swap in another level');
  await save(harder); await publish();
  assert.equal(await countsFor(strollLevel('Late')), null, 'the version has been replaced');
  const renamed = structuredClone(harder); renamed.name = 'Harder stroll';
  assert.equal(await countsFor(renamed), PAGE);
});

test('replays stay within the size, work and account limits', async () => {
  const { guest, ada } = setUp();
  await refuses(upload(ada, new Uint8Array(129 * 1024)), /too large/);

  // Hours of the engine's time in a small file: a page packed with tiles, and an attempt that waits on it.
  const packed = strollLevel('Packed');
  packed.width = packed.height = 64;
  for (let y = 10; y < 64; y++) for (let x = 0; x < 64; x++) paintObject(packed, packed.layers[0].id, TYPES.BLOCK, x, y);
  const win = rerunAttempt(packed, [[RIGHT, 600]], 1, 1);
  const waits = { ...win, outcome: 'aborted', ending: null, stain: null, inputs: [[1, 400_000]] };
  await refuses(upload(ada, await encodeReplay(packed, [waits, win])), /size limit/);

  await guest.run(async ctx => { const player = await ctx.db.query('players').first(); await ctx.db.patch('players', player._id, { replays: 200 }); });
  await refuses(upload(ada, await recordStroll(strollLevel('One too many'))), /up to 200/);
  assert.equal(await stored(guest), 0);
});

const { replayShares } = api;
const browse = async (as, scope, filters) => (await as.query(replayShares.browse, {
  scope, text: '', player: '', paginationOpts: { cursor: null, numItems: 10 }, ...filters,
})).page;

test('a named share is for the recipient and the sender until either removes it', async () => {
  const { guest, ada, ben } = setUp(), eve = guest.withIdentity({ subject: 'eve' });
  await ada.mutation(replayShares.chooseName, { name: 'Ada' });
  await ben.mutation(replayShares.chooseName, { name: 'Ben' });
  const bytes = await recordStroll(strollLevel('Morning walk'));
  const replay = await ada.action(api.replayUploads.upload, { data: bytes.buffer, forSharing: true });
  await refuses(ben.mutation(replayShares.share, { replay }), /isn’t your replay/);
  await refuses(ada.mutation(replayShares.share, { replay, to: 'Nobody' }), /No player/);
  await ada.mutation(replayShares.share, { replay, to: 'ben' });
  await ada.mutation(replayShares.share, { replay, to: 'Ben' });
  assert.deepEqual(await browse(guest, 'public'), []);
  assert.deepEqual(await browse(eve, 'received'), []);
  assert.equal(await open(guest, replay), null);
  assert.equal(await open(eve, replay), null);
  assert.deepEqual((await open(ben, replay)).data, bytes.buffer);
  const [sent] = await browse(ada, 'sent');
  assert.equal(sent.name, 'Ben');
  const inbox = await browse(ben, 'received', { player: 'Ada', text: 'walk' });
  assert.deepEqual(inbox.map(({ title, name, tries }) => [title, name, tries]), [['Morning walk', 'Ada', 1]]);
  await refuses(eve.mutation(replayShares.remove, { share: sent.share }), /isn’t yours/);
  await ada.mutation(replayShares.remove, { share: sent.share });
  assert.equal(await open(ben, replay), null);
  assert.deepEqual(await browse(ben, 'received'), []);
  await ada.mutation(replayShares.share, { replay, to: 'Ben' });
  await ben.mutation(replayShares.remove, { share: (await browse(ben, 'received'))[0].share });
  assert.deepEqual(await browse(ada, 'sent'), []);
});

test('publishing lists only the selected run and leaves existing unlisted links alone', async () => {
  const { guest, ada } = setUp(), level = strollLevel('Evening walk'), bytes = await recordStroll(level);
  const link = await upload(ada, bytes);
  const replay = await ada.action(api.replayUploads.upload, { data: bytes.buffer, forSharing: true });
  await refuses(ada.mutation(replayShares.share, { replay }), /player name/);
  await ada.mutation(replayShares.chooseName, { name: 'Ada' });
  await refuses(ada.mutation(replayShares.share, { replay: link }), /isn’t your replay/);
  await ada.mutation(replayShares.share, { replay });
  assert.deepEqual((await browse(guest, 'public', { player: 'ada', text: 'Evening', first: true })).map(item => item.replay), [replay]);
  assert.deepEqual(await browse(guest, 'public', { first: false }), []);
  assert.deepEqual(await browse(guest, 'public', { text: 'Morning' }), []);
  assert.deepEqual((await open(guest, replay)).data, bytes.buffer);
  await ada.mutation(replayShares.remove, { share: (await browse(ada, 'sent'))[0].share });
  assert.equal(await open(guest, replay), null);
  assert.deepEqual((await open(guest, link)).data, bytes.buffer);
  await ada.mutation(replayShares.share, { replay });
  await guest.mutation(internal.replays.takeDown, { replay });
  assert.deepEqual(await browse(guest, 'public'), []);
});

test('a starred replay is its owner’s alone, and unstarring makes room again', async () => {
  const { guest, ada, ben } = setUp(), bytes = await recordStroll(strollLevel('Keeper')), { replays } = api;
  const replay = await ada.action(api.replayUploads.upload, { data: bytes.buffer, forSharing: true });
  const starred = as => as.query(replays.starred, {}), used = () => guest.run(async ctx => { const { replays, bytes } = await ctx.db.query('usage').first(); return [replays, bytes]; });
  assert.deepEqual(await starred(ada), []);
  await refuses(ben.mutation(replays.star, { replay, date: 5 }), /isn’t your replay/);
  await ada.mutation(replays.star, { replay, date: 5 });
  assert.deepEqual(await starred(ada), [{ replay, date: 5, title: 'Keeper', tries: 1 }]);
  for (const other of [guest, ben]) {
    assert.deepEqual(await starred(other), []);
    assert.equal(await open(other, replay), null);
    assert.deepEqual(await browse(guest, 'public'), []);
  }
  assert.deepEqual((await open(ada, replay)).data, bytes.buffer);
  assert.deepEqual(await used(), [1, bytes.length]);

  await ben.mutation(replays.unstar, { replay });
  assert.equal((await starred(ada)).length, 1, 'nobody else can unstar it');
  // One that is also shared stays with the people who have it.
  await ada.mutation(replayShares.chooseName, { name: 'Ada' });
  await ada.mutation(replayShares.share, { replay });
  await ada.mutation(replays.unstar, { replay });
  assert.deepEqual([await starred(ada), (await browse(guest, 'public')).length], [[], 1]);
  await ada.mutation(replayShares.remove, { share: (await browse(ada, 'sent'))[0].share });
  await ada.mutation(replays.star, { replay, date: 5 });
  await ada.mutation(replays.unstar, { replay });
  assert.equal(await stored(guest), 0);
  assert.deepEqual(await used(), [0, 0]);
});

test('leaderboards keep only verified best times under current public names', async () => {
  const { guest, ada, ben } = setUp(), level = strollLevel('Race');
  const post = async (as, map = level) => as.action(api.replayUploads.postTime, { page: PAGE, data: (await recordStroll(map)).buffer });
  const board = async () => (await guest.query(api.replays.leaderboard, { page: PAGE, paginationOpts: { numItems: 10, cursor: null } })).page;
  await ada.mutation(api.maps.save, { page: PAGE, data: packLevel(level).buffer, base: 0, beaten: true });
  await refuses(ada.mutation(api.maps.publish, { page: PAGE, revision: 1 }), /player name/);
  await ada.mutation(api.maps.setName, { name: 'Ada' });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1 });
  await refuses(post(guest), /Sign in/);
  await refuses(post(ben), /public player name/);
  assert.deepEqual(await board(), []);
  await ben.mutation(api.maps.setName, { name: 'Ben' });
  const time = await post(ben);
  assert.ok(time > 0);
  await post(ben);
  await ben.mutation(api.maps.setName, { name: 'Benny' });
  assert.deepEqual(await board(), [{ name: 'Benny', address: await ben.query(api.maps.myAddress), hundredths: time }]);
  assert.equal(await stored(guest), 0);
  const different = structuredClone(level);
  paintObject(different, different.layers[0].id, TYPES.BLOCK, 1, 1);
  await refuses(post(ben, different), /doesn’t match/);
  await ada.mutation(api.maps.save, { page: PAGE, data: packLevel(different).buffer, base: 1, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 2 });
  assert.deepEqual(await board(), []);
});
