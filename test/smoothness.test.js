import test from 'node:test';
import assert from 'node:assert/strict';

// A page on a screen that shows a frame every `gap` milliseconds. `pass` lets time go by, and `asked` counts the frames that were asked for.
let gap, asked = 0, hide;
globalThis.document = { hidden: false, addEventListener: (_, run) => { hide = () => { document.hidden = true; run(); document.hidden = false; }; } };
globalThis.requestAnimationFrame = run => { asked++; setTimeout(() => run(Date.now()), gap); };
const { active, takeSmoothness } = await import('../src/smoothness.js');
const start = (t, each) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  gap = each;
  // Finishes what is still being counted.
  t.after(() => { pass(60_000); takeSmoothness(); });
  const pass = time => { for (let i = 0; i < time; i++) t.mock.timers.tick(1); };
  return pass;
};

test('the frame rate is that of the screen, and a second under 30 is slow', t => {
  const pass = start(t, 20);
  assert.deepEqual(takeSmoothness(), {}, 'nothing was counted yet');
  active(); pass(4000);
  assert.deepEqual(takeSmoothness(), { fps: 50, slow_share: 0 });
  assert.deepEqual(takeSmoothness(), {}, 'each second counts once');
  active(); pass(10_000); gap = 50; active(); pass(10_000);
  assert.deepEqual(takeSmoothness(), { fps: 35, slow_share: .5 });
});

test('a hidden page is not a slow one', t => {
  const pass = start(t, 20);
  active(); pass(2500); hide(); gap = 700; pass(3000);
  assert.deepEqual(takeSmoothness(), {});
});

test('counting stops when the player does', t => {
  const pass = start(t, 20);
  active(); pass(60_000);
  const before = asked;
  pass(60_000);
  assert.equal(asked, before);
  active(); pass(4000);
  assert.ok(asked > before);
});
