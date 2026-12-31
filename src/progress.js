// Which levels the player has finished, kept in the browser. The main game has one record, and each list of maps has its own under its key.
const PROGRESS = 'margin-of-error:progress:v1';
const recordOf = list => list ? `${PROGRESS}:${list}` : PROGRESS;

// `at` is the level the blob stands by, or the map to carry on with in a list. `fresh` was just finished for the first time, and the map has yet to show it.
export function readProgress(list) {
  try {
    const { done, at, fresh } = JSON.parse(localStorage.getItem(recordOf(list)));
    return { done: new Set(done), at, fresh };
  } catch { return { done: new Set() }; }
}

// Another tab may have saved since this one last looked, so `changes` join what is saved now. Gives the result.
export function saveProgress(changes, list) {
  const progress = { ...readProgress(list), ...changes };
  try { localStorage.setItem(recordOf(list), JSON.stringify({ ...progress, done: [...progress.done] })); }
  catch { /* Without storage, progress lasts until the page closes. */ }
  return progress;
}
// Calls `onChange` when another tab saves progress.
export function followProgress(onChange) {
  window.addEventListener('storage', ({ key }) => { if (!key || key.startsWith(PROGRESS)) onChange(); });
}

export function finishLevel(id) {
  const { done, fresh } = readProgress();
  saveProgress({ done: new Set([...done, id]), at: id, fresh: done.has(id) ? fresh : id });
}

// Published maps have one record between them, for the marks on their cards.
const MAPS = 'maps';
export const beatenMaps = () => readProgress(MAPS).done;
export function finishMap(page) {
  saveProgress({ done: new Set([...beatenMaps(), page]) }, MAPS);
}

export function finishListMap(list, page, next) {
  finishMap(page);
  saveProgress({ done: new Set([...readProgress(list).done, page]), at: next }, list);
}
