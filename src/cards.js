// Cards for maps and lists, and the listings that show them a screenful at a time.
import { failed } from './analytics.js';
import { showAddToList } from './add-to-list.js';
import { COMES_BACK, keepTrying, noConnection } from './connection.js';
import { errorText, listLink, mapLink, playerLink, showMapPeople, viewLink } from './cloud.js';
import { drawPage } from './draw.js';
import { make, makeButton } from './elements.js';
import { startGame } from './engine.js';
import { TROPHY, leaderboard } from './leaderboard.js';
import { playabilityIssues } from './level.js';
import { attachMenu, shareLink } from './menu.js';
import { followProgress } from './progress.js';
import { reportLevel } from './report.js';

const font = document.fonts.load('700 40px Caveat').catch(() => {});
const line = (...children) => make('span', { className: 'line' }, ...children);

// A card's own text has the name, so the picture leaves it out. A draft that can't be played yet shows as it does in the editor.
export function drawPicture(canvas, level) {
  canvas.width = 640; canvas.height = Math.round(640 * level.height / level.width);
  drawPage(canvas.getContext('2d'), { ...level, name: '', note: undefined }, playabilityIssues(level).length ? {} : { mode: 'play', game: startGame(level) });
}

// `lines` go under the title, `menu` gives the items behind the card's menu button, and `badge` is a short label over the picture. `board` is
// what its leaderboard needs, for a published level.
export function card({ href, title, level, lines = [], menu, badge, board }) {
  const picture = make('canvas', { width: 640, height: 360, ariaHidden: 'true' });
  if (level) font.then(() => drawPicture(picture, level));
  const item = make('li', { className: 'card' },
    make('a', { href, className: 'picture', tabIndex: -1, ariaHidden: 'true' }, make('div', { className: 'sheet' }, picture)),
    make('div', { className: 'text' }, make('strong', {}, make('a', { href }, title)), ...lines.filter(Boolean).map(text => typeof text === 'string' ? line(text) : text)));
  if (badge) item.append(make('span', { className: `badge ${badge.kind ?? ''}`.trim() }, badge.text));
  if (board) item.append(make('button', { type: 'button', className: 'more-button', title: 'Leaderboard', ariaLabel: `Leaderboard of ${title}`, innerHTML: TROPHY, onclick: () => leaderboard({ title, ...board }) }));
  if (menu) {
    const button = make('button', { type: 'button', className: 'more-button', ariaLabel: `More for ${title}`, innerHTML: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.2"/></svg>' });
    item.append(button);
    attachMenu(button, menu);
  }
  return item;
}

const byLine = ({ maker, makerAddress }) => maker ? line('by ', make('a', { href: playerLink(makerAddress) }, maker)) : null;

// `list` is the address of the list that the map is played in. `beaten` gives the maps that the player has beaten, to mark them. `facts` is a line of its own.
export function mapCard(map, { list, beaten, facts, mine = false } = {}) {
  let people = byLine(map);
  if (map.owners || map.credits || mine) { people = line(); showMapPeople(people, mine ? { credits: map.credits } : map); }
  const item = card({
    href: mapLink(map.address, list), title: map.title, level: map.level, lines: [people?.childNodes.length ? people : null, facts], board: { page: map.page, link: mapLink(map.address, list) },
    menu: () => [
      { label: 'Add to list', act: () => showAddToList(map) },
      { label: 'Share', act: () => shareLink(mapLink(map.address), map.title) },
      { label: 'Look inside', href: viewLink(map.address) },
      { label: 'Report', act: () => reportLevel(map) },
    ],
  });
  if (beaten) {
    const badge = make('span', { className: 'badge good' }, '✓ Beaten');
    const mark = () => { if (beaten().has(map.page)) item.append(badge); else badge.remove(); };
    mark(); followProgress(mark);
  }
  return item;
}

// `published` and `unpublished` come only with the player's own lists: whether the list is published, and how many of its maps aren't.
export function listCard({ address, name, note, count, published, unpublished, level, ...by }) {
  const facts = [count === 1 ? '1 level' : `${count} levels`, unpublished && `${unpublished} unpublished`].filter(Boolean).join(' · ');
  return card({ href: listLink(address), title: name, level, lines: [byLine(by), facts, note], badge: published === undefined ? null : published ? { text: 'Published', kind: 'live' } : { text: 'Private' } });
}

// Adds a button below a card. `label` says what it does for people who can't see the card around it.
export function addTool(item, text, label, act) {
  const tools = item.querySelector('.tools') ?? item.appendChild(make('div', { className: 'tools' }));
  const button = makeButton(text, act, { ariaLabel: label });
  tools.append(button);
  return button;
}

// Shows what `load` gives for each cursor, and more of it at the press of a button. `load` gives null when there is nothing to list, and is asked again until it answers, and `shown` runs after each screenful. `what` names a failure when counting.
export async function showListing({ load, card, place, more, status, empty, shown, what = `load ${place.id}` }) {
  let next = null;
  async function show() {
    more.disabled = true;
    let counted = false;
    try {
      const found = await keepTrying(() => load(next), () => {
        if (!counted) failed(what);
        counted = true; status.textContent = noConnection(COMES_BACK);
      });
      if (!found) { status.textContent = ''; return; }
      next = found.next;
      place.append(...found.items.map(item => card(item)));
      status.textContent = '';
      if (!place.childElementCount && empty) place.append(make('li', { className: 'empty' }, empty));
      shown?.();
    } catch (error) { failed(what); status.textContent = errorText(error); }
    more.disabled = false;
    more.hidden = next === null;
  }
  more.addEventListener('click', show);
  await show();
}
