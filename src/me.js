// The player's own page at `/me`: their name, the maps they are making and their lists. Guests see the maps in this browser.
import { api } from '../convex/_generated/api.js';
import { failed } from './analytics.js';
import { avatar } from './avatar.js';
import { card, listCard, showListing } from './cards.js';
import { cloudReady, errorText, listLink, mapLink, openPage, playerLink, viewLink } from './cloud.js';
import { copyLevel } from './copy.js';
import { packLevel, stringifyLevel } from './format.js';
import { loadYourLists, openMyLists } from './list-data.js';
import { say, shareLink } from './menu.js';
import { deviceNotebook, findPage, idOf, isBeaten, pageDraft, readNotebook, removeFromDevice, textOf, writeNotebook } from './notebook.js';
import { canEdit, roles } from './roles.js';
import { followUser, lastPlayer, openAs, openSession, refreshProfile, setName, signIn } from './session.js';
import { showSite } from './site.js';
import { newPageId } from './sync.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search), view = params.get('view') === 'lists' ? 'lists' : 'maps';
const editLink = id => `/editor/${id}`;
const pack = level => packLevel(level).buffer;
const remembered = lastPlayer();
let account = null, server = null;

showSite();
$(`${view}-tab`).setAttribute('aria-current', 'page');
$(`your-${view}`).hidden = false;
$('missing').hidden = !params.has('missing');
$('lists-tab').hidden = !cloudReady;

