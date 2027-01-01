import { cloudReady, errorText, playerLink } from './cloud.js';
import { COMES_BACK, keepTrying, noConnection } from './connection.js';
import { $, make } from './elements.js';
import { browseReplays, openReplayText, openShares, replayAddress } from './online-replays.js';
import { lastPlayer } from './session.js';
import { listReplays, readReplay, saveReplay, starReplay } from './replay-history.js';
import { playerSharing, resumeReplays } from './share-with-players.js';
import { listStarred, openStarred, sendStars, unstar } from './starred.js';

const dialog = $('history-dialog'), rows = $('history-rows'), status = $('history-status'), star = $('star-replay');
const search = $('history-search'), player = $('history-player'), tries = $('history-tries'), more = $('history-more'), account = $('history-account');
const tabs = [...dialog.querySelectorAll('[data-scope]')];
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const hints = {
  public: 'Finished runs that players published, every attempt included.',
  recent: 'Your last 50 finishes in this browser. Star one to keep it longer and share it.',
  starred: 'Kept in this browser until you unstar them or clear site data. Sign in to keep them in your account.',
  starredOnline: 'Kept in your account until you unstar them. Only you can see them here.',
  received: 'Replays that other players sent to you.',
  sent: 'Replays you published or sent to a player.',
};

function showStar(button, starred) {
  button.ariaPressed = starred;
  button.textContent = starred ? '★' : '☆';
  button.title = starred ? 'Unstar replay' : 'Star replay';
}

