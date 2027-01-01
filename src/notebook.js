// The maps that a player is making, as this browser keeps them. Guests have one notebook, and so does each account that has signed in here.
// The editor changes one map at a time and `sync.js` keeps an account's notebook the same as the account.
import { emptyLevel } from './level.js';
import { fromWire, gameplayText, parseLevel, stringifyLevel, toWire } from './format.js';
import { sampleLevel } from './starters.js';
import { newPageId } from './sync.js';

const NOTEBOOK = 'margin-of-error:notebook:v1', DRAFT = 'margin-of-error:page:v1';
export const notebookKey = account => account ? `${NOTEBOOK}:${account}` : NOTEBOOK;

export const blankLevel = (name = 'Untitled level') => emptyLevel(32, 18, name, ['Layer 1']);

// `beaten` holds the gameplay of each version that the player has beaten, so that undoing back to one counts. `cloud` is what the account knows
// about the map, and a guest's map has only an `id` of its own.
export function pageDraft(level, cloud, beaten, id) {
  const activeLayer = level.layers.find(layer => layer.name === 'Graphite')?.id ?? level.layers[0].id;
  return { level, activeLayer, undo: [], redo: [], beaten: new Set(beaten ? [gameplayText(level)] : []), ...(cloud ? { cloud } : { id: id ?? newPageId() }) };
}
// What names a map in the editor's address.
export const idOf = page => page.cloud?.id ?? page.id;
export const findPage = (pages, id) => pages.findIndex(page => idOf(page) === id);

export const textOf = (page, level = page.level) => stringifyLevel(level);
export function isBeaten(page, level = page.level) {
  const gameplay = gameplayText(level);
  if (page.cloud?.beaten && page.cloud.text === stringifyLevel(level)) page.beaten.add(gameplay);
  return page.beaten.has(gameplay);
}

// What this tab last read or wrote of each notebook: the text of each map by its ID, and what was removed.
const seen = new Map();

function savedNotebook(account) {
  try { return JSON.parse(localStorage.getItem(notebookKey(account))); }
  catch { return null; /* A notebook that cannot be read counts as empty. */ }
}

export function readNotebook(account) {
  const pages = [], saved = savedNotebook(account);
  let active = 0, removed = [];
  try {
    removed = saved?.removed ?? [];
    for (const [index, wire] of saved?.pages?.entries() ?? []) {
      try {
        const level = fromWire(wire), known = saved.cloud?.[index];
        const page = pageDraft(level, known && { ...known, text: known.text === undefined ? stringifyLevel(level) : known.text, known: known.revision > 0 }, saved.beaten?.[index], saved.ids?.[index]);
        if (index === saved.active) active = pages.length;
        pages.push(page);
      } catch { /* Keep the other valid maps available. */ }
    }
  } catch { /* The same goes for a damaged one. */ }
  seen.set(notebookKey(account), { texts: new Map(pages.map(page => [idOf(page), textOf(page)])), removed: [...removed] });
  return { pages, active, removed };
}

// What to store when another tab may have changed the notebook since this one read it. This tab only has a say in the maps that it added, changed
// or took out. `entries` are its own maps as they would be stored.
function mergeTabs(entries, removed, saved, { texts, removed: removedBefore }) {
  const theirs = new Map(saved.pages.map((wire, index) => {
    const entry = { wire, id: saved.ids[index], beaten: saved.beaten?.[index], cloud: saved.cloud?.[index] };
    try { entry.text = stringifyLevel(fromWire(wire)); } catch { /* Another version of the game may read it. */ }
    return [entry.id, entry];
  }));
  const kept = entries.flatMap(entry => {
    const before = texts.get(entry.id), stored = theirs.get(entry.id);
    if (before === undefined || before !== entry.text) return [entry];
    return !stored ? [] : [stored.text === before ? entry : stored];
  });
  const own = new Set(entries.map(({ id }) => id)), added = [...theirs.values()].filter(({ id }) => !own.has(id) && !texts.has(id));
  return {
    entries: [...kept, ...added],
    removed: [...new Set([...removed, ...(saved.removed ?? []).filter(id => !removedBefore.includes(id))])],
  };
}

// A map with changes that the account doesn't have yet keeps the `text` that the account had, or null, to tell them apart from what other devices
// changed. Gives whether the browser could save it.
export function writeNotebook(account, { pages, active = 0, removed = [] }) {
  const key = notebookKey(account), saved = savedNotebook(account), before = seen.get(key);
  const own = pages.map(page => {
    const { level, cloud } = page, text = textOf(page), entry = { id: idOf(page), wire: toWire(level), text, beaten: isBeaten(page) };
    if (account) entry.cloud = { id: cloud.id, revision: cloud.revision, beaten: cloud.beaten, placeholder: cloud.placeholder, sending: cloud.sending, ...(cloud.text !== text && { text: cloud.text }) };
    return entry;
  });
  const { entries, removed: gone } = before && Array.isArray(saved?.pages) && saved.ids ? mergeTabs(own, [...removed], saved, before) : { entries: own, removed: [...removed] };
  const open = pages[active] && idOf(pages[active]);
  const save = cloudOf => localStorage.setItem(key, JSON.stringify({
    pages: entries.map(({ wire }) => wire), ids: entries.map(({ id }) => id), beaten: entries.map(({ beaten }) => beaten), active: Math.max(0, entries.findIndex(({ id }) => id === open)),
    ...(account && { cloud: entries.map(({ cloud }) => cloudOf(cloud)), removed: gone }),
  }));
  try { save(cloud => cloud); }
  catch {
    // The levels themselves matter most when there is little room left.
    try { save(({ sending, text, ...cloud }) => ({ ...cloud, ...(text !== undefined && { text: null }) })); } catch { return false; }
  }
  // A map that another tab changed keeps its old text here, so that this tab goes on leaving it alone.
  const stored = new Map(entries.map(entry => [entry.id, entry]));
  seen.set(key, { texts: new Map(own.map(entry => [entry.id, stored.get(entry.id) === entry ? entry.text : before.texts.get(entry.id)])), removed: [...removed] });
  return true;
}

// The map that a new guest finds in the editor.
export function firstLevel() {
  try { const saved = localStorage.getItem(DRAFT); if (saved) return parseLevel(saved); }
  catch { /* An unsupported or damaged local draft leaves the example available. */ }
  return sampleLevel();
}

// The maps that were made in this browser before signing in, without the example and blank ones that nobody touched.
export function deviceNotebook() {
  const notebook = readNotebook(null), untouched = [sampleLevel(), blankLevel(), blankLevel('Untitled page')].map(stringifyLevel);
  return { ...notebook, made: notebook.pages.filter(page => isBeaten(page) || !untouched.includes(textOf(page))) };
}
// Takes maps out of the guest's notebook, once an account has them.
export function removeFromDevice(moved) {
  const texts = new Set(moved.map(page => textOf(page))), pages = readNotebook(null).pages.filter(page => !texts.has(textOf(page)));
  return writeNotebook(null, { pages });
}
