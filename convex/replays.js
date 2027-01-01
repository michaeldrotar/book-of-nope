import { paginationOptsValidator } from 'convex/server';
import { isBuiltIn, starterLevel } from '../src/starters.js';
import { v } from 'convex/values';
import { internalMutation, mutation, query } from './_generated/server.js';
import { bodyOf, currentPlayer, fail, findMap, fingerprint, playerAddress, requirePlayer, requireWriter } from './maps.js';
import { findLevel, isSetUp } from './levels.js';
import { LIMITS, admit, requireRoom, track, usageOf } from './usage.js';
import { gameplayText, packLevel, unpackLevel } from '../src/format.js';
import { newPageId as newId } from '../src/sync.js';

// Checking a replay takes the server's time, so an account may only have this many checked.
const MAX_REPLAYS = LIMITS.replays;

export const gameplayPrint = level => fingerprint(new TextEncoder().encode(gameplayText(level)));

export const findReplay = (ctx, replay) => ctx.db.query('replays').withIndex('by_replay', q => q.eq('replay', replay)).unique();

// Links can be reused by anyone with the same recording. In-game shares belong to the sender.
const matching = (ctx, print, owner) => ctx.db.query('replays').withIndex('by_print', q => q.eq('print', print))
  .filter(q => owner ? q.and(q.eq(q.field('owner'), owner), q.neq(q.field('summary'), undefined)) : q.eq(q.field('summary'), undefined)).first();

// Runs before a replay is checked. A replay that is already online gives its ID, and anything else counts towards the player's limit.
export const begin = internalMutation({
  args: { print: v.string(), size: v.number(), forSharing: v.optional(v.boolean()) },
  handler: async (ctx, { print, size, forSharing }) => {
    const player = await requirePlayer(ctx), { _id, replays = 0 } = player;
    const known = await matching(ctx, print, forSharing && _id);
    if (known) return known.replay;
    requireRoom(await admit(ctx, player, 'replays', size), size);
    if (replays >= MAX_REPLAYS) fail(`An account can keep up to ${MAX_REPLAYS} replays online.`);
    await ctx.db.patch('players', _id, { replays: replays + 1 });
    return null;
  },
});

// Stores a replay that `replayUploads.js` has confirmed. It only counts for a map if it was played on the version that is published now.
export const store = internalMutation({
  args: { replay: v.string(), print: v.string(), data: v.bytes(), gameplay: v.string(), page: v.optional(v.string()),
    summary: v.optional(v.object({ title: v.string(), tries: v.number() })) },
  handler: async (ctx, { replay, print, data, gameplay, page, summary }) => {
    const owner = (await requirePlayer(ctx))._id, live = page && (await findMap(ctx, page))?.live;
    const known = await matching(ctx, print, summary && owner);
    if (known) return known.replay;
    const current = live && await gameplayPrint(unpackLevel(new Uint8Array(await bodyOf(ctx, live.body)))) === gameplay;
    const body = await ctx.db.insert('bodies', { data }), size = data.byteLength;
    await ctx.db.insert('replays', { owner, replay, print, body, size, summary, ...(current && { map: { page, gameplay } }) });
    await track(ctx, owner, { replays: 1, bytes: size });
    return replay;
  },
});

export const sharesOf = (ctx, replay) => ctx.db.query('replayShares').withIndex('by_replay_recipient', q => q.eq('replay', replay));
export const shareFor = (ctx, replay, recipient) => ctx.db.query('replayShares').withIndex('by_replay_recipient', q => q.eq('replay', replay).eq('recipient', recipient)).unique();

export const shared = query({
  args: { replay: v.string() },
  handler: async (ctx, { replay }) => {
    const found = await findReplay(ctx, replay);
    if (found?.summary && !await shareFor(ctx, replay, undefined)) {
      const player = await currentPlayer(ctx);
      if (!player?._id || player._id !== found.owner && !await shareFor(ctx, replay, player._id)) return null;
    }
    if (found) return { data: await bodyOf(ctx, found.body), page: found.map?.page ?? null };
    const run = await ctx.db.query('runs').withIndex('by_replay', q => q.eq('replay', replay)).unique();
    return run && { data: await bodyOf(ctx, run.body), page: run.page ?? null, winner: (await ctx.db.get('players', run.owner)).name ?? '' };
  },
});

export async function removeReplay(ctx, { _id, owner, body, size, replay }) {
  for (const share of await sharesOf(ctx, replay).collect()) await ctx.db.delete('replayShares', share._id);
  await ctx.db.delete('bodies', body);
  await ctx.db.delete('replays', _id);
  await track(ctx, owner, { replays: -1, bytes: -size });
}

// The signed-in player's starred replays, newest first. Only they see these, unless they also share one.
export const starred = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    if (!player?._id) return [];
    const own = await ctx.db.query('replays').withIndex('by_owner', q => q.eq('owner', player._id)).collect();
    return own.filter(({ starred }) => starred).sort((a, b) => b.starred - a.starred).map(({ replay, starred, summary }) => ({ replay, date: starred, ...summary }));
  },
});

// Stars a replay that the player sent for themselves. `date` is when they finished it.
export const star = mutation({
  args: { replay: v.string(), date: v.number() },
  handler: async (ctx, { replay, date }) => {
    const player = await requireWriter(ctx), found = await findReplay(ctx, replay);
    if (!found?.summary || found.owner !== player._id) fail('This isn’t your replay.');
    await ctx.db.patch('replays', found._id, { starred: Math.max(1, Math.min(date, Date.now())) });
  },
});
// Nobody can reach a replay that is neither starred nor shared, so it makes room for others.
export const unstar = mutation({
  args: { replay: v.string() },
  handler: async (ctx, { replay }) => {
    const player = await currentPlayer(ctx), found = await findReplay(ctx, replay);
    if (!player?._id || found?.owner !== player._id || !found.starred) return;
    if (await sharesOf(ctx, replay).first()) await ctx.db.patch('replays', found._id, { starred: undefined });
    else await removeReplay(ctx, found);
  },
});

