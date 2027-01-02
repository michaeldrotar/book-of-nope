// How many attempts a replay can show at once on this device and still run smoothly. It is settled before the replay starts, so none of them
// come or go while it plays.
import { drawTrial } from './paper-ink.js';

// The fewest that are ever shown, how many bursting blobs are timed, how long all that a replay draws in a frame may
// take, and how often the blobs are timed at least and for how long.
export const FEWEST = 20;
const TRIALS = 12, TIME = 50, ROUNDS = 3, TAKES = 30;
// What a replay draws takes this many times as long as its bursting blobs, for the processor and for the graphics card.
const PROCESSOR = 2.2, GRAPHICS = 1.2;
let each, learned = 1;
function timeEach() {
  const ctx = Object.assign(document.createElement('canvas'), { width: 600, height: 400 }).getContext('2d');
  const began = performance.now(); let best = Infinity;
  // The first ones are slower, because the browser hasn't got used to them.
  for (let i = 0; i < ROUNDS || performance.now() - began < TAKES; i++) {
    const start = performance.now(); drawTrial(ctx, TRIALS);
    const drawn = performance.now(); ctx.getImageData(0, 0, 1, 1);
    best = Math.min(best, Math.max(PROCESSOR * (drawn - start), GRAPHICS * (performance.now() - drawn)) / TRIALS);
  }
  return best;
}
export const attemptsToShow = () => Math.max(FEWEST, Math.round(TIME * learned / Math.max(.01, each ??= timeEach())));

// What a replay that showed some attempts tells about the next one. Only one that reached the limit can raise it. A frame is `SLOW` when it takes this many milliseconds.
const SLOW = 25, ENOUGH = 60;
export function learnPace(frames, shown) {
  if (frames.length < ENOUGH) return;
  const slow = frames.filter(time => time > SLOW).length / frames.length;
  learned = slow > .15 ? learned * .6 : slow < .03 && shown >= attemptsToShow() ? Math.min(4, learned * 1.4) : learned;
}
