// Finds and makes the elements of a page.
export const $ = id => document.getElementById(id);

// Everything after the properties goes inside the element. A property with a dash in its name, such as `aria-controls`, is set as an attribute.
export function make(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) if (name.includes('-')) element.setAttribute(name, value); else element[name] = value;
  element.append(...children);
  return element;
}
export const makeButton = (text, press, properties) => make('button', { type: 'button', onclick: press, ...properties }, text);

// Opens a dialog and gives the value of the button that closed it, or nothing when it was dismissed.
export function ask(dialog) {
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

// Scrolls a list until `target` shows. It never scrolls the page around it.
export function scrollListTo(list, target) {
  const view = list.getBoundingClientRect(), box = target.getBoundingClientRect();
  if (box.top < view.top) list.scrollTop += box.top - view.top;
  else if (box.bottom > view.bottom) list.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top);
}
