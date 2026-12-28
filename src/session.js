// Who is signed in, on every page. Clerk loads in the background, so pages show up without waiting for it.
import './profile.css';
import { api } from '../convex/_generated/api.js';
import { pageAt } from './routes.js';
import { ConvexHttpClient } from 'convex/browser';
import { failed, setSignedIn, track } from './analytics.js';
import { cloudReady, databaseUrl, errorText, playerLink, signInKey } from './cloud.js';

const ACCOUNT = 'margin-of-error:account';
// The player who was signed in here last, for what shows before Clerk has loaded.
export const lastPlayer = () => cloudReady ? localStorage.getItem(ACCOUNT) : null;

function script(src, attributes = {}) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    Object.assign(tag, { src, async: true, crossOrigin: 'anonymous', onload: resolve, onerror: () => reject(new Error('Sign-in could not load.')) });
    for (const [name, value] of Object.entries(attributes)) tag.setAttribute(name, value);
    document.head.append(tag);
  });
}

async function loadClerk() {
  // The key names the address that serves Clerk for this site.
  const site = `https://${atob(signInKey.split('_')[2]).slice(0, -1)}/npm/@clerk`;
  await Promise.all([
    script(`${site}/ui@1/dist/ui.browser.js`),
    script(`${site}/clerk-js@6/dist/clerk.browser.js`, { 'data-clerk-publishable-key': signInKey }),
  ]);
  await window.Clerk.load({ ui: { ClerkUI: window.__internal_ClerkUICtor }, afterSignOutUrl: location.pathname });
  return window.Clerk;
}
let session;
export const openSession = () => session ??= loadClerk();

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
  const clerk = await openSession();
  clerk.openSignIn({ withSignUp: true, fallbackRedirectUrl: location.href, signUpFallbackRedirectUrl: location.href });
}

let accountButton;
export async function linkOwnPage() {
  const clerk = await openSession(), mine = await openAs(api.maps);
  const profile = await mine?.ask('myProfile');
  const item = (label, glyph, onClick) => ({ label, onClick, mountIcon: icon => { icon.textContent = glyph; icon.ariaHidden = 'true'; }, unmountIcon() {} });
  const items = [item(profile ? 'Change player name' : 'Set player name', '✎', () => chooseName(profile?.name))];
  if (profile) items.push(item('Your player page', '↗', () => location.assign(playerLink(profile.address))));
  clerk.mountUserButton(accountButton, { customMenuItems: items });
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

// Fills `place` with a sign-in button, or the account button of whoever is signed in.
export async function showAccount(place) {
  setSignedIn(!!lastPlayer());
  if (!cloudReady) return;
  const button = document.createElement('button'), account = document.createElement('div');
  button.type = 'button'; button.className = 'sign-in'; button.textContent = 'Sign in'; button.disabled = true;
  account.className = 'account-button'; accountButton = account;
  const show = user => { button.hidden = !!user; account.hidden = !user; };
  show(lastPlayer());
  button.addEventListener('click', () => signIn('button'));
  place.append(button, account);
  try {
    const clerk = await openSession();
    button.disabled = false;
    followUser(clerk, user => {
      show(user); setSignedIn(!!user);
      if (user && user !== lastPlayer()) track('signed_in');
      if (user) localStorage.setItem(ACCOUNT, user); else localStorage.removeItem(ACCOUNT);
      // Mount once the name action is ready so an early click opens the full menu.
      if (user) linkOwnPage().catch(() => clerk.mountUserButton(account));
    });
  } catch {
    failed('load sign-in');
    show(null);
    button.title = 'Sign-in could not load. Reload the page to try again.';
  }
}
