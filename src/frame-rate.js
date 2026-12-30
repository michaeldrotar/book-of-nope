// The player's choice to draw every frame a fast screen offers. It stays on this device.
import { attachMenu } from './menu.js';

const SAVED = 'margin-of-error:full-frame-rate';
const read = () => { try { return localStorage.getItem(SAVED) === 'on'; } catch { return false; /* Storage may be blocked. */ } };
let full = read();
export const fullFrameRate = () => full;

// Puts a settings button at the end of the header, where the map and the levels both have it.
export function addSettings() {
  const box = document.createElement('div'), row = document.createElement('label');
  box.className = 'settings';
  box.innerHTML = '<button type="button" class="quiet" aria-label="Settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.2 11 7M17 7l3.6.2M3.4 16.8l3.7.2M13 17l7.5-.3"/><circle cx="14" cy="7" r="2.8"/><circle cx="10" cy="17" r="2.8"/></svg></button>';
  row.className = 'setting';
  row.innerHTML = '<input type="checkbox" aria-label="Full frame rate" aria-describedby="frame-rate-help"><span>Full frame rate<small id="frame-rate-help">Smoother on screens faster than 60&nbsp;Hz. Uses more battery.</small></span>';
  document.getElementById('site-menu').before(box);
  const opener = box.firstElementChild, input = row.firstElementChild, show = () => { input.checked = full; };
  // Gives the keys back to the game.
  attachMenu(opener, () => [row]).addEventListener('toggle', event => { if (event.newState !== 'open') opener.blur(); });
  input.addEventListener('change', () => {
    full = input.checked;
    try { if (full) localStorage.setItem(SAVED, 'on'); else localStorage.removeItem(SAVED); } catch { /* The choice lasts until the page closes. */ }
  });
  // Another tab, or the page the player just came back from, may have changed it.
  for (const type of ['storage', 'pageshow']) window.addEventListener(type, () => { full = read(); show(); });
  show();
}
