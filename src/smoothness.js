// How smoothly the page runs while someone plays, worked out the way the other Stay Put Games do it. The screen's frames are counted for one second
// in every ten, whether or not the game draws in them, so a page that rests isn't slow and counting doesn't keep it awake.
const AWAY = 30_000, FIRST = 2000, NEXT = 9000, SECOND = 1000, SLOW = 30;
let last = 0, sampling = false, seconds = 0, shown = 0, slow = 0;

// Call it for everything the player does.
export function active() {
  last = Date.now();
  if (sampling) return;
  sampling = true; setTimeout(sample, FIRST);
}
function sample() {
  if (!last || Date.now() - last > AWAY) { sampling = false; return; }
  let frames = 0, since;
  requestAnimationFrame(function frame(now) {
    since ??= now;
    const time = now - since;
    if (time < SECOND) { frames++; requestAnimationFrame(frame); return; }
    // A longer gap is a page that was hidden or loading, not a slow game.
    if (last && time < 2 * SECOND) {
      const rate = frames * SECOND / time;
      seconds++; shown += rate; slow += rate < SLOW;
    }
    setTimeout(sample, NEXT);
  });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) last = 0; });

// The average frame rate since the last call, and the share of seconds that were slow. Gives nothing before the first second is counted.
export function takeSmoothness() {
  const taken = seconds ? { fps: Math.round(shown / seconds), slow_share: Math.round(slow / seconds * 100) / 100 } : {};
  seconds = shown = slow = 0;
  return taken;
}