export function myReplays({ watch, shareLink, pause }) {
  let current, incomplete = false, who = lastPlayer(), scope = cloudReady ? 'public' : 'recent', revision = 0, timer;
  const local = () => ['recent', 'starred'].includes(scope);
  const sharing = playerSharing({ shareLink, closeHistory: () => dialog.close('login'), refresh: () => load() });
  function share(source) {
    pause();
    if (cloudReady && source.entry?.starred) sharing.open(source);
    else shareLink(source);
  }

  function showCurrent(source) {
    current = source;
    star.hidden = !source?.entry && !source?.saveFailed;
    star.disabled = !!source?.saveFailed;
    if (source?.entry) showStar(star, source.entry.starred);
    if (source?.saveFailed) {
      star.textContent = 'Replay not saved';
      star.title = 'This browser couldn’t save the replay. You can still share it.';
    }
  }

  async function remember(source) {
    try { source.entry = await saveReplay(source.level, source.runs, source.page, lastPlayer()); }
    catch { source.saveFailed = true; }
    if (current === source) showCurrent(source);
  }

  const mayDelete = ({ id }) => confirm(id ? 'This replay is older than your last 50 finishes. Unstar it and delete it?' : 'This replay is only in your account. Unstar it and delete it?');
  async function toggle(button, entry) {
    button.disabled = true;
    try {
      const updated = entry.starred ? await unstar(entry, mayDelete) : await starReplay(entry.id, true);
      if (current?.entry === entry || entry.id && current?.entry?.id === entry.id) {
        current.entry = updated;
        showCurrent(current);
      }
      if (updated?.starred) sendStars(showSent, true);
      if (dialog.open) {
        const index = [...rows.children].indexOf(button.closest('li'));
        await load();
        (rows.children[Math.min(index, rows.childElementCount - 1)]?.querySelector('button') ?? tabs.find(tab => tab.dataset.scope === scope)).focus();
      }
    } catch {
      if (dialog.open) status.textContent = 'Couldn’t change the star. Try reopening your replays.';
      else window.alert('Couldn’t change the star. Try reopening your replays.');
    } finally { button.disabled = false; }
  }

  // Shows that a star arrived in the account.
  function showSent() { if (dialog.open && scope === 'starred' && !rows.contains(document.activeElement)) load(); }

  async function use(entry, action) {
    const request = ++revision;
    status.textContent = 'Opening…';
    try {
      const source = entry.replay ? await openReplayText(replayAddress(entry.replay))
        : entry.id ? { ...await readReplay(entry.id), page: entry.page, entry, own: true } : await openStarred(entry);
      if (!dialog.open || request !== revision) return;
      status.textContent = '';
      if (action === watch) dialog.close('watch');
      action(source);
    } catch (error) { if (request === revision) status.textContent = error.message; }
  }

  async function remove(entry) {
    if (!confirm(scope === 'sent' ? 'Stop sharing this replay here?' : 'Remove this replay from the ones sent to you?')) return;
    try {
      await (await openShares()).change('remove', { share: entry.share });
      load();
    } catch (error) { status.textContent = errorText(error); }
  }

  function row(entry) {
    const item = $('history-row').content.firstElementChild.cloneNode(true);
    const button = item.querySelector('.replay-star'), send = item.querySelector('.send'), facts = item.querySelector('small');
    item.querySelector('strong').textContent = entry.title ?? entry.name;
    facts.textContent = (entry.tries === 1 ? 'First try' : `${entry.tries} tries`) + ' · ' + when.format(entry.date);
    item.querySelector('.watch').onclick = () => use(entry, watch);
    if (entry.replay) {
      button.hidden = true;
      send.hidden = !entry.share;
      send.textContent = scope === 'sent' ? 'Stop sharing' : 'Remove';
      send.removeAttribute('aria-haspopup');
      send.onclick = () => remove(entry);
      if (entry.name) {
        facts.prepend(scope === 'sent' ? 'To ' : 'By ', make('a', { href: playerLink(entry.address) }, entry.name), ' · ');
      } else facts.prepend('Public · ');
    } else {
      if (scope === 'starred' && lastPlayer() && !entry.online) facts.append(` · Only in this browser${entry.refusal ? `. ${entry.refusal}` : ' so far'}`);
      showStar(button, entry.starred);
      button.onclick = () => toggle(button, entry);
      send.hidden = !entry.starred;
      send.onclick = () => use(entry, share);
    }
    return item;
  }

  async function load(cursor = null) {
    clearTimeout(timer);
    const request = ++revision, text = search.value.trim();
    more.hidden = account.hidden = true;
    if (!cursor) rows.replaceChildren();
    status.textContent = 'Loading…';
    try {
      let items, partial;
      if (local()) {
        const saved = scope === 'starred' ? await listStarred() : { entries: await listReplays(lastPlayer()) };
        ({ partial } = saved);
        if (request !== revision) return;
        incomplete = !!partial;
        items = saved.entries.filter(entry => entry[scope] && entry.name.toLowerCase().includes(text.toLowerCase())
          && (!tries.value || (entry.tries === 1) === (tries.value === 'one')));
      } else {
        const result = await keepTrying(() => request === revision ? browseReplays({ scope, text, player: player.value.trim(), tries: tries.value, cursor }) : null,
          () => { if (request === revision) status.textContent = noConnection(COMES_BACK); });
        if (request !== revision) return;
        if (!result || result.needsName) {
          account.hidden = false;
          account.textContent = result ? 'Choose a player name' : 'Sign in';
          account.onclick = result ? () => sharing.open() : () => sharing.login(scope);
          status.textContent = '';
          return;
        }
        items = result.page;
        more.hidden = result.isDone;
        more.onclick = () => load(result.continueCursor);
      }
      rows.append(...items.map(row));
      status.textContent = partial ? 'Your account can’t be reached right now. These are the ones in this browser.' : rows.childElementCount ? '' : text || tries.value || player.value ? 'No matching replays.'
        : scope === 'recent' ? 'Finish a level to see your first replay here.'
        : scope === 'starred' ? 'Star one of your replays to keep it here.' : 'No replays here yet.';
    } catch (error) {
      if (request === revision) status.textContent = local() ? 'Couldn’t open replays in this browser.' : errorText(error);
    }
  }

  function select(view, name = '') {
    scope = view;
    for (const tab of tabs) tab.ariaPressed = tab.dataset.scope === scope;
    $('history-help').textContent = hints[scope === 'starred' && lastPlayer() ? 'starredOnline' : scope];
    player.hidden = local();
    player.value = name;
    // A reload or a shared link then shows the same replays.
    if (onOwnPage()) history.replaceState(null, '', `/replays?${new URLSearchParams({ view, ...(name && { player: name }) })}`);
    load();
    if (scope === 'starred') sendStars(showSent, true);
  }

  const onOwnPage = () => document.body.classList.contains('library');
  function open(view, name = player.value) {
    if (dialog.open) return;
    if (!tabs.some(tab => tab.dataset.scope === view && !tab.hidden)) view = scope;
    pause();
    dialog.returnValue = '';
    // On its own page the library sits under the header, so the rest of the site stays in reach.
    if (onOwnPage()) dialog.setAttribute('open', ''); else dialog.showModal();
    select(view, name);
  }

  for (const tab of tabs) {
    tab.hidden = !cloudReady && !['recent', 'starred'].includes(tab.dataset.scope);
    tab.onclick = () => select(tab.dataset.scope);
  }
  for (const field of [player, search]) field.oninput = () => {
    clearTimeout(timer);
    revision++;
    timer = setTimeout(() => load(), local() ? 0 : 250);
  };
  tries.onchange = () => load();
  star.onclick = () => toggle(star, current.entry);
  addEventListener('online', () => {
    if (dialog.open && incomplete) load();
    sendStars(showSent);
  });
  dialog.onclose = () => {
    clearTimeout(timer);
    revision++;
  };
  $('open-replay').hidden = false;
  const resume = cloudReady && resumeReplays();
  if (resume && Object.hasOwn(hints, resume)) scope = resume;
  // The list may have opened before it was known who is signed in.
  function signedIn() {
    if (dialog.open && local() && who !== lastPlayer()) select(scope);
    who = lastPlayer();
    sendStars(showSent);
  }
  return { open, signedIn, remember, showCurrent, share, resume, close: () => dialog.close('watch'), isOpen: () => dialog.open || sharing.isOpen() };
}
