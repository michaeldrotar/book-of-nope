import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { api, internal } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { keyIn } from '../src/addresses.js';
import { packLevel, unpackLevel } from '../src/format.js';
import { sampleLevel } from '../src/starters.js';

const modules = {
  '../convex/_generated/api.js': () => import('../convex/_generated/api.js'),
  '../convex/maps.js': () => import('../convex/maps.js'),
  '../convex/versions.js': () => import('../convex/versions.js'),
};
const PAGE = 'abcdefgh12', OTHER = 'zyxwvuts98';

const pageData = name => packLevel({ ...sampleLevel(), name }).buffer;
const nameOf = data => unpackLevel(new Uint8Array(data)).name;
const firstPage = { paginationOpts: { numItems: 24, cursor: null } };

function setUp() {
  const guest = convexTest(schema, modules);
  return { guest, ada: guest.withIdentity({ subject: 'ada' }), ben: guest.withIdentity({ subject: 'ben' }) };
}
const refuses = (promise, message) => assert.rejects(promise, error => message.test(String(error.data ?? error.message)));

const loadPage = async (as, page = PAGE) => { const { revision, beaten, data } = await as.query(api.maps.draft, { page }); return [nameOf(data), revision, beaten]; };

test('a page stays private to its owner until it is published', async () => {
  const { guest, ada, ben } = setUp();
  await refuses(guest.mutation(api.maps.save, { page: PAGE, data: pageData('Secret'), base: 0, beaten: false }), /Sign in/);
  assert.deepEqual(await ada.mutation(api.maps.save, { page: PAGE, data: pageData('Secret'), base: 0, beaten: false }), { revision: 1 });
  assert.deepEqual((await ada.query(api.maps.mine)).maps, [{ page: PAGE, revision: 1, beaten: false, live: false, changed: false }]);
  assert.deepEqual(await loadPage(ada), ['Secret', 1, false]);

  assert.deepEqual((await ben.query(api.maps.mine)).maps, []);
  assert.equal(await ben.query(api.maps.draft, { page: PAGE }), null);
  assert.equal(await guest.query(api.maps.shared, { page: PAGE }), null);
  await refuses(ben.mutation(api.maps.save, { page: PAGE, data: pageData('Mine now'), base: 1, beaten: false }), /isn’t in your account/);
  await refuses(ben.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ben' }), /isn’t in your account/);
  await ben.mutation(api.maps.remove, { page: PAGE });
  assert.equal((await ada.query(api.maps.mine)).maps.length, 1);
});

test('saving an outdated copy reports a conflict and keeps the newer page', async () => {
  const { ada } = setUp();
  const save = (name, base) => ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten: false });
  await save('One', 0);
  assert.equal((await save('Two', 1)).revision, 2);
  assert.deepEqual(await save('Late', 1), { revision: 2, conflict: true });
  assert.deepEqual(await save('Two', 1), { revision: 2 }, 'a repeated save changes nothing');
  assert.deepEqual(await loadPage(ada), ['Two', 2, false]);
});

test('only a beaten page can be published', async () => {
  const { ada } = setUp();
  const save = (name, base, beaten) => ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten });
  await save('Beatable', 0, false);
  await refuses(ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ada' }), /Beat this level/);
  await save('Beatable', 1, true);
  assert.deepEqual(await loadPage(ada), ['Beatable', 1, true], 'beating a page does not edit it');
  await save('Beatable', 1, false);
  assert.deepEqual(await loadPage(ada), ['Beatable', 1, true], 'a device that has not heard of the win does not undo it');
});

