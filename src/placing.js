// Puts wins on the level's leaderboard, and says where they landed in a line under the page.
import { failed } from './analytics.js';
import { errorText } from './cloud.js';
import { keepTrying, offline } from './connection.js';
import { $ } from './elements.js';
import { keepWin } from './plays.js';
import { encodeReplay } from './replay-format.js';
import { postWin, sendPlays, shown } from './send-plays.js';
import { chooseName, lastPlayer, signIn } from './session.js';
import { isBetter, winText } from './standing.js';

export function openPlacing(showBoard) {
  const line = $('placing'), [text, button] = line.children;
  let turn = 0, latest;
  function show(words, label, act) {
    text.textContent = words;
    button.hidden = !label; button.textContent = label ?? ''; button.onclick = act;
  }

  // Keeps a win on this device and then sends it. `run` is the winning try, the only one that is sent. It belongs to whoever is signed in, or else to
  // whoever signs in next.
  async function add(page, level, run) {
    latest = null;
    const win = keepWin({ page, hundredths: Math.round(run.duration * 100), data: await encodeReplay(level, [run]) });
    shown.add(win.id);
    win.player = lastPlayer();
    latest = win;
    return post(win);
  }
  // For when someone signed in or chose a name.
  const again = () => latest && post(latest);

  async function post(win) {
    const mine = ++turn, say = (...words) => { if (mine === turn) show(...words); }, retry = () => post(win), account = lastPlayer();
    if (!account) { say('Sign in to put your wins on the leaderboard.', 'Sign in', () => signIn('win')); return; }
    win.player ??= account;
    // It stays here for the one who won.
    if (win.player !== account) { say(''); return; }
    let counted = false;
    const trouble = () => {
      if (!counted) failed('post time');
      counted = true;
      say(`${offline() ? 'You’re offline.' : 'The leaderboard didn’t answer.'} ${win.kept ? 'Your win is safe on this device' : 'Stay on this page'}, and ${win.kept ? 'goes' : 'your win goes'} there once you’re connected.`);
    };
    say('Checking your run…');
    try {
      const result = await keepTrying(() => postWin(win, account), trouble);
      if (!result) say('');
      else if (result.nameless) say('Choose a player name to put this on the leaderboard.', 'Choose a name', () => chooseName('', retry));
      else {
        say(winText(win, win.before, result.after) + (isBetter(win, win.before) ? ' Anyone can watch it.' : ''), 'Leaderboard', showBoard);
        if (mine === turn) latest = null;
      }
    } catch (error) { say(`This run isn’t on the leaderboard. ${errorText(error)}`, 'Try again', retry); }
    sendPlays();
  }
  return { add, again };
}
