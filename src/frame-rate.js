// The player's choices of how often to draw.
import { sharedKey } from 'stubworks/keys';
import { BUTTON, buttonsOf } from 'stubworks/pad';
import { openChoice } from './choice.js';
import { attachMenu, moveFocus } from './menu.js';

const full = openChoice('full-frame-rate', 'Full frame rate', 'Smoother on screens faster than 60&nbsp;Hz. Uses more battery.');
const limit = openChoice('limit-in-background', 'Limit frame rate in background', 'Draws 30 frames a second while you use another window. Saves battery.');
export const rate = { full: () => full.on, limit: () => limit.on };

// Where the player has just pointed a controller. Holding on doesn't count again.
export const turned = pad => pad.repeats ? null : pad.moved;

// Puts a settings button at the end of the header, where the map and the levels both have it. `way` gives the menu item that
// leaves what is being played, if anything is. Returns the button, its menu and `steer`, which a controller works the open menu with.
export function addSettings(way = () => null) {
  const box = document.createElement('div'), rows = [full.row(), limit.row()];
  box.className = 'settings';
  box.innerHTML = '<button type="button" class="quiet" aria-label="Settings"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.2 11 7M17 7l3.6.2M3.4 16.8l3.7.2M13 17l7.5-.3"/><circle cx="14" cy="7" r="2.8"/><circle cx="10" cy="17" r="2.8"/></svg></button>';
  document.getElementById('site-menu').before(box);
  const opener = box.firstElementChild;
  const menu = attachMenu(opener, () => { const leave = way(); return [...rows, ...(leave ? [null, leave] : [])]; });
  // Takes the keys without choosing anything, so that a press meant for the game does nothing.
  menu.tabIndex = -1; menu.autofocus = true; menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Settings');
  // Gives the keys back to the game.
  menu.addEventListener('toggle', event => { if (event.newState !== 'open') opener.blur(); });
  // The press of Escape that opened it doesn't close it by being held.
  menu.addEventListener('keydown', sharedKey);
  // A controller has no pointer, so its place in the menu always shows.
  menu.addEventListener('beforetoggle', () => menu.classList.remove('steered'));
  function steer(pad) {
    const { pressed } = pad, { confirm, back } = buttonsOf(pad.gamepad.id), way = turned(pad);
    if (pressed[BUTTON.menu] || pressed[back]) menu.hidePopover();
    else if (way === 'up' || way === 'down') { menu.classList.add('steered'); moveFocus(menu, way === 'down'); }
    else if (pressed[confirm] && document.activeElement !== menu && menu.contains(document.activeElement)) document.activeElement.click();
  }
  return { opener, menu, steer };
}
