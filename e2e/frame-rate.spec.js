import { test, expect, devices } from '@playwright/test';
import runs from '../test/starter-runs.json' with { type: 'json' };

const { defaultBrowserType, ...phone } = devices['iPhone 13'];
const FAST = 1000 / 120;
test.beforeEach(({ context }) => context.route('**/api/query', route => route.abort()));

// A made-up screen that shows 120 frames a second, one at a time. `watch` counts the frames that the game draws.
const fastScreen = page => page.addInitScript(gap => {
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
}, FAST);
const drawn = page => page.evaluate(() => window.watch(120));
const settings = page => page.getByRole('button', { name: 'Settings' }), full = page => page.getByRole('checkbox', { name: 'Full frame rate' });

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

for (const rate of ['off', 'on']) test(`a recorded run wins on a fast screen with the setting ${rate}`, async ({ page }) => {
  await fastScreen(page); await page.addInitScript(rate => localStorage.setItem('margin-of-error:full-frame-rate', rate), rate);
  await page.goto('/play/sharp-pencils');
  await expect.poll(() => drawn(page)).toBe(rate === 'on' ? 120 : 60);
  await page.evaluate(run => {
    const held = new Set(), press = (code, down) => { if (held.has(code) !== down) { held[down ? 'add' : 'delete'](code); window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code })); } };
    for (const [pressed, ticks] of run) { press('ArrowLeft', pressed % 3 === 0); press('ArrowRight', pressed % 3 === 2); press('Space', pressed >= 3); window.watch(ticks); }
    window.watch(60);
  }, runs['sharp-pencils']);
  await expect(page.getByRole('button', { name: 'Skip to final sheet' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use(phone);
  test('the setting is easy to tap, and its words fit', async ({ page }) => {
    for (const path of ['/play', '/play/baby-steps']) {
      await page.goto(path); await settings(page).tap();
      const row = page.locator('.setting');
      await expect(row).toBeInViewport({ ratio: 1 });
      for (const target of [settings(page), row]) { const { width, height } = await target.boundingBox(); expect(Math.min(width, height)).toBeGreaterThanOrEqual(44); }
      await row.tap(); await expect(full(page)).toBeChecked();
      await row.tap(); await expect(full(page)).not.toBeChecked();
    }
  });
});
