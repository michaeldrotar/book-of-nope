// Keeps an account's progress the same on every device. The browser saves first, so whatever doesn't get through is sent the next time.
import { api } from '../convex/_generated/api.js';
import { cloudReady, lastPlayer } from './cloud.js';
import { joinAccount } from './progress.js';
import { openAs } from './session.js';

const RETRY = 15_000, LONGEST = 5 * 60_000;
let running = false, again = false, failures = 0, timer;

async function sync() {
  const mine = await openAs(api.progress);
  // The pass and the records have to be the same person's.
  if (!mine?.user || mine.user !== lastPlayer()) return;
  const records = joinAccount(mine.user, await mine.ask('mine'));
  if (records.length) await mine.change('add', { records });
}

export async function syncProgress() {
  if (!cloudReady || !lastPlayer()) return;
  if (running) { again = true; return; }
  running = true;
  clearTimeout(timer);
  try {
    do { again = false; await sync(); } while (again);
    failures = 0;
  } catch ({ data }) {
    // Any other refusal would only repeat, and the browser still has everything.
    if (data === undefined || data.later) timer = setTimeout(syncProgress, Math.min(RETRY * 2 ** failures++, LONGEST));
  } finally { running = false; }
}

if (cloudReady) {
  window.addEventListener('online', syncProgress);
  // The player may have been playing on another device.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncProgress(); });
}
