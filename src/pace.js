import { fullFrameRate } from './frame-rate.js';

// Runs a page's animation frames only while it has something to show, so a page where nothing changes costs nothing.
// `frame` gets the time and whether to draw, and returns how many milliseconds the next one can wait: 0 for the next frame
// the screen shows, or Infinity for not until `wake`.
// A screen that shows 120 frames a second gets every other one, which is as smooth as most screens go for half the work,
// unless the player asked for all of them. While `limited` says so, frames come as often but only 30 a second draw. A screen's
// own rate may not divide by 30, so each of those is due a set time after the last one was, not after it was drawn.
const SOON = 9.5, LIMITED = 1000 / 30, EARLY = 2;
export function openLoop(frame, limited = () => false) {
  let asked = 0, timer = 0, shown = -Infinity, due = 0;
  const ask = () => {
    timer = 0;
    asked ||= requestAnimationFrame(now => { asked = 0; if (now - shown < SOON && !fullFrameRate()) ask(); else { shown = now; run(now); } });
  };
  function run(now) {
    const less = limited(), draws = !less || now >= due - EARLY;
    if (draws) due = (less && now - due < LIMITED ? due : now) + LIMITED;
    const wait = frame(now, draws);
    if (asked || timer) return;
    if (!wait) ask(); else if (wait < Infinity) timer = setTimeout(ask, wait);
  }
  return {
    // Asks for the next frame now.
    wake() { clearTimeout(timer); ask(); },
  };
}
