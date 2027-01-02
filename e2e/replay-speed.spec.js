import { test, expect } from '@playwright/test';

// How many times longer a replay may take to draw than a fixed mix of drawing that is timed right beside each of its frames. A busy
// computer slows both alike, so this only changes when replays do. They are about 1.7 and .43.
for (const [name, limit, options] of [
  ['1,000 attempts with moving traps', 1.95, { count: 1000 }],
  ['100 attempts that burst together', .52, { count: 100, spikes: true }],
]) test(`a replay of ${name} stays quick to draw`, async ({ page }) => {
  // A busy computer takes three times as long.
  test.slow();
  await page.goto('/privacy');
  const ratio = await page.evaluate(async ({ count, spikes }) => {
    const load = name => import(`/src/${name}.js`);
    const [{ TYPES, emptyLevel, paintObject, paintTrigger }, { rerunAttempt, planReplay, replayFrame }, { drawPage, endingLayout }] = await Promise.all(['level', 'replay', 'draw'].map(load));
    const level = emptyLevel(32, 18), [terrain, events] = level.layers, paint = (type, x, y) => paintObject(level, terrain.id, type, x, y);
    for (let x = 0; x < 32; x++) paint(TYPES.BLOCK, x, 16);
    paint(TYPES.SPAWN, 2, 15); paint(TYPES.EXIT, 29, 15);
    if (spikes) for (let x = 9; x < 15; x++) paint(TYPES.SPIKE_UP, x, 15);
    const traps = [TYPES.ONE_WAY, TYPES.ONE_WAY, TYPES.BUZZSAW].map((type, i) => paint(type, 8 + 6 * i, 3));
    const trigger = paintTrigger(level, events.id, 5, 15);
    trigger.targets = traps.map(({ id, x, y }) => ({ id, x, y: y + 7, speed: 12 }));
    const RIGHT = 2, RIGHT_JUMP = 5;
    // Every attempt runs and hops at its own times, so no two match.
    const attempt = i => [[RIGHT, 60 + i % 37], ...Array.from({ length: 3 + i % 4 }, (_, hop) => [[RIGHT_JUMP, 12 + (i * 7 + hop) % 25], [RIGHT, 30 + (i * 13 + hop * 5) % 41]]).flat()];
    // A replay ends with the only attempt that made it. Nobody makes it over the spikes.
    const runs = [];
    let won;
    for (let i = 0; runs.length < (spikes ? count : count - 1); i++) { const run = rerunAttempt(level, attempt(i), i, i); if (run.outcome === 'won') won = run; else runs.push(run); }
    if (won) runs.push(won);
    const open = (width, height) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas.getContext('2d'); };
    const ctx = open(1920, 1080), plan = planReplay(runs), ending = { layout: endingLayout(level, 960), stamp: 1, staple: 0, actions: [], tries: runs.length };
    const replay = part => { const time = spikes ? plan.playDuration - .3 + .9 * part : plan.playDuration * part; drawPage(ctx, level, { mode: 'play', recap: replayFrame(runs, time, plan), animationTime: time, ending }); };
    const beside = open(1920, 1080), layer = open(1920, 1080), piece = open(96, 84);
    for (const on of [layer, piece]) on.fillRect(8, 8, on.canvas.width / 2, on.canvas.height / 2);
    // Tilted pictures, straight ones, shapes and whole layers, each about as much as a replay has.
    const fixed = () => {
      const at = (i, tilt = 0) => beside.setTransform(1, 0, tilt, 1, i * 37 % 1800, i * 53 % 980);
      beside.globalAlpha = .8;
      for (let i = 0; i < 500; i++) { at(i, .1); beside.drawImage(piece.canvas, 0, 0); }
      for (let i = 0; i < 1500; i++) { at(i); beside.drawImage(piece.canvas, 0, 0); }
      for (let i = 0; i < 1000; i++) { at(i); beside.beginPath(); for (let corner = 0; corner < 36; corner++) beside.lineTo(12 * Math.cos(corner / 6), 12 * Math.sin(corner / 6)); beside.fill(); }
      beside.setTransform(1, 0, 0, 1, 0, 0); for (let i = 0; i < 4; i++) beside.drawImage(layer.canvas, 0, 0);
    };
    // Reading a pixel waits until everything is drawn.
    const time = (on, draw) => { const start = performance.now(); draw(); on.getImageData(0, 0, 1, 1); return performance.now() - start; };
    // The pictures that are kept get made in the first frame.
    time(ctx, () => replay(0)); time(beside, fixed);
    let ours = 0, theirs = 0;
    for (let i = 0; i <= 15; i++) {
      await new Promise(requestAnimationFrame);
      theirs += time(beside, fixed); ours += time(ctx, () => replay(i / 15));
    }
    return ours / theirs;
  }, options);
  expect(ratio).toBeLessThan(limit);
});
