// A button that opens a filterable list over the page. It finds things in the editor by name.
import { make, makeButton } from './elements.js';

// The items whose names have every word of `text`. The whole name comes first, then whole words, so “trigger 2” gives Trigger 2, Trigger Group 2, Trigger 20.
export function matching(items, text) {
  const wanted = text.trim().toLowerCase(), words = wanted.split(/\s+/);
  const rank = name => name === wanted ? 0 : words.every(word => name.split(/[\s,]+/).includes(word)) ? 1 : 2;
  return items.map(item => ({ item, name: item.name.toLowerCase() })).filter(({ name }) => words.every(word => name.includes(word)))
    .sort((a, b) => rank(a.name) - rank(b.name)).map(({ item }) => item);
}

// `open` is the button. The list stays open after each pick until nothing is left, or closes after the first with `once`.
// `point` gets the key of the highlighted item, or null when there is none.
// The list opens by the button, or in the box that `spot` returns.
export function createPicker(id, label, { open, pick, point, once = false, spot }) {
  let items = [], matches = [], active = 0;
  const input = make('input', { type: 'text', autofocus: true, autocomplete: 'off', spellcheck: false, placeholder: 'Type to filter…',
    role: 'combobox', ariaLabel: label, 'aria-autocomplete': 'list', 'aria-controls': id });
  const list = make('div', { id, role: 'listbox', ariaLabel: 'Items' }), status = make('p', { role: 'status' });
  const panel = make('div', { className: 'context-menu picker', popover: 'auto' }, input, status, list);
  open.popoverTargetElement = panel;

  function highlight(index) {
    active = index;
    [...list.children].forEach((option, at) => { option.ariaSelected = at === active; });
    const option = list.children[active];
    if (option) input.setAttribute('aria-activedescendant', option.id);
    else input.removeAttribute('aria-activedescendant');
    option?.scrollIntoView({ block: 'nearest' });
    point(matches[active]?.key ?? null);
  }
  function filter(index = 0) {
    const { scrollTop } = list;
    matches = matching(items, input.value);
    list.replaceChildren(...matches.map(({ key, name }, at) => makeButton(name, () => choose(key), { id: `${id}-${at}`, tabIndex: -1, role: 'option' })));
    list.scrollTop = scrollTop;
    status.textContent = matches.length ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}` : 'No items match';
    status.classList.toggle('sr-only', matches.length > 0);
    input.ariaExpanded = matches.length > 0;
    highlight(Math.min(index, matches.length - 1));
  }
  function choose(key) {
    if (once) { panel.hidePopover(); pick(key); return; }
    // An unfiltered list keeps its place, so neighbors can be added one after another.
    active = input.value ? 0 : matches.findIndex(item => item.key === key);
    input.value = '';
    pick(key);
    if (!items.length) panel.hidePopover();
  }
  function close() { panel.hidePopover(); open.focus({ preventScroll: true }); }

  // Opens on whichever side of the button has room, within the part of the window an on-screen keyboard leaves visible.
  function place() {
    const { offsetTop: top, height, width } = visualViewport, bottom = top + height;
    if (spot) {
      const box = spot(), from = Math.max(top + 4, Math.min(box.top, bottom - 160));
      Object.assign(panel.style, { left: `${box.left}px`, width: `${box.width}px`, top: `${from}px`, maxHeight: `${bottom - from - 4}px` });
      return;
    }
    const box = open.getBoundingClientRect();
    const above = Math.min(box.top, bottom) - top - 8, below = bottom - Math.max(box.bottom, top) - 8;
    const down = below >= 300 || below >= above, panelWidth = Math.min(Math.max(box.width, 240), width - 8);
    Object.assign(panel.style, {
      width: `${panelWidth}px`, left: `${Math.max(4, box.right - panelWidth)}px`, maxHeight: `${down ? below : above}px`,
      top: `${down ? Math.max(box.bottom, top) + 4 : Math.min(box.top, bottom) - 4}px`, translate: down ? '' : '0 -100%',
    });
  }

  panel.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') { point(null); return; }
    input.value = '';
    // The panel keeps its opening height, so the text box holds still while the list narrows.
    panel.style.setProperty('--rows', items.length);
    place(); filter();
  });
  panel.addEventListener('mousedown', event => { if (event.target !== input) event.preventDefault(); });
  list.addEventListener('pointermove', event => {
    const index = [...list.children].indexOf(event.target);
    if (index >= 0 && index !== active) highlight(index);
  });
  input.addEventListener('input', () => filter());
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Tab') { close(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step && event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    if (event.key === 'Escape') close();
    else if (step && matches.length) highlight((active + step + matches.length) % matches.length);
    else if (event.key === 'Enter' && !event.repeat && matches.length) choose(matches[active].key);
  });

  return {
    panel,
    follow() { if (panel.matches(':popover-open')) place(); },
    update(next) {
      const changed = JSON.stringify(next) !== JSON.stringify(items);
      items = next;
      open.disabled = !items.length;
      if (changed && panel.matches(':popover-open')) filter(active);
    },
  };
}
