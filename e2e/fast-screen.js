const FAST = 1000 / 120;
// A made-up screen that shows 120 frames a second, one at a time. `watch` counts the frames that the game draws.
export const fastScreen = (page, gap = FAST) => page.addInitScript(gap => {
  let now = 1000, waiting = [], drew = false;
  performance.now = () => now;
  window.requestAnimationFrame = run => waiting.push(run);
  const { fill } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.fill = function (...args) { drew = true; return fill.apply(this, args); };
  window.watch = frames => {
    let drawn = 0;
    for (let i = 0; i < frames; i++) { now += gap; drew = false; for (const run of waiting.splice(0)) run(now); drawn += drew; }
    return drawn;
  };
}, gap);
// Plays a recorded run on it, a tick for each frame.
export const playRun = (page, run) => page.evaluate(run => {
  const held = new Set(), press = (code, down) => { if (held.has(code) !== down) { held[down ? 'add' : 'delete'](code); window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code })); } };
  for (const [pressed, ticks] of run) { press('ArrowLeft', pressed % 3 === 0); press('ArrowRight', pressed % 3 === 2); press('Space', pressed >= 3); window.watch(ticks); }
  window.watch(60);
}, run);
