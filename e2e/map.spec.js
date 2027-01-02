import { test, expect, devices } from '@playwright/test';
import { replayLink } from '../src/replay-format.js';
import { recordStroll, strollLevel } from './stroll.js';
import runs from '../test/starter-runs.json' with { type: 'json' };

const PROGRESS = 'margin-of-error:progress:v1';
const LEVEL_TWO = 'solid-ground';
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

test('a map that was left open keeps what is finished in another tab', async ({ page, context }) => {
  await finished(page, ['baby-steps']);
  await page.goto('/play');
  await expect(stop(page, 'Level 3, locked')).toBeAttached();
  const other = await context.newPage();
  await other.goto('/levels');
  await other.evaluate(async id => (await import('/src/progress.js')).finishLevel(id), LEVEL_TWO);
  await other.close();
  await expect(stop(page, /^Level 3, (?!locked)/)).toBeAttached();
  await page.keyboard.press('ArrowRight');
  await expect(here(page)).toHaveText(/^2\. /);
  const { done } = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), PROGRESS);
  expect(done.sort()).toEqual(['baby-steps', LEVEL_TWO].sort());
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

test('the map stays as big as it is while the blob travels, whatever there is to say about a level', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await finished(page, ['baby-steps', LEVEL_TWO, 'sharp-pencils', 'thin-lines', 'loose-change'], 'baby-steps');
  await page.goto('/play');
  for (const width of [340, 390, 660, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    await page.keyboard.press('Home'); await expect(here(page)).toHaveText(/^1\. /);
    const size = () => page.locator('#stage').evaluate(stage => stage.clientHeight), before = await size();
    for (const text of [/^2\. /, /^3\. /, /^4\. /, /^5\. /, /^6\. /, /to open this door/]) {
      await page.keyboard.press('ArrowRight'); await expect(here(page)).toHaveText(text);
      expect(await size(), `${width} ${text}`).toBe(before);
    }
  }
});

