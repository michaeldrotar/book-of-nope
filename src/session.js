// Who is signed in, on every page. It loads in the background, so pages show up without waiting for it.
import { api } from '../convex/_generated/api.js';
import { ConvexHttpClient } from 'convex/browser';
import { failed, setSignedIn, track } from './analytics.js';
import { ACCOUNT, cloudReady, databaseUrl, errorText, lastPlayer, playerLink } from './cloud.js';

const PROFILE = 'margin-of-error:profile';
export { lastPlayer };

// Every Stay Put Games site signs in through this script. The strip at the top of a page uses it too, so Clerk loads once.
const loadStudio = () => import(/* @vite-ignore */ 'https://www.stayputgames.com/account/session.js');
// Admins, and anyone on a local server, get extra tools. It never asks anyone to sign in.
export const isAdmin = async () => /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || !!lastPlayer() && (await import(/* @vite-ignore */ 'https://www.stayputgames.com/admin/is-admin.js')).isAdmin();
export const openSession = async () => (await loadStudio()).openSession();

// Asks and changes things as the signed-in player, with one file's worth of the database's `functions`. `user` is the player's ID. Gives null when
// nobody is signed in.
export async function openAs(functions) {
  const { session } = await openSession();
  if (!session) return null;
  // A pass lasts a minute, so each request gets a fresh one.
  const send = async (kind, name, details) => {
    const client = new ConvexHttpClient(databaseUrl);
    client.setAuth(await session.getToken());
    return client[kind](functions[name], details);
  };
  return { user: session.user?.id, ask: (name, details = {}) => send('query', name, details), change: (name, details = {}) => send('mutation', name, details), act: (name, details) => send('action', name, details) };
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

// Who the signed-in player is: `name` and `address` once they chose a name, `key`, `joinedAt`, and whether they own the site. The browser keeps the
// last answer, so the page doesn't have to wait for the next one.
let profile = null;
export const openProfile = async () => (await openAs(api.maps))?.ask('me');
function savedProfile() {
  try { const saved = JSON.parse(localStorage.getItem(PROFILE)); return saved?.id === lastPlayer() ? saved : null; }
  catch { return null; }
}
export async function refreshProfile() {
  const found = await openProfile();
  if (!found) return null;
  profile = { ...found, id: window.Clerk.user?.id };
  localStorage.setItem(PROFILE, JSON.stringify(profile));
  showProfile();
  return profile;
}
// What this game adds to the account menu in the strip.
const yourLinks = () => [
  { label: 'Your levels', href: '/me' }, { label: 'Your lists', href: '/me?view=lists' }, { label: 'Your replays', href: '/replays?view=recent' },
  profile?.name ? { label: 'Public profile', href: playerLink(profile.address) } : { label: 'Choose a player name', href: '/me' },
  ...profile?.siteOwner ? [{ label: 'Admin', href: '/admin' }] : [],
];
const strip = document.querySelector('stay-put-header');
function showProfile() {
  strip?.replaceChildren(...strip.querySelectorAll(':scope > :not([slot])'), ...lastPlayer() ? yourLinks().map(({ label, href }) => {
    const link = document.createElement('a');
    Object.assign(link, { slot: 'menu', textContent: label, href });
    return link;
  }) : []);
}
// The game waits and ignores its keys while the account menu is open.
export const accountMenuOpen = () => !!strip?.shadowRoot?.querySelector(':popover-open');

export async function setName(name) {
  const mine = await openAs(api.maps);
  if (!mine) throw { data: 'Sign in first.' };
  await mine.change('setName', { name });
  return refreshProfile();
}

// Asks for a name in a dialog, for whatever needs one first.
export function chooseName(name = '', onSaved) {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'name-heading');
  dialog.innerHTML = `
    <form>
      <h2 id="name-heading">Your player name</h2>
      <p>People find you and share levels with you by this name. It’s on your profile, on leaderboards, and on the levels and lists you publish.</p>
      <label class="field">Player name<input maxlength="24" autocomplete="off" required autofocus></label>
      <p role="status"></p>
      <div class="actions"><button type="button">Cancel</button><button type="submit" class="primary">Save name</button></div>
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
      await setName(input.value);
      dialog.close();
      onSaved?.();
    } catch (error) { save.disabled = false; status.textContent = errorText(error); input.focus(); }
  };
  document.body.append(dialog);
  dialog.showModal();
}

// Fills the account menu for whoever is signed in, now and on every change. `onUser` gets their ID, or null.
export async function showAccount(onUser) {
  setSignedIn(!!lastPlayer());
  if (!cloudReady) return;
  const update = () => { profile = savedProfile(); showProfile(); };
  update();
  const remember = user => {
    setSignedIn(!!user);
    if (user && user !== lastPlayer()) track('signed_in');
    if (user) localStorage.setItem(ACCOUNT, user); else { localStorage.removeItem(ACCOUNT); localStorage.removeItem(PROFILE); }
    update();
    onUser(user);
  };
  try {
    if (!lastPlayer() && !(await loadStudio()).maySignedIn()) return remember(null);
    followUser(await openSession(), user => {
      remember(user);
      if (user) refreshProfile().catch(() => {});
    });
  } catch { failed('load sign-in'); }
}
