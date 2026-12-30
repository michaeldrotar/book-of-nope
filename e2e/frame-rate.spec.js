import { test, expect, devices } from '@playwright/test';
import runs from '../test/starter-runs.json' with { type: 'json' };

const { defaultBrowserType, ...phone } = devices['iPhone 13'];
const FAST = 1000 / 120;
test.beforeEach(({ context }) => context.route('**/api/query', route => route.abort()));

// A made-up screen that shows 120 frames a second, one at a time. `watch` counts the frames that the game draws.
const fastScreen = (page, gap = FAST) => page.addInitScript(gap => {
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
const drawn = page => page.evaluate(() => window.watch(120));
const settings = page => page.getByRole('button', { name: 'Settings' }), full = page => page.getByRole('checkbox', { name: 'Full frame rate' });
const limit = page => page.getByRole('checkbox', { name: 'Limit frame rate in background' });
const save = (page, ...choices) => page.addInitScript(choices => { for (const choice of choices) localStorage.setItem(`margin-of-error:${choice}`, 'on'); }, choices);
const otherWindow = (page, used) => page.evaluate(used => { document.hasFocus = () => !used; }, used);

for (const [name, path] of [['map', '/play'], ['level', '/play/baby-steps']]) test(`the ${name} draws every frame of a fast screen once the player asks for it`, async ({ page }) => {
  await fastScreen(page); await page.goto(path);
  await expect(settings(page)).toBeVisible();
  await expect.poll(() => drawn(page)).toBe(60);
  // By keyboard, without a reload.
  await settings(page).focus(); await page.keyboard.press('Enter');
  await expect(full(page)).not.toBeChecked();
  await page.keyboard.press('Tab'); await page.keyboard.press('Space'); await page.keyboard.press('Escape');
  await expect(full(page)).toBeHidden();
  await expect.poll(() => drawn(page)).toBe(120);
  await page.reload();
  await expect.poll(() => drawn(page), 'the browser remembers').toBe(120);
  await settings(page).click(); await full(page).click(); await page.keyboard.press('Escape');
  await expect.poll(() => drawn(page)).toBe(60);
});

for (const [name, path] of [['map', '/play'], ['level', '/play/baby-steps']]) test(`the ${name} draws less behind another window once the player asks for it`, async ({ page }) => {
  await fastScreen(page); await page.goto(path);
  await otherWindow(page, true);
  await expect.poll(() => drawn(page), 'off to begin with').toBe(60);
  await settings(page).focus(); await page.keyboard.press('Enter');
  await expect(limit(page)).not.toBeChecked();
  await page.keyboard.press('Tab'); await page.keyboard.press('Space'); await page.keyboard.press('Tab'); await page.keyboard.press('Space');
  await expect(full(page)).toBeChecked(); await expect(limit(page)).toBeChecked();
  await page.keyboard.press('Escape');
  await expect.poll(() => drawn(page)).toBe(30);
  await otherWindow(page, false);
  expect(await page.evaluate(() => window.watch(1)), 'the next frame is back at the full rate').toBe(1);
  expect(await drawn(page)).toBe(120);
  await page.reload();
  await expect.poll(() => drawn(page)).toBe(120);
  await otherWindow(page, true);
  await expect.poll(() => drawn(page), 'the browser remembers').toBe(30);
});

test('a 60 Hz screen gets every other frame behind another window', async ({ page }) => {
  await fastScreen(page, 1000 / 60); await save(page, 'limit-in-background'); await page.goto('/play/baby-steps');
  await expect.poll(() => drawn(page)).toBe(120);
  await otherWindow(page, true);
  await expect.poll(() => drawn(page)).toBe(60);
});

for (const [name, choices, rate] of [['60', [], 60], ['120', ['full-frame-rate'], 120], ['30', ['limit-in-background'], 30]]) test(`a recorded run wins on a fast screen at ${name} frames a second`, async ({ page }) => {
  await fastScreen(page); await save(page, ...choices);
  await page.goto('/play/sharp-pencils'); await otherWindow(page, true);
  await expect.poll(() => drawn(page)).toBe(rate);
  await page.evaluate(run => {
    const held = new Set(), press = (code, down) => { if (held.has(code) !== down) { held[down ? 'add' : 'delete'](code); window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code })); } };
    for (const [pressed, ticks] of run) { press('ArrowLeft', pressed % 3 === 0); press('ArrowRight', pressed % 3 === 2); press('Space', pressed >= 3); window.watch(ticks); }
    window.watch(60);
  }, runs['sharp-pencils']);
  await expect(page.getByRole('button', { name: 'Skip to final sheet' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use(phone);
  test('the settings are easy to tap, and their words fit the narrowest screens', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const path of ['/play', '/play/baby-steps']) {
      await page.goto(path); await settings(page).tap();
      for (const setting of [full(page), limit(page)]) {
        const row = page.locator('.setting').filter({ has: setting });
        await expect(row).toBeInViewport({ ratio: 1 });
        for (const target of [settings(page), row]) { const { width, height } = await target.boundingBox(); expect(Math.min(width, height)).toBeGreaterThanOrEqual(44); }
        await row.tap(); await expect(setting).toBeChecked();
        await row.tap(); await expect(setting).not.toBeChecked();
      }
    }
  });
});
