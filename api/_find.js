// Finds what a link to a level or a replay leads to, as someone who isn't signed in would see it.
import { createHash } from 'node:crypto';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { unpackLevel } from '../src/format.js';
import { openReplayLevel } from '../src/replay-format.js';

// A chat app gives up on a link after a few seconds, so a slow database counts as no answer.
const PATIENCE = 3000;
const ask = (query, args) => new ConvexHttpClient(process.env.VITE_CONVEX_URL, { fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(PATIENCE) }) }).query(query, args);

// Gives null when there is nothing that everyone may see. `version` changes with every change to the level.
const finders = {
  async levels(id) {
    const map = await ask(api.maps.shared, { page: id });
    return map && { id: map.address, data: map.data, level: unpackLevel(new Uint8Array(map.data)), makers: map.owners?.map(({ name }) => name) ?? [map.maker].filter(Boolean) };
  },
  async replays(id) {
    const replay = await ask(api.replays.shared, { replay: id });
    return replay && { id, data: replay.data, level: await openReplayLevel(replay.data) };
  },
};
export async function find(kind, id) {
  const found = await finders[kind](id);
  return found && { ...found, version: createHash('sha256').update(new Uint8Array(found.data)).digest('hex').slice(0, 12) };
}

export const pictureAddress = (kind, { id, version }) => `/api/picture?${new URLSearchParams({ kind, id, version })}`;
