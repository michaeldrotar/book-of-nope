// What a player folds away in the lists of the editor. That's how one person likes to look at a level, so it stays in this browser and is never
// part of the level. Any part of a list can fold, and its key ends with an ID from the level.
import { renameKey } from './merge-edits.js';

const KEY = 'book-of-nope:folded', MOST_LEVELS = 50;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; /* Storage may be blocked. */ } };

export function openFolds() {
  let level, open, folded = new Set(), shown = new Set(), selected;
  function store() {
    const { [level]: _, ...others } = read(), levels = Object.entries(others);
    if (folded.size) levels.push([level, [...folded]]);
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(levels.slice(-MOST_LEVELS)))); } catch { /* It lasts until the page closes. */ }
  }
  return {
    isFolded: key => folded.has(key) && !shown.has(key),
    // Goes to the level with this ID. When the open `page` itself gets a new one, what is folded in it goes along.
    follow(id, page = id) {
      if (id === level) { open = page; return; }
      const same = page === open;
      level = id; open = page;
      if (same) { if (folded.size) store(); return; }
      folded = new Set(read()[id]); shown = new Set(); selected = null;
    },
    // Opens the parts that hold the selection, for as long as they do. With `keep`, what is open stays open too. Gives whether the selection is new.
    show(selection, holders, keep) {
      const next = JSON.stringify([selection, holders]);
      if (next === selected) return false;
      selected = next;
      shown = new Set([...keep ? shown : [], ...holders]);
      return true;
    },
    // Selecting the same thing again opens its part again, even after the player folded it.
    selectAgain() { selected = null; },
    fold(keys, away) {
      for (const key of keys) { shown.delete(key); if (away) folded.add(key); else folded.delete(key); }
      store();
    },
    // Another player's edit can give things new IDs.
    rename(changes) {
      const move = keys => new Set([...keys].map(key => renameKey(key, changes)));
      folded = move(folded); shown = move(shown);
      if (folded.size) store();
    },
  };
}
