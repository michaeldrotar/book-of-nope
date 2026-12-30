// Menus that open from a button, and the short note that says what one of their items did.
const make = (tag, properties) => Object.assign(document.createElement(tag), properties);
let count = 0;

function place(menu, button) {
  const from = button.getBoundingClientRect(), { width, height } = menu.getBoundingClientRect(), gap = 6;
  const below = from.bottom + gap + height <= innerHeight || from.top < height;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, from.right - width))}px`;
  menu.style.top = `${Math.max(8, below ? Math.min(from.bottom + gap, innerHeight - height - 8) : from.top - gap - height)}px`;
}

// Opens a menu from `button`. `items` gives, each time it opens, a list of `{ label, href }`, `{ label, act, danger }`, elements to show as they are, or null for a line.
export function attachMenu(button, items) {
  const menu = make('div', { className: 'menu', id: `menu-${++count}`, popover: 'auto' });
  button.setAttribute('popovertarget', menu.id);
  button.after(menu);
  menu.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    menu.replaceChildren(...items().map(item => {
      if (!item) return make('hr', {});
      if (item instanceof Node) return item;
      const { label, href, act, danger } = item;
      const entry = make(href ? 'a' : 'button', { textContent: label, className: danger ? 'danger' : '' });
      if (href) entry.href = href; else entry.type = 'button';
      entry.addEventListener('click', () => { menu.hidePopover(); act?.(); });
      return entry;
    }));
  });
  menu.addEventListener('toggle', event => { if (event.newState === 'open') place(menu, button); });
  // The page can hold the game, which has keys of its own.
  menu.addEventListener('keydown', event => {
    event.stopPropagation();
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault(); moveFocus(menu, event.key === 'ArrowDown');
  });
  return menu;
}
// Goes to the next or the previous entry of a menu, and around at the ends.
export function moveFocus(menu, down) {
  const entries = [...menu.querySelectorAll('a, button, input')], at = entries.indexOf(document.activeElement);
  entries.at(down ? (at + 1) % entries.length : Math.max(at, 0) - 1)?.focus();
}

let hide;
export function say(text) {
  document.querySelector('.toast')?.remove();
  const toast = make('div', { className: 'toast', popover: 'manual', role: 'status', textContent: text });
  // An open dialog would cover it from outside.
  (document.querySelector('dialog[open]') ?? document.body).append(toast);
  toast.showPopover();
  clearTimeout(hide);
  hide = setTimeout(() => toast.remove(), 3500);
}

// Shares a link the way the device does it, and otherwise copies it.
export async function shareLink(url, title) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url, title }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  await copyLink(url);
}
async function copyLink(url) {
  try { await navigator.clipboard.writeText(url); say('Link copied.'); }
  catch { prompt('Copy this link:', url); }
}
