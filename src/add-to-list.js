// The dialog that puts a map in the player's lists. The game and the listings of maps both open it.
import './add-to-list.css';
import { failed } from './analytics.js';
import { errorText, listLink } from './cloud.js';
import { COMES_BACK, keepTrying, noConnection } from './connection.js';
import { make } from './elements.js';
import { openMyLists } from './list-data.js';
import { followUser, sessionOnceConnected, signIn } from './session.js';

const dialog = make('dialog', { 'aria-labelledby': 'list-heading', innerHTML: `
  <h2 id="list-heading">Add to list</h2>
  <p id="list-map"></p>
  <ul id="my-lists" class="my-lists"></ul>
  <form id="new-list" class="new-list" hidden><label class="field">New list<input id="new-list-name" maxlength="60" autocomplete="off" placeholder="Give it a name" required></label></form>
  <p id="list-status" role="status"></p>
  <form method="dialog" class="actions">
    <button>Close</button>
    <button type="button" id="list-sign-in" class="primary" hidden>Sign in</button>
    <button form="new-list" id="create-list" class="primary" hidden>Make list</button>
  </form>` });
document.body.append(dialog);

const $ = id => dialog.querySelector(`#${id}`);
const status = $('list-status'), rows = $('my-lists'), form = $('new-list'), create = $('create-list'), signInButton = $('list-sign-in');
// Signing in can leave this site and come back, and then the dialog opens again for the same map.
const WANTED = 'margin-of-error:add-to-list';
let map, mine = null;

function row({ address, name, has, published }) {
  const box = make('input', { type: 'checkbox', checked: has });
  box.addEventListener('change', async () => {
    box.disabled = true;
    status.textContent = '';
    try {
      await mine.change(box.checked ? 'add' : 'removeMap', { address, page: map.page });
      status.textContent = box.checked ? `Added to “${name}”.` : `Removed from “${name}”.`;
    } catch (error) { failed('add to list'); box.checked = !box.checked; status.textContent = errorText(error); }
    box.disabled = false;
    box.focus();
  });
  return make('li', {}, make('label', {}, box, name), ...published ? [] : [make('small', {}, 'Private')], make('a', { href: listLink(address), ariaLabel: `Open ${name}` }, 'Open'));
}

// `wanted` is the map's `page` and `title`.
export async function showAddToList(wanted) {
  if (dialog.open) return;
  const asked = map = { page: wanted.page, title: wanted.title };
  $('list-map').textContent = `“${map.title}”`;
  form.hidden = create.hidden = signInButton.hidden = true;
  rows.replaceChildren();
  status.textContent = 'Loading…';
  dialog.showModal();
  try {
    const lists = await keepTrying(async () => {
      if (!dialog.open || map !== asked) return null;
      mine = await openMyLists();
      return mine ? mine.ask('around', { page: map.page }) : [];
    }, () => { if (map === asked) status.textContent = noConnection(COMES_BACK); });
    if (!lists || map !== asked) return;
    signInButton.hidden = !!mine;
    if (!mine) { status.textContent = 'Sign in to make lists of levels, your own and other people’s.'; return; }
    rows.replaceChildren(...lists.map(row));
    form.hidden = create.hidden = false;
    status.textContent = '';
  } catch (error) { status.textContent = errorText(error); }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const name = $('new-list-name').value.trim();
  create.disabled = true;
  status.textContent = 'Making the list…';
  try {
    const address = await mine.change('create', { name, page: map.page });
    rows.prepend(row({ address, name, has: true, published: false }));
    $('new-list-name').value = '';
    status.textContent = `Added to “${name}”. Only you can see it until you publish it.`;
  } catch (error) { failed('make list'); status.textContent = errorText(error); }
  create.disabled = false;
});

async function reopenOnceSignedIn() {
  followUser(await sessionOnceConnected(), user => {
    const wanted = user && JSON.parse(sessionStorage.getItem(WANTED));
    if (!wanted) return;
    sessionStorage.removeItem(WANTED);
    showAddToList(wanted);
  });
}
signInButton.addEventListener('click', () => {
  sessionStorage.setItem(WANTED, JSON.stringify({ ...map, from: location.pathname }));
  dialog.close();
  signIn('add to list');
  reopenOnceSignedIn();
});
if (JSON.parse(sessionStorage.getItem(WANTED))?.from === location.pathname) reopenOnceSignedIn();
