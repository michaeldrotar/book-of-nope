// Collects what this browser kept at the game's old address, once, because the player may never open an old link. The old address opens in a hidden
// frame and hands everything over. Both addresses are stayputgames.com, so browsers let it see what it saved there.
//
// Safari hides the replays from a frame. The page then goes to the old address and straight back once, which puts them where the frame finds them.
//
// A page waits for that, but not for long. What comes later, or from an old address that can't be reached now, is there from the next page on, so
// nothing changes under a player's hands.
import { keepTrying, offline } from './connection.js';
import { ALL, BROUGHT, GIVE, MIDDLE, NOW, NO_REPLAYS, TRIP } from './first-visit.js';
import { make } from './elements.js';
import { say } from './menu.js';

const PATIENCE = 2500, SILENCE = 1000, TOO_LONG = 15_000, VISITED = 'book-of-nope:visited';

// The homepage and crawlers have no use for it.
function isWanted() {
  if (location.origin !== NOW || !/^\/(play|editor|levels|lists|players|replays|me)(\/|$)/.test(location.pathname) || /bot|crawl|spider/i.test(navigator.userAgent)) return false;
  try { return localStorage.getItem(BROUGHT) !== ALL; } catch { return false; /* Without storage there is nowhere to put it. */ }
}

// Gives the `saved` and the `replays` of the old address, or neither when it has nothing. `hidden` says that there may be replays it can't see.
async function askOldAddress() {
  const frame = make('iframe', { hidden: true, title: 'Your older levels and progress' });
  let hear, timer, giveUp;
  try {
    return await new Promise((resolve, reject) => {
      let answers = false;
      hear = ({ origin, source, data }) => {
        if (origin !== MIDDLE || source !== frame.contentWindow) return;
        answers = true;
        clearTimeout(timer);
        if (data !== 'here') resolve(data);
      };
      addEventListener('message', hear);
      // A page that couldn't be reached loads as well, but it doesn't say anything.
      giveUp = () => { if (!answers) reject(new Error('The old address can’t be reached.')); };
      frame.onload = () => setTimeout(giveUp, SILENCE);
      // Not every browser says so, and a new connection deserves a new try.
      timer = setTimeout(giveUp, TOO_LONG);
      addEventListener('online', giveUp);
      frame.src = `${MIDDLE}/moved${GIVE}`;
      document.documentElement.append(frame);
    });
  } finally { removeEventListener('message', hear); removeEventListener('online', giveUp); clearTimeout(timer); frame.remove(); }
}

// Keeps what came too late for this page. It can be too much for the usual storage.
async function withLate(use) {
  const { openDB } = await import('idb'), db = await openDB('book-of-nope:older-saves', 1, { upgrade: db => { db.createObjectStore('late'); } });
  try { return await use(db); } finally { db.close(); }
}

async function takeIn({ saved, replays, packed, hidden }) {
  // The rest is here already when only the replays were missing.
  if (saved) await (await import('./moved.js')).takeIn(localStorage.getItem(BROUGHT) ? {} : saved, replays, packed);
  localStorage.setItem(BROUGHT, hidden ? NO_REPLAYS : ALL);
  await withLate(db => db.clear('late'));
}

// Once per tab, in case it doesn't help.
async function visit() {
  if (sessionStorage.getItem(VISITED)) return;
  // The old address takes the place of this page, so it has to be there.
  await fetch(`${MIDDLE}/moved`, { mode: 'no-cors', signal: AbortSignal.timeout(PATIENCE) });
  sessionStorage.setItem(VISITED, '1');
  sessionStorage.setItem(TRIP, JSON.stringify({ from: document.referrer }));
  location.replace(`${MIDDLE}/moved#${new URLSearchParams({ pack: location.pathname + location.search + location.hash })}`);
  await new Promise(() => {});
}

async function collect() {
  const late = await withLate(db => db.get('late', 'all')).catch(() => {});
  if (late) await takeIn(late);
  const brought = localStorage.getItem(BROUGHT);
  if (brought === ALL) return;
  if (brought) await visit().catch(() => { /* The next page tries again. */ });
  let giveUp;
  const enough = new Promise(resolve => { giveUp = resolve; setTimeout(resolve, PATIENCE); });
  if (offline()) giveUp();
  const coming = keepTrying(askOldAddress, () => giveUp()), things = await Promise.race([coming, enough]);
  if (things) {
    await takeIn(things);
    if (things.hidden) await visit();
    return;
  }
  coming.then(async things => {
    if (!things.saved) return takeIn(things);
    await withLate(db => db.put('late', things, 'all'));
    say('Your older levels and progress arrived. They’re there on the next page you open.');
  }).catch(() => { /* They're still at the old address, and the next page asks for them again. */ });
}

// What can't be taken in doesn't keep the game from opening.
if (isWanted()) await collect().catch(() => {});
