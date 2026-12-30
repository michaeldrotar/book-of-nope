import { fullFrameRate } from './frame-rate.js';

// Runs a page's animation frames only while it has something to show, so a page where nothing changes costs nothing.
// `frame` gets the time and returns how many milliseconds the next one can wait: 0 for the next frame the screen shows, or
// Infinity for not until `wake`.
// A screen that shows 120 frames a second gets every other one, which is as smooth as most screens go for half the work,
// unless the player asked for all of them.
const SOON = 9.5;
export function openLoop(frame) {
  let asked = 0, timer = 0, shown = -Infinity;
  const ask = () => {
    timer = 0;
    asked ||= requestAnimationFrame(now => { asked = 0; if (now - shown < SOON && !fullFrameRate()) ask(); else { shown = now; run(now); } });
  };
  function run(now) {
    const wait = frame(now);
    if (asked || timer) return;
    if (!wait) ask(); else if (wait < Infinity) timer = setTimeout(ask, wait);
  }
  return {
    // Asks for the next frame now.
    wake() { clearTimeout(timer); ask(); },
  };
}
