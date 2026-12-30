// The player's choices of how often to draw. They stay on this device.
import { attachMenu, moveFocus } from './menu.js';

const read = key => { try { return localStorage.getItem(key) === 'on'; } catch { return false; /* Storage may be blocked. */ } };
const choice = (id, label, help) => { const key = `margin-of-error:${id}`; return { id, key, label, help, on: read(key) }; };
const full = choice('full-frame-rate', 'Full frame rate', 'Smoother on screens faster than 60&nbsp;Hz. Uses more battery.');
const limit = choice('limit-in-background', 'Limit frame rate in background', 'Draws 30 frames a second while you use another window. Saves battery.');
const choices = [full, limit];
export const fullFrameRate = () => full.on;
export const limitedInBackground = () => limit.on && !document.hasFocus();

function settingRow(choice) {
  const row = document.createElement('label'), { id, key, label, help } = choice;
  row.className = 'setting';
  row.innerHTML = `<input type="checkbox" aria-label="${label}" aria-describedby="${id}-help"><span>${label}<small id="${id}-help">${help}</small></span>`;
  const input = row.firstElementChild, show = () => { input.checked = choice.on; };
  input.addEventListener('change', () => {
    choice.on = input.checked;
    try { if (choice.on) localStorage.setItem(key, 'on'); else localStorage.removeItem(key); } catch { /* The choice lasts until the page closes. */ }
  });
  // Another tab, or the page the player just came back from, may have changed it.
  for (const type of ['storage', 'pageshow']) window.addEventListener(type, () => { choice.on = read(key); show(); });
  show();
  return row;
}

// Puts a settings button at the end of the header, where the map and the levels both have it. `way` gives the address that leaves
// a level, if one is being played. Returns the button, its menu and `steer`, which a controller works the open menu with.
export function addSettings(way = () => null) {
  const box = document.createElement('div'), rows = choices.map(settingRow);
  box.className = 'settings';
  box.innerHTML = '<button type="button" class="quiet" aria-label="Settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.2 11 7M17 7l3.6.2M3.4 16.8l3.7.2M13 17l7.5-.3"/><circle cx="14" cy="7" r="2.8"/><circle cx="10" cy="17" r="2.8"/></svg></button>';
  document.getElementById('site-menu').before(box);
  const opener = box.firstElementChild;
  const menu = attachMenu(opener, () => { const href = way(); return [...rows, ...(href ? [null, { label: 'Leave level', href }] : [])]; });
  // Takes the keys without choosing anything, so that a press meant for the game does nothing.
  menu.tabIndex = -1; menu.autofocus = true; menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Settings');
  // Gives the keys back to the game.
  menu.addEventListener('toggle', event => { if (event.newState !== 'open') opener.blur(); });
  // The press of Escape that opened it doesn't close it by being held.
  menu.addEventListener('keydown', event => { if (event.key === 'Escape' && event.repeat) event.preventDefault(); });
  // A controller has no pointer, so its place in the menu always shows.
  menu.addEventListener('beforetoggle', () => menu.classList.remove('steered'));
  function steer(pressed) {
    if (pressed.has('menu') || pressed.has('back')) menu.hidePopover();
    else if (pressed.has('up') || pressed.has('down')) { menu.classList.add('steered'); moveFocus(menu, pressed.has('down')); }
    else if (pressed.has('go') && document.activeElement !== menu && menu.contains(document.activeElement)) document.activeElement.click();
  }
  return { opener, menu, steer };
}
