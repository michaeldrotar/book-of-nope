// Picks the attempts that are least like each other, for replays that have more of them than a device can show.
import { STEP } from './engine.js';
import { PLAYER_FIELDS } from './replay.js';

// Where he is at even moments of the replay, and where he ends up, which counts as much as `LAST` of those.
const MOMENTS = 32, LAST = 8;
function traceOf({ frames, duration }, longest) {
  const trace = new Float32Array(2 * MOMENTS + 2), last = frames.length - PLAYER_FIELDS;
  for (let i = 0, at = 0; i < MOMENTS; i++) {
    const tick = Math.min(duration, longest * i / (MOMENTS - 1)) / STEP;
    while (at < last && frames[at + PLAYER_FIELDS] <= tick) at += PLAYER_FIELDS;
    trace.set([frames[at + 1], frames[at + 2]], 2 * i);
  }
  trace.set([frames[last + 1] * Math.sqrt(LAST), frames[last + 2] * Math.sqrt(LAST)], 2 * MOMENTS);
  return trace;
}

// At most `count` of the attempts, in the order they were played. It starts with the winner and goes on with the attempt least like all of those
// before it, so more of them always hold the fewer.
export function mostDistinct(runs, count) {
  if (count >= runs.length) return runs;
  const longest = runs.reduce((most, { duration }) => Math.max(most, duration), 0), traces = runs.map(run => traceOf(run, longest)), far = new Float64Array(runs.length).fill(Infinity), picked = [];
  let next = Math.max(0, runs.findLastIndex(({ outcome }) => outcome === 'won'));
  while (picked.length < count) {
    picked.push(next); far[next] = -1;
    const mine = traces[next]; let most = -1;
    for (const [i, trace] of traces.entries()) {
      if (far[i] < 0) continue;
      let apart = 0; for (let k = 0; k < mine.length; k++) apart += (mine[k] - trace[k]) ** 2;
      far[i] = Math.min(far[i], apart);
      if (far[i] > most) { most = far[i]; next = i; }
    }
  }
  return picked.sort((a, b) => a - b).map(index => runs[index]);
}
