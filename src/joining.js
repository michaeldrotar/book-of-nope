// What this browser knows about the maps that were drawn before signing in and then joined an account. `notebook.js` moves them and `join-levels.js`
// sends them. Every page loads this, to find out whether it needs those.
export const NOTEBOOK = 'margin-of-error:notebook:v1';

// By ID: whose each map is, what it was like when it joined as a short `mark`, and what the player has been `told` about it: true once it's in the
// account, or why it isn't. An ID that was here once may be another player's by now, and a tab from before signing in can still bring its map back.
const JOINED = 'margin-of-error:joined';
export function readJoined() {
  try { return JSON.parse(localStorage.getItem(JOINED)) ?? {}; }
  catch { return {}; }
}
export function noteJoined(id, details) {
  const joined = readJoined();
  try { localStorage.setItem(JOINED, JSON.stringify({ ...joined, [id]: { ...joined[id], ...details } })); } catch { /* Without it, the same news may come twice. */ }
}

// Whether there are maps here that no account has yet, or any that have yet to reach `account`.
export function mayJoin(account) {
  let waiting;
  try { waiting = JSON.parse(localStorage.getItem(NOTEBOOK))?.pages?.length; } catch { /* A notebook that cannot be read counts as empty. */ }
  return !!waiting || Object.values(readJoined()).some(joined => joined.account === account && joined.told !== true);
}
