// The owner's page at `/admin`, and one player at `/admin?player=<name or key>`. The server answers nobody else, so this file holds nothing private.
import './admin.css';
import { api } from '../convex/_generated/api.js';
import { addTool, card } from './cards.js';
import { cloudReady, errorText, listLink, mapLink, openMap } from './cloud.js';
import { $, ask, make, makeButton } from './elements.js';
import { followUser, openAs, openSession, signIn } from './session.js';
import { showSite } from './site.js';
import { sortByDragging } from './sorting.js';

const status = $('status');
// Convex's free plan holds this much in all.
const DATABASE = 500 * 1024 * 1024;
const COUNTED = { maps: 'Levels', lists: 'Lists', replays: 'Replays', bytes: 'Storage' };

const size = bytes => bytes < 1000 ? `${bytes} B` : bytes < 1e6 ? `${Math.round(bytes / 1024)} KB` : `${Number((bytes / 1024 / 1024).toFixed(1))} MB`;
const some = (count, one, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const day = time => new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });
const nameOf = ({ name, you, address }) => (name ?? `No name yet (${address})`) + (you ? ' — you' : '');

function fact(label, value, note, full) {
  const detail = make('dd', { className: full ? 'full' : '' }, value);
  if (note) detail.append(make('small', {}, note));
  return make('div', {}, make('dt', {}, label), detail);
}
// How much is used out of a limit, with a bar.
function used(label, count, limit, show = String) {
  const item = fact(label, show(count), `of ${show(limit)}`, count >= limit * .8);
  item.querySelector('dd').append(make('meter', { max: limit, value: count, ariaLabel: `${label} used` }));
  return item;
}

// Asks first, and gives what was chosen or null.
async function confirm({ heading, text, yes, hide = false }) {
  $('confirm-heading').textContent = heading; $('confirm-text').textContent = text; $('confirm-yes').textContent = yes;
  $('hide-choice').hidden = !hide; $('hide-too').checked = false;
  return await ask($('confirm')) ? { hide: $('hide-too').checked } : null;
}
// Runs a change and shows the page as it is afterwards.
async function change(act, done, reload) {
  status.textContent = 'One moment…';
  try { await act(); await reload(); status.textContent = done; }
  catch (error) { status.textContent = errorText(error); }
}

// The maps of the main game. They are published maps of the owner's own, so they are changed in the editor, and here they are put in order.
async function openGame() {
  const game = await openAs(api.game), place = $('game');
  let maps = [], saving = Promise.resolve();
  const act = (name, details, done) => saving = saving.then(async () => {
    status.textContent = 'Saving…';
    try { await game.change(name, details); status.textContent = done; }
    catch (error) { status.textContent = errorText(error); }
    await show();
  });
  function gameCard(map, index) {
    const { level: { name }, id, page, address, changed } = map;
    const item = card({
      href: `/editor/${page}`, title: `${index + 1}. ${name}`, level: map.level, badge: changed && { text: 'Unpublished changes', kind: 'live' },
      menu: () => [{ label: 'Edit', href: `/editor/${page}` }, { label: 'Play', href: `/play/${id}` }, { label: 'Open its own page', href: mapLink(address) }],
    });
    item.dataset.id = id;
    const to = (text, direction, other) => { addTool(item, text, `Move ${direction}: ${name}`, () => act('move', { level: id, to: other.id }, 'Moved.')).disabled = !other; };
    to('←', 'earlier', maps[index - 1]);
    to('→', 'later', maps[index + 1]);
    const remove = addTool(item, 'Take out', `Take ${name} out of the main game`, async () => {
      if (await confirm({ heading: `Take ${name} out of the main game?`, text: 'It stays in your account and stays published. Players keep their progress on the other levels.', yes: 'Take out' })) act('remove', { level: id }, `${name} is out of the main game.`);
    });
    remove.classList.add('danger');
    remove.disabled = maps.length === 1;
    return item;
  }
  async function show() {
    const { levels, others, most } = await game.ask('manage');
    maps = levels.map(({ level: id, ...map }) => ({ id, ...openMap(map) }));
    $('game-about').textContent = maps.length
      ? `${maps.length} of up to ${most} levels, in the order that players meet them. Edit one like any other level, and publish it to change the game. Drag a level to move it.`
      : 'The game plays the levels that come with the site until you add one of your own.';
    place.replaceChildren(...maps.map(gameCard));
    $('add-to-game').hidden = !others.length || maps.length >= most;
    $('game-others').replaceChildren(...others.map(({ page, title }) => new Option(title, page)));
  }
  sortByDragging(place, { ready: () => maps.length > 1, moved: (item, to) => act('move', { level: item.dataset.id, to: to.dataset.id }, 'Moved.') });
  $('add-to-game').addEventListener('submit', event => { event.preventDefault(); act('add', { page: $('game-others').value }, 'Added at the end of the game.'); });
  await show();
}

