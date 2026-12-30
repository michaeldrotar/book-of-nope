import { test, expect, devices } from '@playwright/test';
import { replayLink } from '../src/replay-format.js';
import { recordStroll, strollLevel } from './stroll.js';
import runs from '../test/starter-runs.json' with { type: 'json' };

const PROGRESS = 'margin-of-error:progress:v1';
const stop = (page, name) => page.getByRole('list').getByRole('link', { name });
const here = page => page.getByRole('heading', { level: 2 });
const finished = (page, done, at = done.at(-1)) => page.addInitScript(([key, value]) => {
  if (!localStorage.getItem(key)) localStorage.setItem(key, value);
}, [PROGRESS, JSON.stringify({ done, at })]);

// The maps that come with the site are played here, whatever the local database has.
test.beforeEach(({ context }) => context.route('**/api/query', route => route.abort()));

async function playRun(page, inputs) {
  let down = [];
  for (const [pressed, ticks] of inputs) {
    const keys = [pressed % 3 === 0 && 'ArrowLeft', pressed % 3 === 2 && 'ArrowRight', pressed >= 3 && 'Space'].filter(Boolean);
    for (const key of down) if (!keys.includes(key)) await page.keyboard.up(key);
    for (const key of keys) if (!down.includes(key)) await page.keyboard.down(key);
    down = keys;
    await page.clock.runFor(Math.round(ticks * 1000 / 120));
  }
  await page.clock.runFor(300);
  for (const key of down) await page.keyboard.up(key);
}

test('finishing a map opens the way to the next, and the browser remembers', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const now = new Date('2026-01-01T12:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now.getTime() + 1000);
  await page.goto('/play');
  await expect(stop(page, 'Level 2, locked')).toBeAttached();
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(600);
  await expect(here(page)).toHaveText('Finish Baby steps to open this door.');
  await page.keyboard.press('Space');
  await page.clock.runFor(600);
  await expect(page).toHaveURL('/play/baby-steps');
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription(/Baby steps/);

  await playRun(page, runs['baby-steps']);
  await expect(page.getByRole('region', { name: 'Attempt replay' })).toContainText('Page complete in one try');
  await page.clock.runFor(8000);
  await expect(page.getByRole('button', { name: 'Carry on' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/play');
  await expect(stop(page, 'Level 1, Baby steps, done')).toBeAttached();
  // The path draws itself, the door unlocks and the blob goes to it.
  await page.clock.runFor(5000);
  await expect(here(page)).toHaveText('2. Solid ground');
  await page.reload();
  await expect(here(page)).toHaveText('2. Solid ground');
  await expect(page.getByText('1 of 10 done')).toBeVisible();
  expect(errors).toEqual([]);
});

test('presses made on the way are kept, and End and Home cross the whole map', async ({ page }) => {
  await finished(page, Object.keys(runs), 'baby-steps');
  await page.goto('/play');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(here(page)).toHaveText('3. Sharp pencils');
  await page.keyboard.press('End');
  await expect(here(page)).toHaveText('10. Mind the margin');
  await page.keyboard.press('Home');
  await expect(here(page)).toHaveText('1. Baby steps');
  // Enter pressed on the way goes in at the door ahead.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/play/solid-ground');
});

test('Escape holds a level or the map behind the settings, and a level can be left from there', async ({ page }) => {
  const settings = page.getByRole('group', { name: 'Settings' }), picture = () => page.locator('#page').evaluate(canvas => canvas.toDataURL());
  await finished(page, ['baby-steps'], 'baby-steps');
  await page.goto('/play');
  await page.keyboard.press('Escape');
  await expect(settings).toBeVisible();
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(here(page)).toHaveText('1. Baby steps');
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/play/baby-steps');
  await page.keyboard.press('Escape');
  await expect(settings).toBeVisible();
  const held = await picture();
  await page.keyboard.press('ArrowRight', { delay: 200 });
  expect(await picture()).toBe(held);
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await page.keyboard.press('ArrowRight', { delay: 200 });
  expect(await picture()).not.toBe(held);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/play');
});

test('beating the map of a shared replay does not finish a map of the main game', async ({ page, baseURL }) => {
  await page.goto('/replays');
  await page.getByRole('button', { name: 'Open a link or file' }).click();
  await page.getByRole('textbox', { name: 'Level or replay link' }).fill(replayLink(await recordStroll(strollLevel('A shared run')), baseURL));
  await page.getByRole('button', { name: 'Open link' }).click();
  await page.getByRole('button', { name: 'Play this level' }).click();
  await page.keyboard.down('ArrowRight');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Carry on' })).toBeHidden();
  await page.goto('/play');
  await expect(page.getByText('0 of 10 done')).toBeVisible();
});

test('a controller travels the map and enters a level', async ({ page }) => {
  await finished(page, ['baby-steps', 'solid-ground'], 'baby-steps');
  await page.addInitScript(() => {
    window.pad = { axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    navigator.getGamepads = () => [null, window.pad];
  });
  const hold = (button, pressed) => page.evaluate(([button, pressed]) => { window.pad.buttons[button].pressed = pressed; }, [button, pressed]);
  await page.goto('/play');
  await expect(here(page)).toHaveText('1. Baby steps');
  await hold(15, true);
  await expect(here(page)).toHaveText('3. Sharp pencils');
  await hold(15, false);
  await hold(0, true);
  await expect(page).toHaveURL('/play/sharp-pencils');
});

for (const name of ['iPhone 13', 'iPhone 13 landscape']) {
  const { defaultBrowserType, ...phone } = devices[name];
  test.describe(`${name} with reduced motion`, () => {
    test.use({ ...phone, contextOptions: { reducedMotion: 'reduce' } });

    test('the map fits, holds still and opens a level with a tap', async ({ page }) => {
      await finished(page, ['baby-steps', 'solid-ground', 'sharp-pencils'], 'thin-lines');
      await page.goto('/play');
      await page.evaluate(() => document.fonts.ready);
      const { width, height } = page.viewportSize();
      expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([width, height]);
      await expect(page.getByRole('link', { name: 'Play', exact: true })).toBeInViewport({ ratio: 1 });
      await expect(stop(page, 'Level 4, Thin lines, next')).toBeInViewport({ ratio: .99 });
      const picture = () => page.locator('#world').evaluate(canvas => canvas.toDataURL());
      await page.waitForTimeout(200);
      const still = await picture();
      await page.waitForTimeout(300);
      expect(await picture()).toBe(still);

      await stop(page, 'Level 5, locked').tap({ force: true });
      await expect(here(page)).toHaveText('Finish Thin lines to open this door.');
      await stop(page, 'Level 4, Thin lines, next').tap();
      await expect(page).toHaveURL('/play/thin-lines');
    });
  });
}
