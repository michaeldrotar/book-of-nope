import { make } from './elements.js';

// A choice the player makes with a checkbox in a menu. It is off until they turn it on, and it stays on this device.
export function openChoice(id, label, help) {
  const key = `margin-of-error:${id}`;
  const read = () => { try { return localStorage.getItem(key) === 'on'; } catch { return false; /* Storage may be blocked. */ } };
  const choice = { on: read(), row };
  // The checkbox with its words. `changed` hears of every change.
  function row(changed = () => {}) {
    const row = make('label', { className: 'setting', innerHTML: `<input type="checkbox" aria-label="${label}" aria-describedby="${id}-help"><span>${label}<small id="${id}-help">${help}</small></span>` });
    const input = row.firstElementChild, show = () => { input.checked = choice.on; };
    input.addEventListener('change', () => {
      choice.on = input.checked;
      try { if (choice.on) localStorage.setItem(key, 'on'); else localStorage.removeItem(key); } catch { /* The choice lasts until the page closes. */ }
      changed();
    });
    // Another tab, or the page the player just came back from, may have changed it.
    for (const type of ['storage', 'pageshow']) window.addEventListener(type, () => { choice.on = read(); show(); changed(); });
    show();
    return row;
  }
  return choice;
}
