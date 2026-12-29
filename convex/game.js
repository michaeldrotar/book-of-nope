// The main game at `/play`, and what the site's owner changes about it in Admin.
import { v } from 'convex/values';
import { mutation, query } from './_generated/server.js';
import { addressFor } from '../src/addresses.js';
import { packLevel, unpackLevel } from '../src/format.js';
import { ZONES } from '../src/routes.js';
import { starterLevel } from '../src/starters.js';
import { newPageId } from '../src/sync.js';
import { newKey } from './addresses.js';
import { forOwner } from './admin.js';
import { allLevels, findLevel, isSetUp } from './levels.js';
import { bodyOf, currentPlayer, fail, findMap, fingerprint, mapAddress, requireWriter } from './maps.js';
import { track } from './usage.js';

const MOST = 50;

// The published version of every map in the game, in order. An empty list means that the game is still the one that comes with the site.
export const levels = query({
  args: {},
  handler: async ctx => Promise.all((await allLevels(ctx).collect()).map(async ({ level, live }) => {
    const { name, note } = unpackLevel(new Uint8Array(await bodyOf(ctx, live.body)));
    return { id: level, title: name, note: note ?? '' };
  })),
});

// One map of the game. `setUp` says whether the ones that come with the site still count.
export const level = query({
  args: { level: v.string() },
  handler: async (ctx, { level }) => {
    const map = await findLevel(ctx, level);
    return { setUp: await isSetUp(ctx), data: map ? await bodyOf(ctx, map.live.body) : null };
  },
});

// The game as Admin shows it, and the owner's other published maps, which can join it.
export const manage = query({
  args: {},
  handler: forOwner(async ctx => {
    const describe = async map => ({ page: map.page, title: map.live.title, address: mapAddress(map), changed: map.live.print !== map.print, data: await bodyOf(ctx, map.live.body), level: map.level });
    const inGame = await allLevels(ctx).collect(), player = await currentPlayer(ctx);
    const own = player._id ? await ctx.db.query('maps').withIndex('by_owner_and_publishedAt', q => q.eq('owner', player._id).gt('publishedAt', 0)).order('desc').collect() : [];
    return { levels: await Promise.all(inGame.map(describe)), others: own.filter(({ level }) => !level).map(({ page, live }) => ({ page, title: live.title })), most: MOST };
  }),
});

// Copies the maps that come with the site into the owner's account, where they are edited and published like any other.
export const setUp = mutation({
  args: {},
  handler: forOwner(async ctx => {
    const player = await requireWriter(ctx);
    if (await isSetUp(ctx)) return;
    let bytes = 0;
    const ids = ZONES.flatMap(zone => zone.levels.map(({ id }) => id));
    for (const [place, id] of ids.entries()) {
      const level = starterLevel(id), data = packLevel(level).buffer, print = await fingerprint(data), size = data.byteLength;
      const [draft, body] = [await ctx.db.insert('bodies', { data }), await ctx.db.insert('bodies', { data })];
      await ctx.db.insert('maps', {
        owner: player._id, page: newPageId(), title: level.name, draft, print, revision: 1, beaten: true, size,
        live: { title: level.name, body, print, size }, publishedAt: Date.now(), addressKey: await newKey(ctx, 'maps'), level: id, place,
      });
      bytes += size * 2;
    }
    await track(ctx, player._id, { maps: ids.length, published: ids.length, bytes });
  }),
});

const renumber = async (ctx, maps) => { for (const [place, map] of maps.entries()) if (map.place !== place) await ctx.db.patch('maps', map._id, { place }); };

export const add = mutation({
  args: { page: v.string() },
  handler: forOwner(async (ctx, { page }) => {
    const player = await requireWriter(ctx), map = await findMap(ctx, page), inGame = await allLevels(ctx).collect();
    if (!map?.live || map.owner !== player._id) fail('Choose one of your own published levels.');
    if (map.level) return;
    if (inGame.length >= MOST) fail(`The main game holds up to ${MOST} levels.`);
    if (!inGame.length) fail('Bring the main game into your account first.');
    // The ID stays the same when the title changes, so that nobody loses their progress.
    const name = addressFor('', map.live.title).replace(/^-/, '') || 'map';
    let level = name;
    for (let n = 2; await findLevel(ctx, level); n++) level = `${name}-${n}`;
    await ctx.db.patch('maps', map._id, { level, place: inGame.at(-1).place + 1 });
  }),
});

export const remove = mutation({
  args: { level: v.string() },
  handler: forOwner(async (ctx, { level }) => {
    const maps = await allLevels(ctx).collect(), map = maps.find(map => map.level === level);
    if (!map) return;
    if (maps.length === 1) fail('The main game needs at least one level.');
    await ctx.db.patch('maps', map._id, { level: undefined, place: undefined });
    await renumber(ctx, maps.filter(other => other !== map));
  }),
});

// Moves a map to the place that another one has, which shifts the maps between them along.
export const move = mutation({
  args: { level: v.string(), to: v.string() },
  handler: forOwner(async (ctx, { level, to }) => {
    const maps = await allLevels(ctx).collect(), [from, place] = [level, to].map(id => maps.findIndex(map => map.level === id));
    if (from < 0 || place < 0) fail('The main game has changed. Reload and try again.');
    maps.splice(place, 0, ...maps.splice(from, 1));
    await renumber(ctx, maps);
  }),
});
