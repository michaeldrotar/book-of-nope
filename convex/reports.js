// Levels that players say shouldn't be there. Only the site's owner sees them, at `/admin`.
import { v } from 'convex/values';
import { mutation, query } from './_generated/server.js';
import { forOwner } from './admin.js';
import { clearReports, fail, findMap, mapAddress, playerAddress, requireWriter } from './maps.js';

const MAX_REASON = 300;
const SHOWN = 200;

// A second report from the same player replaces their first.
export const send = mutation({
  args: { page: v.string(), reason: v.string() },
  handler: async (ctx, { page, reason: text }) => {
    const reason = text.trim(), player = await requireWriter(ctx), map = await findMap(ctx, page);
    if (!reason || reason.length > MAX_REASON) fail(`Say what’s wrong in up to ${MAX_REASON} characters.`);
    if (!map?.live) fail('This level isn’t published.');
    if (map.owner === player._id) fail('This is your own level. You can unpublish it from the editor.');
    const before = await ctx.db.query('reports').withIndex('by_map_player', q => q.eq('map', map._id).eq('player', player._id)).unique();
    if (before) await ctx.db.delete('reports', before._id);
    await ctx.db.insert('reports', { map: map._id, player: player._id, reason });
  },
});

// Every reported level that is published, with the latest reports first. One that its maker unpublished comes back if they publish it again.
export const open = query({
  args: {},
  handler: forOwner(async ctx => {
    const levels = new Map(), person = async id => {
      const player = id && await ctx.db.get('players', id);
      return player ? { name: player.name ?? null, address: player.name ? playerAddress(player) : player.addressKey } : null;
    };
    for (const { _creationTime: at, map: id, player, reason } of await ctx.db.query('reports').order('desc').take(SHOWN)) {
      if (!levels.has(id)) {
        const map = await ctx.db.get('maps', id);
        levels.set(id, map?.live ? { page: map.page, address: mapAddress(map), title: map.live.title, inGame: !!map.level, maker: await person(map.owner), reports: [] } : null);
      }
      levels.get(id)?.reports.push({ at, reason, by: await person(player) });
    }
    return [...levels.values()].filter(Boolean);
  }),
});

// For a level that is fine. Anyone can report it again.
export const dismiss = mutation({
  args: { page: v.string() },
  handler: forOwner(async (ctx, { page }) => {
    const map = await findMap(ctx, page);
    if (map) await clearReports(ctx, map._id);
  }),
});
