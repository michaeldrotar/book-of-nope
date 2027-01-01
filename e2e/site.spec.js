import { test, expect, devices } from '@playwright/test';
import { packLevel } from '../src/format.js';
import { screenful, standIn } from './stand-in.js';
import { strollLevel } from './stroll.js';
import { UPDATES, updateAddress } from '../src/updates.js';

const data = packLevel(strollLevel('Walk')).buffer, map = { page: 'walkwalk00', address: 'CCCCCCC-one', title: 'One', maker: 'Ada', makerAddress: 'M9TQ2CH-ada', data };
const list = { address: '7WHD2XQ-short-walks', name: 'Short walks', note: '', maker: 'Ben', makerAddress: 'N9TQ2CH-ben' };
const site = standIn(test, {
  'replayShares:browse': () => screenful([]),
  'game:levels': () => [],
  'game:level': () => ({ setUp: false, data: null }),
  'lists:gallery': () => screenful([]),
  'lists:player': () => screenful([]),
  'lists:shared': () => ({ ...list, ...screenful([map]) }),
  'lists:step': () => ({ ...list, next: null }),
  'maps:gallery': () => screenful([map]),
  'maps:appearances': () => screenful([]),
  'maps:player': () => ({ name: 'Ada', address: map.makerAddress, ...screenful([map]) }),
  'maps:shared': () => map,
});

const LATEST = updateAddress(UPDATES[0]);
const PAGES = ['/', '/levels', '/lists', `/lists/${list.address}`, `/players/${map.makerAddress}`, '/privacy', '/whats-new', LATEST, '/admin', '/admin/reference', '/me', '/replays', '/play', '/editor', `/editor/${map.address}`, '/play/baby-steps', `/levels/${map.address}`, `/levels/${map.address}?list=${list.address}`];
const { defaultBrowserType, ...upright } = devices['iPhone 13'], { defaultBrowserType: _, ...sideways } = devices['iPhone 13 landscape'];

async function expectLinks(page) {
  const links = page.getByRole('navigation', { name: 'Site' }).getByRole('link');
  await expect(links).toHaveText(['Play', 'Levels', 'Lists', 'Replays', 'Create']);
  for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 });
}

for (const [screen, use] of Object.entries({ 'a wide screen': { viewport: { width: 1600, height: 900 } }, 'a laptop': {}, 'an upright phone': upright, 'a phone held sideways': sideways })) {
  test.describe(`on ${screen}`, () => {
    test.use(use);
    test('every page links to the whole site and to signing in', async ({ page }) => {
      for (const path of PAGES) {
        await test.step(path, async () => {
          await page.goto(site() + path);
          await expect(page.getByRole('navigation', { name: 'Stay Put Games' }).getByRole('link', { name: 'Sign in' })).toBeInViewport({ ratio: 1 });
          if (screen.includes('phone')) await page.getByRole('button', { name: 'Menu' }).click();
          await expectLinks(page);
        });
      }
    });
  });
}

test.describe('a phone', () => {
  test.use(upright);

  test('a playtest keeps the menu, and closing it goes back to the playtest', async ({ page }) => {
    await page.goto(`${site()}/editor?example=1`);
    await page.getByRole('button', { name: /Play test/ }).click();
    await page.getByRole('button', { name: 'Menu' }).click();
    await expectLinks(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation', { name: 'Site' })).toBeHidden();
    await expect(page.getByLabel('Level playfield')).toBeVisible();
  });
});

test('a picture in What’s new plays and pauses, and its title opens the update', async ({ page }) => {
  await page.goto(`${site()}/whats-new`);
  const [{ title }] = UPDATES, latest = page.getByRole('main').getByRole('listitem').first();
  await latest.getByRole('button', { name: /^Pause: / }).click();
  await latest.getByRole('button', { name: /^Play: / }).click();
  await expect(latest.getByRole('button', { name: /^Pause: / })).toBeVisible();
  await latest.getByRole('link', { name: title }).click();
  await expect(page).toHaveURL(`${site()}${LATEST}`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
});

test('an admin can see more of a level while playing it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/mind-the-margin');
  await expect(page.getByText('Ink blots')).toBeVisible();
  const picture = () => page.locator('#page').evaluate(canvas => canvas.toDataURL()), before = await picture();
  await page.getByRole('button', { name: 'Level tools' }).click();
  await page.getByRole('button', { name: 'Triggers' }).click();
  await expect.poll(picture).not.toBe(before);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Triggers', pressed: true })).toBeVisible();
  // What is chosen in one tab shows in the others.
  const other = await page.context().newPage();
  await other.goto('/play/baby-steps');
  await other.getByRole('button', { name: 'Hit shapes' }).click();
  await expect(page.getByRole('button', { name: 'Hit shapes', pressed: true })).toBeVisible();
  await other.getByRole('button', { name: 'Hit shapes' }).click(); await other.close();
  await page.bringToFront();
  await page.getByRole('button', { name: 'Level tools' }).click();
  await expect(page.getByRole('button', { name: 'Triggers' })).toBeHidden();
  await expect.poll(picture).toBe(before);
});

test('a song in What’s new plays until it is stopped, also after picking another', async ({ page }) => {
  await page.goto(updateAddress(UPDATES.find(({ parts }) => parts.some(({ changes }) => changes.some(({ songs }) => songs)))));
  await page.getByRole('button', { name: 'Listen' }).click();
  await page.getByRole('button', { name: 'Rainy desk' }).click();
  await expect(page.getByRole('button', { name: 'Rainy desk', pressed: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Listen' })).toBeVisible();
});
