// Brings the header to life: which part of the site this is, and who is signed in.
import { cloudReady } from './cloud.js';
import { takeGuestProgress } from './progress.js';
import { sectionOf } from './routes.js';
import { showAccount } from './session.js';
import { syncProgress } from './sync-progress.js';

// `onUser` gets the ID of whoever is signed in, or null, now and on every change.
export function showSite(onUser = () => {}) {
  for (const link of document.querySelectorAll('#site-nav a')) {
    link.hidden = !cloudReady && ['/levels', '/lists'].includes(link.pathname);
    if (link.pathname === sectionOf(location)) link.setAttribute('aria-current', link.pathname === location.pathname ? 'page' : 'true');
  }
  takeGuestProgress();
  showAccount(user => { takeGuestProgress(); if (user) syncProgress(); onUser(user); });
}
