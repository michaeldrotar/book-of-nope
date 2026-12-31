// The dialog of a level's earlier versions, which its owners can bring back.
import { drawPicture } from './cards.js';
import { errorText } from './cloud.js';

const $ = id => document.getElementById(id);
const dialog = $('versions-dialog'), rows = $('versions'), status = $('versions-status');
const make = (tag, properties, ...children) => { const element = Object.assign(document.createElement(tag), properties); element.append(...children); return element; };
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
let request = 0;

// `page` is the level's ID, and `sendDraft` gives the revision to restore over, once the account has the draft on screen.
export async function showEarlierVersions(cloud, page, sendDraft) {
  const current = ++request;
  rows.replaceChildren();
  status.textContent = 'Loading…';
  if (!dialog.open) dialog.showModal();

  async function load(done = '') {
    const versions = await cloud.earlier(page);
    if (current !== request) return;
    rows.replaceChildren(...versions.map(version => {
      const picture = make('canvas', { ariaHidden: 'true' }), time = when.format(version.replacedAt);
      document.fonts.load('700 24px Caveat').catch(() => {}).then(() => drawPicture(picture, version.level));
      const button = make('button', { type: 'button', textContent: 'Restore', ariaLabel: `Restore the version replaced ${time}` });
      button.addEventListener('click', () => restore(version));
      return make('li', {}, picture, make('div', {}, make('strong', { textContent: version.level.name }), make('small', { textContent: `Replaced ${time}${version.beaten ? ' · Beaten' : ''}` })), button);
    }));
    status.textContent = done || (versions.length ? '' : 'Nothing here yet. Earlier versions show up as you change the level.');
  }

  async function restore({ id }) {
    for (const button of rows.querySelectorAll('button')) button.disabled = true;
    status.textContent = 'One moment…';
    try {
      await cloud.restoreEarlier(page, id, await sendDraft());
      await load('Restored. The version it replaced is first in the list.');
    } catch (error) {
      if (current !== request) return;
      status.textContent = errorText(error);
      for (const button of rows.querySelectorAll('button')) button.disabled = false;
    }
  }

  try { await load(); }
  catch (error) { if (current === request) status.textContent = errorText(error); }
}
dialog.addEventListener('close', () => { request++; });
