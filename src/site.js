// Brings the header to life: which part of the site this is, and who is signed in.
import { cloudReady, lastPlayer } from './cloud.js';
import { mayJoin } from './joining.js';
import { hasPlays, takeGuestPlays } from './plays.js';
import { takeGuestProgress } from './progress.js';
import { sectionOf } from './routes.js';
import { showAccount } from './session.js';
import { followReach, syncProgress, troubleReaching } from './sync-progress.js';

// `onUser` gets the ID of whoever is signed in, or null, now and on every change. An `editor` brings in what was drawn before signing in itself.
export function showSite(onUser = () => {}, { editor = false } = {}) {
  for (const link of document.querySelectorAll('#site-nav a')) {
    link.hidden = !cloudReady && ['/levels', '/lists'].includes(link.pathname);
    if (link.pathname === sectionOf(location)) link.setAttribute('aria-current', link.pathname === location.pathname ? 'page' : 'true');
  }
  takeGuestProgress(); takeGuestPlays();
  const note = document.querySelector('.account-note');
  if (note) followReach(lost => { note.textContent = lost && lastPlayer() ? 'Your progress isn’t reaching your account right now. It’s safe on this device, and goes there by itself.' : ''; });
  showAccount(user => {
    takeGuestProgress(); takeGuestPlays();
    syncProgress();
    if (user && hasPlays(user)) import('./send-plays.js').then(({ sendPlays }) => sendPlays()).catch(() => { /* They're still here next time. */ });
    if (user && !editor && mayJoin(user)) import('./join-levels.js').then(({ joinLevels }) => joinLevels()).catch(() => { /* It's still here next time. */ });
    onUser(user);
  }, troubleReaching);
}
