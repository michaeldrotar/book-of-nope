// The gallery at `/levels`, and one player's maps and lists at `/players/<key>-<name>`.
import { failed } from './analytics.js';
import { avatar } from './avatar.js';
import { listCard, mapCard, showListing } from './cards.js';
import { cloudReady, loadAppearances, loadGallery, playerLink, showLink } from './cloud.js';
import { loadLists } from './list-data.js';
import { shareLink } from './menu.js';
import { findPlayers } from './player-search.js';
import { beatenMaps } from './progress.js';
import { playerAt } from './routes.js';
import { lastPlayer, openProfile } from './session.js';
import { showSite } from './site.js';

const $ = id => document.getElementById(id);
const status = $('status'), player = playerAt(location), beaten = beatenMaps();
const publishedMap = map => mapCard(map, { finished: beaten.has(map.page) });

let shownPlayer;
function showPlayer({ name, address }) {
  if (shownPlayer) return;
  shownPlayer = address;
  $('player').textContent = name;
  $('face').replaceWith(avatar(address, 'large'));
  $('player-replays').href = '/replays?' + new URLSearchParams({ view: 'public', player: name });
  $('share-player').addEventListener('click', () => shareLink(playerLink(address), name));
  $('player-actions').hidden = false;
  document.title = `${name} — Margin of Error`;
  showLink(playerLink(address));
  if (lastPlayer()) openProfile().then(me => { $('edit-profile').hidden = me?.address !== address; }).catch(() => {});
}

async function loadMaps(cursor) {
  const gallery = await loadGallery(cursor, player);
  if (!gallery) { failed('missing player'); $('missing').hidden = false; $('player').textContent = 'Who’s that?'; }
  else if (player) showPlayer(gallery);
  return gallery;
}

// A part of a player's page that only shows up when there is something in it.
function section(kind, card, load) {
  showListing({
    load: async cursor => {
      const result = await load(cursor);
      if (result?.items.length) $(`their-${kind}`).hidden = false;
      return result;
    },
    card, place: $(kind), more: $(`more-${kind}`), status: $(`${kind}-status`),
  });
}

showSite();
if (!player) $('missing').hidden = !new URLSearchParams(location.search).has('missing');
if (!$('missing').hidden) failed('missing map');
if (cloudReady) {
  if (!player) {
    $('player-search').hidden = false;
    findPlayers($('player-name'), $('player-results'), ({ name, address }) => {
      const link = Object.assign(document.createElement('a'), { href: playerLink(address) });
      link.append(avatar(address, 'small'), name);
      return link;
    });
  }
  const theirMap = map => mapCard(map, { mine: true, finished: beaten.has(map.page) });
  showListing({
    load: loadMaps, what: 'load gallery', card: player ? theirMap : publishedMap, place: $('maps'), more: $('more'), status,
    empty: player ? 'No published levels yet.' : 'Nobody has published a level yet. Yours could be the first.',
  });
  if (player) {
    for (const kind of ['owned', 'credited']) section(kind, publishedMap, cursor => loadAppearances(player, kind, cursor));
    section('lists', list => listCard({ ...list, maker: null }), cursor => loadLists(cursor, player));
  }
} else status.textContent = 'The gallery isn’t open yet.';
