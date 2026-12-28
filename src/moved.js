// The game used to be at playmarginoferror.com. Browsers keep what a player makes per address, so the old address packs everything up,
// and the new one unpacks it. moved-page.js carries it across. Nothing is deleted at the old address.
import { PHYSICS } from './engine.js';
import { parseLevel, stringifyLevel } from './format.js';
import { decodeCode, encodeCode, gunzipFile, gzipFile } from './portable.js';
import { rerunAttempt } from './replay.js';

export const OLD = 'https://www.playmarginoferror.com', NEW = 'https://marginoferror.stayputgames.com';
const SAVES = 'margin-of-error:', NOTEBOOK = `${SAVES}notebook:v1`, PROGRESS = `${SAVES}progress:v1`;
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

// Rerunning many tries takes seconds, so the page gets a moment between replays to show what it's doing.
async function eachInTurn(replays, change) {
  const done = [];
  for (const { entry, recording } of replays) {
    await new Promise(resolve => setTimeout(resolve));
    done.push({ entry, recording: change(recording) });
  }
  return done;
}

// Gives null when there is nothing to take along.
export async function pack(storage, replays) {
  const saved = Object.fromEntries(Object.entries(storage).filter(([key]) => key.startsWith(SAVES)));
  if (!replays.length && !Object.keys(saved).length) return null;
  const packed = await eachInTurn(replays, packRecording);
  return encodeCode(PREFIX, await gzipFile(MAGIC, new TextEncoder().encode(JSON.stringify({ saved, replays: packed })), LIMIT, TOO_LARGE));
}
export async function unpack(code) {
  const bytes = await gunzipFile(decodeCode(PREFIX, code, LIMIT, 'Copy'), MAGIC.length, LIMIT, TOO_LARGE);
  const { saved, replays } = JSON.parse(new TextDecoder().decode(bytes));
  return {
    saved: Object.fromEntries(Object.entries(saved).filter(([key, value]) => key.startsWith(SAVES) && typeof value === 'string')),
    replays: await eachInTurn(replays, unpackRecording),
  };
}

// Someone may have played at the new address already. What they have there stays, and finished levels and pages from the old one join it.
export function mergeSaved(saved, storage) {
  const extra = [];
  function join(key, value, here) {
    if (key === PROGRESS || key.startsWith(`${PROGRESS}:`)) {
      const then = JSON.parse(value), now = JSON.parse(here);
      storage.setItem(key, JSON.stringify({ ...then, ...now, done: [...new Set([...then.done, ...now.done])] }));
    } else if (key === NOTEBOOK || key.startsWith(`${NOTEBOOK}:`)) {
      const { pages, beaten, cloud } = JSON.parse(value);
      // An account already holds its pages, except for changes it was never sent.
      pages.forEach((page, index) => { if (!cloud || cloud[index].text !== undefined && !cloud[index].placeholder) extra.push([page, !!beaten?.[index]]); });
    }
  }
  for (const [key, value] of Object.entries(saved)) {
    const here = storage.getItem(key);
    if (here === null) storage.setItem(key, value);
    else try { join(key, value, here); } catch { /* One that can't be read doesn't hold up the others. */ }
  }
  if (!extra.length) return;
  const notebook = JSON.parse(storage.getItem(NOTEBOOK)) ?? { pages: [], active: 0 }, known = new Set(notebook.pages.map(page => JSON.stringify(page)));
  notebook.beaten = notebook.pages.map((_, index) => !!notebook.beaten?.[index]);
  for (const [page, beaten] of extra) if (!known.has(JSON.stringify(page))) { notebook.pages.push(page); notebook.beaten.push(beaten); }
  storage.setItem(NOTEBOOK, JSON.stringify(notebook));
}