test('players see the published version until its maker beats and publishes the new one', async () => {
  const { guest, ada } = setUp();
  const save = (name, base, beaten = false) => ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten });
  const publish = revision => ada.mutation(api.maps.publish, { page: PAGE, revision, maker: ' Ada ' });
  const status = async () => { const { maps: [{ beaten, live, changed }] } = await ada.query(api.maps.mine); return { beaten, live, changed }; };
  const listed = async () => {
    const { page: maps } = await guest.query(api.maps.gallery, firstPage), map = await guest.query(api.maps.shared, { page: PAGE });
    assert.deepEqual(maps, map ? [map] : []);
    return map && [nameOf(map.data), map.title, map.maker];
  };
  await save('First', 0, true);
  assert.equal(await listed(), null);
  await publish(1);
  assert.deepEqual(await listed(), ['First', 'First', 'Ada']);
  await save('Second', 1);
  assert.deepEqual(await status(), { beaten: false, live: true, changed: true });
  await refuses(publish(2), /Beat this level/);
  assert.deepEqual(await listed(), ['First', 'First', 'Ada']);

  await save('Second', 2, true);
  await save('First', 2, true);
  assert.deepEqual(await status(), { beaten: true, live: true, changed: false }, 'going back to the published version leaves nothing to publish');
  await save('Second', 3, true);
  await refuses(publish(3), /changed on another device/);
  await publish(4);
  assert.deepEqual(await listed(), ['Second', 'Second', 'Ada']);

  await ada.mutation(api.maps.unpublish, { page: PAGE });
  assert.equal(await listed(), null);
  assert.deepEqual(await status(), { beaten: true, live: false, changed: false });
  await publish(4);
  await guest.mutation(internal.maps.takeDown, { page: PAGE });
  assert.equal(await listed(), null);
});

