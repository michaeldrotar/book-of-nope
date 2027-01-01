import { ConvexError, v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import { internal } from './_generated/api.js';
import { internalMutation, mutation, query } from './_generated/server.js';
import { addressFor } from '../src/addresses.js';
import { canEdit, canShare } from '../src/roles.js';
import { unpackLevel } from '../src/format.js';
import { findByAddress, newKey } from './addresses.js';
import { removeReplay, removeRun } from './replays.js';
import { isSiteOwner } from './siteOwner.js';
import { clearVersions, dropVersions, moveVersions, replaceDraft } from './versions.js';
import { LIMITS, admit, findUsage, recount, sharedSaveDelay, track, usageOf } from './usage.js';

const MAX_DATA = 512 * 1024;
const MAX_MAPS = LIMITS.maps;
const MAX_NAME = 24;

export const fail = message => { throw new ConvexError(message); };

function readLevel(data) {
  if (data.byteLength > MAX_DATA) fail('This level is too large to save online.');
  try { return unpackLevel(new Uint8Array(data)); }
  catch (error) { fail(error.message); }
}

export async function fingerprint(data) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

// Clerk's address moved with the game. Accounts are still kept under the one they started with.
const tokenOf = token => token.replace('https://clerk.stayputgames.com|', 'https://clerk.playmarginoferror.com|');

export async function currentPlayer(ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const player = await ctx.db.query('players').withIndex('by_token', q => q.eq('token', tokenOf(identity.tokenIdentifier))).unique();
  if (player?.deletedAt) fail('This account was deleted.');
  return player ?? { token: tokenOf(identity.tokenIdentifier) };
}

export async function requirePlayer(ctx) {
  const player = await currentPlayer(ctx) ?? fail('Sign in first.');
  if (player._id) return player;
  const id = await ctx.db.insert('players', { ...player, addressKey: await newKey(ctx, 'players') });
  await recount(ctx, id);
  return ctx.db.get('players', id);
}
// The player, if they may change something now. `bytes` is how much they send.
export async function requireWriter(ctx, bytes) {
  const player = await requirePlayer(ctx);
  await admit(ctx, player, 'changes', bytes);
  return player;
}

const tidyName = name => name.trim().replace(/\s+/g, ' ');
// Whoever goes by a name, or was linked to by it before players had keys. Nobody else can take either one.
async function findPlayer(ctx, name) {
  const key = tidyName(name).toLowerCase(), players = () => ctx.db.query('players');
  return await players().withIndex('by_key', q => q.eq('key', key)).first() ?? players().withIndex('by_linkedName', q => q.eq('linkedName', key)).first();
}
// Finds a player by the last part of their address, which is only their name in older links.
export const findLinkedPlayer = async (ctx, address) => await findByAddress(ctx, 'players', address) ?? findPlayer(ctx, address);
export const playerAddress = ({ addressKey, name }) => addressFor(addressKey, name);

export const findMap = (ctx, page) => ctx.db.query('maps').withIndex('by_page', q => q.eq('page', page)).unique();

const grants = (ctx, map) => ctx.db.query('mapAccess').withIndex('by_map_player', q => q.eq('map', map));
const received = (ctx, player) => ctx.db.query('mapAccess').withIndex('by_player', q => q.eq('player', player));
const grantFor = (ctx, map, player) => ctx.db.query('mapAccess').withIndex('by_map_player', q => q.eq('map', map).eq('player', player)).unique();

export async function roleOf(ctx, map, player) {
  if (!map || map.trashedAt || !player?._id) return null;
  return map.owner === player._id ? 'owner' : (await grantFor(ctx, map._id, player._id))?.role;
}

export async function access(ctx, page, allowed) {
  const player = await currentPlayer(ctx), map = await findMap(ctx, page), role = await roleOf(ctx, map, player);
  if (!role) fail('That level isn’t in your account.');
  if (!allowed(role)) fail('You don’t have permission to do that.');
  return { map, role, player };
}

export async function writableOwner(ctx, map) {
  if (!map.owner) fail('This level has no owner.');
  const owner = await ctx.db.get('players', map.owner);
  if (owner.blockedAt) fail('This level’s owner is blocked.');
  return owner;
}

// Finds a map by the last part of its address. Older links hold the page's own ID.
export const findLinkedMap = async (ctx, address) => await findByAddress(ctx, 'maps', address) ?? findMap(ctx, address);
export const mapAddress = ({ addressKey, live }) => addressFor(addressKey, live.title);

export const bodyOf = async (ctx, id) => (await ctx.db.get('bodies', id)).data;

function summary({ page, revision, beaten, live, lastPublished, print, addressKey, sharedEditing, level }) {
  return {
    page, revision, beaten, ...(level && { inGame: true }), ...(sharedEditing && { sharedEditing }), live: !!live, changed: !!live && live.print !== print,
    ...(lastPublished && { lastPublished: true, canRestore: lastPublished.print !== print }),
    ...(live && { address: mapAddress({ live, addressKey }) }),
  };
}

// Only metadata travels with the notebook. Even a large shared draft costs nothing to load until opened.
export const mine = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    if (!player) return null;
    if (!player._id) return { name: '', maps: [], shared: [] };
    const maps = [], shared = [], trash = [];
    function list(map, role, owner) {
      if (map.trashedAt) {
        if (canShare(role ?? 'owner')) trash.push({ page: map.page, title: map.title, until: map.trashedAt + RETENTION });
      } else if (role) shared.push({ ...summary(map), role, title: map.title, owner });
      else maps.push(summary(map));
    }
    for (const map of await ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).collect()) list(map);
    for (const grant of await received(ctx, player._id).collect()) {
      if (!grant.role) continue;
      const map = await ctx.db.get('maps', grant.map);
      const owner = map.owner && await ctx.db.get('players', map.owner);
      list(map, owner ? grant.role : 'player', owner?.name ?? '');
    }
    return { name: player.name ?? '', maps, shared, ...(trash.length && { trash }) };
  },
});

