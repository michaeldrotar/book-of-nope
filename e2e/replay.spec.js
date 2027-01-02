import { test, expect } from '@playwright/test';

test('a replay shows what only moved in an attempt that failed', async ({ page }) => {
  await page.goto('/privacy');
  const shades = await page.evaluate(async () => {
    const [{ TYPES, emptyLevel, paintObject, paintTrigger }, { rerunAttempt, planReplay, replayFrame }, { drawPage, endingLayout }] = await Promise.all(['level', 'replay', 'draw'].map(name => import(`/src/${name}.js`)));
    const level = emptyLevel(16, 10), [{ id }, events] = level.layers;
    for (let x = 0; x < 16; x++) for (const y of [8, 9]) paintObject(level, id, TYPES.BLOCK, x, y);
    paintObject(level, id, TYPES.SPAWN, 7, 7); paintObject(level, id, TYPES.EXIT, 14, 7); paintObject(level, id, TYPES.SPIKE_UP, 2, 7);
    // The floor at 10 and 11 leaves the page once he goes to the left.
    const trigger = paintTrigger(level, events.id, 5, 7);
    trigger.targets = level.layers[0].objects.filter(({ x, y }) => (x === 10 || x === 11) && y >= 8).map(({ id, x, y }) => ({ id, x, y: y + 5, speed: 12 }));
    const runs = [rerunAttempt(level, [[0, 400]], 0, 0), rerunAttempt(level, [[2, 400]], 1, 1)], plan = planReplay(runs);
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 400;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }), ending = { layout: endingLayout(level, 640), stamp: 1, staple: 0, actions: [], tries: 2 };
    // The color of a part of the floor, where the paper's grain evens out.
    const at = (time, x) => {
      drawPage(ctx, level, { mode: 'play', recap: replayFrame(runs, time, plan), animationTime: time, ending });
      const { data } = ctx.getImageData(x * 40 + 10, 8 * 40 + 8, 60, 20); let sum = [0, 0, 0]; for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4] += data[i] * 4 / data.length;
      return sum;
    };
    const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), hit = plan.timings[0].start + runs[0].triggerHits[0][1] / 120;
    return { outcomes: runs.map(({ outcome }) => outcome), before: apart(at(hit - .05, 10), at(hit - .05, 12)), moving: apart(at(hit + .02, 10), at(hit + .02, 12)), gone: apart(at(hit + .6, 10), at(hit + .6, 12)) };
  });
  expect(shades.outcomes).toEqual(['dead', 'won']);
  expect(shades.before).toBeLessThan(8);
  expect(shades.moving).toBeGreaterThan(30);
  expect(shades.gone).toBeGreaterThan(30);
});