// What players reported, which shows only when there is something. Unpublishing a level also closes its reports.
async function openReports(owner) {
  const server = await openAs(api.reports);
  const link = person => person ? make('a', { href: `/admin?player=${person.address}` }, person.name ?? `no name yet (${person.address})`) : 'a deleted account';
  async function show() {
    const levels = await server.ask('open');
    $('reported').hidden = !levels.length;
    $('reports').replaceChildren(...levels.map(({ page, address, title, maker, inGame, reports }) => {
      const unpublish = makeButton('Unpublish', async () => {
        if (await confirm({ heading: `Unpublish ${title}?`, text: 'It goes back to being a private level. Unless you block them, its maker can publish it again.', yes: 'Unpublish' })) change(() => owner.change('takeDown', { kind: 'map', address }), `${title} is gone from the site.`, show);
      }, { ariaLabel: `Unpublish ${title}`, className: 'danger', disabled: inGame, title: inGame ? 'Take it out of the main game first.' : '' });
      const keep = makeButton('It’s fine', () => change(() => server.change('dismiss', { page }), `The reports of ${title} are closed.`, show), { ariaLabel: `${title} is fine` });
      return make('li', {}, make('a', { href: mapLink(address) }, title), make('span', {}, 'by ', link(maker)), make('div', { className: 'end' }, keep, unpublish),
        make('ul', {}, ...reports.map(({ at, reason, by }) => make('li', {}, `“${reason}”`, make('span', {}, link(by), ` · ${day(at)}`)))));
    }));
  }
  await show();
}

async function openSite(owner) {
  async function show() {
    const { totals, paused, abandoned = [] } = await owner.ask('overview');
    $('abandoned').hidden = !abandoned.length;
    $('abandoned-maps').replaceChildren(...abandoned.map(({ page, title, address, trashed }) =>
      make('li', {}, address ? make('a', { href: mapLink(address) }, title) : trashed ? 'In Trash' : 'Private draft', make('span', {}, page))));
    const { players, near, blocked, maps, published, lists, publishedLists, replays, bytes } = totals;
    $('totals').replaceChildren(
      fact('Players', players.toLocaleString(), `${near} near a limit · ${blocked} blocked`, near > 0),
      fact('Levels', maps.toLocaleString(), `${published.toLocaleString()} published`),
      fact('Lists', lists.toLocaleString(), `${publishedLists.toLocaleString()} published`),
      fact('Replays', replays.toLocaleString()),
      used('Storage', bytes, DATABASE, size),
    );
    $('saving').textContent = paused ? 'Saving is paused. Nobody can save, publish or upload. Everyone can still play and draw on their own device.' : 'Players can save, publish and upload.';
    $('pause').textContent = paused ? 'Resume saving' : 'Pause all saving';
    $('pause').onclick = async () => {
      if (!paused && !await confirm({ heading: 'Pause all saving?', text: 'Nobody can save, publish or upload until you resume. Work stays on each player’s device, and is sent once you resume.', yes: 'Pause saving' })) return;
      change(() => owner.change('pause', { paused: !paused }), paused ? 'Saving is on again.' : 'Saving is paused.', show);
    };
  }
  await Promise.all([show(), openReports(owner), openGame()]);
  $('site').hidden = $('links').hidden = false;
  status.textContent = '';

  let sort = 'fullest', cursor = null, turn = 0;
  async function list() {
    const mine = ++turn;
    $('more').disabled = true;
    try {
      const { page, isDone, continueCursor } = await owner.ask('players', { sort, paginationOpts: { numItems: 50, cursor } });
      if (mine !== turn) return;
      if (!cursor) $('players').replaceChildren();
      cursor = continueCursor;
      $('players').append(...page.map(player => {
        const { maps, published, lists, replays, bytes, near, blockedAt, joinedAt, address } = player;
        const facts = [`${some(maps, 'level')}, ${published} public`, some(lists, 'list'), some(replays, 'replay'), size(bytes), `joined ${day(joinedAt)}`].join(' · ');
        const item = make('li', {}, make('a', { href: `/admin?player=${address}` }, nameOf(player)), make('span', {}, facts));
        if (near.length) item.append(make('span', { className: 'full' }, `Near a limit: ${near.map(name => COUNTED[name].toLowerCase()).join(', ')}`));
        if (blockedAt) item.append(make('span', { className: 'full' }, 'Blocked'));
        return item;
      }));
      $('players-status').textContent = $('players').childElementCount ? '' : sort === 'blocked' ? 'Nobody is blocked.' : 'Nobody has saved anything yet.';
      $('more').hidden = isDone;
    } catch (error) { if (mine === turn) $('players-status').textContent = errorText(error); }
    $('more').disabled = false;
  }
  $('more').addEventListener('click', list);
  $('sorts').addEventListener('click', ({ target }) => {
    if (!target.value) return;
    for (const button of $('sorts').children) button.ariaPressed = String(button === target);
    sort = target.value; cursor = null;
    list();
  });
  await list();
}

