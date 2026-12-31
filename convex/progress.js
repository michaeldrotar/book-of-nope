// How far each player has got: which levels they finished and where they are. The browser keeps the same records, in src/progress.js.
// It isn't part of what fills up an account, so a full one still remembers wins. The limits here are far above what anyone reaches by playing.
import { v } from 'convex/values';
import { mutation, query } from './_generated/server.js';
import { currentPlayer, fail, requireWriter } from './maps.js';
import { keyIn } from '../src/addresses.js';
import { joinProgress } from '../src/join-progress.js';

const MAX_DONE = 5000;
const MAX_RECORDS = 500;
const ID = /^[\w-]{1,64}$/;

// `list` says what the progress is through: `game` for the main game, `maps` for every published level, or the key of a list.
const isList = list => ['game', 'maps'].includes(list) || keyIn(list) === list;
export const recordsOf = (ctx, player) => ctx.db.query('progress').withIndex('by_player_list', q => q.eq('player', player));

export const mine = query({
  args: {},
  handler: async ctx => {
    const player = await currentPlayer(ctx);
    if (!player?._id) return [];
    return (await recordsOf(ctx, player._id).collect()).map(({ list, done, at, movedAt }) => ({ list, done, at, movedAt }));
  },
});

// Adds to what is there. Nothing a browser sends can take a finished level away, however old or empty it is.
export const add = mutation({
  args: { records: v.array(v.object({ list: v.string(), done: v.array(v.string()), at: v.optional(v.string()), movedAt: v.optional(v.number()) })) },
  handler: async (ctx, { records }) => {
    const player = await requireWriter(ctx), now = Date.now();
    for (const { list, done, at, movedAt } of records) {
      if (!isList(list) || ![...done, ...at === undefined ? [] : [at]].every(id => ID.test(id))) fail('This progress can’t be read.');
      const saved = await ctx.db.query('progress').withIndex('by_player_list', q => q.eq('player', player._id).eq('list', list)).unique();
      if (!saved && (await recordsOf(ctx, player._id).take(MAX_RECORDS)).length === MAX_RECORDS) continue;
      // A device whose clock is ahead doesn't keep its place over the others.
      const sent = { done, at, movedAt: movedAt && Math.min(movedAt, now) }, joined = joinProgress(saved ?? { done: [] }, sent);
      joined.done = joined.done.slice(0, MAX_DONE);
      if (saved) await ctx.db.patch('progress', saved._id, joined); else await ctx.db.insert('progress', { player: player._id, list, ...joined });
    }
  },
});