test('two players cannot share a name', async () => {
  const { ada, ben } = setUp();
  await ada.mutation(api.maps.save, { page: PAGE, data: pageData('A'), base: 0, beaten: true });
  await ben.mutation(api.maps.save, { page: OTHER, data: pageData('B'), base: 0, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Inky' });
  await refuses(ben.mutation(api.maps.publish, { page: OTHER, revision: 1, maker: 'INKY' }), /already uses/);
  await refuses(ben.mutation(api.maps.publish, { page: OTHER, revision: 1, maker: '  ' }), /Choose a player name/);
});

test('a player’s page lists only what they have published, newest first', async context => {
  const { guest, ada, ben } = setUp();
  let clock = 1_000_000;
  context.mock.method(Date, 'now', () => clock);
  const add = async (as, page, name, maker) => {
    clock += 1000;
    await as.mutation(api.maps.save, { page, data: pageData(name), base: 0, beaten: true });
    if (maker) await as.mutation(api.maps.publish, { page, revision: 1, maker });
  };
  const visit = (name, options = firstPage) => guest.query(api.maps.player, { name, ...options });
  await add(ada, 'adaadaada1', 'Draft');
  assert.equal(await ada.query(api.maps.myAddress), null);
  await add(ada, 'adaadaada2', 'Older', 'Ada / Löve');
  await add(ben, 'benbenben1', 'By Ben', 'Ben');
  await add(ada, 'adaadaada3', 'Newer', 'Ada / Löve');

  const { name, address, page: maps } = await visit(await ada.query(api.maps.myAddress));
  assert.equal(name, 'Ada / Löve');
  assert.match(address, /^\w{7}-ada-love$/);
  assert.deepEqual(maps.map(({ title }) => title), ['Newer', 'Older']);
  assert.deepEqual(Object.keys(maps[0]).sort(), ['address', 'data', 'maker', 'makerAddress', 'page', 'title'], 'nothing private comes along');
  const first = await visit(name, { paginationOpts: { numItems: 1, cursor: null } });
  const second = await visit(name, { paginationOpts: { numItems: 1, cursor: first.continueCursor } });
  assert.deepEqual([...first.page, ...second.page].map(({ title }) => title), ['Newer', 'Older']);

  await ben.mutation(api.maps.unpublish, { page: 'benbenben1' });
  assert.deepEqual((await visit('Ben')).page, []);
  assert.equal(await visit('Nobody'), null);
  assert.equal(await guest.query(api.maps.myAddress), null);
});

test('addresses follow a rename, and every older one keeps opening', async () => {
  const { guest, ada } = setUp();
  let revision = 0;
  const publish = async (title, maker) => {
    ({ revision } = await ada.mutation(api.maps.save, { page: PAGE, data: pageData(title), base: revision, beaten: true }));
    await ada.mutation(api.maps.publish, { page: PAGE, revision, maker });
    return guest.query(api.maps.shared, { page: PAGE });
  };
  const before = await publish('Stairs', 'Ada');
  await ada.mutation(api.maps.unpublish, { page: PAGE });
  const after = await publish('Café 🐙', 'Zoë');
  const mapKey = keyIn(before.address), playerKey = keyIn(before.makerAddress);
  assert.deepEqual([before.address, before.makerAddress], [`${mapKey}-stairs`, `${playerKey}-ada`]);
  assert.deepEqual([after.address, after.makerAddress], [`${mapKey}-cafe`, `${playerKey}-zoe`]);
  assert.equal((await ada.query(api.maps.mine)).maps[0].address, after.address);

  for (const page of [PAGE, before.address, mapKey.toLowerCase(), `${mapKey}-wrong`]) assert.equal((await guest.query(api.maps.shared, { page }))?.address, after.address, page);
  for (const name of [' ZOË ', before.makerAddress, `${playerKey}-wrong`]) assert.equal((await guest.query(api.maps.player, { name, ...firstPage }))?.address, after.makerAddress, name);
  await guest.mutation(internal.maps.takeDown, { page: before.address });
  assert.equal(await guest.query(api.maps.shared, { page: after.address }), null);
});

test('players and maps from before keys get one, and links by name stay with their player', async () => {
  const { guest, ada, ben } = setUp();
  const add = (as, page, maker, base = 0, title = maker) => as.mutation(api.maps.save, { page, data: pageData(title), base, beaten: true })
    .then(({ revision }) => as.mutation(api.maps.publish, { page, revision, maker }));
  await add(ada, PAGE, 'Ada');
  await guest.run(async ctx => {
    for (const table of ['players', 'maps']) for (const { _id } of await ctx.db.query(table).collect()) await ctx.db.patch(table, _id, { addressKey: undefined });
  });
  assert.deepEqual(await guest.mutation(internal.maps.addKeys), { players: 1, maps: 1 });
  const { address, makerAddress } = await guest.query(api.maps.shared, { page: PAGE });
  assert.ok(keyIn(address) && keyIn(makerAddress));
  assert.deepEqual(await guest.mutation(internal.maps.addKeys), { players: 0, maps: 0 }, 'keys never change');

  await add(ada, PAGE, 'Zoë', 1);
  await refuses(add(ben, OTHER, 'ada'), /already uses/);
  assert.equal((await guest.query(api.maps.player, { name: 'Ada', ...firstPage })).name, 'Zoë');
});

test('Trash takes a map offline and purges its contents after 30 days', async t => {
  let now = 1234;
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, ada } = setUp();
  await ada.mutation(api.maps.save, { page: PAGE, data: pageData('Gone'), base: 0, beaten: true });
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1, maker: 'Ada' });
  await ada.mutation(api.maps.remove, { page: PAGE });
  assert.equal(await guest.query(api.maps.shared, { page: PAGE }), null);
  const [entry] = (await ada.query(api.maps.mine)).trash;
  assert.ok(Math.abs(entry.until - now - 30 * 86400000) < 1000);
  now = entry.until;
  await guest.finishAllScheduledFunctions(() => t.mock.timers.runAll());
  assert.deepEqual(await guest.run(async ctx => [...await ctx.db.query('maps').collect(), ...await ctx.db.query('bodies').collect()]), []);
});

test('unreadable or oversized pages are refused', async () => {
  const { ada } = setUp();
  const save = data => ada.mutation(api.maps.save, { page: PAGE, data, base: 0, beaten: false });
  await refuses(save(new TextEncoder().encode('{"v":1}').buffer), /version|Invalid/);
  await refuses(save(new ArrayBuffer(600 * 1024)), /too large/);
});