export const draft = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await findLinkedMap(ctx, page), role = await roleOf(ctx, map, await currentPlayer(ctx));
    if (!role) return null;
    const owner = map.owner && await ctx.db.get('players', map.owner);
    return { page: map.page, role, revision: map.revision, beaten: map.beaten, data: await bodyOf(ctx, map.draft), maker: owner?.name ?? '', makerAddress: owner?.name ? playerAddress(owner) : null };
  },
});

// The signed-in player's own maps as they last saved them, newest first, with everything a picture of each one needs.
export const yours = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const player = await currentPlayer(ctx);
    if (!player?._id) return { page: [], isDone: true, continueCursor: '' };
    const own = ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).filter(q => q.eq(q.field('trashedAt'), undefined));
    const result = await own.order('desc').paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 24) });
    return { ...result, page: await Promise.all(result.page.map(async map => ({ ...summary(map), data: await bodyOf(ctx, map.draft) }))) };
  },
});

// Saves a page. `base` is the revision that the change was made to, and 0 stands for a new page.
// `beaten` is the editor's word that the player has beaten it.
export const save = mutation({
  args: { page: v.string(), data: v.bytes(), base: v.number(), beaten: v.boolean() },
  handler: async (ctx, { page, data, base, beaten }) => {
    const title = readLevel(data).name;
    const size = data.byteLength, player = await requirePlayer(ctx);
    const { recent } = await admit(ctx, player, 'changes', size);
    const print = await fingerprint(data);
    const map = await findMap(ctx, page);
    if (!map) {
      if (!/^[A-Za-z0-9]{10}$/.test(page)) fail('That level has an invalid ID.');
      const maps = await ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).take(MAX_MAPS);
      if (maps.length >= MAX_MAPS) fail(`An account holds up to ${MAX_MAPS} levels. Levels in Trash count for 30 days.`);
      const draft = await ctx.db.insert('bodies', { data });
      await ctx.db.insert('maps', { owner: player._id, page, title, draft, print, revision: 1, beaten, size });
      await track(ctx, player._id, { maps: 1, bytes: size });
      return { revision: 1 };
    }
    const role = await roleOf(ctx, map, player);
    if (!role) fail('That level isn’t in your account.');
    if (!canEdit(role)) fail('You can play this level or make a copy.');
    if (map.owner !== player._id) await writableOwner(ctx, map);
    const pace = map.sharedEditing ? { delay: sharedSaveDelay(recent) } : {};
    const same = map.print === print;
    if (!same && base !== map.revision) return { revision: map.revision, conflict: true, ...pace };
    if (same) {
      if (beaten && !map.beaten) await ctx.db.patch('maps', map._id, { beaten });
      return { revision: map.revision, ...pace };
    }
    return { revision: await replaceDraft(ctx, map, { data, title, print, beaten }), ...pace };
  },
});

