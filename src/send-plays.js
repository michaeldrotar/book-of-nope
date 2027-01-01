// Sends what `plays.js` keeps to the account of whoever is signed in. Whatever doesn't get through stays there for the next time.
import { api } from '../convex/_generated/api.js';
import { lastPlayer } from './cloud.js';
import { keepTrying, refusalEnds } from './connection.js';
import { dataOf, forget, hasPlays, readPlays, takeNotes } from './plays.js';
import { openAs } from './session.js';
import { isBetter } from './standing.js';

// The wins that the page tells the player about, which it sends itself.
export const shown = new Set();

// Puts a win on its leaderboard if it's better than the player's best there, which it asks for first, so a win that arrived without an answer isn't
// sent twice. Gives the player's standing `after` it, `nameless` if they have yet to choose a name, or nothing once someone else is signed in. The win gets
// their standing from `before` it was first sent.
export async function postWin(win, account) {
  const { page } = win, boards = await openAs(api.replays);
  if (boards?.user !== account) return null;
  const best = await boards.ask('standing', { page });
  if (win.before === undefined) win.before = best;
  if (!best && !await (await openAs(api.maps))?.ask('myProfile')) return { nameless: true };
  if (!isBetter(win, best)) { forget(account, [win.id]); return { after: best }; }
  const uploads = await openAs(api.replayUploads);
  if (uploads?.user !== account) return null;
  try { await refusalEnds(uploads.act('postTime', { page, watchable: true, data: dataOf(win) })); }
  catch (error) {
    // Too much at once goes away by itself. Anything else the database turns down, such as a win on a version that was replaced, would stay that way.
    if (error?.data !== undefined && !error.later) forget(account, [win.id]);
    throw error;
  }
  forget(account, [win.id]);
  return { after: await boards.ask('standing', { page }) };
}

async function send() {
  const account = lastPlayer();
  if (!account || !hasPlays(account)) return;
  if (readPlays(account).notes.length) {
    const tallies = await openAs(api.tallies);
    if (tallies?.user !== account) return;
    const notes = takeNotes(account);
    await refusalEnds(tallies.change('count', { notes }));
    forget(account, notes.map(({ id }) => id));
  }
  // The best ones first, so that the others don't have to be sent.
  const wins = readPlays(account).wins.filter(({ id }) => !shown.has(id)).sort((a, b) => a.hundredths - b.hundredths);
  for (const win of wins) {
    const result = await postWin(win, account).catch(error => { if (error?.data === undefined || error.later) throw error; return {}; });
    if (!result || result.nameless) return;
  }
}

let sending;
export const sendPlays = () => sending ??= keepTrying(send).catch(() => { /* Turned down for now. It's still here next time. */ }).finally(() => { sending = null; });

// Leaving a level is when there is something to say about it. What doesn't make it goes from the next page.
document.addEventListener('visibilitychange', () => { if (document.hidden) sendPlays(); });
