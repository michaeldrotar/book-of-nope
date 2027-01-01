// One list at `/lists/<key>-<name>`. Its maker can also change it here, with `list-editor.js`.
import { keyIn } from './addresses.js';
import { failed } from './analytics.js';
import { mapCard, showListing } from './cards.js';
import { cloudReady, listLink, mapLink, playerLink } from './cloud.js';
import { keepTrying } from './connection.js';
import { $ } from './elements.js';
import { loadList, openMyLists } from './list-data.js';
import { openListEditor } from './list-editor.js';
import { shareLink } from './menu.js';
import { followProgress, moveTo, readProgress } from './progress.js';
import { listAt } from './routes.js';
import { followUser, sessionOnceConnected } from './session.js';
import { showSite } from './site.js';

const here = listAt(location), key = keyIn(here), cards = $('maps'), params = new URLSearchParams(location.search);
let list, editor;

if (key && params.has('missing')) {
  failed('missing map');
  $('missing-map').hidden = false;
  moveTo(undefined, key);
}

function showAbout() {
  $('name').textContent = list.name;
  $('note').textContent = list.note ?? ''; $('note').hidden = !list.note;
  $('credit').hidden = !list.maker;
  if (list.maker) { $('maker').textContent = list.maker; $('maker').href = playerLink(list.makerAddress); }
  document.title = `${list.name} - Book of Nope`;
  history.replaceState(null, '', listLink(list.address));
}
function showPlay() {
  const first = cards.querySelector('[data-address]')?.dataset.address, { at } = readProgress(key), start = at ?? first;
  $('play').hidden = !first;
  $('play').textContent = at ? 'Carry on' : 'Play';
  if (first) $('play').href = mapLink(start, list.address);
}

async function load(cursor) {
  const found = await loadList(here, cursor);
  if (found && !list) { list = found; showAbout(); }
  if (!list) { failed('missing list'); $('name').textContent = 'Which list?'; $('missing').hidden = false; $('missing-map').hidden = true; }
  return found;
}
function card(map) {
  const item = mapCard(map, { list: list.address, beaten: () => readProgress(key).done });
  Object.assign(item.dataset, { page: map.page, address: map.address, title: map.title });
  return item;
}

showSite();
if (cloudReady) open(); else $('status').textContent = 'Lists aren’t open yet.';

async function open() {
  await showListing({
    load, card, place: cards, more: $('more'), status: $('status'), empty: 'There’s nothing to play in this list right now.',
    shown: () => { showPlay(); editor?.refresh(); },
  });
  followProgress(showPlay);
  $('about').hidden = !list;
  $('share-list').hidden = !list?.maker;
  $('share-list').addEventListener('click', () => shareLink(listLink(list.address), list.name));
  let player;
  followUser(await sessionOnceConnected(), async user => {
    // Signing in or out changes what a private list shows.
    if (player !== undefined) {
      if (editor || !list) { location.reload(); return; }
    }
    player = user;
    const mine = list && user && await keepTrying(openMyLists), own = mine && await keepTrying(() => mine.ask('own', { address: here }));
    if (own) editor = openListEditor({ list, own, mine, cards, card, showAbout, showPlay, editing: params.has('edit') });
  });
}
