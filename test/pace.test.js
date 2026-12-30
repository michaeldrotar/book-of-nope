import test from 'node:test';
import assert from 'node:assert/strict';
import { openLoop } from '../src/pace.js';

// Runs a loop on a made-up screen that shows a frame every `gap` milliseconds. `waits` is how long each frame says to wait.
function watch(t, waits, gap = 20) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let shown = [];
  globalThis.requestAnimationFrame = run => setTimeout(() => run(Date.now()), gap - Date.now() % gap);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  const loop = openLoop(now => { shown.push(now); return waits.length > 1 ? waits.shift() : waits[0]; });
  // One millisecond at a time, because each step can set a new timer.
  const pass = time => { for (let i = 0; i < time; i++) t.mock.timers.tick(1); const seen = shown; shown = []; return seen; };
  return { loop, pass };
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
