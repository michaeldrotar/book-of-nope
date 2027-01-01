// What to do without a connection: say so, and try again until it works. Nobody has to reload the page.
const FIRST = 3000, LONGEST = 60_000;

// Browsers can think that they're online when nothing gets through, but not the other way around.
export const offline = () => navigator.onLine === false;
// Why something that needs a connection didn't work. `next` says what happens now.
export const noConnection = next => `${offline() ? 'You’re offline, and this needs a connection.' : 'This didn’t load.'} ${next}`;
export const COMES_BACK = 'It shows up by itself once you’re connected.';

const waiting = new Set();
// Ends every wait between two tries.
export function tryNow() { for (const go of waiting) go(); }
addEventListener('online', tryNow);
const pause = time => new Promise(resolve => {
  const go = () => { clearTimeout(timer); waiting.delete(go); resolve(); }, timer = setTimeout(go, time);
  waiting.add(go);
});

// Gives what `act` gives, however many tries it takes. `onTrouble` runs after each one that fails. A refusal from the database has `data`, and would
// only repeat.
export async function keepTrying(act, onTrouble = () => {}) {
  for (let time = FIRST; ; time = Math.min(time * 2, LONGEST)) {
    try { return await act(); }
    catch (error) { if (error?.data !== undefined && !error.data.later) throw error; onTrouble(error); }
    await pause(time);
  }
}
// For inside `keepTrying`: what the database turns down for now, like too much in a minute, ends the trying as well, so the player decides when to ask again. `later` tells it
// apart from a refusal for good.
export const refusalEnds = answer => answer.catch(error => { throw error?.data?.later ? { data: error.data.later, later: true } : error; });
