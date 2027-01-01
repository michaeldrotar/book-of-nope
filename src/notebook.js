// The maps that a player is making, as this browser keeps them. Guests have one notebook, and so does each account that has signed in here.
// The editor changes one map at a time and `sync.js` keeps an account's notebook the same as the account.
import { copyLevel } from './copy.js';
import { emptyLevel } from './level.js';
import { fromWire, gameplayText, parseLevel, stringifyLevel, toWire } from './format.js';
import { NOTEBOOK, noteJoined, readJoined } from './joining.js';
import { sampleLevel } from './starters.js';
import { newPageId, unsaved } from './sync.js';

const DRAFT = 'margin-of-error:page:v1';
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

// Short, and the same for the same text.
function markOf(text) {
  let one = 0x811c9dc5, two = 5381;
  for (let i = 0; i < text.length; i++) { one = Math.imul(one ^ text.charCodeAt(i), 0x01000193); two = Math.imul(two, 33) ^ text.charCodeAt(i); }
  return `${text.length}-${(one >>> 0).toString(36)}-${(two >>> 0).toString(36)}`;
}

// Makes what was drawn here before signing in `account`'s. A map keeps its ID on the way, so it arrives once however often this is interrupted, and
// with several tabs open. Levels that nobody touched stay behind, except the one whose text is `wanted`.
export function joinAccount(account, wanted) {
  const { made, pages: here, active } = deviceNotebook();
  if (!account || !here.length) return;
  const notebook = readNotebook(account), { pages } = notebook, joined = readJoined(), marks = [];
  for (const page of here.filter(page => made.includes(page) || textOf(page) === wanted)) {
    const text = textOf(page), before = joined[page.id]?.mark, held = pages[findPage(pages, page.id)];
    let { level } = page, id = page.id;
    // It had joined already, and only leaving this notebook was interrupted.
    if (held && (textOf(held) === text || markOf(text) === before)) continue;
    // A tab from before signing in went on with a map that has been left alone since.
    if (held && markOf(textOf(held)) === before) { Object.assign(held, { level, beaten: page.beaten }); marks.push([id, text]); continue; }
    if (held) level = copyLevel(level, pages.map(({ level }) => level.name));
    if (held || before) id = newPageId();
    const arrived = { ...pageDraft(level, { ...unsaved(), id }), beaten: page.beaten };
    if (page === here[active]) notebook.active = pages.length;
    pages.push(arrived); marks.push([id, textOf(arrived)]);
  }
  // The device keeps its copy unless the account's notebook has it.
  if (marks.length && !writeNotebook(account, notebook)) return;
  for (const [id, text] of marks) noteJoined(id, { account, mark: markOf(text), told: undefined });
  writeNotebook(null, { pages: [] });
  // A new guest would otherwise find it again.
  localStorage.removeItem(DRAFT);
}
// The maps that joined `account` here and that it doesn't have yet.
export const joinedUnsent = (account, pages) => pages.filter(page => readJoined()[idOf(page)]?.account === account && page.cloud.text !== textOf(page));
// Which of two versions of a map goes on, when another tab sent it right after it joined. Gives nothing when both were changed since.
export function sinceJoining({ cloud }, ours, theirs) {
  const mark = readJoined()[cloud.id]?.mark;
  return !mark || cloud.revision ? undefined : markOf(theirs) === mark ? ours : markOf(ours) === mark ? theirs : undefined;
}

// What to tell the player about the maps that joined, once each. `refusals` has the account's reasons by ID.
export function joiningNews(account, pages, refusals = new Map()) {
  const joined = readJoined(), added = [], refused = [];
  for (const page of pages) {
    const id = idOf(page), { told } = joined[id]?.account === account ? joined[id] : { told: true }, refusal = refusals.get(id);
    if (told === true) continue;
    if (refusal) { if (told !== refusal) { refused.push([page, refusal]); noteJoined(id, { told: refusal }); } }
    else if (page.cloud.revision && page.cloud.text === textOf(page)) { added.push(page); noteJoined(id, { told: true }); }
  }
  const names = maps => maps.length > 3 ? `${maps.length} levels` : new Intl.ListFormat('en').format(maps.map(({ level }) => `“${level.name}”`));
  return [
    added.length && `${names(added)} ${added.length > 1 ? 'are' : 'is'} in your account now.`,
    refused.length && `${names(refused.map(([page]) => page))} couldn’t go to your account, and ${refused.length > 1 ? 'stay' : 'stays'} on this device. ${refused[0][1]}`,
  ].filter(Boolean).join(' ');
}
