import test from 'node:test';
import assert from 'node:assert/strict';
import { mostDistinct } from '../src/distinct.js';
import { emptyLevel, paintObject, TYPES } from '../src/level.js';
import { inkOf, prepareInk, rerunAttempt } from '../src/replay.js';

const WAIT = 1, RIGHT = 2, LEFT = 0;
const level = emptyLevel(20, 10), [{ id: layer }] = level.layers, paint = (type, x, y) => paintObject(level, layer, type, x, y);
for (let x = 0; x < 20; x++) paint(TYPES.BLOCK, x, 9);
paint(TYPES.SPAWN, 9, 8); paint(TYPES.EXIT, 12, 8); paint(TYPES.SPIKE_UP, 2, 8);
const runs = [[[LEFT, 20], [WAIT, 9]], [[LEFT, 21], [WAIT, 9]], [[LEFT, 22], [WAIT, 9]], [[LEFT, 400]], [[RIGHT, 20], [WAIT, 9]], [[RIGHT, 400]]].map((inputs, i) => rerunAttempt(level, inputs, i));

test('the winner and the attempts least like the others are picked, in the order they were played', () => {
  assert.equal(runs.at(-1).outcome, 'won'); assert.equal(runs[3].outcome, 'dead');
  assert.deepEqual(mostDistinct(runs, 1), [runs[5]]);
  assert.deepEqual(mostDistinct(runs, 2), [runs[3], runs[5]]);
  // Of the three that are nearly alike, one is enough.
  assert.equal(mostDistinct(runs, 4).filter(run => runs.indexOf(run) < 3).length, 1);
  assert.deepEqual(mostDistinct(runs, 100), runs);
});

test('ink that is worked out a little at a time is the same as all at once', () => {
  const again = () => rerunAttempt(level, [[LEFT, 400]], 0), whole = inkOf(again(), level), run = again();
  let times = 0; while (!inkOf(run, level, performance.now() + .1)) times++;
  assert.ok(times > 1);
  const { stains, drops, body: { frames }, tracks } = inkOf(run, level);
  assert.deepEqual({ stains, drops, frames, tracks }, { stains: whole.stains, drops: whole.drops, frames: whole.body.frames, tracks: whole.tracks });
  const next = again(); prepareInk([next], level, 1e4);
  assert.ok(inkOf(next, level, 0));
});
