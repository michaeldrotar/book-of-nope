import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';

// Browsers keep a copy on addresses like this one, but not on 127.0.0.1.
const HOST = 'book-of-nope.localhost';
let server, site;
test.beforeEach(async ({ context }, testInfo) => {
  const options = { logLevel: 'silent', define: { 'import.meta.env.VITE_CONVEX_URL': '"https://database.test"' }, build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0 } });
  site = `http://${HOST}:${new URL(server.resolvedUrls.local[0]).port}`;
  await context.route(url => url.hostname !== HOST, route => route.abort());
});
test.afterEach(() => server?.close());

test('after one visit, the game opens without the site', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${site}/play`);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await server.close(); server = null;

  await page.goto(site);
  await expect(page).toHaveURL(`${site}/play`);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('1. Baby steps');
  await page.goto(`${site}/play/baby-steps`);
  await expect(page.getByLabel('Level playfield')).toHaveAccessibleDescription(/Baby steps/);
  await page.goto(`${site}/editor`);
  await expect(page.getByRole('button', { name: 'Play test' })).toBeVisible();
  for (const path of ['/me', '/replays', '/privacy', '/whats-new']) {
    await page.goto(site + path);
    await expect(page.getByRole('link', { name: 'Create' })).toBeAttached();
  }
  for (const path of ['/levels', '/lists', '/levels/7WHD2XQ-walk', '/lists/7WHD2XQ-walks', '/players/7WHD2XQ-ada']) {
    await page.goto(site + path);
    await expect(page.getByText('once you’re connected').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('the page for the old addresses keeps no copy', async ({ page }) => {
  await page.goto(`${site}/moved`);
  await page.waitForLoadState();
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});
