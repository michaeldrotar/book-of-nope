// Carries what a player has from address to address. Every link to an old address opens this page. It only shows when it needs the player, or when
// something takes long.
//
// From a first address, everything goes to the middle one in a link. The new address asks the middle one for the rest, in `older-saves.js`.
import './home.css';
import { ALL, BROUGHT, FIRST, GIVE, MIDDLE, NOW, TAKEN, TRIP } from './first-visit.js';

const $ = id => document.getElementById(id), main = document.querySelector('main');
// `PACKED` holds the replays where the frame can see them.
const NEWS = 'book-of-nope:news', PACKED = 'book-of-nope:replays';
// Firefox opens nothing longer than a megabyte.
const MAX_LINK = 1024 * 1024;
// The page stays out of sight this long, and offers another way on when a browser refuses to go on by itself.
const SLOW = 1000, STUCK = 4000;
// The packing comes with the whole engine, so it only loads for a player who has something.
const tools = async () => ({ ...await import('./moved.js'), ...await import('./replay-history.js') });

const say = text => { $('status').textContent = text; };
const show = id => { main.hidden = false; $(id).hidden = false; };
setTimeout(() => { main.hidden = false; }, SLOW);

async function hasThings() {
  return Object.keys(localStorage).some(key => key.startsWith('margin-of-error:')) || !!(await indexedDB.databases?.())?.some(({ name }) => name === 'margin-of-error:replays');
}
async function packUp() {
  if (!await hasThings()) return null;
  const { pack, allReplays } = await tools();
  return pack(localStorage, await allReplays().catch(() => []));
}

// The page that an old link asked for. vercel.json puts its path in `to`, and only a player's name in an old link can hold a slash.
function wanted() {
  const params = new URLSearchParams(location.search), [, section, ...rest] = params.get('to').split('/');
  params.delete('to');
  const search = params.toString();
  return `/${encodeURIComponent(section)}${rest.length ? `/${encodeURIComponent(rest.join('/'))}` : ''}${search && `?${search}`}${location.hash}`;
}

// The way on by hand, from an old address to the `next` one.
function offerCopy(next, code) {
  show('by-hand');
  $('copy').hidden = $('copy-help').hidden = !code;
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); location.assign(`${next}/moved#paste`); }
    catch { say('Your browser wouldn’t copy. Copy the text below yourself, then open the new address.'); $('code').value = code; $('code').hidden = false; $('code').select(); }
  };
}
async function copyFrom(next) {
  let code = null;
  try { code = await packUp(); }
  catch { say('Your levels and progress couldn’t be packed up. They’re still safe at this address.'); }
  offerCopy(next, code);
}

async function leaveFirst() {
  if (!new URLSearchParams(location.search).has('to')) return copyFrom(MIDDLE);
  const to = wanted();
  $('new-address').href = MIDDLE + to;
  say('Packing up your levels and progress…');
  let code = null;
  try { code = await packUp(); }
  catch { say('Your levels and progress couldn’t be packed up. They’re still safe at this address.'); offerCopy(MIDDLE); return; }
  say('Taking you to the new address…');
  const link = code ? `${MIDDLE}/moved#${new URLSearchParams({ to, from: location.origin, saved: code })}` : MIDDLE + to;
  if (link.length > MAX_LINK) { say(''); offerCopy(MIDDLE, code); return; }
  setTimeout(() => offerCopy(MIDDLE, code), STUCK);
  location.replace(link);
}

function offerPaste(old, takeIn) {
  show('paste-in');
  $('old-address').href = `${old}/moved`;
  $('paste').hidden = !navigator.clipboard?.readText;
  $('paste').onclick = async () => { try { takeIn(await navigator.clipboard.readText()); } catch { $('pasted').focus(); } };
  $('pasted').oninput = () => takeIn($('pasted').value);
}
const FAILED = 'That didn’t work. Copy everything again at the old address, then paste it here.';