test('setting a public name makes an empty profile searchable and keeps its address through renames', async () => {
  const { guest, ada, ben } = setUp();
  const search = text => guest.query(api.maps.searchPlayers, { text });
  await refuses(guest.mutation(api.maps.setName, { name: 'Ada' }), /Sign in/);
  await refuses(ada.mutation(api.maps.setName, { name: '   ' }), /Choose a player name/);
  await ada.mutation(api.maps.setName, { name: '  Ada   Lovelace ' });
  await refuses(ben.mutation(api.maps.setName, { name: 'ada lovelace' }), /already uses/);
  const address = await ada.query(api.maps.myAddress);
  assert.deepEqual(await search(' ADA l'), [{ name: 'Ada Lovelace', address }]);
  assert.deepEqual(await search(' '), []);
  await ada.mutation(api.maps.setName, { name: 'Ada L.' });
  assert.deepEqual(await search('Ada Love'), []);
  const profile = await guest.query(api.maps.player, { name: address, ...firstPage });
  assert.equal(profile.name, 'Ada L.');
  assert.deepEqual(profile.page, []);
});

async function sharedPage() {
  const { guest, ada, ben } = setUp(), cam = guest.withIdentity({ subject: 'cam' });
  for (const [as, name] of [[ada, 'Ada'], [ben, 'Ben'], [cam, 'Cam']]) await as.mutation(api.maps.setName, { name });
  const save = (as, name, base) => as.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten: true });
  const share = async (as, withPlayer, role) => as.mutation(api.maps.share, { page: PAGE, address: await withPlayer.query(api.maps.myAddress), role });
  await save(ada, 'Private', 0);
  return { guest, ada, ben, cam, save, share };
}

test('a private draft can be played, edited or shared only as granted', async () => {
  const { guest, ada, ben, cam, save, share } = await sharedPage();
  await share(ada, ben, 'player');
  assert.equal((await ben.query(api.maps.mine)).shared[0].title, 'Private');
  assert.deepEqual(await loadPage(ben), ['Private', 1, true]);
  assert.equal(await guest.query(api.maps.shared, { page: PAGE }), null);
  await refuses(save(ben, 'Overwritten', 1), /copy/);
  await refuses(ben.query(api.maps.people, { page: PAGE }), /permission/);
  await share(ada, ben, 'editor');
  await save(ben, 'Edited', 1);
  assert.deepEqual(await loadPage(ada), ['Edited', 2, true]);
  await refuses(share(ben, cam, 'editor'), /permission/);
  await refuses(ben.mutation(api.maps.publish, { page: PAGE, revision: 2 }), /permission/);
  await ben.mutation(api.maps.leave, { page: PAGE });
  assert.equal(await ben.query(api.maps.draft, { page: PAGE }), null);
});

test('ownership is immediate and either owner can hand off a published map', async () => {
  const { guest, ada, ben, cam, share } = await sharedPage();
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1 });
  const { address } = await guest.query(api.maps.shared, { page: PAGE });
  await refuses(ada.mutation(api.maps.leave, { page: PAGE }), /last owner/);
  await share(ada, ben, 'owner');
  assert.deepEqual(await loadPage(ben), ['Private', 1, true]);
  assert.equal((await ben.query(api.maps.mine)).shared[0].role, 'owner');
  const owned = () => guest.query(api.maps.appearances, { name: 'Ben', kind: 'owned', ...firstPage });
  assert.deepEqual((await owned()).page[0].owners.map(person => person.name), ['Ada', 'Ben']);
  await share(ben, cam, 'editor');
  await share(ben, cam, 'owner');
  await cam.mutation(api.maps.leave, { page: PAGE });
  assert.equal(await cam.query(api.maps.draft, { page: PAGE }), null);
  await share(ben, ada, 'editor');
  assert.equal((await ada.query(api.maps.mine)).shared[0].role, 'editor');
  assert.equal((await guest.query(api.maps.shared, { page: address })).maker, 'Ben');
  assert.equal((await owned()).page.length, 0);
  await refuses(share(ben, ben, null), /last owner/);
});