test('the map is never blank when its size changes', async ({ page }) => {
  await page.goto('/play');
  await expect(here(page)).toHaveText(/^1\. /);
  // Looks at what is on the screen right after a frame is done.
  const drawn = await page.evaluate(() => new Promise(resolve => {
    const canvas = document.querySelector('#world'), stage = document.querySelector('#stage'), { port1, port2 } = new MessageChannel(), before = canvas.height;
    port1.onmessage = () => resolve({ resized: canvas.height !== before, alpha: canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3] });
    requestAnimationFrame(() => { stage.style.height = `${stage.clientHeight - 30}px`; port2.postMessage(0); });
  }));
  expect(drawn).toEqual({ resized: true, alpha: 255 });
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
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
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

const A = 0, B = 1, START = 9, UP = 12, DOWN = 13;
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', NINTENDO = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)';
// Connects a made-up controller. A press lasts for a few frames.
async function controller(page, id = XBOX) {
  await page.addInitScript(id => {
    window.pad = { id, connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    navigator.getGamepads = () => [null, window.pad];
  }, id);
  const hold = (button, pressed) => page.evaluate(([button, pressed]) => { window.pad.buttons[button].pressed = pressed; }, [button, pressed]);
  return { hold, press: async button => { await hold(button, true); await page.waitForTimeout(60); await hold(button, false); await page.waitForTimeout(60); } };
}

test('a controller opens the settings with Start and works them without moving the game', async ({ page }) => {
  const settings = page.getByRole('group', { name: 'Settings' }), full = page.getByRole('checkbox', { name: 'Full frame rate' }), last = page.getByRole('link', { name: 'Leave level' }), opener = page.getByRole('button', { name: 'Settings' });
  const picture = () => page.locator('#page').evaluate(canvas => canvas.toDataURL());
  // Every jump leaves a puff of ink, and nothing else on this page moves with reduced motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { hold, press } = await controller(page);
  await page.goto('/play');
  await expect(opener).toBeVisible();
  await hold(START, true);
  await expect(settings).toBeVisible();
  await page.waitForTimeout(200);
  await expect(settings, 'holding Start counts once').toBeVisible();
  await hold(START, false);
  await press(B);
  await expect(settings).toBeHidden();
  await expect(page).toHaveURL('/play');

  await page.goto('/play/baby-steps');
  await expect(opener).toBeVisible();
  const still = await picture();
  await press(START);
  await expect(settings).toBeVisible();
  await press(DOWN);
  await expect(full).toBeFocused(); await expect(full).toHaveCSS('outline-style', 'solid');
  await hold(A, true);
  await expect(full).toBeChecked();
  await press(START);
  await expect(settings).toBeHidden();
  await page.waitForTimeout(150);
  expect(await picture(), 'the press that chose something is not a jump').toBe(still);
  await hold(A, false); await page.waitForTimeout(60); await hold(A, true);
  await expect.poll(picture, 'the next one is').not.toBe(still);
  await hold(A, false);
  await expect.poll(picture, 'it lands').toBe(still);
  await press(START); await press(DOWN); await press(A);
  await expect(full).not.toBeChecked();
  await page.evaluate(() => { document.querySelector('.menu:popover-open').hidePopover(); window.pad.buttons[0].pressed = true; });
  await expect.poll(picture, 'one that starts as the settings close is a jump').not.toBe(still);
  await hold(A, false);
  await press(START); await press(UP);
  await expect(last).toBeFocused();
  await hold(A, true);
  await expect(page).toHaveURL('/play');
});

test('a Nintendo controller chooses with the button on the right and goes back with the one at the bottom', async ({ page }) => {
  const settings = page.getByRole('group', { name: 'Settings' }), full = page.getByRole('checkbox', { name: 'Full frame rate' });
  const picture = () => page.locator('#page').evaluate(canvas => canvas.toDataURL());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { hold, press } = await controller(page, NINTENDO), [BOTTOM, RIGHT] = [0, 1];
  await page.goto('/play');
  await expect(here(page)).toHaveText('1. Baby steps');
  await press(BOTTOM);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL('/play');
  await hold(RIGHT, true);
  await expect(page).toHaveURL('/play/baby-steps');

  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
  const still = await picture();
  await press(START); await press(DOWN); await press(RIGHT);
  await expect(full).toBeChecked();
  await hold(BOTTOM, true);
  await expect(settings).toBeHidden();
  await page.waitForTimeout(150);
  expect(await picture(), 'the press that went back is not a jump').toBe(still);
  await hold(BOTTOM, false); await page.waitForTimeout(60); await hold(BOTTOM, true);
  await expect.poll(picture, 'the next one is').not.toBe(still);
  await hold(BOTTOM, false);
  await press(START); await press(DOWN);
  await expect(full, 'going back chose nothing').toBeChecked();
});

for (const [name, id, confirm, other] of [['an Xbox', XBOX, 0, 1], ['a Nintendo', NINTENDO, 1, 0]]) {
  test(`${name} controller goes on after a win with its own button`, async ({ page }) => {
    const now = new Date('2026-01-01T12:00:00Z');
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now.getTime() + 1000);
    const { hold } = await controller(page, id), carryOn = page.getByRole('button', { name: 'Carry on' });
    await page.goto('/play/baby-steps');
    await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription(/Baby steps/);
    await playRun(page, runs['baby-steps']);
    await page.clock.runFor(8000);
    await expect(carryOn).toBeVisible();
    await hold(other, true); await page.clock.runFor(100); await hold(other, false); await page.clock.runFor(100);
    await expect(carryOn).toBeVisible();
    await hold(confirm, true); await page.clock.runFor(100);
    await expect(page).toHaveURL('/play');
  });
}

test('Start and Escape hold a play test behind the settings, where it can be left', async ({ page }) => {
  const settings = page.getByRole('group', { name: 'Settings' }), leave = page.getByRole('button', { name: 'Leave play test' }), body = page.locator('body');
  const { press } = await controller(page);
  await page.goto('/editor?example=1');
  for (const [open, choose] of [
    [() => press(START), async () => { await press(UP); await expect(leave).toBeFocused(); await press(A); }],
    [() => page.keyboard.press('Escape'), async () => { await page.keyboard.press('ArrowUp'); await expect(leave).toBeFocused(); await page.keyboard.press('Enter'); }],
  ]) {
    await page.getByRole('button', { name: 'Play test', exact: true }).click();
    await open(); await expect(settings).toBeVisible();
    await open(); await expect(settings).toBeHidden();
    await expect(body).toBeFocused(); await expect(body).toHaveClass(/playing/);
    await open(); await choose();
    await expect(settings).toBeHidden();
    await expect(body).not.toHaveClass(/playing/);
  }
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(leave, 'there is nothing to leave').toHaveCount(0);
});

test('a controller travels the map and enters a level', async ({ page }) => {
  await finished(page, ['baby-steps', 'solid-ground'], 'baby-steps');
  const { hold } = await controller(page);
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
