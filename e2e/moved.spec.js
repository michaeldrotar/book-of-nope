import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';
import { stringifyLevel } from '../src/format.js';
import { strollLevel } from './stroll.js';

// Both addresses open the same build, as they do on the site.
const OLD = 'https://www.playmarginoferror.com', NEW = 'https://marginoferror.stayputgames.com';
let server, site;
test.beforeAll(async ({}, testInfo) => {
  const options = { logLevel: 'silent', build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
  site = server.resolvedUrls.local[0].replace(/\/$/, '');
});
test.afterAll(() => server?.close());
test.beforeEach(async ({ context }) => {
  for (const address of [OLD, NEW]) await context.route(`${address}/**`, async route => {
    const url = route.request().url().replace(address, site);
    await route.fulfill({ response: await route.fetch({ url }) });
  });
});

const library = page => page.getByRole('dialog', { name: 'Replays' });
async function play(page) {
  await page.goto(`${OLD}/moved`);
  await page.evaluate(draft => {
    localStorage.setItem('margin-of-error:page:v1', draft);
    localStorage.setItem('margin-of-error:progress:v1', '{"done":["baby-steps"],"at":"baby-steps"}');
  }, stringifyLevel(strollLevel('Sunday walk')));
  await page.goto(`${OLD}/editor`);
  await page.getByRole('button', { name: '▶ Play test' }).click();
  await page.keyboard.down('ArrowRight');
  const star = page.getByRole('button', { name: 'Star replay', exact: true });
  await star.click();
  await page.keyboard.up('ArrowRight');
  await expect(star).toHaveAttribute('aria-pressed', 'true');
}
async function expectEverything(page) {
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('margin-of-error:progress:v1')).done)).toEqual(['baby-steps']);
  await page.goto(`${NEW}/editor`);
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Sunday walk');
  await page.goto(`${NEW}/replays`);
  await library(page).getByRole('button', { name: 'Starred' }).click();
  await expect(library(page).getByRole('listitem')).toHaveCount(1);
  await library(page).getByRole('button', { name: 'Watch' }).click();
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription('Sunday walk');
}

test('an old link opens the same page at the new address, with everything saved', async ({ page }) => {
  await play(page);
  await page.goto(`${OLD}/moved?to=/play&list=abc#here`);
  await page.waitForURL(`${NEW}/play?list=abc#here`);
  await expectEverything(page);
  // Coming by an old link again brings back nothing that was deleted since.
  await page.evaluate(() => localStorage.removeItem('margin-of-error:progress:v1'));
  await page.goto(`${OLD}/moved?to=/privacy`);
  await page.waitForURL(`${NEW}/privacy`);
  expect(await page.evaluate(() => localStorage.getItem('margin-of-error:progress:v1'))).toBeNull();
});

test('a browser with nothing saved goes straight on', async ({ page }) => {
  await page.goto(`${OLD}/moved?to=/privacy`);
  await page.waitForURL(`${NEW}/privacy`);
});

test('everything can be copied and pasted', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await play(page);
  await page.goto(`${OLD}/moved`);
  await page.getByRole('button', { name: 'Copy my things' }).click();
  await page.waitForURL(`${NEW}/moved`);
  await page.getByRole('button', { name: 'Paste' }).click();
  await page.waitForURL(`${NEW}/`);
  await expectEverything(page);
});

test('a link from anywhere else asks before it brings anything', async ({ page, context }) => {
  await play(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`${OLD}/moved`);
  await page.getByRole('button', { name: 'Copy my things' }).click();
  await page.waitForURL(`${NEW}/moved`);
  const code = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto('about:blank');
  await page.goto(`${NEW}/moved#${new URLSearchParams({ to: '/play', saved: code })}`);
  await expect(page.getByRole('button', { name: 'Bring them' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  await page.getByRole('button', { name: 'Bring them' }).click();
  await page.waitForURL(`${NEW}/play`);
  await expectEverything(page);
});
