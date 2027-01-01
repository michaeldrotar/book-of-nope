import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { recordStroll, strollLevel } from '../e2e/stroll.js';
import { weekOf } from '../convex/tallies.js';
import { packLevel } from '../src/format.js';
import { TYPES, paintObject } from '../src/level.js';
import { decodeReplay, encodeReplay } from '../src/replay-format.js';
import { rerunAttempt } from '../src/replay.js';

const modules = Object.fromEntries(['_generated/api', 'maps', 'replays', 'replayUploads', 'replayShares', 'reports', 'tallies'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
const PAGE = 'abcdefgh12', LEFT = 0, RIGHT = 2;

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

// A published level of Ada's, with a way to win it later or earlier and to read its boards.
async function race(names) {
  const { guest, ada } = setUp(), level = strollLevel('Race'), players = Object.fromEntries(names.map(name => [name, guest.withIdentity({ subject: name })]));
  await ada.mutation(api.maps.save, { page: PAGE, data: packLevel(level).buffer, base: 0, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ada' });
  for (const name of names) await players[name].mutation(api.maps.setName, { name });
  // Walks the wrong way for a while first. Standing still costs no time.
  const win = (detour, map = level) => rerunAttempt(map, [...detour ? [[LEFT, detour]] : [], [RIGHT, 600]], 0, 1);
  const post = async (name, detour, watchable = true) => (players[name] ?? ada).action(api.replayUploads.postTime, { page: PAGE, data: (await encodeReplay(level, [win(detour)])).buffer, watchable });
  const board = async () => (await guest.query(api.replays.leaderboard, { page: PAGE, paginationOpts: { numItems: 10, cursor: null } })).page;
  const rows = table => guest.run(ctx => ctx.db.query(table).collect());
  return { guest, ada, level, players, win, post, board, rows, standing: name => (players[name] ?? guest).query(api.replays.standing, { page: PAGE }) };
}

test('the board keeps each player’s fastest win', async () => {
  const { ada, post, board, standing } = await race(['ben', 'cam', 'dee']);
  assert.equal(await standing('ben'), null);
  const fast = await post('ben', 0);
  await post('ben', 20); await post('cam', 10); await post('dee', 30); await post('dee', 0);
  assert.deepEqual((await board()).map(({ name }) => name), ['ben', 'dee', 'cam'], 'whoever was first comes first');
  assert.deepEqual(await Promise.all(['ben', 'cam', 'dee'].map(async name => (await standing(name)).place)), [1, 3, 1], 'equal times share a place');
  assert.deepEqual(await standing('ben'), { hundredths: fast, place: 1, watchable: true });
  await ada.mutation(api.maps.unpublish, { page: PAGE });
  await refuses(post('ben', 0), /isn’t published/);
});

test('anyone can watch the winning try of a run on the board, and nothing else the player sent', async () => {
  const { guest, level, players, win, post, board, rows } = await race(['ben']);
  const rude = { ...structuredClone(level), name: 'Something rude' };
  const tries = [{ ...rerunAttempt(rude, [[RIGHT, 10]], 0, 1), outcome: 'aborted' }, win(0, rude)];
  await players.ben.action(api.replayUploads.postTime, { page: PAGE, watchable: true, data: (await encodeReplay(rude, tries)).buffer });
  const [{ replay }] = await board(), watched = await open(guest, replay), { level: shown, runs } = await decodeReplay(watched.data);
  assert.deepEqual([watched.page, watched.winner, shown.name, runs.length, runs[0].outcome], [PAGE, 'ben', 'Race', 1, 'won']);
  assert.equal(await stored(guest), 0, 'it doesn’t use up what the player can share');

  const held = async () => [(await rows('runs')).length, (await rows('usage')).reduce((sum, { bytes }) => sum + bytes, 0) === (await rows('bodies')).reduce((sum, { data }) => sum + data.byteLength, 0)];
  assert.deepEqual(await held(), [1, true]);
  await post('ben', 10);
  assert.deepEqual(await held(), [1, true], 'a slower one isn’t kept');
  assert.ok(await open(guest, replay), 'links to a run that its player has beaten keep opening');
});

test('a time that was posted as private stays private until its player posts again', async () => {
  const { guest, post, board, standing } = await race(['ben', 'cam']);
  await post('ben', 0, false); await post('cam', 10); await post('cam', 0, false);
  assert.deepEqual([(await board()).map(({ name, replay }) => [name, replay]), (await standing('ben')).watchable], [[['ben', undefined], ['cam', undefined]], false]);
  await post('ben', 10);
  assert.equal((await standing('ben')).watchable, false);
  await post('ben', 0);
  const [{ name, replay }] = await board();
  assert.equal(name, 'ben');
  assert.ok(await open(guest, replay));
});

test('a new version starts with empty boards, and a deleted level or account takes its runs along', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, ada, level, players, post, board, rows } = await race(['ben', 'cam']);
  await post('ben', 0); await post('cam', 0);
  for (const name of ['ben', 'cam']) await players[name].mutation(api.tallies.count, { notes: [{ id: name, page: PAGE, tries: 2, wins: 1 }] });
  const harder = structuredClone(level);
  paintObject(harder, harder.layers[0].id, TYPES.BLOCK, 1, 1);
  const publish = async (level, base) => { await ada.mutation(api.maps.save, { page: PAGE, data: packLevel(level).buffer, base, beaten: true }); await ada.mutation(api.maps.publish, { page: PAGE, revision: base + 1 }); };
  await publish(harder, 1);
  assert.deepEqual(await board(), []);
  await publish(level, 2);
  assert.equal((await board()).length, 2, 'publishing the old one again brings them back');

  process.env.CLERK_JWT_ISSUER_DOMAIN = 'https://convex.test';
  await guest.run(async ctx => { const ben = (await ctx.db.query('players').collect()).find(({ name }) => name === 'ben'); await ctx.db.patch('players', ben._id, { token: 'https://convex.test|ben' }); });
  await guest.mutation(internal.maps.accountDeleted, { subject: 'ben' });
  assert.deepEqual([(await board()).map(({ name }) => name), (await rows('runs')).length, (await rows('plays')).length], [['cam'], 1, 1]);
  await ada.mutation(api.maps.remove, { page: PAGE });
  const later = Date.now() + 31 * 86_400_000;
  t.mock.method(Date, 'now', () => later);
  await guest.finishAllScheduledFunctions(() => t.mock.timers.runAll());
  for (const table of ['times', 'runs', 'tallies', 'plays', 'bodies']) assert.deepEqual(await rows(table), [], table);
});

test('levels are sorted by players, tries, wins or how few tries win, this week or ever', async t => {
  const DAY = 86_400_000, monday = Date.UTC(2026, 11, 28), other = 'zyxwvuts98';
  assert.deepEqual([monday - 1, monday, monday + 7 * DAY - 1].map(time => weekOf(time) - weekOf(monday)), [-1, 0, 0]);
  let now = monday, sent = 0;
  t.mock.method(Date, 'now', () => now);
  const { guest, ada, level, players, post } = await race(['ben', 'cam', 'dee']);
  const sorted = async (by, period = 'all') => (await guest.query(api.tallies.sorted, { by, period })).map(({ title, counts }) => counts ? [title, counts.players, counts.tries, counts.wins] : [title]);
  const played = (name, page, tries, wins, id = `note${++sent}`) => (players[name] ?? ada).mutation(api.tallies.count, { notes: [{ id, page, tries, wins }] });
  await players.ben.mutation(api.maps.save, { page: other, data: packLevel(strollLevel('Newer')).buffer, base: 0, beaten: true });
  await players.ben.mutation(api.maps.publish, { page: other, revision: 1 });
  assert.deepEqual([await sorted('players', 'week'), await sorted('players'), await sorted('hardest')], [[], [['Newer'], ['Race']], []]);
  await played('ada', PAGE, 50, 1);
  assert.deepEqual(await sorted('tries', 'week'), [], 'makers don’t count on their own levels');

  await played('ben', PAGE, 2, 1); await played('cam', PAGE, 1, 1); await played('ben', PAGE, 1, 1);
  await played('cam', other, 50, 1);
  const race_ = ['Race', 2, 4, 3], newer = ['Newer', 1, 50, 1];
  for (const period of ['week', 'all']) assert.deepEqual([await sorted('players', period), await sorted('tries', period), await sorted('wins', period), await sorted('hardest', period)],
    [[race_, newer], [newer, race_], [race_, newer], [newer, race_]], period);
  await played('dee', PAGE, 1, 0, 'lost'); await players.dee.mutation(api.tallies.count, { notes: [{ id: 'lost', page: PAGE, tries: 1, wins: 0 }, { id: 'next', page: PAGE, tries: 2, wins: 0 }] });
  assert.deepEqual((await sorted('players'))[0], ['Race', 3, 7, 3], 'a note whose answer got lost counts once');
  await refuses(played('dee', PAGE, 1, 2), /can’t be read/);
  await refuses(guest.mutation(api.tallies.count, { notes: [{ id: 'guest', page: PAGE, tries: 1, wins: 0 }] }), /Sign in/);

  now = monday + 7 * DAY;
  assert.deepEqual(await sorted('players', 'week'), []);
  await played('cam', PAGE, 3, 0);
  assert.deepEqual([await sorted('players', 'week'), (await sorted('players'))[0]], [[['Race', 1, 3, 0]], ['Race', 3, 10, 3]], 'coming back counts again in a new week');

  // A version from before the site kept count starts with the times it has.
  await post('ben', 0); await post('cam', 0);
  await guest.run(async ctx => { for (const table of ['tallies', 'plays']) for (const { _id } of await ctx.db.query(table).collect()) await ctx.db.delete(table, _id); });
  await played('cam', PAGE, 1, 0);
  assert.deepEqual(await sorted('players'), [['Race', 2, 3, 2], ['Newer']]);

  const harder = structuredClone(level);
  paintObject(harder, harder.layers[0].id, TYPES.BLOCK, 1, 1);
  await ada.mutation(api.maps.save, { page: PAGE, data: packLevel(harder).buffer, base: 1, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 2 });
  assert.deepEqual([await sorted('tries', 'week'), await sorted('tries')], [[], [['Newer'], ['Race']]], 'a new version starts over');
  await players.ben.mutation(api.maps.unpublish, { page: other });
  assert.deepEqual(await sorted('wins'), [['Race']]);
});