// Who this is.
function showWho(me) {
  $('face').replaceChildren(avatar(me?.key ?? '', 'large'));
  $('who').textContent = me?.name || (view === 'lists' ? 'Your lists' : 'Your levels');
  $('about').textContent = me?.joinedAt ? `Joined ${new Date(me.joinedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : '';
  $('rename').hidden = !me?.name; $('profile').hidden = !me?.name;
  if (me?.name) $('profile').href = playerLink(me.address);
  if (me && !me.name) openNaming('');
}
function openNaming(name) {
  $('naming-title').textContent = name ? 'Change your player name' : 'Choose a player name';
  $('player-name').value = name;
  $('naming-status').textContent = '';
  $('naming').hidden = false;
}
$('rename').addEventListener('click', () => { openNaming($('who').textContent); $('player-name').select(); });
$('naming').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('naming').querySelector('button');
  button.disabled = true;
  try { showWho(await setName($('player-name').value)); $('naming').hidden = true; say('Name saved.'); }
  catch (error) { $('naming-status').textContent = errorText(error); }
  button.disabled = false;
});

// Maps. The account's copy is shown, except where this browser holds changes that the account doesn't have yet.
let notebook = readNotebook(lastPlayer());
const store = () => writeNotebook(account, notebook, id => !!shared.find(({ page }) => page === id));
let shared = [];

async function confirmDelete(title, help) {
  const dialog = $('delete-dialog');
  $('delete-heading').textContent = `Delete “${title}”?`;
  $('delete-help').textContent = help;
  dialog.returnValue = '';
  dialog.showModal();
  await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
  return dialog.returnValue === 'delete';
}
// Runs what a menu item does, and says so when it fails.
const attempt = act => async () => { try { await act(); } catch (error) { failed('change map'); say(errorText(error)); } };

function mapState({ live, changed, unsent, beaten, inGame }) {
  if (unsent) return { text: 'Not saved yet' };
  if (inGame) return { text: changed ? 'Main game · Unpublished changes' : 'Main game', kind: 'live' };
  if (live) return { text: changed ? 'Unpublished changes' : 'Published', kind: 'live' };
  return beaten ? { text: '✓ Beaten, ready to publish', kind: 'good' } : { text: 'Draft' };
}

// `map` has the `id`, `level` and state of one of the player's maps, and `address` while it is published.
function yourCard(map) {
  const { id, level, address } = map, item = card({
    href: editLink(id), title: level.name, level, lines: [level.note], badge: mapState(map),
    menu: () => [
      { label: 'Edit', href: editLink(id) },
      ...address ? [{ label: 'Play', href: mapLink(address) }, { label: 'Share', act: () => shareLink(mapLink(address), level.name) }] : [],
      { label: 'Duplicate', act: attempt(() => duplicate(level, map.beaten)) },
      null,
      { label: 'Delete…', danger: true, act: attempt(() => remove(map, item)) },
    ],
  });
  item.dataset.id = id;
  item.dataset.title = level.name;
  return item;
}
const titles = () => [...$('maps').querySelectorAll('[data-title]')].map(({ dataset }) => dataset.title);
function addFirst(map) {
  $('maps').querySelector('.empty')?.remove();
  $('maps').prepend(yourCard(map));
}

async function duplicate(source, beaten) {
  const level = copyLevel(source, titles()), id = newPageId();
  if (account) await server.change('save', { page: id, data: pack(level), base: 0, beaten: !!beaten });
  else {
    notebook = readNotebook(null);
    notebook.pages.push(pageDraft(level, null, beaten, id));
    if (!store()) throw { data: 'This browser couldn’t save the copy.' };
  }
  addFirst({ id, level, beaten });
  say(`Duplicated ${source.name}.`);
}

async function remove({ id, level, live, unsaved, inGame }, item) {
  if (inGame) { say('This level is in the main game. Take it out in Admin first.'); return; }
  const help = account && !unsaved ? `${live ? 'Nobody will be able to play it any more. ' : ''}You can restore it from Trash for 30 days.` : 'It will be erased from this browser. You can’t undo this.';
  if (!await confirmDelete(level.name, help)) return;
  // The account may have a map that this browser never heard back about.
  if (account) await server.change('remove', { page: id });
  // An open notebook would otherwise bring the map back.
  notebook = readNotebook(account);
  const index = findPage(notebook.pages, id);
  if (index >= 0) { notebook.pages.splice(index, 1); store(); }
  item.remove();
  if (!$('maps').childElementCount) showEmpty();
  say(`Deleted ${level.name}.`);
  if (account) showOthers();
}
function showEmpty() {
  $('maps').replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No levels yet. Draw some floor, hide something nasty in it, and send it to a friend.' }));
}

const localMap = page => ({ id: idOf(page), level: page.level, beaten: isBeaten(page) });
const isUnsent = page => page.cloud.text !== textOf(page);

function showGuest() {
  const { made } = deviceNotebook();
  notebook = readNotebook(null);
  // Older notebooks have no IDs, and a map's address needs one.
  if (made.length) { notebook = { pages: made, active: 0, removed: [] }; store(); }
  $('status').textContent = '';
  if (made.length) $('maps').replaceChildren(...made.map(page => yourCard(localMap(page))).reverse()); else showEmpty();
}

async function loadYours(cursor) {
  const result = await server.ask('yours', { paginationOpts: { numItems: 24, cursor } });
  const { items, next } = openPage(result);
  const removed = new Set(notebook.removed);
  return { next, items: items.filter(({ page }) => !removed.has(page)).map(({ page, level, ...map }) => {
    const index = findPage(notebook.pages, page), local = notebook.pages[index], unsent = local && isUnsent(local) && textOf(local) !== stringifyLevel(level);
    return { ...map, id: page, level: unsent ? local.level : level, unsent };
  }) };
}

async function showMaps(mine) {
  await showListing({ load: loadYours, card: yourCard, place: $('maps'), more: $('more'), status: $('status'), what: 'load your maps' });
  // Maps that never reached the account, such as those from while it couldn't be reached.
  const saved = new Set([...mine.maps, ...mine.trash ?? []].map(({ page }) => page));
  for (const page of notebook.pages.filter(page => page.cloud.revision === 0 && isUnsent(page) && !saved.has(idOf(page)))) addFirst({ ...localMap(page), unsent: true, unsaved: true });
  if (!$('maps').childElementCount && !$('status').textContent) showEmpty();
}

// What else the account has: maps that others share with the player, and the ones in Trash.
function row(title, facts, ...buttons) {
  const item = document.createElement('li'), end = Object.assign(document.createElement('div'), { className: 'end' });
  end.append(...buttons);
  item.append(title, Object.assign(document.createElement('span'), { textContent: facts }), end);
  return item;
}
function action(text, label, act) {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: text, ariaLabel: label });
  button.addEventListener('click', async () => { button.disabled = true; await attempt(act)(); button.disabled = false; });
  return button;
}
async function showOthers(mine) {
  mine ??= await server.ask('mine');
  shared = mine.shared;
  $('shared').hidden = !shared.length;
  $('shared-maps').replaceChildren(...shared.map(({ page, title, role, owner }) => row(
    Object.assign(document.createElement('a'), { href: canEdit(role) ? editLink(page) : `${viewLink(page)}?draft=1`, textContent: title }),
    [roles[role], owner && `with ${owner}`].filter(Boolean).join(' · '),
    action('Leave', `Leave ${title}`, async () => {
      if (!confirm(`Leave “${title}”? An owner will need to share it with you again.`)) return;
      await server.change('leave', { page });
      await showOthers();
    }))));
  const trash = mine.trash ?? [];
  $('trash').hidden = !trash.length;
  $('trash-maps').replaceChildren(...trash.map(({ page, title, until }) => row(
    Object.assign(document.createElement('strong'), { textContent: title }), `Until ${new Date(until).toLocaleDateString()}`,
    action('Restore', `Restore ${title}`, async () => { await server.change('restore', { page }); location.reload(); }))));
}

// Maps that were made here before signing in stay in this browser until the player adds them to the account.
async function moveToAccount(pages) {
  try {
    for (const page of pages) {
      const level = copyLevel(page.level, titles()), id = newPageId(), beaten = isBeaten(page);
      await server.change('save', { page: id, data: pack(level), base: 0, beaten });
      removeFromDevice([page]);
      addFirst({ id, level, beaten });
    }
  } finally { showDevice(); }
  say(pages.length === 1 ? 'Added to your account.' : `Added ${pages.length} levels to your account.`);
}
function showDevice() {
  const { made } = deviceNotebook();
  let moving = false;
  // One press at a time, so that no map is added twice.
  const add = pages => { if (!moving) { moving = true; attempt(() => moveToAccount(pages))(); } };
  $('device').hidden = !made.length;
  $('add-all').hidden = made.length < 2;
  $('add-all').onclick = () => add(made);
  $('device-maps').replaceChildren(...made.map(page => {
    const { level } = page;
    const item = card({ href: '#', title: level.name, level, badge: { text: 'Only in this browser' }, menu: () => [
      { label: 'Add to your account', act: () => add([page]) },
      { label: 'Delete…', danger: true, act: async () => {
        if (!await confirmDelete(level.name, 'It will be erased from this browser. You can’t undo this.')) return;
        removeFromDevice([page]); showDevice();
      } },
    ] });
    for (const link of item.querySelectorAll('a')) link.addEventListener('click', event => { event.preventDefault(); add([page]); });
    return item;
  }));
}

async function showLists() {
  const mine = await openMyLists(), form = $('new-list');
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try { location.assign(`${listLink(await mine.change('create', { name: $('list-name').value }))}?edit=1`); }
    catch (error) { failed('make list'); $('new-status').textContent = errorText(error); }
    button.disabled = false;
  });
  await showListing({
    card: list => listCard({ ...list, maker: null }), place: $('lists'), more: $('more-lists'), status: $('lists-status'),
    load: cursor => loadYourLists(mine, cursor), empty: 'No lists yet. Put levels that go together in one, and play them in a row.',
  });
}

async function show(user) {
  account = user;
  $('guest').hidden = !!user || !cloudReady;
  if (!user) {
    showWho(null);
    if (view === 'maps') showGuest(); else $('lists-status').textContent = 'Sign in to make lists of levels, your own and other people’s.';
    return;
  }
  notebook = readNotebook(user);
  server = await openAs(api.maps);
  const named = refreshProfile().then(showWho);
  if (view === 'lists') await showLists();
  else {
    showDevice();
    const mine = await server.ask('mine');
    await Promise.all([showMaps(mine), showOthers(mine)]);
  }
  await named;
}

// Going back can bring this page as it was, without what changed since.
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
$('sign-in').addEventListener('click', () => signIn('own page'));
showWho(null);
if (!cloudReady) show(null);
else {
  if (!remembered) show(null);
  openSession().then(clerk => {
    let player;
    followUser(clerk, user => {
      if (player !== undefined || user && !$('guest').hidden) { location.reload(); return; }
      player = user;
      if (user || remembered) show(user).catch(error => { $('status').textContent = $('lists-status').textContent = errorText(error); });
    });
  }).catch(() => {
    // Without sign-in, the maps that this browser has can still be opened.
    if (!remembered) return;
    account = remembered;
    $('maps').replaceChildren(...notebook.pages.filter(page => !page.cloud.placeholder || isUnsent(page)).map(page => yourCard({ ...localMap(page), unsent: isUnsent(page) })));
    $('status').textContent = $('lists-status').textContent = 'Your account couldn’t be reached. These are the levels in this browser.';
  });
}
