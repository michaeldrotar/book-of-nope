// What the player did on published levels that the site has yet to hear about: how many tries they took, and their wins for the leaderboards. It's
// kept in the browser until it gets there. Guests have their own, and so does each account that has signed in here. `send-plays.js` sends them.
import { randomText } from './addresses.js';
import { lastPlayer } from './cloud.js';

const PLAYS = 'margin-of-error:plays:v1', MOST_WINS = 50, MOST_NOTES = 200;
const keyOf = account => account ? `${PLAYS}:${account}` : PLAYS;
const newId = () => randomText(12, 'abcdefghijklmnopqrstuvwxyz0123456789');

// `notes` counts the tries on each level, and `wins` holds winning tries, oldest first.
export function readPlays(account) {
  try { return { notes: [], wins: [], ...JSON.parse(localStorage.getItem(keyOf(account))) }; }
  catch { return { notes: [], wins: [] }; }
}
export const hasPlays = account => { const { notes, wins } = readPlays(account); return notes.length + wins.length > 0; };
// Gives whether the browser could save it. Another tab may have changed it, so `change` gets what is there now.
function update(account, change) {
  const plays = readPlays(account);
  change(plays);
  plays.notes = plays.notes.slice(-MOST_NOTES); plays.wins = plays.wins.slice(-MOST_WINS);
  try {
    if (plays.notes.length + plays.wins.length) localStorage.setItem(keyOf(account), JSON.stringify(plays)); else localStorage.removeItem(keyOf(account));
    return true;
  } catch { return false; }
}

// Counts a try on a level. A note that may have arrived already doesn't change any more.
export const noteTry = (page, won) => update(lastPlayer(), ({ notes }) => {
  let note = notes.find(note => note.page === page && !note.sent);
  if (!note) notes.push(note = { id: newId(), page, tries: 0, wins: 0 });
  note.tries++; note.wins += won;
});

// Keeps a win until it's on the leaderboard, and gives it with whether the browser could save it as `kept`. `data` is the winning try as a replay.
export function keepWin({ page, hundredths, data }) {
  const win = { id: newId(), page, hundredths, data: btoa(Array.from(data, byte => String.fromCharCode(byte)).join('')) };
  return { ...win, kept: update(lastPlayer(), ({ wins }) => wins.push(win)) };
}
export const dataOf = ({ data }) => Uint8Array.from(atob(data), letter => letter.charCodeAt(0)).buffer;

// Gives the notes to send, and marks them as sent.
export function takeNotes(account) {
  let taken;
  update(account, ({ notes }) => { taken = notes; for (const note of notes) note.sent = true; });
  return taken.map(({ sent, ...note }) => note);
}
export const forget = (account, ids) => update(account, plays => { for (const kind of ['notes', 'wins']) plays[kind] = plays[kind].filter(({ id }) => !ids.includes(id)); });

// Hands what was done before signing in to whoever is signed in now. It leaves the guest's, so nobody else gets it too.
export function takeGuestPlays() {
  const account = lastPlayer(), guest = readPlays(null), ids = [...guest.notes, ...guest.wins].map(({ id }) => id);
  // Another tab may be doing the same.
  const join = (own, more) => { for (const play of more) if (!own.some(({ id }) => id === play.id)) own.push(play); };
  if (account && ids.length && update(account, ({ notes, wins }) => { join(notes, guest.notes); join(wins, guest.wins); })) forget(null, ids);
}
