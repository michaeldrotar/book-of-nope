// Earlier versions of each level, so that a bad edit can be undone. They fill only the room that everything else leaves, and the oldest go first.
import { v } from 'convex/values';
import { unpackLevel } from '../src/format.js';
import { canShare } from '../src/roles.js';
import { mutation, query } from './_generated/server.js';
import { access, bodyOf, fail, writableOwner } from './maps.js';
import { admit, track } from './usage.js';

const DAY = 86_400_000;
// The newest `RECENT` stay, then the last one from each of `DAYS` days before them.
const RECENT = 10, DAYS = 3;
// Saves come every few seconds while someone draws, so a version is only kept this long after the last one, or when much of the level goes.
const APART = 10 * 60_000, SHRUNK = .75;

// How many one step of deleting an account removes, so that the largest ones stay within what a mutation may touch.
const CLEARED = 10;

const versionsOf = (ctx, map) => ctx.db.query('versions').withIndex('by_map', q => q.eq('map', map._id)).order('desc').collect();

async function dropVersion(ctx, { _id, body, size }) {
  await ctx.db.delete('bodies', body);
  await ctx.db.delete('versions', _id);
  return size;
}

// Removes every earlier version of a map. Gives the bytes that frees.
export async function dropVersions(ctx, map) {
  let freed = 0;
  for (const version of await versionsOf(ctx, map)) freed += await dropVersion(ctx, version);
  return freed;
}

// Removes some of a player's earlier versions, and says whether there may be more.
export async function clearVersions(ctx, owner) {
  const versions = await ctx.db.query('versions').withIndex('by_owner', q => q.eq('owner', owner)).take(CLEARED);
  let freed = 0;
  for (const version of versions) freed += await dropVersion(ctx, version);
  if (freed) await track(ctx, owner, { earlier: -freed });
  return versions.length === CLEARED;
}

// Moves a map's earlier versions to its next owner. Gives their bytes.
export async function moveVersions(ctx, map, owner) {
  let moved = 0;
  for (const { _id, size } of await versionsOf(ctx, map)) { await ctx.db.patch('versions', _id, { owner }); moved += size; }
  return moved;
}

// Keeps a draft that is being replaced by `next`, if it's time to. Gives the bytes that adds.
async function keepDraft(ctx, map, next, always) {
  const kept = await versionsOf(ctx, map), same = kept.find(({ print }) => print === map.print);
  const due = always || same || !kept.length || Date.now() - kept[0]._creationTime >= APART || next.size < map.size * SHRUNK;
  if (!due) { await ctx.db.delete('bodies', map.draft); return 0; }
  let added = map.size;
  if (same) added -= await dropVersion(ctx, same);
  await ctx.db.insert('versions', { map: map._id, owner: map.owner, body: map.draft, print: map.print, size: map.size, beaten: map.beaten || !!same?.beaten });
  const days = new Set();
  for (const version of (await versionsOf(ctx, map)).slice(RECENT)) {
    const day = Math.floor(version._creationTime / DAY);
    // The draft may be about to become one of these, and it should still be here when that is edited.
    if (version.print === next.print) continue;
    if (days.size < DAYS && !days.has(day)) days.add(day);
    else added -= await dropVersion(ctx, version);
  }
  return added;
}

// Puts another level in a map's draft. `always` keeps the one it replaces however new that is. Gives the new revision.
export async function replaceDraft(ctx, map, { data, title, print, beaten }, always = false) {
  const size = data.byteLength, revision = map.revision + 1;
  const earlier = await keepDraft(ctx, map, { print, size }, always);
  const draft = await ctx.db.insert('bodies', { data });
  await ctx.db.patch('maps', map._id, { draft, title, print, size, beaten, revision });
  await track(ctx, map.owner, { bytes: size - map.size, earlier });
  return revision;
}

// The earlier versions of a map, newest first. They can hold what an owner took out before sharing it, so only owners see them.
export const list = query({
  args: { page: v.string() },
  handler: async (ctx, { page }) => {
    const { map } = await access(ctx, page, canShare);
    const earlier = (await versionsOf(ctx, map)).filter(({ print }) => print !== map.print);
    return Promise.all(earlier.map(async ({ _id, _creationTime, beaten, body }) => ({ id: _id, replacedAt: _creationTime, beaten, data: await bodyOf(ctx, body) })));
  },
});

// Brings back an earlier version. `revision` is the draft that it was chosen over.
export const restore = mutation({
  args: { page: v.string(), id: v.id('versions'), revision: v.number() },
  handler: async (ctx, { page, id, revision }) => {
    const { map, player } = await access(ctx, page, canShare), version = await ctx.db.get('versions', id);
    if (version?.map !== map._id) fail('That version is gone. Open the list again.');
    if (revision !== map.revision) fail('The draft changed. Review it before restoring.');
    if (map.print === version.print) return;
    await admit(ctx, player, 'changes');
    await writableOwner(ctx, map);
    const data = await bodyOf(ctx, version.body);
    await replaceDraft(ctx, map, { data, title: unpackLevel(new Uint8Array(data)).name, print: version.print, beaten: version.beaten }, true);
  },
});