const RETENTION = 30 * 86400_000;

export const remove = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await findMap(ctx, page), player = await currentPlayer(ctx);
    if (!canShare(await roleOf(ctx, map, player))) return;
    const trashedAt = Date.now();
    await clearEditing(ctx, map._id);
    await takeOffline(ctx, map);
    const title = map.title ?? readLevel(await bodyOf(ctx, map.draft)).name;
    await ctx.db.patch('maps', map._id, { trashedAt, title });
    await ctx.scheduler.runAfter(RETENTION, internal.maps.purge, { id: map._id, trashedAt });
  },
});

export const restore = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await findMap(ctx, page), player = await requireWriter(ctx);
    if (!map?.trashedAt || Date.now() >= map.trashedAt + RETENTION ||
        !canShare(await roleOf(ctx, { ...map, trashedAt: undefined }, player))) fail('You can’t restore this level.');
    await ctx.db.patch('maps', map._id, { trashedAt: undefined });
  },
});

export const purge = internalMutation({
  args: { id: v.id('maps'), trashedAt: v.number() },
  handler: async (ctx, { id, trashedAt }) => {
    const map = await ctx.db.get('maps', id);
    if (map?.trashedAt === trashedAt && Date.now() >= trashedAt + RETENTION) await eraseMap(ctx, map);
  },
});

// Removes a map that isn't published, for good.
async function eraseMap(ctx, map) {
  for (const grant of await grants(ctx, map._id).collect()) await ctx.db.delete('mapAccess', grant._id);
  await ctx.db.delete('bodies', map.draft);
  if (map.lastPublished) await ctx.db.delete('bodies', map.lastPublished.body);
  const earlier = await dropVersions(ctx, map);
  await ctx.db.delete('maps', map._id);
  await clearReports(ctx, map._id);
  for (const tally of await ctx.db.query('tallies').withIndex('by_map', q => q.eq('map', map._id)).collect()) await ctx.db.delete('tallies', tally._id);
  await clearTimes(ctx, map._id);
  if (map.owner) await track(ctx, map.owner, { maps: -1, bytes: -map.size - (map.lastPublished?.size ?? 0), earlier: -earlier });
}

export async function clearReports(ctx, map) {
  for (const report of await ctx.db.query('reports').withIndex('by_map_player', q => q.eq('map', map)).collect()) await ctx.db.delete('reports', report._id);
}

// A popular map can have more times and runs than one mutation can remove.
async function clearTimes(ctx, board) {
  const times = await ctx.db.query('times').withIndex('by_time', q => q.eq('board', board)).take(500);
  for (const time of times) await ctx.db.delete('times', time._id);
  const plays = await ctx.db.query('plays').withIndex('by_map', q => q.eq('map', board)).take(500);
  for (const { _id } of plays) await ctx.db.delete('plays', _id);
  const runs = await ctx.db.query('runs').withIndex('by_board', q => q.eq('board', board)).take(100);
  for (const run of runs) await removeRun(ctx, run);
  if ([times, plays].some(({ length }) => length === 500) || runs.length === 100) await ctx.scheduler.runAfter(0, internal.maps.clearMoreTimes, { board });
}
export const clearMoreTimes = internalMutation({
  args: { board: v.id('maps') },
  handler: (ctx, { board }) => clearTimes(ctx, board),
});

export async function nameMaker(ctx, player, value) {
  const name = tidyName(value);
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(name) || name.length > MAX_NAME) fail(`Choose a player name of 1–${MAX_NAME} characters.`);
  if (name === player.name) return;
  const holder = await findPlayer(ctx, name);
  if (holder && holder._id !== player._id) fail('Someone already uses that player name.');
  await ctx.db.patch('players', player._id, { name, key: name.toLowerCase() });
}

