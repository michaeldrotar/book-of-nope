// The gallery at `/maps`, and one player's maps and lists at `/players/<key>-<name>`.
import '@fontsource/caveat/latin-700.css';
import './home.css';
import { showAddToList } from './add-to-list.js';
import { failed } from './analytics.js';
import { addTool, listCard, mapCard, showListing } from './cards.js';
import { cloudReady, loadAppearances, loadGallery, playerLink, showLink } from './cloud.js';
import { loadLists } from './list-data.js';
import { findPlayers } from './player-search.js';
import { playerAt } from './routes.js';
import { showSite } from './site.js';

const $ = id => document.getElementById(id);
const status = $('status'), player = playerAt(location);

function publishedMap(map) {
  const item = mapCard(map);
  addTool(item, '+ Add to list', `Add ${map.title} to a list`, () => showAddToList(map));
  return item;
}

function showName(name) {
  $('player').textContent = name;
  $('player-replays').hidden = !$('missing').hidden;
  $('player-replays').href = '/replays?' + new URLSearchParams({ view: 'public', player: name });
  document.title = `${name} — Margin of Error`;
}

async function loadMaps(cursor) {
  const gallery = await loadGallery(cursor, player);
  if (!gallery) { failed('missing player'); $('missing').hidden = false; showName('Who’s that?'); }
  else if (player) { showName(gallery.name); showLink(playerLink(gallery.address)); }
  return gallery;
}

async function loadTheirLists(cursor) {
  const lists = await loadLists(cursor, player);
  if (lists?.items.length) $('their-lists').hidden = false;
  return lists;
}

showSite();
if (!player) $('missing').hidden = !new URLSearchParams(location.search).has('missing');
if (!$('missing').hidden) failed('missing map');
if (cloudReady) {
  if (!player) {
    $('player-search').hidden = false;
    findPlayers($('player-name'), $('player-results'), ({ name, address }) =>
      Object.assign(document.createElement('a'), { textContent: name, href: playerLink(address) }));
  }
  const uncredited = card => item => card({ ...item, maker: null });
  showListing({
    load: loadMaps, what: 'load gallery', card: player ? uncredited(publishedMap) : publishedMap, place: $('maps'), more: $('more'), status,
    empty: player ? '' : 'Nobody has published a map yet. Yours could be the first.',
  });
  if (player) for (const kind of ['owned', 'credited']) {
    showListing({
      load: async cursor => {
        const result = await loadAppearances(player, kind, cursor);
        if (result?.items.length) $(`their-${kind}`).hidden = false;
        return result;
      },
      card: publishedMap, place: $(kind), more: $(`more-${kind}`), status: $(`${kind}-status`), empty: '',
    });
  }
  if (player) showListing({ load: loadTheirLists, card: uncredited(listCard), place: $('lists'), more: $('more-lists'), status: $('lists-status'), empty: '' });
} else status.textContent = 'The gallery isn’t open yet.';
