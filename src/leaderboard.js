import { api } from '../convex/_generated/api.js';
import { errorText, playerLink, read } from './cloud.js';
import { encodeReplay } from './replay-format.js';
import { chooseName, openAs, signIn } from './session.js';

const seconds = hundredths => `${(hundredths / 100).toFixed(2)}s`;

export function leaderboard(page, level, win) {
  const dialog = document.createElement('dialog');
  dialog.className = 'panel map-code-dialog leaderboard';
  dialog.setAttribute('aria-labelledby', 'board-heading');
  dialog.innerHTML = `
    <h2 id="board-heading">Leaderboard</h2>
    <p></p>
    <ol></ol>
    <p class="board-empty" hidden>No times posted yet.</p>
    <button type="button" hidden>Show more</button>
    <p role="status">Loading…</p>
    <form method="dialog"><button>Close</button><button type="button" class="mode play-cta" hidden></button></form>`;
  const rows = dialog.querySelector('ol'), more = dialog.querySelector('button'), post = dialog.querySelector('.mode'), status = dialog.querySelector('[role=status]');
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
        const row = document.createElement('li');
        row.append(`${rank}.`, Object.assign(document.createElement('a'), { textContent: name, href: playerLink(address) }), seconds(hundredths));
        rows.append(row);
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
      post.textContent = 'Set player name';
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
  load().then(offer).catch(showError);
}
