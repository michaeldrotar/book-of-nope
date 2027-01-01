'use node';
// Replays are checked in Node.js. A long one takes more than the second that Convex gives a mutation, and Convex's own runtime can't unzip.
import { v } from 'convex/values';
import { internal } from './_generated/api.js';
import { action } from './_generated/server.js';
import { fail, fingerprint } from './maps.js';
import { gameplayPrint } from './replays.js';
import { unpackLevel } from '../src/format.js';
import { MAX_ONLINE, confirmReplay, encodeReplay } from '../src/replay-format.js';
import { newPageId as newId } from '../src/sync.js';

async function confirm(data) {
  if (data.byteLength > MAX_ONLINE.bytes) fail('This replay is too large to keep online.');
  try { return await confirmReplay(data, MAX_ONLINE.work); }
  catch (error) { fail(error.message); }
}

// Reruns a replay's key presses and keeps it online if they really win. `page` is the map that the player says it was played on.
export const upload = action({
  args: { data: v.bytes(), page: v.optional(v.string()), forSharing: v.optional(v.boolean()) },
  handler: async (ctx, { data, page, forSharing }) => {
    const print = await fingerprint(data), known = await ctx.runMutation(internal.replays.begin, { print, size: data.byteLength, forSharing });
    if (known) return known;
    const { level, runs } = await confirm(data);
    const summary = forSharing ? { title: level.name, tries: runs.length } : undefined;
    return ctx.runMutation(internal.replays.store, { replay: newId(), print, data, gameplay: await gameplayPrint(level), page, summary });
  },
});

// Verifies a winning try and puts it on the level's leaderboard. It's `watchable` when it comes from a page that tells players that anyone can watch
// their wins. Older pages promised that their replay stays private, so only the time is kept.
export const postTime = action({
  args: { data: v.bytes(), page: v.string(), watchable: v.optional(v.boolean()) },
  handler: async (ctx, { data, page, watchable }) => {
    const published = await ctx.runMutation(internal.replays.beginTime, { size: data.byteLength, page });
    const { level, runs } = await confirm(data), win = runs.at(-1);
    return ctx.runMutation(internal.replays.recordTime, {
      page, gameplay: await gameplayPrint(level), hundredths: Math.round(win.duration * 100),
      // The published level goes with it, because the player could have put any words in theirs.
      ...(watchable && { data: (await encodeReplay(unpackLevel(new Uint8Array(published)), [win])).buffer }),
    });
  },
});
