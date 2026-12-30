import test from 'node:test';
import assert from 'node:assert/strict';
import { openLoop } from '../src/pace.js';

// Runs a loop on a made-up screen that shows a frame every `gap` milliseconds. `waits` is how long each frame says to wait.
function watch(t, waits, gap = 20, limited) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let shown = [];
  const ran = [];
  globalThis.requestAnimationFrame = run => setTimeout(() => run(Date.now()), gap - Date.now() % gap);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  const loop = openLoop((now, draws) => { if (draws) shown.push(now); else ran.push(now); return waits.length > 1 ? waits.shift() : waits[0]; }, limited);
  // One millisecond at a time, because each step can set a new timer.
  const pass = time => { for (let i = 0; i < time; i++) t.mock.timers.tick(1); const seen = shown; shown = []; return seen; };
  return { loop, pass, ran };
}

test('a page that moves draws every frame, and one with nothing to show stops until it is woken', t => {
  const { loop, pass } = watch(t, [0, 0, Infinity]);
  loop.wake();
  assert.deepEqual(pass(200), [20, 40, 60]);
  loop.wake(); loop.wake();
  assert.deepEqual(pass(200), [220]);
});

test('a page that rests waits as long as it asked, unless it is woken', t => {
  const { loop, pass } = watch(t, [100]);
  loop.wake();
  assert.deepEqual(pass(150), [20, 140]);
  loop.wake();
  assert.deepEqual(pass(100), [160]);
});

test('a screen faster than 100 frames a second gets every other frame', t => {
  const { loop, pass } = watch(t, [0], 8);
  loop.wake();
  assert.deepEqual(pass(60), [8, 24, 40, 56]);
});

for (const gap of [8, 13, 14, 16, 20]) test(`a limited page draws 30 frames a second and runs as often as before when the screen shows one every ${gap} ms`, t => {
  let limited = true;
  const { loop, pass, ran } = watch(t, [0], gap, () => limited);
  loop.wake();
  const drawn = pass(4000).length, every = gap < 9.5 ? 2 * gap : gap;
  assert.ok(Math.abs(drawn - 120) <= 2, `${drawn} frames in four seconds`);
  assert.ok(Math.abs(drawn + ran.length - 4000 / every) <= 1);
  limited = false;
  assert.equal(pass(every).length, 1);
});
