// Browsers keep what a player makes per address, so an old address packs everything up, and the next one unpacks it. moved-page.js carries it
// across. Nothing is deleted at the old address.
import { PHYSICS } from './engine.js';
import { TAKEN } from './first-visit.js';
import { fromWire, parseLevel, stringifyLevel, toWire } from './format.js';
import { blankLevel } from './notebook.js';
import { decodeCode, encodeCode, gunzipFile, gzipFile } from './portable.js';
import { rerunAttempt } from './replay.js';
import { sampleLevel } from './starters.js';
import { newPageId } from './sync.js';

const SAVES = 'margin-of-error:', NOTEBOOK = `${SAVES}notebook:v1`, PROGRESS = `${SAVES}progress:v1`, DRAFT = `${SAVES}page:v1`;
const goes = key => key.startsWith(SAVES) && !key.startsWith(TAKEN);
const MAGIC = 'MOM1', PREFIX = `${MAGIC}.`, LIMIT = 64 * 1024 * 1024, TOO_LARGE = 'There is too much here to copy.';

const plain = run => ({ ...run, frames: Array.from(run.frames), tracks: run.tracks.map(({ id, frames }) => ({ id, frames: Array.from(frames) })) });
const rebuild = run => ({ ...run, frames: Float32Array.from(run.frames), tracks: run.tracks.map(({ id, frames }) => ({ id, frames: Float32Array.from(frames) })) });
const same = (a, b) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

// A run is sent as the keys pressed, which is far smaller than its poses, whenever the engine gets exactly the same run from them.
function packRecording({ level, runs, physics }) {
  const text = stringifyLevel(level), map = parseLevel(text);
  return { level: text, physics, runs: runs.map((run, index) => {
    const keys = physics === PHYSICS && run.inputs && [run.inputs, run.stain?.seed ?? 0];
    return keys && same(rerunAttempt(map, keys[0], index, keys[1]), run) ? keys : plain(run);
  }) };
}
function unpackRecording({ level: text, runs, physics }) {
  const level = parseLevel(text);
  return { level, physics, runs: runs.map((run, index) => Array.isArray(run) ? rerunAttempt(level, run[0], index, run[1]) : rebuild(run)) };
}

// Rerunning many tries takes seconds, so the page gets a moment between replays to show what it's doing. A damaged one doesn't hold up the rest.
async function eachInTurn(replays, change) {
  const done = [];
  for (const { entry, recording } of replays) {
    await new Promise(resolve => setTimeout(resolve));
    try { done.push({ entry, recording: change(recording) }); } catch { /* It stays at the old address. */ }
  }
  return done;
}

// Gives null when there is nothing to take along.
export async function pack(storage, replays) {
  const saved = Object.fromEntries(Object.entries(storage).filter(([key]) => goes(key)));
  if (!replays.length && !Object.keys(saved).length) return null;
  const packed = await eachInTurn(replays, packRecording);
  return encodeCode(PREFIX, await gzipFile(MAGIC, new TextEncoder().encode(JSON.stringify({ saved, replays: packed })), LIMIT, TOO_LARGE));
}
export async function unpack(code) {
  const bytes = await gunzipFile(decodeCode(PREFIX, code, LIMIT, 'Copy'), MAGIC.length, LIMIT, TOO_LARGE);
  const { saved, replays } = JSON.parse(new TextDecoder().decode(bytes));
  return {
    saved: Object.fromEntries(Object.entries(saved).filter(([key, value]) => goes(key) && typeof value === 'string')),
    replays: await eachInTurn(replays, unpackRecording),
  };
}

const isProgress = key => key === PROGRESS || key.startsWith(`${PROGRESS}:`), isNotebook = key => key === NOTEBOOK || key.startsWith(`${NOTEBOOK}:`);
// The levels in a notebook that are nowhere else. An account already holds its levels, except for changes it was never sent.
function ownLevels(notebook) {
  const { pages, beaten, cloud, ids } = JSON.parse(notebook);
  return pages.map((page, index) => ({ page, beaten: !!beaten?.[index], id: cloud ? undefined : ids?.[index], sent: cloud && (cloud[index].text === undefined || cloud[index].placeholder) })).filter(({ sent }) => !sent);
}
// The levels that every new notebook starts with don't count as made here.
function isUntouched({ page, beaten }) {
  if (beaten) return false;
  try { return [sampleLevel(), blankLevel(), blankLevel('Untitled page')].map(stringifyLevel).includes(stringifyLevel(fromWire(page))); }
  catch { return false; }
}

// Everything the player has done, as texts to compare.
function deeds(saved, replays) {
  const found = new Set(replays.map(({ entry }) => `replay ${entry.date}`));
  for (const [key, value] of Object.entries(saved)) try {
    if (isProgress(key)) for (const id of JSON.parse(value).done) found.add(`${key} ${id}`);
    else if (isNotebook(key)) for (const level of ownLevels(value)) if (!isUntouched(level)) found.add(`level ${JSON.stringify(level.page)}`);
    if (key === DRAFT && !saved[NOTEBOOK]) found.add(`level ${stringifyLevel(parseLevel(value))}`);
  } catch { /* What can't be read can't be compared. */ }
  return found;
}
// Whether each side has something that the other doesn't.
export function areDifferent(one, other) {
  const [a, b] = [one, other].map(({ saved, replays }) => deeds(saved, replays));
  return [...a].some(deed => !b.has(deed)) && [...b].some(deed => !a.has(deed));
}

// Puts what arrived in with what is here. What is here stays, and finished levels and drawn ones from the old address join it.
export function mergeSaved(saved, storage) {
  const extra = [];
  function join(key, value, here) {
    if (isProgress(key)) {
      const then = JSON.parse(value), now = JSON.parse(here);
      storage.setItem(key, JSON.stringify({ ...then, ...now, done: [...new Set([...then.done, ...now.done])] }));
    } else if (key === NOTEBOOK && ownLevels(here).every(isUntouched)) storage.setItem(key, value);
    else if (isNotebook(key)) extra.push(...ownLevels(value));
  }
  // The editor only opens the oldest kind of draft while there is no notebook.
  if (saved[DRAFT] && !saved[NOTEBOOK] && storage.getItem(NOTEBOOK) !== null) try { extra.push({ page: toWire(parseLevel(saved[DRAFT])), beaten: false }); } catch { /* The editor couldn't open it either. */ }
  for (const [key, value] of Object.entries(saved)) {
    const here = storage.getItem(key);
    if (here === null) storage.setItem(key, value);
    else try { join(key, value, here); } catch { /* One that can't be read doesn't hold up the others. */ }
  }
  if (!extra.length) return;
  const notebook = JSON.parse(storage.getItem(NOTEBOOK)) ?? { pages: [], active: 0 }, known = new Set(notebook.pages.map(page => JSON.stringify(page)));
  notebook.beaten = notebook.pages.map((_, index) => !!notebook.beaten?.[index]);
  notebook.ids = notebook.pages.map((_, index) => notebook.ids?.[index] ?? newPageId());
  for (const { page, beaten, id } of extra) if (!known.has(JSON.stringify(page))) {
    notebook.pages.push(page); notebook.beaten.push(beaten);
    // A level keeps its ID, which is in its address.
    notebook.ids.push(id && !notebook.ids.includes(id) ? id : newPageId());
  }
  storage.setItem(NOTEBOOK, JSON.stringify(notebook));
}

// A player who turned counting off stays uncounted, even if they leave everything else behind.
export function keepUncounted(saved, storage) {
  const key = `${SAVES}uncounted`;
  if (saved[key] !== undefined) storage.setItem(key, saved[key]);
}