// Puts the saved draft in the gallery, in place of any earlier version.
export const publish = mutation({
  args: { page: v.string(), revision: v.number(), maker: v.optional(v.string()) },
  handler: async (ctx, { page, revision, maker }) => {
    const { map, player } = await access(ctx, page, canShare);
    await admit(ctx, player, 'changes', map.size);
    await writableOwner(ctx, map);
    if (map.revision !== revision) fail('This level changed on another device. Check it and publish again.');
    if (!map.beaten) fail('Beat this level in Play test first.');
    await nameMaker(ctx, player, maker ?? player.name ?? '');
    if (map.live?.print === map.print) return;
    const data = await bodyOf(ctx, map.draft), body = await ctx.db.insert('bodies', { data });
    const previous = map.live ?? map.lastPublished;
    if (previous) await ctx.db.delete('bodies', previous.body);
    const publishedAt = map.publishedAt ?? Date.now();
    if (!map.live) await updateListings(ctx, map._id, publishedAt);
    await ctx.db.patch('maps', map._id, {
      live: { title: readLevel(data).name, body, print: map.print, size: map.size }, publishedAt, lastPublished: undefined,
      addressKey: map.addressKey ?? await newKey(ctx, 'maps'),
    });
    await track(ctx, map.owner, { published: map.live ? 0 : 1, bytes: map.size - (previous?.size ?? 0) });
  },
});

// Only the most recent publication is retained. Taking it offline keeps its body private.
export async function clearLive(ctx, { _id, live }) {
  if (!live) return { published: 0, bytes: 0 };
  await updateListings(ctx, _id);
  await ctx.db.patch('maps', _id, { live: undefined, lastPublished: live, publishedAt: undefined, level: undefined, place: undefined });
  return { published: -1, bytes: 0 };
}

export const restorePublished = mutation({
  args: { page: v.string(), revision: v.number() },
  handler: async (ctx, { page, revision }) => {
    const { map, player } = await access(ctx, page, canShare);
    const previous = map.live ?? map.lastPublished;
    if (!previous) fail('This level has never been published.');
    if (revision !== map.revision) fail('The draft changed. Review it before restoring.');
    if (map.print === previous.print) return;
    await admit(ctx, player, 'changes');
    await writableOwner(ctx, map);
    await replaceDraft(ctx, map, { data: await bodyOf(ctx, previous.body), title: previous.title, print: previous.print, beaten: true }, true);
  },
});

export async function takeOffline(ctx, map) {
  if (map.level) fail('This level is in the main game. Take it out in Admin first.');
  const freed = await clearLive(ctx, map);
  if (map.owner && map.live) await track(ctx, map.owner, freed);
}

export const unpublish = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => takeOffline(ctx, (await access(ctx, page, canShare)).map),
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 maps:takeDown '{"page":"…"}'
// `page` is the last part of the map's address.
export const takeDown = internalMutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => takeOffline(ctx, await findLinkedMap(ctx, page) ?? fail('No such level.')),
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 maps:addKeys
// Gives a key to every player and published map that has none, and changes nothing else. Running it again is harmless.
export const addKeys = internalMutation({
  args: {},
  handler: async ctx => {
    const added = { players: 0, maps: 0 };
    for (const { _id, key, addressKey } of await ctx.db.query('players').collect()) if (!addressKey) {
      await ctx.db.patch('players', _id, { addressKey: await newKey(ctx, 'players'), linkedName: key });
      added.players++;
    }
    for (const { _id, addressKey } of await ctx.db.query('maps').withIndex('by_publishedAt', q => q.gt('publishedAt', 0)).collect()) if (!addressKey) {
      await ctx.db.patch('maps', _id, { addressKey: await newKey(ctx, 'maps') });
      added.maps++;
    }
    return added;
  },
});