// For the site's owner: npx convex run --deployment grateful-bandicoot-559 replays:takeDown '{"replay":"…"}'
export const takeDown = internalMutation({
  args: { replay: v.string() },
  handler: async (ctx, { replay }) => removeReplay(ctx, await findReplay(ctx, replay) ?? fail('No such replay.')),
});

// Leaderboards are independent of shared replays. Each player keeps their fastest win.
async function boardFor(ctx, page) {
  const id = page.startsWith('starter:') && page.slice(8), map = id ? await findLevel(ctx, id) : await findMap(ctx, page);
  // While the owner has no maps in the main game, its maps are the ones that come with the site.
  const builtIn = id && !map && isBuiltIn(id) && !await isSetUp(ctx);
  if (!builtIn && !map?.live) fail(id ? 'That level isn’t in the main game.' : 'This level isn’t published.');
  const level = builtIn ? starterLevel(id) : unpackLevel(new Uint8Array(await bodyOf(ctx, map.live.body)));
  // A map of the main game has one board, wherever it is played.
  return { map, level, board: builtIn ? page : map.level ? `starter:${map.level}` : map._id, gameplay: await gameplayPrint(level) };
}

// Gives the published level, for the run to be kept with.
export const beginTime = internalMutation({
  args: { size: v.number(), page: v.string() },
  handler: async (ctx, { size, page }) => {
    const player = await requirePlayer(ctx);
    if (!player.name) fail('Choose a public player name to post a time.');
    await admit(ctx, player, 'replays', size);
    return packLevel((await boardFor(ctx, page)).level).buffer;
  },
});

const bestOf = (ctx, player, { board, gameplay }) => ctx.db.query('times')
  .withIndex('by_player', q => q.eq('player', player).eq('board', board).eq('gameplay', gameplay)).unique();

// A run stays after its player beats it, so that links to it keep opening. A full account still gets its time, without a run to watch.
async function keepRun(ctx, owner, { board, map }, data) {
  const size = data.byteLength;
  if ((await usageOf(ctx, owner)).bytes + size > LIMITS.bytes) return;
  const body = await ctx.db.insert('bodies', { data });
  const run = await ctx.db.insert('runs', { owner, board, replay: newId(), page: map?.page, body, size });
  await track(ctx, owner, { bytes: size });
  return run;
}
export async function removeRun(ctx, { _id, owner, body, size }) {
  await ctx.db.delete('bodies', body);
  await ctx.db.delete('runs', _id);
  await track(ctx, owner, { bytes: -size });
}

// Gives the player's best time. `data` is the winning try for others to watch.
export const recordTime = internalMutation({
  args: { page: v.string(), gameplay: v.string(), hundredths: v.number(), data: v.optional(v.bytes()) },
  handler: async (ctx, { page, gameplay, hundredths, data }) => {
    const player = await requirePlayer(ctx);
    if (!player.name || player.blockedAt) fail('This account can’t post a time.');
    const current = await boardFor(ctx, page), { board } = current;
    if (current.gameplay !== gameplay) fail('This run doesn’t match the current level.');
    const best = await bestOf(ctx, player._id, current), faster = !best || hundredths < best.hundredths;
    // A time from when replays stayed private can be watched once its player matches it.
    if (!faster && !(data && !best.run && hundredths === best.hundredths)) return best.hundredths;
    const run = data && await keepRun(ctx, player._id, current, data);
    if (!faster) { await ctx.db.patch('times', best._id, { run }); return hundredths; }
    // A new row, so that whoever had a time first comes first.
    if (best) await ctx.db.delete('times', best._id);
    await ctx.db.insert('times', { board, gameplay, player: player._id, hundredths, run });
    return hundredths;
  },
});

export const leaderboard = query({
  args: { page: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { page, paginationOpts }) => {
    const { board, gameplay } = await boardFor(ctx, page);
    const result = await ctx.db.query('times').withIndex('by_time', q => q.eq('board', board).eq('gameplay', gameplay))
      .paginate({ ...paginationOpts, numItems: Math.min(20, paginationOpts.numItems) });
    const entries = await Promise.all(result.page.map(async ({ player: id, hundredths, run }) => {
      const player = await ctx.db.get('players', id), watch = run && await ctx.db.get('runs', run);
      return player?.name && { name: player.name, address: playerAddress(player), hundredths, ...(watch && { replay: watch.replay }) };
    }));
    return { ...result, page: entries.filter(Boolean) };
  },
});

// Counting stops here, so that a popular level doesn't cost more.
const MOST_AHEAD = 100;

// The signed-in player's best time on a level and whether others can watch it, or null without one. `place` is null when it's past the first 100.
export const standing = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const player = await currentPlayer(ctx), current = player?._id && await boardFor(ctx, page), best = current && await bestOf(ctx, player._id, current);
    if (!best) return null;
    const { board, gameplay } = current, { hundredths, run } = best;
    const ahead = (await ctx.db.query('times').withIndex('by_time', q => q.eq('board', board).eq('gameplay', gameplay).lt('hundredths', hundredths)).take(MOST_AHEAD)).length;
    return { hundredths, place: ahead < MOST_AHEAD ? ahead + 1 : null, watchable: !!run };
  },
});