test('credits follow names and publication independently of access', async () => {
  const { guest, ada, ben, cam, share } = await sharedPage();
  const address = await ben.query(api.maps.myAddress);
  const credited = async () => (await guest.query(api.maps.appearances, { name: address, kind: 'credited', ...firstPage })).page;
  const credit = (as, credited) => as.mutation(api.maps.credit, { page: PAGE, address, credited });
  await share(ada, cam, 'editor');
  await refuses(credit(cam, true), /permission/);
  await credit(ada, true);
  assert.equal(await ben.query(api.maps.draft, { page: PAGE }), null);
  assert.deepEqual((await ben.query(api.maps.mine)).shared, []);
  assert.deepEqual(await credited(), []);
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1 });
  await ben.mutation(api.maps.setName, { name: 'Benny' });
  assert.deepEqual((await credited())[0].credits.map(person => person.name), ['Benny']);
  await ada.mutation(api.maps.unpublish, { page: PAGE });
  assert.deepEqual(await credited(), []);
  await share(ada, ben, 'player');
  await credit(ada, false);
  assert.equal((await ben.query(api.maps.mine)).shared[0].role, 'player');
  assert.deepEqual((await ada.query(api.maps.people, { page: PAGE })).credits, []);
});

test('only owners can trash and restore a draft, preserving access without republishing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, ada, ben, cam, share } = await sharedPage();
  await share(ada, ben, 'editor');
  await share(ada, cam, 'player');
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1 });
  const { address } = await guest.query(api.maps.shared, { page: PAGE });
  await ben.mutation(api.maps.remove, { page: PAGE });
  assert.ok(await ada.query(api.maps.draft, { page: PAGE }));
  await ada.mutation(api.maps.remove, { page: PAGE });
  assert.equal((await ben.query(api.maps.mine)).trash, undefined);
  assert.equal(await ada.query(api.maps.draft, { page: PAGE }), null);
  await refuses(cam.mutation(api.maps.restore, { page: PAGE }), /restore/);
  await refuses(ben.mutation(api.maps.restore, { page: PAGE }), /restore/);
  await ada.mutation(api.maps.restore, { page: PAGE });
  assert.deepEqual(await loadPage(cam), ['Private', 1, true]);
  assert.equal(await guest.query(api.maps.shared, { page: address }), null);
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1 });
  assert.equal((await guest.query(api.maps.shared, { page: address })).title, 'Private');
});

test('only owners can restore the last published content, even after taking it offline', async () => {
  const { guest, ada, ben, save, share } = await sharedPage();
  await share(ada, ben, 'editor');
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 1 });
  await save(ben, 'Wiped', 1);
  const restore = (as, revision) => as.mutation(api.maps.restorePublished, { page: PAGE, revision });
  await refuses(restore(ben, 2), /permission/);
  await refuses(restore(ada, 1), /changed/);
  await restore(ada, 2);
  assert.deepEqual(await loadPage(ben), ['Private', 3, true]);
  assert.equal((await guest.query(api.maps.shared, { page: PAGE })).title, 'Private');
  await save(ada, 'Second', 3);
  await ada.mutation(api.maps.publish, { page: PAGE, revision: 4 });
  await ada.mutation(api.maps.unpublish, { page: PAGE });
  await save(ben, 'Gone', 4);
  await restore(ada, 5);
  assert.deepEqual(await loadPage(ada), ['Second', 6, true]);
  assert.equal(await guest.query(api.maps.shared, { page: PAGE }), null);
});

test('a bad edit can be undone from an earlier version, and so can the restore', async t => {
  let now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, 'now', () => now);
  const { ada, ben, save, share } = await sharedPage();
  const earlier = async (as = ada) => (await as.query(api.versions.list, { page: PAGE })).map(({ data }) => nameOf(data));
  const restore = async (as, name, revision) => {
    const { id } = (await ada.query(api.versions.list, { page: PAGE })).find(({ data }) => nameOf(data) === name);
    return as.mutation(api.versions.restore, { page: PAGE, id, revision });
  };
  await share(ada, ben, 'editor');
  now += 86_400_000;
  await ben.mutation(api.maps.save, { page: PAGE, data: pageData('Wiped'), base: 1, beaten: false });
  assert.deepEqual(await earlier(), ['Private']);
  await refuses(earlier(ben), /permission/);
  await refuses(restore(ben, 'Private', 2), /permission/);
  await refuses(restore(ada, 'Private', 1), /changed/);

  await restore(ada, 'Private', 2);
  assert.deepEqual(await loadPage(ada), ['Private', 3, true], 'a win comes back with its version');
  assert.deepEqual(await earlier(), ['Wiped'], 'what was replaced is kept, however new it is');
  await restore(ada, 'Wiped', 3);
  assert.deepEqual(await loadPage(ada), ['Wiped', 4, false]);
  assert.deepEqual(await earlier(), ['Private']);
});