export async function publicMap(ctx, map) {
  const { page, owner, live } = map;
  const owners = [], credits = [];
  if (owner) {
    const player = await ctx.db.get('players', owner);
    if (player.name) owners.push(profile(player));
  }
  for (const grant of await grants(ctx, map._id).collect()) {
    if (grant.role !== 'owner' && !grant.credited) continue;
    const player = await ctx.db.get('players', grant.player);
    if (!player.name) continue;
    if (grant.role === 'owner') owners.push(profile(player));
    if (grant.credited) credits.push(profile(player));
  }
  return { page, address: mapAddress(map), title: live.title, maker: owners[0]?.name ?? '', makerAddress: owners[0]?.address ?? null,
    ...(owners.length > 1 && { owners }), ...(credits.length && { credits }), data: await bodyOf(ctx, live.body) };
}

// `page` is the last part of the map's address.
export const shared = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const map = await findLinkedMap(ctx, page);
    return map?.live ? publicMap(ctx, map) : null;
  },
});

// Lists published maps, newest first.
async function listMaps(ctx, maps, paginationOpts) {
  const numItems = Math.min(paginationOpts.numItems, 24);
  const result = await maps.order('desc').paginate({ ...paginationOpts, numItems });
  return { ...result, page: await Promise.all(result.page.map(map => publicMap(ctx, map))) };
}

export const gallery = query({
  args: { paginationOpts: paginationOptsValidator },
  // The main game's maps are played at `/play`.
  handler: (ctx, { paginationOpts }) => listMaps(ctx, ctx.db.query('maps').withIndex('by_publishedAt', q => q.gt('publishedAt', 0)).filter(q => q.eq(q.field('level'), undefined)), paginationOpts),
});

// Published maps with a title like `text`, best matches first.
export const search = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
    if (!text.trim()) return [];
    const maps = await ctx.db.query('maps').withSearchIndex('search_title', q => q.search('live.title', text)).take(12);
    return Promise.all(maps.filter(({ live }) => live).map(map => publicMap(ctx, map)));
  },
});

// What anyone can see of a player: their name and published maps. `name` is the last part of their address.
export const player = query({
  args: { name: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { name, paginationOpts }) => {
    const found = await findLinkedPlayer(ctx, name);
    if (!found?.name) return null;
    const maps = ctx.db.query('maps').withIndex('by_owner_and_publishedAt', q => q.eq('owner', found._id).gt('publishedAt', 0));
    return { name: found.name, address: playerAddress(found), ...await listMaps(ctx, maps, paginationOpts) };
  },
});

// Who is signed in, for the account menu and their own page. The name and address are null until they choose a name.
export const me = query({
  args: {},
  handler: async ctx => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const { name = null, addressKey = null, _creationTime = null } = await currentPlayer(ctx);
    return { name, address: name && addressFor(addressKey, name), key: addressKey, joinedAt: _creationTime, siteOwner: isSiteOwner(identity) };
  },
});

// The address of the signed-in player's own page, or null until they choose a name.
export const myAddress = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    return player?.name ? playerAddress(player) : null;
  },
});

// A name makes the player's page public even before they publish anything.
export const setName = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => nameMaker(ctx, await requireWriter(ctx), name),
});

const profile = player => ({ name: player.name ?? '', address: player.name ? playerAddress(player) : player.addressKey });
export const myProfile = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    return player?.name ? profile(player) : null;
  },
});

export const searchPlayers = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
    const name = tidyName(text);
    if (!name || name.length > MAX_NAME) return [];
    const prefix = name.toLowerCase();
    const players = await ctx.db.query('players').withIndex('by_key', q => q.gte('key', prefix)).take(12);
    return players.filter(player => player.key.startsWith(prefix)).map(profile);
  },
});

// An account can own a map, receive a credit, or both. Only published maps appear here.
export const appearances = query({
  args: { name: v.string(), kind: v.union(v.literal('owned'), v.literal('credited')), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { name, kind, paginationOpts }) => {
    const player = await findLinkedPlayer(ctx, name);
    if (!player?.name) return null;
    const entries = ctx.db.query('mapAccess').withIndex(`by_${kind}`, q => q.eq('player', player._id).gt(`${kind}At`, 0));
    const result = await entries.order('desc').paginate({ ...paginationOpts, numItems: Math.min(12, paginationOpts.numItems) });
    const maps = await Promise.all(result.page.map(entry => ctx.db.get('maps', entry.map)));
    return { ...result, page: await Promise.all(maps.filter(map => map?.live).map(map => publicMap(ctx, map))) };
  },
});

