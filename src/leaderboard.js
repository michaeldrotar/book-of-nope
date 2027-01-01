import { api } from '../convex/_generated/api.js';
import { errorText, playerLink, read } from './cloud.js';
import { COMES_BACK, keepTrying, noConnection } from './connection.js';
import { make } from './elements.js';
import { chooseName, lastPlayer, openAs, signIn } from './session.js';
import { placeText, seconds } from './standing.js';

export const TROPHY = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 5.5H4.8c0 3 1.2 4.6 3.4 5M16 5.5h3.2c0 3-1.2 4.6-3.4 5M12 13v3.5M8.5 20h7M9.5 20c0-2 1-3.5 2.5-3.5s2.5 1.5 2.5 3.5"/></svg>';

// A run on a leaderboard plays over its level, whose address is `link`.
function watchLink(link, run) {
  const url = new URL(link, location.href);
  url.searchParams.set('watch', run);
  return url.href;
}

// Shows who was fastest on a level, over whatever page it's opened from. `watch` plays a run where the level is open already. `named` runs once the
// player has chosen the name that they needed.
export function leaderboard({ page, title, link, watch, named = () => {} }) {
  const dialog = make('dialog', { className: 'leaderboard', 'aria-labelledby': 'board-heading', innerHTML: `
    <h2 id="board-heading">Leaderboard</h2>
    <p></p>
    <ol></ol>
    <p class="board-empty" hidden>Nobody is here yet. You could be the first.</p>
    <button type="button" class="more" hidden>Show more</button>
    <p role="status">Loading…</p>
    <p class="board-note">When you’re signed in, your best time goes here by itself. Anyone can watch the winning try.</p>
    <form method="dialog" class="actions"><button>Close</button><button type="button" class="primary" hidden></button></form>` });
  const rows = dialog.querySelector('ol'), more = dialog.querySelector('.more'), next = dialog.querySelector('.primary'), status = dialog.querySelector('[role=status]');
  dialog.querySelector('p').textContent = title;
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  let said = status.textContent, cursor = null, previous, rank, count = 0;
  // Asks until there is an answer, or nobody is waiting for it any more.
  const reach = act => keepTrying(() => dialog.isConnected ? act() : null, () => { status.textContent = noConnection(COMES_BACK); });
  const row = ({ name, address, hundredths, replay }) => {
    count++;
    if (previous !== hundredths) rank = count;
    previous = hundredths;
    const play = replay && make('a', { href: watchLink(link, replay), ariaLabel: `Watch ${name}’s run` }, 'Watch');
    if (play && watch) play.onclick = event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault(); dialog.close(); watch(replay);
    };
    return make('li', {}, `${rank}.`, make('a', { href: playerLink(address) }, name), make('span', {}, seconds(hundredths)), play ?? '');
  };
  async function load() {
    more.disabled = true;
    try {
      const result = await reach(() => read.query(api.replays.leaderboard, { page, paginationOpts: { numItems: 10, cursor } }));
      if (!result) return;
      status.textContent = said;
      rows.append(...result.page.map(row));
      cursor = result.continueCursor;
      more.hidden = result.isDone;
      dialog.querySelector('.board-empty').hidden = !!rows.children.length;
    } finally { more.disabled = false; }
  }
  more.onclick = () => load().catch(showError);

  function offer(text, label, act) { status.textContent = said = text; next.hidden = !label; next.textContent = label ?? ''; next.onclick = act; }
  const showMine = () => reach(async () => {
    const mine = lastPlayer() && await openAs(api.replays);
    if (!mine) { offer('Sign in to join in.', 'Sign in', () => { dialog.close(); signIn('leaderboard'); }); return; }
    const standing = await mine.ask('standing', { page });
    if (standing) offer(placeText(standing));
    else if (await (await openAs(api.maps)).ask('myProfile')) offer('Beat this level to join in.');
    else offer('Choose a player name to join in.', 'Choose a player name', () => chooseName('', () => { named(); showMine().catch(showError); }));
  });
  function showError(error) { status.textContent = errorText(error); }
  load().then(showMine).catch(showError);
}
