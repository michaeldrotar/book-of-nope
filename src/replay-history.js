// Keep the recorded poses as well as the inputs. Watching a local replay doesn't
// need to rerun the physics, and a long game needn't fit in a share link.
import { openDB } from 'idb';
import { PHYSICS } from './engine.js';

const RECENT = 50;

let database;
function openHistory() {
  return database ??= openDB('margin-of-error:replays', 1, {
    upgrade(db) {
      db.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('recordings');
    },
    terminated() { database = null; },
  }).catch(error => { database = null; throw error; });
}

export async function listReplays(owner) {
  const db = await openHistory();
  return (await db.getAll('entries')).reverse().filter(entry => !entry.owner || entry.owner === owner);
}

export async function readReplay(id) {
  const recording = await (await openHistory()).get('recordings', id);
  if (!recording) throw new Error('This replay is no longer on this device.');
  // Only send inputs to the server when they still mean the same thing.
  if (recording.physics !== PHYSICS) for (const run of recording.runs) delete run.inputs;
  return recording;
}

async function write(change) {
  const db = await openHistory();
  const tx = db.transaction(['entries', 'recordings'], 'readwrite');
  const [result] = await Promise.all([change(tx.objectStore('entries'), tx.objectStore('recordings')), tx.done]);
  return result;
}

export function saveReplay(level, runs, page, owner) {
  const entry = { name: level.name, tries: runs.length, date: Date.now(), page, owner, starred: false, recent: true };
  return write(async (entries, recordings) => {
    const id = await entries.add(entry);
    await recordings.add({ level, runs, physics: PHYSICS }, id);
    // IDs count completions, including stars. Only one replay ages out per win.
    if (id > RECENT) {
      const old = await entries.get(id - RECENT);
      if (old?.starred) await entries.put({ ...old, recent: false });
      else {
        await entries.delete(id - RECENT);
        await recordings.delete(id - RECENT);
      }
    }
    return { ...entry, id };
  });
}

// Everything kept here, for moving to another address.
export async function allReplays() {
  const db = await openHistory();
  const [ids, entries] = await Promise.all([db.getAllKeys('entries'), db.getAll('entries')]);
  const all = await Promise.all(ids.map(async (id, index) => ({ entry: entries[index], recording: await db.get('recordings', id) })));
  return all.filter(({ recording }) => recording);
}

// Puts replays from another address in with the ones here, by date. Those that are here already aren't added again.
export async function addReplays(arriving) {
  await write(async (entries, recordings) => {
    // A game in another tab can save a replay meanwhile, so nothing comes between reading and writing.
    const here = await Promise.all((await entries.getAll()).map(async entry => ({ entry, recording: await recordings.get(entry.id) })));
    const dates = new Set(here.map(({ entry }) => entry.date));
    const all = [...here, ...arriving.filter(({ entry }) => !dates.has(entry.date))].sort((a, b) => a.entry.date - b.entry.date);
    if (all.length === here.length) return;
    entries.clear(); recordings.clear();
    for (const [index, { entry: { id, ...entry }, recording }] of all.entries()) {
      const recent = index >= all.length - RECENT;
      if (recent || entry.starred) recordings.add(recording, await entries.add({ ...entry, recent }));
    }
  });
}

export function starReplay(id, starred, allowRemoval = false) {
  return write(async (entries, recordings) => {
    const entry = await entries.get(id);
    if (!entry) throw new Error('This replay is no longer on this device.');
    if (!starred && !entry.recent) {
      // Another tab can finish a level while the library is open.
      if (!allowRemoval) return false;
      await entries.delete(id);
      await recordings.delete(id);
      return null;
    }
    const updated = { ...entry, starred, ...(!starred && { online: undefined, refusal: undefined, final: undefined }) };
    await entries.put(updated);
    return updated;
  });
}

export const findEntry = async id => (await openHistory()).get('entries', id);

// Notes something about a starred replay: `online` is its ID in the account of its `owner`, and `refusal` says why the account can't have it, for
// good if it's `final`. Gives whether it's still starred.
export function noteReplay(id, changes) {
  return write(async entries => {
    const entry = await entries.get(id);
    if (!entry?.starred) return false;
    await entries.put({ ...entry, ...changes });
    return true;
  });
}
