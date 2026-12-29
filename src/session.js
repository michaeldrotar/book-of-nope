// Who is signed in, on every page. It loads in the background, so pages show up without waiting for it.
import './profile.css';
import { api } from '../convex/_generated/api.js';
import { pageAt } from './routes.js';
import { ConvexHttpClient } from 'convex/browser';
import { failed, setSignedIn, track } from './analytics.js';
import { cloudReady, databaseUrl, errorText, playerLink } from './cloud.js';

const ACCOUNT = 'margin-of-error:account';
// The player who was signed in here last, for what shows before Clerk has loaded.
export const lastPlayer = () => cloudReady ? localStorage.getItem(ACCOUNT) : null;

// Every Stay Put Games site signs in through this script. The strip at the top of a page uses it too, so Clerk loads once.
const loadStudio = () => import(/* @vite-ignore */ 'https://www.stayputgames.com/account/session.js');
export const openSession = async () => (await loadStudio()).openSession();

// Asks and changes things as the signed-in player, with one file's worth of the database's `functions`. Gives null when nobody is signed in.
export async function openAs(functions) {
  const { session } = await openSession();
  if (!session) return null;
  // A pass lasts a minute, so each request gets a fresh one.
  const send = async (kind, name, details) => {
    const client = new ConvexHttpClient(databaseUrl);
    client.setAuth(await session.getToken());
    return client[kind](functions[name], details);
  };
  return { ask: (name, details = {}) => send('query', name, details), change: (name, details = {}) => send('mutation', name, details), act: (name, details) => send('action', name, details) };
}

// Calls `onUser` with the ID of whoever is signed in, or null, now and on every change.
export function followUser(clerk, onUser) {
  let user;
  const update = () => {
    const next = clerk.user?.id ?? null;
    // Clerk leaves the user undefined while it switches from one to the other.
    if (clerk.user === undefined || next === user) return;
    user = next;
    onUser(user);
  };
  clerk.addListener(update);
  update();
}

// `from` is what the player was doing.
export async function signIn(from) {
  track('sign_in_opened', { from });
  (await loadStudio()).signIn();
}

// Pages without the strip have a button of their own.
let accountButton;
export async function linkOwnPage() {
  const profile = await (await openAs(api.maps))?.ask('myProfile');
  const items = [[profile ? 'Change player name' : 'Set player name', '✎', () => chooseName(profile?.name)]];
  if (profile) items.push(['Your player page', '↗', playerLink(profile.address)]);
  if (!accountButton) return addToStrip(items);
  const customMenuItems = items.map(([label, glyph, action]) => ({
    label, onClick: typeof action === 'string' ? () => location.assign(action) : action,
    mountIcon: icon => { icon.textContent = glyph; icon.ariaHidden = 'true'; }, unmountIcon() {},
  }));
  (await openSession()).mountUserButton(accountButton, { customMenuItems });
}
function addToStrip(items) {
  const strip = document.querySelector('stay-put-header');
  for (const old of strip.querySelectorAll('[slot=menu]')) old.remove();
  strip.append(...items.map(([label, , action]) => {
    const item = document.createElement(typeof action === 'string' ? 'a' : 'button');
    item.slot = 'menu'; item.textContent = label;
    if (typeof action === 'string') item.href = action; else { item.type = 'button'; item.onclick = action; }
    return item;
  }));
}

export function chooseName(name = '', onSaved) {
  const dialog = document.createElement('dialog');
  dialog.className = 'player-name';
  dialog.setAttribute('aria-labelledby', 'name-heading');
  dialog.innerHTML = `
    <form>
      <h2 id="name-heading">Your public name</h2>
      <p>People can find your profile and share maps with you by this name. It appears on leaderboards and on the maps and lists you publish.</p>
      <label>Player name<input maxlength="24" autocomplete="off" required autofocus></label>
      <p role="status"></p>
      <footer><button type="button">Cancel</button><button type="submit">Save name</button></footer>
    </form>`;
  const input = dialog.querySelector('input'), save = dialog.querySelector('[type=submit]'), status = dialog.querySelector('[role=status]');
  input.value = name;
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.onkeydown = event => event.stopPropagation();
  dialog.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    status.textContent = '';
    try {
      const mine = await openAs(api.maps);
      if (!mine) throw { data: 'Sign in first.' };
      await mine.change('setName', { name: input.value });
      dialog.close();
      linkOwnPage().catch(() => {});
      onSaved?.();
      if (['maps', 'player', 'lists'].includes(pageAt(location))) location.reload();
    } catch (error) { save.disabled = false; status.textContent = errorText(error); input.focus(); }
  };
  document.body.append(dialog);
  dialog.showModal();
}

// Fills `place` with a sign-in button, or the account button of whoever is signed in. Pages with the strip have those in it instead.
export async function showAccount(place) {
  setSignedIn(!!lastPlayer());
  if (!cloudReady) return;
  const show = place ? addButton(place) : () => {};
  show(lastPlayer());
  const remember = user => {
    show(user); setSignedIn(!!user);
    if (user && user !== lastPlayer()) track('signed_in');
    if (user) localStorage.setItem(ACCOUNT, user); else localStorage.removeItem(ACCOUNT);
  };
  try {
    // The game opens the pages of whoever this says, so there Clerk always confirms it.
    if (!place && !lastPlayer() && !(await loadStudio()).maySignedIn()) return remember(null);
    const clerk = await openSession();
    followUser(clerk, user => {
      remember(user);
      // Mount once the name action is ready so an early click opens the full menu.
      if (user) linkOwnPage().catch(() => { if (place) clerk.mountUserButton(accountButton); });
    });
  } catch {
    failed('load sign-in');
    show(null);
  }
}
function addButton(place) {
  const button = document.createElement('button');
  accountButton = document.createElement('div');
  button.type = 'button'; button.className = 'sign-in'; button.textContent = 'Sign in';
  accountButton.className = 'account-button';
  button.addEventListener('click', () => signIn('button').catch(() => { button.textContent = 'Couldn’t load. Try again'; }));
  place.append(button, accountButton);
  return user => { button.hidden = !!user; accountButton.hidden = !user; };
}