async function openPlayer(owner, address) {
  $('back').hidden = false;
  async function show() {
    const player = await owner.ask('player', { address });
    $('player').hidden = !player;
    if (!player) { status.textContent = `Nobody goes by “${address}”.`; return; }
    const { id, limits, account, joinedAt, blockedAt, published, publishedLists, publicMaps, privateMaps, publicLists, privateLists, onlineReplays } = player, name = nameOf(player);
    // A new name changes the address, and the key in it stays.
    address = player.address;
    $('heading').textContent = name; document.title = `${name} - Admin`;
    $('about').textContent = [player.name ? null : 'Hasn’t chosen a name', `Joined ${day(joinedAt)}`, blockedAt && `Blocked ${day(blockedAt)}`, `Clerk ID ${account}`].filter(Boolean).join(' · ');
    $('usage').replaceChildren(...Object.entries(COUNTED).map(([kind, label]) => used(label, player[kind], limits[kind], kind === 'bytes' ? size : undefined)));
    $('block').hidden = !!blockedAt; $('unblock').hidden = !blockedAt;
    $('hide').hidden = !blockedAt || !published && !publishedLists;
    const block = hide => change(() => owner.change('block', { player: id, hide }), hide ? 'Blocked, and their levels and lists are being unpublished.' : 'Blocked.', show);
    $('block').onclick = async () => {
      const chosen = await confirm({ heading: `Block ${name}?`, text: 'They can’t save, publish or upload. They can still play, and open or delete what they have.', yes: 'Block', hide: true });
      if (chosen) block(chosen.hide);
    };
    $('hide').onclick = async () => { if (await confirm({ heading: 'Unpublish everything?', text: 'Their levels and lists go back to being private. If you unblock them, they have to publish each one again.', yes: 'Unpublish' })) block(true); };
    $('unblock').onclick = () => change(() => owner.change('unblock', { player: id }), 'Unblocked.', show);

    $('private-maps').textContent = `${some(privateMaps.count, 'private level')}${privateMaps.count ? `, ${size(privateMaps.bytes)}` : ''}`;
    $('private-lists').textContent = some(privateLists, 'private list');
    $('no-replays').textContent = onlineReplays.length ? '' : 'No replays online';
    const rows = (place, kind, items, link, facts, text, yes) => $(place).replaceChildren(...items.map(item => {
      const title = item.title ?? item.address, takeDown = async () => {
        if (await confirm({ heading: `${yes} ${title}?`, text, yes })) change(() => owner.change('takeDown', { kind, address: item.address }), `${title} is gone from the site.`, show);
      };
      return make('li', {}, make('a', { href: link(item.address) }, title), make('span', {}, facts(item)), makeButton(yes, takeDown, { ariaLabel: `${yes} ${title}` }));
    }));
    rows('maps', 'map', publicMaps, address => mapLink(address), ({ bytes, publishedAt }) => `${size(bytes)} · published ${day(publishedAt)}`, 'It goes back to being a private level. Unless you block them, its maker can publish it again.', 'Unpublish');
    rows('lists', 'list', publicLists, listLink, ({ count, publishedAt }) => `${some(count, 'level')} · published ${day(publishedAt)}`, 'It goes back to being private. Unless you block them, its maker can publish it again.', 'Unpublish');
    rows('replays', 'replay', onlineReplays, address => `/replays/${address}`, ({ bytes, publishedAt }) => `${size(bytes)} · shared ${day(publishedAt)}`, 'Its link stops working. This can’t be undone.', 'Delete');
    status.textContent = '';
  }
  await show();
}

// What someone pasted or typed: a name, a key, or a link that ends in one.
function askedFor() {
  const text = new URLSearchParams(location.search).get('player')?.trim();
  return text && decodeURIComponent(text.replace(/[?#].*$/, '').match(/\/players\/([^/]+)/)?.[1] ?? encodeURIComponent(text));
}

// The page stays hidden until the server answers, which it only does for the owner. To anyone else it looks like Vercel's answer for an address with nothing there.
// A copy on this computer says what is missing instead.
function close(text, ...next) {
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { document.body.hidden = $('links').hidden = false; status.replaceChildren(text, ...next); }
  else document.documentElement.innerHTML = '<head><meta name="color-scheme" content="light dark"></head><body><pre style="white-space: pre-wrap">The page could not be found\n\nNOT_FOUND</pre></body>';
}

showSite();
if (!cloudReady) close('Accounts aren’t set up here.');
else openSession().then(clerk => {
  let player;
  followUser(clerk, async user => {
    if (player !== undefined) { location.reload(); return; }
    player = user;
    if (!user) return close('Sign in with the owner’s account. ', make('button', { type: 'button', className: 'primary', onclick: () => signIn('admin') }, 'Sign in'));
    try {
      const { ask, change } = await openAs(api.admin), address = askedFor();
      const owner = { change, ask: async (...question) => { const answer = await ask(...question); document.body.hidden = false; return answer; } };
      await (address ? openPlayer(owner, address) : openSite(owner));
    } catch (error) { close(errorText(error)); }
  });
}).catch(() => close('Sign-in could not load. Reload the page to try again.'));
