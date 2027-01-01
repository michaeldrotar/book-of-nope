import { api } from '../convex/_generated/api.js';
import { errorText, playerLink, read } from './cloud.js';
import { COMES_BACK, keepTrying, noConnection } from './connection.js';
import { make } from './elements.js';
import { encodeReplay } from './replay-format.js';
import { chooseName, openAs, signIn } from './session.js';

const seconds = hundredths => `${(hundredths / 100).toFixed(2)}s`;

export function leaderboard(page, level, win) {
  const dialog = make('dialog', { className: 'leaderboard', 'aria-labelledby': 'board-heading', innerHTML: `
    <h2 id="board-heading">Leaderboard</h2>
    <p></p>
    <ol></ol>
    <p class="board-empty" hidden>No times posted yet.</p>
    <button type="button" hidden>Show more</button>
    <p role="status">Loading…</p>
    <form method="dialog" class="actions"><button>Close</button><button type="button" class="primary" hidden></button></form>` });
  const rows = dialog.querySelector('ol'), more = dialog.querySelector('button'), post = dialog.querySelector('.primary'), status = dialog.querySelector('[role=status]');
  dialog.querySelector('p').textContent = level.name;
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  let cursor = null, previous, rank;
  async function load() {
    more.disabled = true;
    try {
      const result = await read.query(api.replays.leaderboard, { page, paginationOpts: { numItems: 10, cursor } });
      for (const { name, address, hundredths } of result.page) {
        if (previous !== hundredths) rank = rows.children.length + 1;
        previous = hundredths;
        rows.append(make('li', {}, `${rank}.`, make('a', { href: playerLink(address) }, name), seconds(hundredths)));
      }
      cursor = result.continueCursor;
      more.hidden = result.isDone;
      dialog.querySelector('.board-empty').hidden = !!rows.children.length;
    } finally { more.disabled = false; }
  }
  more.onclick = () => load().catch(showError);

  async function offer() {
    const mine = await openAs(api.maps);
    const profile = await mine?.ask('myProfile');
    post.hidden = false;
    if (!mine) {
      status.textContent = 'Sign in and choose a player name before playing to post a time.';
      post.textContent = 'Sign in';
      post.onclick = () => { dialog.close(); signIn('leaderboard'); };
    } else if (!profile) {
      status.textContent = 'Choose your public name to post times.';
      post.textContent = 'Choose a player name';
      post.onclick = () => chooseName('', () => offer().catch(showError));
    } else if (win) {
      status.textContent = `Post your time publicly as ${profile.name}. Your replay stays private.`;
      post.textContent = `Post ${seconds(Math.round(win.duration * 100))}`;
      post.onclick = async () => {
        post.disabled = more.disabled = true;
        status.textContent = 'Checking your run…';
        try {
          const data = (await encodeReplay(level, [win])).buffer;
          const best = await (await openAs(api.replayUploads)).act('postTime', { page, data });
          post.hidden = true;
          cursor = null;
          previous = undefined;
          rows.replaceChildren();
          await load();
          status.textContent = `Your best time is ${seconds(best)}.`;
        } catch (error) { showError(error); post.disabled = more.disabled = false; }
      };
    } else {
      status.textContent = 'Beat this level to post a time.';
      post.hidden = true;
    }
  }
  function showError(error) { status.textContent = errorText(error); }
  // A dialog that was closed stops asking.
  const ask = act => keepTrying(() => dialog.isConnected ? act() : null, () => { status.textContent = noConnection(COMES_BACK); });
  ask(load).then(() => ask(offer)).catch(showError);
}