function listings({ role, credited }, publishedAt) {
  return { ownedAt: role === 'owner' ? publishedAt : undefined, creditedAt: credited ? publishedAt : undefined };
}

async function updateListings(ctx, map, publishedAt) {
  for (const grant of await grants(ctx, map).collect()) {
    if (grant.role === 'owner' || grant.credited) await ctx.db.patch('mapAccess', grant._id, listings(grant, publishedAt));
  }
}

async function updateAccess(ctx, map, player, changes) {
  const grant = await grantFor(ctx, map._id, player);
  const fields = { ...grant, ...changes };
  if (!fields.role && !fields.credited) {
    if (grant) await ctx.db.delete('mapAccess', grant._id);
  } else {
    const patch = { ...changes, ...listings(fields, map.publishedAt) };
    if (grant) await ctx.db.patch('mapAccess', grant._id, patch);
    else await ctx.db.insert('mapAccess', { map: map._id, player, ...patch });
  }
  if (canEdit(grant?.role) !== canEdit(fields.role)) {
    if (!canEdit(fields.role)) await clearEditing(ctx, map._id, player);
    const sharedEditing = canEdit(fields.role) || (await grants(ctx, map._id).collect()).some(entry => canEdit(entry.role));
    await ctx.db.patch('maps', map._id, { sharedEditing: sharedEditing || undefined });
    if (!sharedEditing) await clearEditing(ctx, map._id);
  }
}

export const people = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const { map, player } = await access(ctx, page, canShare);
    const person = async id => ({ ...profile(await ctx.db.get('players', id)), you: player._id === id });
    const people = [{ ...await person(map.owner), role: 'owner' }], credits = [];
    for (const grant of await grants(ctx, map._id).collect()) {
      const who = await person(grant.player);
      if (grant.role) people.push({ ...who, role: grant.role });
      if (grant.credited) credits.push(who);
    }
    return { people, credits };
  },
});

async function manage(ctx, page, address) {
  const { player, map } = await access(ctx, page, canShare);
  await admit(ctx, player, 'changes');
  const target = await findByAddress(ctx, 'players', address);
  if (!target || target.deletedAt) fail('Choose a player by their current name.');
  return { map, target };
}

export const credit = mutation({
  args: { page: v.string(), address: v.string(), credited: v.boolean() },
  handler: async (ctx, { page, address, credited }) => {
    const { map, target } = await manage(ctx, page, address);
    if (credited && !target.name) fail('Choose a named player.');
    await updateAccess(ctx, map, target._id, { credited: credited || undefined });
  },
});

// Move storage to another owner. A deleted account cannot hold up succession.
async function handOver(ctx, map, deleted = false) {
  if (map.level && !deleted) fail('This level is in the main game. Take it out in Admin first.');
  const owners = (await grants(ctx, map._id).collect()).filter(entry => entry.role === 'owner');
  if (!deleted && !owners.length) fail('The last owner can’t leave. Make someone else an owner first.');
  const bytes = map.size + (map.live?.size ?? map.lastPublished?.size ?? 0), published = map.live ? 1 : 0;
  let owner;
  for (const entry of owners) {
    const usage = await usageOf(ctx, entry.player);
    if (usage.maps < MAX_MAPS && usage.bytes + bytes <= LIMITS.bytes) { owner = entry.player; break; }
  }
  if (!owner && !deleted) fail('Another owner needs room for this level.');
  const overLimit = !owner && owners.length > 0;
  owner ??= owners[0]?.player;
  if (owner) await updateAccess(ctx, map, owner, { role: undefined });
  await clearEditing(ctx, map._id, map.owner);
  // The main game holds only the site owner's own maps.
  await ctx.db.patch('maps', map._id, { owner, level: undefined, place: undefined });
  const earlier = await (owner ? moveVersions(ctx, map, owner) : dropVersions(ctx, map));
  await track(ctx, map.owner, { maps: -1, bytes: -bytes, published: -published, earlier: -earlier });
  if (overLimit) await recount(ctx, owner);
  else if (owner) await track(ctx, owner, { maps: 1, bytes, published, earlier });
}

