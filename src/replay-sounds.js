// What is heard while every attempt replays at once: all of the winning run, and behind it only what the others did differently. What many of
// them do together is heard once, so it never piles up.
import { DEATHS, MOVES } from './ear.js';
import { STEP } from './engine.js';
import { heardIn, timeOnReplay } from './replay.js';

const ENDS = new Set(Object.values(DEATHS));
// How much quieter the other attempts are, in decibels.
const BEHIND = { ends: -3, moves: -4, other: -8 };
// Sounds of a kind this close to each other, in seconds and in cells, are one. What moves in many attempts is heard again after `AGAIN` seconds.
const SOON = .15, CLOSE = 2, AGAIN = 1.5, ENDS_APART = .09;
// How long it may take in every frame to work out attempts that nobody has listened to yet, in milliseconds.
const BUDGET = 5;

const known = (a, b) => a.key === b.key && (a.id === undefined ? Math.abs(a.time - b.time) < SOON && Math.hypot(a.x - b.x, a.y - b.y) < CLOSE : a.id === b.id && Math.abs(a.time - b.time) < AGAIN);

// Gives a function with everything to play from one time of the ending to another.
export function replaySounds({ runs, timings, intro }, level) {
  const winner = runs.findLastIndex(({ outcome }) => outcome === 'won'), sounds = [];
  const waiting = [...runs.keys()].filter(index => index !== winner).sort((a, b) => timings[a].end - timings[b].end);
  if (winner >= 0) waiting.unshift(winner);
  function add(index, heard) {
    const run = runs[index], timing = timings[index];
    for (const { tick, late = 0, ...sound } of heard) {
      // What goes on after he is gone takes as long as it did.
      const after = Math.max(0, tick * STEP - run.duration), time = intro + timeOnReplay(run, timing, tick * STEP - after) + after + late;
      if (index === winner) { sounds.push({ ...sound, time }); continue; }
      const ends = ENDS.has(sound.key), last = ends && sounds.find(other => ENDS.has(other.key) && Math.abs(other.time - time) < ENDS_APART);
      // Attempts that end at almost the same moment are one sound, a little bigger for each.
      if (last) last.size++;
      else if (ends || !sounds.some(other => known(other, { ...sound, time }))) sounds.push({ ...sound, time, more: (sound.more ?? 0) + BEHIND[ends ? 'ends' : MOVES.has(sound.key) ? 'moves' : 'other'], ...(ends && { size: 1 }) });
    }
  }
  return (from, to) => {
    for (const until = performance.now() + BUDGET; waiting.length;) {
      const heard = heardIn(runs[waiting[0]], level, performance.now() < until);
      if (!heard) break;
      add(waiting.shift(), heard);
    }
    return sounds.filter(({ time }) => time >= from && time < to);
  };
}
