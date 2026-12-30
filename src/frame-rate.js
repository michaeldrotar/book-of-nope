// The player's choice to draw every frame a fast screen offers. It stays on this device.
import { attachMenu } from './menu.js';

const SAVED = 'margin-of-error:full-frame-rate';
const read = () => { try { return localStorage.getItem(SAVED) === 'on'; } catch { return false; /* Storage may be blocked. */ } };
let full = read();
export const fullFrameRate = () => full;

// Puts a settings button at the end of the header, where the map and the levels both have it. `way` gives the address that leaves
// a level, if one is being played. Returns the button and its menu.
export function addSettings(way = () => null) {
  const box = document.createElement('div'), row = document.createElement('label');
  box.className = 'settings';
  box.innerHTML = '<button type="button" class="quiet" aria-label="Settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.2 11 7M17 7l3.6.2M3.4 16.8l3.7.2M13 17l7.5-.3"/><circle cx="14" cy="7" r="2.8"/><circle cx="10" cy="17" r="2.8"/></svg></button>';
  row.className = 'setting';
  row.innerHTML = '<input type="checkbox" aria-label="Full frame rate" aria-describedby="frame-rate-help"><span>Full frame rate<small id="frame-rate-help">Smoother on screens faster than 60&nbsp;Hz. Uses more battery.</small></span>';
  document.getElementById('site-menu').before(box);
  const opener = box.firstElementChild, input = row.firstElementChild, show = () => { input.checked = full; };
  const menu = attachMenu(opener, () => { const href = way(); return [row, ...(href ? [null, { label: 'Leave level', href }] : [])]; });
  // Takes the keys without choosing anything, so that a press meant for the game does nothing.
  menu.tabIndex = -1; menu.autofocus = true; menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Settings');
  // Gives the keys back to the game.
  menu.addEventListener('toggle', event => { if (event.newState !== 'open') opener.blur(); });
  // The press of Escape that opened it doesn't close it by being held.
  menu.addEventListener('keydown', event => { if (event.key === 'Escape' && event.repeat) event.preventDefault(); });
  input.addEventListener('change', () => {
    full = input.checked;
    try { if (full) localStorage.setItem(SAVED, 'on'); else localStorage.removeItem(SAVED); } catch { /* The choice lasts until the page closes. */ }
  });
  // Another tab, or the page the player just came back from, may have changed it.
  for (const type of ['storage', 'pageshow']) window.addEventListener(type, () => { full = read(); show(); });
  show();
  return { opener, menu };
}