export const share = mutation({
  args: { page: v.string(), address: v.string(), role: v.union(v.literal('player'), v.literal('editor'), v.literal('owner'), v.null()) },
  handler: async (ctx, { page, address, role }) => {
    const { map, target } = await manage(ctx, page, address);
    const id = target._id, before = await roleOf(ctx, map, target);
    if (role && !target.name && !before) fail('Choose a named player.');
    if (role === 'owner' && before === 'owner') return;
    if (role === 'owner' && target.blockedAt) fail('This player can’t own a level.');
    if (id === map.owner) await handOver(ctx, map);
    await updateAccess(ctx, map, id, { role: role ?? undefined });
    if (!map.title) await ctx.db.patch('maps', map._id, { title: readLevel(await bodyOf(ctx, map.draft)).name });
  },
});

export const leave = mutation({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const { map, player } = await access(ctx, page, Boolean);
    if (player._id === map.owner) await handOver(ctx, map);
    await updateAccess(ctx, map, player._id, { role: undefined });
  },
});

// What happens to a map when its owner deletes their account. Other owners take over, and people it was shared with keep it.
// A published map stays up, without the changes its owner hadn't published. Anything else was theirs alone, so it goes.
async function leaveBehind(ctx, map) {
  const shared = !map.trashedAt && (await grants(ctx, map._id).collect()).some(({ role }) => role);
  if (!shared && !map.live) { await clearEditing(ctx, map._id); return eraseMap(ctx, map); }
  if (!shared) {
    const { title, body, print } = map.live, data = await bodyOf(ctx, body), size = data.byteLength;
    await ctx.db.patch('bodies', map.draft, { data });
    await ctx.db.patch('maps', map._id, { title, print, size, beaten: true, revision: map.revision + 1 });
    await track(ctx, map.owner, { bytes: size - map.size });
    map = await ctx.db.get('maps', map._id);
  }
  await handOver(ctx, map, true);
}

export const accountDeleted = internalMutation({
  args: { subject: v.string() },
  handler: async (ctx, { subject }) => {
    const token = tokenOf(`${process.env.CLERK_JWT_ISSUER_DOMAIN}|${subject}`);
    const player = await ctx.db.query('players').withIndex('by_token', q => q.eq('token', token)).unique();
    if (!player) return;
    if (!player.deletedAt) await ctx.db.patch('players', player._id, { deletedAt: Date.now(), name: undefined, key: undefined, linkedName: undefined });
    // Earlier versions were theirs, even those of a level that goes to someone else. They can be large, so the rest waits until they are gone.
    if (await clearVersions(ctx, player._id)) { await ctx.scheduler.runAfter(0, internal.maps.accountDeleted, { subject }); return; }
    const entries = await received(ctx, player._id).take(100);
    for (const entry of entries) {
      const map = await ctx.db.get('maps', entry.map);
      await updateAccess(ctx, map, player._id, { role: undefined, credited: undefined });
    }
    const maps = await ctx.db.query('maps').withIndex('by_owner', q => q.eq('owner', player._id)).take(10);
    for (const map of maps) await leaveBehind(ctx, map);
    const replays = await ctx.db.query('replays').withIndex('by_owner', q => q.eq('owner', player._id)).take(10);
    for (const replay of replays) await removeReplay(ctx, replay);
    const lists = await ctx.db.query('lists').withIndex('by_owner', q => q.eq('owner', player._id)).collect();
    for (const { _id } of lists) await ctx.db.delete('lists', _id);
    const times = await ctx.db.query('times').withIndex('by_player', q => q.eq('player', player._id)).take(100);
    for (const { _id } of times) await ctx.db.delete('times', _id);
    const runs = await ctx.db.query('runs').withIndex('by_owner', q => q.eq('owner', player._id)).take(100);
    for (const run of runs) await removeRun(ctx, run);
    const plays = await ctx.db.query('plays').withIndex('by_player', q => q.eq('player', player._id)).take(100);
    for (const { _id } of plays) await ctx.db.delete('plays', _id);
    const reports = await ctx.db.query('reports').withIndex('by_player', q => q.eq('player', player._id)).take(100);
    for (const { _id } of reports) await ctx.db.delete('reports', _id);
    const shares = await ctx.db.query('replayShares').withIndex('by_recipient', q => q.eq('recipient', player._id)).take(100);
    for (const { _id } of shares) await ctx.db.delete('replayShares', _id);
    for (const { _id } of await ctx.db.query('progress').withIndex('by_player_list', q => q.eq('player', player._id)).collect()) await ctx.db.delete('progress', _id);
    if (maps.length === 10 || replays.length === 10 || [entries, times, runs, plays, reports, shares].some(({ length }) => length === 100)) {
      await ctx.scheduler.runAfter(0, internal.maps.accountDeleted, { subject });
      return;
    }
    const usage = await findUsage(ctx, player._id);
    if (usage) await ctx.db.delete('usage', usage._id);
    // Clerk's last pass works for another minute, and this row is what turns it away.
    await ctx.scheduler.runAfter(120_000, internal.maps.forgetPlayer, { player: player._id });
  },
});