test('earlier versions go to the next owner, and leave with the level', async t => {
  let now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { guest, ada, ben, save, share } = await sharedPage();
  await share(ada, ben, 'owner');
  await save(ada, 'Wiped', 1);
  await ada.mutation(api.maps.leave, { page: PAGE });
  await refuses(ada.query(api.versions.list, { page: PAGE }), /isn’t in your account/);
  assert.deepEqual((await ben.query(api.versions.list, { page: PAGE })).map(({ data }) => nameOf(data)), ['Private']);
  await ben.mutation(api.maps.remove, { page: PAGE });
  now += 31 * 86_400_000;
  await guest.finishAllScheduledFunctions(() => t.mock.timers.runAll());
  assert.deepEqual(await guest.run(async ctx => [...await ctx.db.query('versions').collect(), ...await ctx.db.query('bodies').collect()]), []);
  assert.deepEqual(await guest.run(async ctx => (await ctx.db.query('usage').collect()).map(({ bytes, earlier }) => bytes + earlier)), [0, 0, 0]);
});

test('steady editing keeps ten recent versions and one from each of three earlier days', async t => {
  const MINUTE = 60_000, DAY = 86_400_000;
  let now = Date.UTC(2027, 0, 1), base = 0;
  t.mock.method(Date, 'now', () => now);
  const { ada } = setUp();
  const save = async name => { ({ revision: base } = await ada.mutation(api.maps.save, { page: PAGE, data: pageData(name), base, beaten: false })); };
  const earlier = async () => (await ada.query(api.versions.list, { page: PAGE })).map(({ data }) => nameOf(data));
  await save('A'); await save('B');
  for (const name of ['C', 'D']) { now += MINUTE; await save(name); }
  assert.deepEqual(await earlier(), ['A'], 'saves close together keep one version');
  for (let day = 1; day <= 5; day++) {
    now = Date.UTC(2027, 0, 1) + day * DAY;
    for (let count = 0; count < 4; count++) { await save(`${day}-${count}`); now += 10 * MINUTE; }
  }
  // Each version was replaced by the save after it.
  assert.deepEqual(await earlier(), ['5-2', '5-1', '5-0', '4-3', '4-2', '4-1', '4-0', '3-3', '3-2', '3-1', '3-0', '2-2', '1-2']);
});

test('fast saves need two distinct active editors on the same draft and stop when access ends', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ada, ben, cam, share } = await sharedPage();
  const start = async (as, tab, page = PAGE) => ({ tab, id: await as.mutation(api.maps.startEditing, { page, tab }) });
  const together = signal => ada.query(api.maps.together, signal);
  assert.equal((await start(ada, 'solo')).id, null);
  await share(ada, ben, 'editor');
  await share(ada, cam, 'player');
  await refuses(start(cam, 'view'), /permission/);
  assert.equal((await ada.query(api.maps.mine)).maps[0].sharedEditing, true);
  const first = await start(ada, 'tablet'), second = await start(ada, 'desktop');
  assert.deepEqual(await together(second), []);
  await ada.mutation(api.maps.stopEditing, first);
  await ben.mutation(api.maps.save, { page: OTHER, data: pageData('Unrelated'), beaten: false, base: 0 });
  await ben.mutation(api.maps.share, { page: OTHER, address: await cam.query(api.maps.myAddress), role: 'owner' });
  await start(ben, 'other', OTHER);
  assert.deepEqual(await together(second), []);
  const editing = await start(ben, 'one');
  assert.deepEqual(await together(second), ['Ben']);
  assert.deepEqual(await cam.query(api.maps.together, second), []);
  await ben.mutation(api.maps.stopEditing, editing);
  assert.deepEqual(await together(second), []);
  await start(ben, 'two');
  await share(ada, ben, 'player');
  assert.deepEqual(await together(second), []);
  assert.equal((await ada.query(api.maps.mine)).maps[0].sharedEditing, undefined);
});

