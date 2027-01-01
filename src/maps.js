// The gallery at `/levels`, and one player's maps and lists at `/players/<key>-<name>`.
import { failed, track } from './analytics.js';
import { avatar } from './avatar.js';
import { listCard, mapCard, showListing } from './cards.js';
import { cloudReady, loadAppearances, loadGallery, loadSorted, playerLink, showLink } from './cloud.js';
import { $, make } from './elements.js';
import { loadLists } from './list-data.js';
import { shareLink } from './menu.js';
import { findPlayers } from './player-search.js';
import { beatenMaps } from './progress.js';
import { playerAt } from './routes.js';
import { lastPlayer, openProfile } from './session.js';
import { showSite } from './site.js';

const status = $('status'), player = playerAt(location), params = new URLSearchParams(location.search);
// How the gallery is sorted: `/levels` has the newest first, `?sort=players` and the like go by how much they get played, and `&period=week` counts
// only this week. `facts` says on a card what it goes by.
const count = (number, one, many) => `${number.toLocaleString()} ${number === 1 ? one : many}`;
const SORTS = {
  new: {},
  players: { about: 'Played by the most people.', facts: ({ players }) => count(players, 'player', 'players') },
  tries: { about: 'Tried the most times, by everyone together.', facts: ({ tries }) => count(tries, 'try', 'tries') },
  wins: { about: 'Beaten the most times, by everyone together.', facts: ({ wins }) => count(wins, 'win', 'wins') },
  hardest: { about: 'The smallest share of tries make it to the door.', facts: ({ tries, wins }) => `${count(wins, 'win', 'wins')} in ${count(tries, 'try', 'tries')}` },
};
const sort = Object.hasOwn(SORTS, params.get('sort')) ? params.get('sort') : 'new', period = sort !== 'new' && params.get('period') === 'week' ? 'week' : 'all';
const sortedBy = (sort, period) => `/levels?${new URLSearchParams({ sort, ...(period === 'week' && { period }) })}`;
const publishedMap = map => mapCard(map, { beaten: beatenMaps, facts: map.counts && SORTS[sort].facts(map.counts) });

let shownPlayer;
function showPlayer({ name, address }) {
  if (shownPlayer) return;
  shownPlayer = address;
  $('player').textContent = name;
  $('face').replaceWith(avatar(address, 'large'));
  $('player-replays').href = '/replays?' + new URLSearchParams({ view: 'public', player: name });
  $('share-player').addEventListener('click', () => shareLink(playerLink(address), name));
  $('player-actions').hidden = false;
  document.title = `${name} - Book of Nope`;
  showLink(playerLink(address));
  if (lastPlayer()) openProfile().then(me => { $('edit-profile').hidden = me?.address !== address; }).catch(() => {});
}

async function loadMaps(cursor) {
  const gallery = await (!player && sort !== 'new' ? loadSorted(sort, period) : loadGallery(cursor, player));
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
if (!player) $('missing').hidden = !params.has('missing');
if (!$('missing').hidden) failed('missing map');
if (cloudReady) {
  if (!player) {
    $('player-search').hidden = $('sorts').hidden = false;
    $(`sort-${sort}`).ariaCurrent = 'page';
    if (sort !== 'new') {
      $('about').textContent = SORTS[sort].about;
      $('periods').hidden = false;
      $(`period-${period}`).ariaCurrent = 'page';
      for (const name of ['week', 'all']) $(`period-${name}`).href = sortedBy(sort, name);
      for (const name of Object.keys(SORTS)) if (name !== 'new') $(`sort-${name}`).href = sortedBy(name, period);
    }
    // Which order people look at, and whether it gets them to play something.
    track('levels_shown', { sort, period });
    $('maps').addEventListener('click', ({ target }) => {
      const card = target.closest('.card');
      if (card && target.closest('a')?.href === card.querySelector('a').href) track('level_picked', { sort, period, place: [...$('maps').children].indexOf(card) + 1 }, { leaving: true });
    });
    findPlayers($('player-name'), $('player-results'), ({ name, address }) => make('a', { href: playerLink(address) }, avatar(address, 'small'), name));
  }
  const theirMap = map => mapCard(map, { mine: true, beaten: beatenMaps });
  showListing({
    load: loadMaps, what: 'load gallery', card: player ? theirMap : publishedMap, place: $('maps'), more: $('more'), status,
    empty: player ? 'No published levels yet.' : period === 'week' ? make('span', {}, 'Nobody has played a level this week yet. ', make('a', { href: sortedBy(sort, 'all') }, 'See all time'))
      : sort === 'hardest' ? 'Nobody has tried a level yet.' : 'Nobody has published a level yet. Yours could be the first.',
  });
  if (player) {
    for (const kind of ['owned', 'credited']) section(kind, publishedMap, cursor => loadAppearances(player, kind, cursor));
    section('lists', list => listCard({ ...list, maker: null }), cursor => loadLists(cursor, player));
  }
} else status.textContent = 'The gallery isn’t open yet.';
