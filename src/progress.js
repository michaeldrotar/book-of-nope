// Which levels the player has finished, kept in the browser. The main game has one record, published maps have one between them for the marks on
// their cards, and each list has its own under its key. Guests have their own records, and so does each account that has signed in here.
// `sync-progress.js` keeps an account's records the same as the account.
import { keyIn } from './addresses.js';
import { lastPlayer } from './cloud.js';
import { joinProgress } from './join-progress.js';

const PROGRESS = 'margin-of-error:progress:v1', GAME = 'game', MAPS = 'maps';
const keyOf = (list, account) => [PROGRESS, account, list !== GAME && list].filter(Boolean).join(':');

// `at` is the level the blob stands by, or the map to carry on with in a list, and `movedAt` is when the player got there. `fresh` was just
// finished for the first time, and the map has yet to show it.
export function readProgress(list = GAME, account = lastPlayer()) {
  try {
    const { done, at, movedAt, fresh } = JSON.parse(localStorage.getItem(keyOf(list, account)));
    return { done: new Set(done), at, movedAt, fresh };
  } catch { return { done: new Set() }; }
}
// Gives whether the browser could save it.
function write(list, account, progress) {
  try { localStorage.setItem(keyOf(list, account), JSON.stringify({ ...progress, done: [...progress.done] })); return true; }
  catch { return false; /* Without storage, progress lasts until the page closes. */ }
}

// Another tab may have saved since this one last looked, so `changes` join what is saved now. Gives the result.
export function saveProgress(changes, list = GAME) {
  const account = lastPlayer(), progress = { ...readProgress(list, account), ...changes };
  write(list, account, progress);
  return progress;
}
export const moveTo = (at, list) => readProgress(list).at === at ? readProgress(list) : saveProgress({ at, movedAt: Date.now() }, list);

export function finishLevel(id) {
  const { done, fresh } = readProgress();
  saveProgress({ done: new Set([...done, id]), at: id, movedAt: Date.now(), fresh: done.has(id) ? fresh : id });
}

export const beatenMaps = () => readProgress(MAPS).done;
export const finishMap = page => { saveProgress({ done: new Set([...beatenMaps(), page]) }, MAPS); };

export function finishListMap(list, page, next) {
  finishMap(page);
  saveProgress({ done: new Set([...readProgress(list).done, page]), at: next, movedAt: Date.now() }, list);
}

const watching = new Set(), changed = () => { for (const onChange of watching) onChange(); };
// Calls `onChange` when progress changes from outside this page: in another tab, on another device, or because someone else signed in.
export function followProgress(onChange) {
  if (!watching.size) window.addEventListener('storage', ({ key }) => { if (!key || key.startsWith(PROGRESS)) changed(); });
  watching.add(onChange);
}

// What someone has records of here. The guest's have no account in their key.
function listsOf(account) {
  const start = keyOf(GAME, account);
  let keys = [];
  try { keys = Object.keys(localStorage); } catch { /* Without storage there are none. */ }
  return keys.filter(key => key === start || key.startsWith(`${start}:`)).map(key => key.slice(start.length + 1) || GAME)
    .filter(list => [GAME, MAPS].includes(list) || keyIn(list) === list);
}

// Hands what was finished before signing in to whoever is signed in now. It leaves the guest's records, so nobody else gets it too.
export function takeGuestProgress() {
  const account = lastPlayer();
  if (account) for (const list of listsOf(null)) {
    const guest = readProgress(list, null), own = readProgress(list, account);
    if (write(list, account, { ...joinProgress(own, guest), fresh: guest.fresh ?? own.fresh })) localStorage.removeItem(keyOf(list, null));
  }
  changed();
}

const covers = (has, wants) => wants.done.length === has.done.length && wants.at === has.at && wants.movedAt === has.movedAt;
// Joins what the account holds with what is here, and gives what the account doesn't have yet.
export function joinAccount(account, records) {
  const held = new Map(records.map(record => [record.list, record])), missing = [];
  let arrived = false;
  for (const list of new Set([...held.keys(), ...listsOf(account)])) {
    const here = readProgress(list, account), own = { ...here, done: [...here.done] }, theirs = held.get(list) ?? { done: [] }, joined = joinProgress(theirs, own);
    if (!covers(own, joined)) { arrived = true; write(list, account, { ...joined, fresh: here.fresh }); }
    const known = new Set(theirs.done);
    if (!covers(theirs, joined)) missing.push({ list, done: joined.done.filter(id => !known.has(id)), at: joined.at, movedAt: joined.movedAt });
  }
  if (arrived) changed();
  return missing;
}
