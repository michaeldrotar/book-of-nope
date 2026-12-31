// Carries what a player has from address to address. Every link to an old address opens this page, and so does a browser that comes back from the
// middle address with what it found there. The page only shows when it needs the player, or when something takes long.
//
// From a first address, everything goes to the middle one in a link. The new address asks the middle one for the rest: it sends the player there
// with a code made up on the spot, and only takes what comes back with that code, so nobody can slip things in with a link of their own. What
// doesn't fit in one link takes several trips.
import './home.css';
import { FIRST, MIDDLE, NOW, TAKEN } from './first-visit.js';

const $ = id => document.getElementById(id), main = document.querySelector('main');
const LOOKED = 'book-of-nope:looked', TRIP = 'book-of-nope:trip', BROUGHT = 'book-of-nope:brought', NEWS = 'book-of-nope:news', PARTS = 'book-of-nope:parts';
// Firefox opens nothing longer than a megabyte.
const MAX_LINK = 1024 * 1024, PART = 500_000;
// The page stays out of sight this long, and offers another way on when a browser refuses to go on by itself.
const SLOW = 1000, STUCK = 4000;
// The packing comes with the whole engine, so it only loads for a player who has something.
const tools = async () => ({ ...await import('./moved.js'), ...await import('./replay-history.js') });

// Keeps parts from one trip to the next. Safari's private windows forget everything else that is large enough.
async function withParts(use) {
  const { openDB } = await import('idb'), db = await openDB(PARTS, 1, { upgrade: db => { db.createObjectStore('parts'); } });
  try { return await use(db); } finally { db.close(); }
}
const keepPart = (key, text) => withParts(db => db.put('parts', text, key));
const forgetParts = () => withParts(db => db.clear('parts'));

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
  const goOn = async to => {
    const note = { to, ...await hasThings() && { has: 1 }, ...localStorage.getItem(NEWS) && { news: 1 } };
    $('new-address').href = NOW + to;
    setTimeout(() => offerCopy(NOW), STUCK);
    location.replace(`${NOW}/moved#${new URLSearchParams(note)}`);
  };
  if (new URLSearchParams(location.search).has('to')) return goOn(wanted());
  if (hash.has('send')) return send(hash.get('send'), Number(hash.get('part')));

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

// Gives the new address one part of everything kept here.
async function send(id, part) {
  const back = things => { setTimeout(() => copyFrom(NOW), STUCK); location.replace(`${NOW}/moved#${new URLSearchParams({ id, ...things })}`); };
  try {
    const code = part ? await withParts(db => db.get('parts', 'all')) : await packUp();
    // A part that went missing can't be told from the rest, so the player gets the way on by hand.
    if (part && !code) throw new Error('The parts are gone.');
    if (!code) return back();
    const parts = Math.ceil(code.length / PART);
    if (part === 0 && parts > 1) await keepPart('all', code);
    if (part === parts - 1) { localStorage.removeItem(NEWS); if (part) await forgetParts(); }
    back({ part, parts, saved: code.slice(part * PART, (part + 1) * PART) });
  } catch { say('Your levels and progress couldn’t be brought by themselves. They’re still safe here.'); copyFrom(NOW); }
}

async function arrive() {
  document.title = 'Book of Nope';
  const hash = new URLSearchParams(location.hash.slice(1));
  const goOn = to => location.replace(location.origin + (to.startsWith('/') ? to : '/'));
  const visitMiddle = (id, part) => location.replace(`${MIDDLE}/moved#${new URLSearchParams({ send: id, part })}`);
  if (hash.has('to')) {
    try {
      // Where the player came from, for the visit counts.
      const trip = { id: crypto.randomUUID(), to: hash.get('to'), from: document.referrer };
      sessionStorage.setItem(TRIP, JSON.stringify(trip));
      localStorage.setItem(LOOKED, '1');
      if (hash.has('has') && (hash.has('news') || !localStorage.getItem(BROUGHT))) return visitMiddle(trip.id, 0);
    } catch { /* Without storage there is nowhere to put anything. */ }
    return goOn(hash.get('to'));
  }

  let trip = null;
  try { trip = JSON.parse(sessionStorage.getItem(TRIP)); } catch { /* The same goes here. */ }
  const to = trip?.to ?? '/';
  const takeIn = async text => {
    say('Bringing your levels and progress…');
    try {
      const { addReplays, allReplays, areDifferent, keepUncounted, mergeSaved, unpack } = await tools();
      const { saved, replays } = await unpack(text);
      keepUncounted(saved, localStorage);
      if (areDifferent({ saved, replays }, { saved: { ...localStorage }, replays: await allReplays().catch(() => []) })) {
        // Closing the page leaves the question for the next visit.
        localStorage.removeItem(LOOKED);
        say('');
        show('both');
        const join = await new Promise(resolve => { $('join').onclick = () => resolve(true); $('leave').onclick = () => resolve(false); });
        $('both').hidden = true;
        if (join) { mergeSaved(saved, localStorage); await addReplays(replays); }
      } else { mergeSaved(saved, localStorage); await addReplays(replays); }
      localStorage.setItem(LOOKED, '1');
      localStorage.setItem(BROUGHT, '1');
      if (Number(hash.get('parts')) > 1) await forgetParts();
    } catch { say(FAILED); $('without').href = to; offerPaste(MIDDLE, takeIn); return; }
    goOn(to);
  };
  if (!hash.has('id')) return offerPaste(MIDDLE, takeIn);
  // Only what this browser asked for.
  if (hash.get('id') !== trip?.id || !hash.has('saved')) return goOn(to);
  const part = Number(hash.get('part')), parts = Number(hash.get('parts')), saved = hash.get('saved');
  if (parts === 1) return takeIn(saved);
  try {
    await keepPart(part, saved);
    if (part + 1 < parts) return visitMiddle(trip.id, part + 1);
    return takeIn((await withParts(db => db.getAll('parts'))).slice(0, parts).join(''));
  } catch { say(FAILED); offerPaste(MIDDLE, takeIn); }
}

if (FIRST.includes(location.origin)) leaveFirst(); else if (location.origin === MIDDLE) passMiddle(); else arrive();
