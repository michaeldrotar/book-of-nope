// The main game's maps. The database has them once the site's owner has brought them into their account. Until then, or when it can't
// be reached, the ones that come with the site are there instead.
import { api } from '../convex/_generated/api.js';
import { read } from './cloud.js';
import { unpackLevel } from './format.js';
import { ZONES } from './routes.js';
import { isBuiltIn, starterLevel } from './starters.js';

const PATIENCE = 4000;
const ask = (query, details) => !read ? null : Promise.race([
  read.query(query, details), new Promise((_, reject) => setTimeout(reject, PATIENCE, new Error('Too slow'))),
]).catch(() => null);

const builtIn = () => ZONES.flatMap(zone => zone.levels).map(({ id }) => {
  const { name, note = '' } = starterLevel(id);
  return { id, title: name, note };
});

// Every map in order, each with its `id`, `title` and `note`.
export async function loadMainGame() {
  const levels = await ask(api.game.levels, {});
  return levels?.length ? levels : builtIn();
}

// One map's level, or null when the game doesn't have it.
export async function loadMainLevel(id) {
  const found = await ask(api.game.level, { level: id });
  if (found?.data) return unpackLevel(new Uint8Array(found.data));
  return isBuiltIn(id) && !found?.setUp ? starterLevel(id) : null;
}
