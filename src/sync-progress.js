// Keeps an account's progress the same on every device. The browser saves first, so whatever doesn't get through is sent the next time.
import { api } from '../convex/_generated/api.js';
import { cloudReady, lastPlayer } from './cloud.js';
import { joinAccount } from './progress.js';
import { openAs } from './session.js';

const RETRY = 15_000, LONGEST = 60_000, PATIENCE = 6000;
let running = false, again = false, failures = 0, timer;

// Whether progress isn't getting through. A wait that takes this long counts too, because a bad connection may never say that it failed.
let lost = false, slow;
const watching = new Set();
function tell(next) {
  clearTimeout(slow); slow = null;
  if (next === lost) return;
  lost = next;
  for (const onChange of watching) onChange(lost);
}
const waiting = () => { slow ??= setTimeout(tell, PATIENCE, true); };
// Something that has to come before it, such as signing in, didn't work.
export const troubleReaching = () => tell(true);
export function followReach(onChange) {
  watching.add(onChange);
  if (cloudReady && lastPlayer()) waiting();
}

// Gives whether the account and the browser now have the same.
async function sync() {
  const mine = await openAs(api.progress);
  // The pass and the records have to be the same person's.
  if (!mine?.user || mine.user !== lastPlayer()) return false;
  const records = joinAccount(mine.user, await mine.ask('mine'));
  if (records.length) await mine.change('add', { records });
  return true;
}

export async function syncProgress() {
  if (!cloudReady) return;
  if (!lastPlayer()) { tell(false); return; }
  if (running) { again = true; return; }
  running = true;
  clearTimeout(timer);
  waiting();
  try {
    let same;
    do { again = false; same = await sync(); } while (again);
    failures = 0;
    if (same) tell(false);
  } catch ({ data }) {
    tell(true);
    // Any other refusal would only repeat, and the browser still has everything.
    if (data === undefined || data.later) timer = setTimeout(syncProgress, Math.min(RETRY * 2 ** failures++, LONGEST));
  } finally { running = false; }
}

if (cloudReady) {
  window.addEventListener('online', syncProgress);
  window.addEventListener('offline', troubleReaching);
  // The player may have been playing on another device.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncProgress(); });
}