async function passMiddle() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const goOn = to => {
    const note = { to, ...localStorage.getItem(NEWS) && { news: 1 } };
    $('new-address').href = NOW + to;
    setTimeout(() => offerCopy(NOW), STUCK);
    location.replace(`${NOW}/moved#${new URLSearchParams(note)}`);
  };
  if (new URLSearchParams(location.search).has('to')) return goOn(wanted());

  if (hash.has('pack')) return packReplays(hash.get('pack'));

  const code = hash.get('saved'), to = hash.get('to') ?? '/', claimed = FIRST.includes(hash.get('from')) ? hash.get('from') : FIRST[0];
  const from = FIRST.find(address => document.referrer.startsWith(`${address}/`)), source = from ?? claimed;
  const taken = source === FIRST[0] ? TAKEN : `${TAKEN}:${new URL(source).host}`;
  history.replaceState(null, '', '/moved');
  const takeIn = async text => {
    say('Bringing your levels and progress…');
    try {
      const { addReplays, mergeSaved, unpack } = await tools();
      const { saved, replays } = await unpack(text);
      mergeSaved(saved, localStorage);
      await addReplays(replays);
      localStorage.removeItem(PACKED);
      localStorage.setItem(taken, '1');
      // The new address may have been here before these arrived.
      localStorage.setItem(NEWS, '1');
    } catch { say(FAILED); offerPaste(FIRST[0], takeIn); return; }
    goOn(to);
  };
  if (hash.has('paste')) return offerPaste(FIRST[0], takeIn);
  if (!code) return copyFrom(NOW);
  // What was brought once isn't brought again, or it would undo what the player deleted since.
  if (localStorage.getItem(taken)) return goOn(to);
  if (from) return takeIn(code);
  // Anybody can write a link, so one that can't say where it came from needs a yes.
  $('source').textContent = new URL(source).host.replace('www.', '');
  show('ask');
  $('bring').onclick = () => { $('ask').hidden = true; takeIn(code); };
  $('skip').onclick = () => goOn(to);
}

// Hands everything kept here to the new address, which has this page open in a frame. Browsers don't deliver it to a page from anywhere else.
async function give() {
  const tell = things => parent.postMessage(things, NOW);
  tell('here');
  if (!await hasThings()) { tell({}); return; }
  const { allReplays } = await import('./replay-history.js'), replays = await allReplays().catch(() => []), packed = localStorage.getItem(PACKED);
  tell({ saved: { ...localStorage }, replays, packed, hidden: !replays.length && packed === null });
  localStorage.removeItem(NEWS);
}

async function packReplays(to) {
  setTimeout(() => offerCopy(NOW), STUCK);
  const { allReplays, pack } = await tools();
  // The starred and the newest ones come last, and stay when there isn't room for all of them.
  let replays = (await allReplays().catch(() => [])).sort((a, b) => a.entry.starred - b.entry.starred);
  for (let stored = false; !stored;) {
    try { localStorage.setItem(PACKED, await pack({}, replays) ?? ''); stored = true; }
    catch { if (!replays.length) break; replays = replays.slice(Math.ceil(replays.length / 2)); }
  }
  location.replace(NOW + (to.startsWith('/') ? to : '/'));
}

async function arrive() {
  document.title = 'Book of Nope';
  const hash = new URLSearchParams(location.hash.slice(1));
  const goOn = to => location.replace(location.origin + (to.startsWith('/') ? to : '/'));
  if (!hash.has('to')) return offerPaste(MIDDLE, async text => {
    say('Bringing your levels and progress…');
    try {
      const { takeIn, unpack } = await tools(), { saved, replays } = await unpack(text);
      await takeIn(saved, replays);
      localStorage.setItem(BROUGHT, ALL);
    } catch { say(FAILED); return; }
    goOn('/');
  });
  try {
    // Where the player came from, for the visit counts.
    sessionStorage.setItem(TRIP, JSON.stringify({ from: document.referrer }));
    // Something else has arrived at the middle address since, so `older-saves.js` asks again.
    if (hash.has('news')) localStorage.removeItem(BROUGHT);
  } catch { /* Without storage there is nowhere to put anything. */ }
  goOn(hash.get('to'));
}

if (location.hash === GIVE) { if (location.origin === MIDDLE && parent !== window) give(); }
else if (FIRST.includes(location.origin)) leaveFirst();
else if (location.origin === MIDDLE) passMiddle();
else arrive();
