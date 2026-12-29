// The old address sends every visit here, and this page sends the player to the same place at the new one with everything they had.
import './home.css';
import { NEW, OLD, mergeSaved, pack, unpack } from './moved.js';
import { addReplays, allReplays } from './replay-history.js';

const $ = id => document.getElementById(id), MOVED = 'margin-of-error:moved';
// Firefox opens nothing longer than this.
const MAX_LINK = 1024 * 1024;
// The page stays up this long only when a browser refuses to go on by itself.
const STUCK = 4000;
const say = text => { $('status').textContent = text; };

async function sendAlong() {
  const params = new URLSearchParams(location.search), to = params.get('to'), target = new URL(NEW);
  target.pathname = to ?? '/';
  params.delete('to');
  target.search = params; target.hash = location.hash;
  $('new-address').href = target;
  let code;
  const showCopy = () => { $('by-hand').hidden = false; $('copy').hidden = $('copy-help').hidden = !code; };
  say('Packing up your levels and progress…');
  try { code = await pack(localStorage, await allReplays().catch(() => [])); }
  catch { say('Your levels and progress couldn’t be packed up. They’re still safe at this address.'); showCopy(); return; }
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(code); location.assign(`${NEW}/moved`); }
    catch { say('Your browser wouldn’t copy. Copy the text below yourself, then open the new address.'); $('code').value = code; $('code').hidden = false; $('code').select(); }
  };
  say(to === null ? '' : 'Taking you to the new address…');
  if (to === null) { showCopy(); return; }
  const link = code ? `${NEW}/moved#${new URLSearchParams({ to: target.pathname + target.search + target.hash, saved: code })}` : target.href;
  if (link.length > MAX_LINK) { showCopy(); return; }
  setTimeout(showCopy, STUCK);
  location.replace(link);
}

async function moveIn() {
  const params = new URLSearchParams(location.hash.slice(1)), code = params.get('saved'), to = params.get('to') ?? '/';
  const goOn = () => location.replace(location.origin + (to.startsWith('/') ? to : '/'));
  const takeIn = async text => {
    say('Bringing your levels and progress…');
    try {
      const { saved, replays } = await unpack(text);
      mergeSaved(saved, localStorage);
      await addReplays(replays);
      localStorage.setItem(MOVED, '1');
      goOn();
    } catch { say('That didn’t work. Copy everything again at the old address, then paste it here.'); $('paste-in').hidden = false; }
  };
  history.replaceState(null, '', '/moved');
  $('old-address').href = `${OLD}/moved`;
  if (!code) $('paste-in').hidden = false;
  // What was brought once isn't brought again, or it would undo what the player deleted since.
  else if (localStorage.getItem(MOVED)) goOn();
  else if (document.referrer.startsWith(`${OLD}/`)) takeIn(code);
  else {
    // Anybody can write a link, so one that can't say where it came from needs a yes.
    $('ask').hidden = false;
    $('bring').onclick = () => { $('ask').hidden = true; takeIn(code); };
    $('skip').onclick = goOn;
  }
  $('paste').hidden = !navigator.clipboard?.readText;
  $('paste').onclick = async () => { try { takeIn(await navigator.clipboard.readText()); } catch { $('pasted').focus(); } };
  $('pasted').oninput = () => takeIn($('pasted').value);
}

if (location.origin === OLD) sendAlong(); else moveIn();
