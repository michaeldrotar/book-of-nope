// How much each published level gets played: by how many players, how many tries they took and how many of those won, this week and ever. Browsers
// send short notes of what signed-in players did, so a level costs a few small writes each time someone leaves it, not one for each try.
import { v } from 'convex/values';
import { unpackLevel } from '../src/format.js';
import { canEdit } from '../src/roles.js';
import { mutation, query } from './_generated/server.js';
import { bodyOf, fail, findMap, publicMap, requireWriter, roleOf } from './maps.js';
import { gameplayPrint } from './replays.js';

const SHOWN = 24;
// Levels that have a newer version or aren't published any more keep their counts, so some of the first ones may not show.
const CONSIDERED = 100;
const EARLIER = 1000;
const MOST_NOTES = 200, MOST_TRIES = 10_000;
// Stands in for a week in the counts of all time.
const EVER = 0;

// The number of a week. Weeks start on Monday at midnight UTC, and 1 January 1970 was a Thursday.
export const weekOf = time => Math.floor((time / 86_400_000 + 3) / 7);

// The maker's own winning try counts here, so a level that one player tried once doesn't pass for harder than one that beat many.
const easeOf = ({ tries, wins }) => (wins + 1) / (tries + 1);
const printOf = data => gameplayPrint(unpackLevel(new Uint8Array(data)));

// What a version starts with: the players who posted a time on it before the site kept count.
async function startCounting(ctx, map, gameplay) {
  const times = await ctx.db.query('times').withIndex('by_time', q => q.eq('board', map._id).eq('gameplay', gameplay)).take(EARLIER);
  const before = times.filter(({ player }) => player !== map.owner);
  for (const { player } of before) await ctx.db.insert('plays', { map: map._id, gameplay, player, week: EVER, notes: [] });
  return { tries: before.length, players: before.length, wins: before.length };
}

// Adds what a player did on a level. `notes` may hold some that arrived before, when their answer got lost.
async function add(ctx, map, player, notes) {
  const gameplay = await printOf(await bodyOf(ctx, map.live.body)), week = weekOf(Date.now()), version = q => q.eq('map', map._id).eq('gameplay', gameplay);
  const tallies = await ctx.db.query('tallies').withIndex('by_map', version).collect();
  const ever = tallies.find(tally => tally.week === EVER) ?? await startCounting(ctx, map, gameplay), latest = tallies.find(tally => tally.week !== EVER);
  const play = await ctx.db.query('plays').withIndex('by_map', q => version(q).eq('player', player._id)).unique();
  const fresh = notes.filter(({ id }) => !play?.notes.includes(id));
  if (!fresh.length) return;
  const sum = count => fresh.reduce((total, note) => total + note[count], 0), tries = sum('tries'), wins = sum('wins');
  const keep = async (tally, of, isNew) => {
    const counts = { tries: tally.tries + tries, wins: tally.wins + wins, players: tally.players + isNew }, row = { map: map._id, gameplay, week: of, ...counts, ease: easeOf(counts) };
    if (tally._id) await ctx.db.patch('tallies', tally._id, row); else await ctx.db.insert('tallies', row);
  };
  await keep(ever, EVER, play ? 0 : 1);
  await keep(latest?.week === week ? latest : { _id: latest?._id, tries: 0, wins: 0, players: 0 }, week, play?.week === week ? 0 : 1);
  const row = { map: map._id, gameplay, player: player._id, week, notes: notes.map(({ id }) => id) };
  if (play) await ctx.db.patch('plays', play._id, row); else await ctx.db.insert('plays', row);
}

// Makers don't count on their own levels, and the main game isn't in the gallery. A note counts for the version that is published when it arrives.
export const count = mutation({
  args: { notes: v.array(v.object({ id: v.string(), page: v.string(), tries: v.number(), wins: v.number() })) },
  handler: async (ctx, { notes }) => {
    const fits = ({ id, tries, wins }) => id.length <= 20 && Number.isInteger(tries) && Number.isInteger(wins) && wins >= 0 && wins <= tries && tries <= MOST_TRIES;
    if (notes.length > MOST_NOTES || !notes.every(fits)) fail('These tries can’t be read.');
    const player = await requireWriter(ctx);
    for (const [page, its] of Map.groupBy(notes, note => note.page)) {
      const map = await findMap(ctx, page);
      if (map?.live && !map.level && !canEdit(await roleOf(ctx, map, player))) await add(ctx, map, player, its);
    }
  },
});

// The published levels in order of `by`, which for `hardest` is the share of tries that win, lowest first. The counts of all time go on with the
// newest levels that nobody has tried, so they're never empty while there are levels. The main game's levels are played at `/play`.
export const sorted = query({
  args: { by: v.union(v.literal('players'), v.literal('tries'), v.literal('wins'), v.literal('hardest')), period: v.union(v.literal('week'), v.literal('all')) },
  handler: async (ctx, { by, period }) => {
    const week = period === 'week' ? weekOf(Date.now()) : EVER, found = new Map(), all = ctx.db.query('tallies');
    const tallies = by === 'hardest' ? all.withIndex('by_ease', q => q.eq('week', week)) : all.withIndex(`by_${by}`, q => q.eq('week', week).gt(by, 0)).order('desc');
    for (const { map: id, gameplay, tries, players, wins } of await tallies.take(CONSIDERED)) {
      if (found.size === SHOWN) break;
      const map = await ctx.db.get('maps', id);
      if (!map?.live || map.level) continue;
      const level = await publicMap(ctx, map);
      if (await printOf(level.data) === gameplay) found.set(id, { ...level, counts: { tries, players, wins } });
    }
    if (week === EVER && by !== 'hardest') for await (const map of ctx.db.query('maps').withIndex('by_publishedAt', q => q.gt('publishedAt', 0)).order('desc')) {
      if (found.size === SHOWN) break;
      if (!map.level && !found.has(map._id)) found.set(map._id, await publicMap(ctx, map));
    }
    return [...found.values()];
  },
});