test('an idle editor ages out while a player who keeps drawing stays active', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ada, ben, share } = await sharedPage();
  await share(ada, ben, 'editor');
  const start = as => as.mutation(api.maps.startEditing, { page: PAGE, tab: 'here' });
  await start(ada);
  const id = await start(ben);
  now += 45_000;
  await start(ben);
  now += 46_000;
  assert.deepEqual(await ben.query(api.maps.together, { id, tab: 'here' }), []);
  await start(ada);
  assert.deepEqual(await ben.query(api.maps.together, { id, tab: 'here' }), ['Ada']);
});

test('shared saves ease off as either daily allowance fills and speed up again the next day', async t => {
  let now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, 'now', () => now);
  const { ada, ben, guest, save, share } = await sharedPage();
  await share(ada, ben, 'editor');
  const setDaily = changes => guest.run(async ctx => {
    const player = await ctx.db.query('players').withIndex('by_key', q => q.eq('key', 'ben')).unique();
    const usage = await ctx.db.query('usage').withIndex('by_owner', q => q.eq('owner', player._id)).unique();
    await ctx.db.patch('usage', usage._id, { recent: { ...usage.recent, day: { ...usage.recent.day, ...changes } } });
  });
  assert.equal((await save(ben, 'One', 1)).delay, 5000);
  await setDaily({ changes: 1799 });
  assert.equal((await save(ben, 'Two', 2)).delay, 60_000);
  await setDaily({ changes: 0, bytes: 18 * 1024 * 1024 });
  assert.equal((await save(ben, 'Three', 3)).delay, 60_000);
  now += 86_400_000;
  assert.equal((await save(ben, 'Four', 4)).delay, 5000);
});

test('an account from before the game moved is the same one at its new address', async () => {
  const { guest } = setUp();
  const at = clerk => guest.withIdentity({ subject: 'ada', issuer: clerk, tokenIdentifier: `${clerk}|ada` });
  await at('https://clerk.playmarginoferror.com').mutation(api.maps.save, { page: PAGE, data: pageData('Old'), base: 0, beaten: false });
  const moved = at('https://clerk.stayputgames.com');
  assert.deepEqual(await loadPage(moved), ['Old', 1, false]);
  assert.deepEqual(await moved.mutation(api.maps.save, { page: PAGE, data: pageData('New'), base: 1, beaten: false }), { revision: 2 });
  assert.equal((await guest.run(ctx => ctx.db.query('players').collect())).length, 1);
});

test('a player sees who they are and all of their own maps', async () => {
  const { guest, ada, ben } = setUp();
  assert.equal(await guest.query(api.maps.me), null);
  assert.equal((await ada.query(api.maps.me)).name, null);
  await ada.mutation(api.maps.save, { page: PAGE, data: pageData('Older'), base: 0, beaten: false });
  await ada.mutation(api.maps.save, { page: OTHER, data: pageData('Newer'), base: 0, beaten: true });
  await ada.mutation(api.maps.setName, { name: 'Ada' });
  const { name, address, siteOwner } = await ada.query(api.maps.me);
  assert.deepEqual([name, address.endsWith('-ada'), siteOwner], ['Ada', true, false]);
  const seen = async as => (await as.query(api.maps.yours, firstPage)).page.map(({ data, beaten }) => [nameOf(data), beaten]);
  assert.deepEqual(await seen(ada), [['Newer', true], ['Older', false]]);
  await ada.mutation(api.maps.remove, { page: OTHER });
  assert.deepEqual(await seen(ada), [['Older', false]]);
  assert.deepEqual([await seen(ben), await seen(guest)], [[], []]);
});
