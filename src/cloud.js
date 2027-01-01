import { ConvexHttpClient } from 'convex/browser';
import { api } from '../convex/_generated/api.js';
import { offline } from './connection.js';
import { make } from './elements.js';
import { unpackLevel } from './format.js';

// What to tell the player when a request fails. The database's own refusals say why.
export const errorText = ({ data }) => data?.later ?? (typeof data === 'string' ? data : offline() ? 'You’re offline, and this needs a connection.' : 'That didn’t work. Check your connection and try again.');

export const databaseUrl = import.meta.env.VITE_CONVEX_URL;
// Accounts, publishing and the gallery appear once there is a database. Without it the game works for guests alone.
export const cloudReady = !!databaseUrl;

export const ACCOUNT = 'margin-of-error:account';
// The player who was signed in here last, for what shows before Clerk has loaded.
export function lastPlayer() {
  try { return cloudReady ? localStorage.getItem(ACCOUNT) : null; }
  catch { return null; }
}

export const read = cloudReady ? new ConvexHttpClient(databaseUrl) : null;
export function openMap({ data, ...map }) {
  try { return { ...map, level: unpackLevel(new Uint8Array(data)) }; }
  catch { throw { data: 'This level is from a newer version of the game. Reload the page to open it.' }; }
}

// `address` is the last part of the map's address, and `player` below is the last part of a player's.
export async function loadMap(address) {
  const map = await read.query(api.maps.shared, { page: address });
  return map && openMap(map);
}

// Lists everyone's published maps, or only those of one player. Gives null when there is no such player.
export async function loadGallery(cursor = null, player) {
  const paginationOpts = { numItems: 12, cursor };
  const result = await (player ? read.query(api.maps.player, { name: player, paginationOpts }) : read.query(api.maps.gallery, { paginationOpts }));
  if (!result) return null;
  return { name: result.name, address: result.address, ...openPage(result) };
}

// The levels in order of how much they get played, in one go. `by` is `players`, `tries`, `wins` or `hardest`, and `period` is `week` or `all`.
export const loadSorted = async (by, period) => openPage({ page: await read.query(api.tallies.sorted, { by, period }), isDone: true });

export const searchMaps = async text => openPage({ page: await read.query(api.maps.search, { text }), isDone: true }).items;

// One screenful of a listing, and the cursor of the next one.
export function openPage({ page, isDone, continueCursor }, open = openMap) {
  const items = page.flatMap(item => {
    try { return [open(item)]; }
    catch { return []; /* A map from a newer version of the game doesn't hide the others. */ }
  });
  return { items, next: isDone ? null : continueCursor };
}

// `list` is the address of the list that the map is played in, if any.
export const mapLink = (address, list) => new URL(`/levels/${address}${list ? `?list=${list}` : ''}`, location.href).href;
export const listLink = address => new URL(`/lists/${address}`, location.href).href;
export const viewLink = address => new URL(`/editor/${address}`, location.href).href;
export const playerLink = address => new URL(`/players/${address}`, location.href).href;
// Puts the current link in the address bar when the page was opened by an older one.
export const showLink = link => history.replaceState(null, '', link + location.search + location.hash);

// Ownership and explicit credits are separate, even when the same person appears in both.
export function showMapPeople(place, { owners, maker, makerAddress, credits }) {
  function show(label, people) {
    if (!people?.length) return;
    if (place.childElementCount) place.append(' · ');
    place.append(label);
    people.forEach(({ name, address }, index) => {
      if (index) place.append(', ');
      place.append(make('a', address ? { href: playerLink(address) } : {}, name));
    });
  }
  show('by ', owners ?? (maker && [{ name: maker, address: makerAddress }]));
  show('credits ', credits);
}

export async function loadAppearances(name, kind, cursor = null) {
  const result = await read.query(api.maps.appearances, { name, kind, paginationOpts: { numItems: 12, cursor } });
  return result && openPage(result);
}