export const forgetPlayer = internalMutation({
  args: { player: v.id('players') },
  handler: async (ctx, { player }) => { if (await ctx.db.get('players', player)) await ctx.db.delete('players', player); },
});

// Listen only while drawing on a shared page. A crashed tab ages out without a polling loop.
const ACTIVE_FOR = 90_000;
const editingMap = (ctx, map) => ctx.db.query('editing').withIndex('by_map_player', q => q.eq('map', map));

async function clearEditing(ctx, map, player) {
  const rows = player
    ? ctx.db.query('editing').withIndex('by_map_player', q => q.eq('map', map).eq('player', player))
    : editingMap(ctx, map);
  for (const row of await rows.collect()) await ctx.db.delete('editing', row._id);
}

export const startEditing = mutation({
  args: { page: v.string(), tab: v.string() },
  handler: async (ctx, { page, tab }) => {
    const { map, player } = await access(ctx, page, canEdit);
    if (!map.sharedEditing || !map.owner || player.blockedAt || tab.length > 64) return null;
    const current = await ctx.db.query('editing').withIndex('by_map_player', q => q.eq('map', map._id).eq('player', player._id)).unique();
    const until = Date.now() + ACTIVE_FOR;
    if (current) {
      if (current.tab !== tab || until - current.until >= 30_000) await ctx.db.patch('editing', current._id, { tab, until });
      return current._id;
    }
    const id = await ctx.db.insert('editing', { map: map._id, player: player._id, tab, until });
    await ctx.scheduler.runAfter(ACTIVE_FOR, internal.maps.expireEditing, { id });
    return id;
  },
});

export const expireEditing = internalMutation({
  args: { id: v.id('editing') },
  handler: async (ctx, { id }) => {
    const signal = await ctx.db.get('editing', id);
    if (!signal) return;
    const left = signal.until - Date.now();
    if (left > 0) await ctx.scheduler.runAfter(left, internal.maps.expireEditing, { id });
    else await ctx.db.delete('editing', id);
  },
});

const activity = { id: v.id('editing'), tab: v.string() };
async function mySignal(ctx, { id, tab }) {
  const signal = await ctx.db.get('editing', id);
  return signal?.tab === tab && signal.player === (await currentPlayer(ctx))?._id ? signal : null;
}

export const stopEditing = mutation({
  args: activity,
  handler: async (ctx, args) => {
    if (await mySignal(ctx, args)) await ctx.db.delete('editing', args.id);
  },
});

export const together = query({
  args: activity,
  handler: async (ctx, args) => {
    const signal = await mySignal(ctx, args);
    if (!signal || signal.until <= Date.now()) return [];
    const active = await editingMap(ctx, signal.map).filter(q => q.gt(q.field('until'), Date.now())).collect();
    const others = active.filter(entry => entry.player !== signal.player);
    return Promise.all(others.map(async entry => (await ctx.db.get('players', entry.player))?.name ?? 'Unnamed editor'));
  },
});
