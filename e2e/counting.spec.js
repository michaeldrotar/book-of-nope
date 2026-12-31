import { gunzipSync } from 'node:zlib';
import { test as base, expect, chromium } from '@playwright/test';
import { build, preview } from 'vite';
import runs from '../test/starter-runs.json' with { type: 'json' };
import { fastScreen, playRun } from './fast-screen.js';

base.describe.configure({ mode: 'parallel' });
const PERSON = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
const LIVE = 'http://bookofnope.stayputgames.com';

// A build with a key, opened at the live site's address. The browser finds every address on this computer, so nothing can leave it.
let site, browser;
const sent = [];
function takeEvents(request, response) {
  const chunks = [];
  request.on('data', chunk => chunks.push(chunk)).on('end', () => {
    const body = Buffer.concat(chunks);
    sent.push(...[JSON.parse(body[0] === 0x1f ? gunzipSync(body) : body)].flat().flatMap(event => event.batch ?? event));
    response.end('{}');
  });
}
base.beforeAll(async ({}, testInfo) => {
  const options = { logLevel: 'silent', define: { 'import.meta.env.VITE_POSTHOG_KEY': '"test-key"', 'import.meta.env.VITE_CONVEX_URL': '""' }, build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  const ingest = { name: 'ingest', configurePreviewServer: ({ middlewares }) => { middlewares.use('/ingest', takeEvents); } };
  site = await preview({ ...options, plugins: [ingest], preview: { host: '127.0.0.1', port: 0, allowedHosts: true } });
  const { port } = site.httpServer.address();
  // PostHog leaves out automated browsers, so this one looks like a person's.
  browser = await chromium.launch({ args: [`--host-resolver-rules=MAP * 127.0.0.1:${port}`, `--user-agent=${PERSON}`] });
});
base.afterAll(async () => { await browser?.close(); await site?.close(); });

const test = base.extend({
  page: async ({}, use) => {
    sent.length = 0;
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
      // Browsers only have this on https, as the live site does.
      crypto.randomUUID ??= () => 'a trip';
    });
    await use(await context.newPage());
    await context.close();
  },
});

const named = name => sent.filter(({ event }) => event === name).map(({ properties }) => properties);
// Counting starts within two seconds, and leaving a page sends whatever is waiting.
const START = 2500;
async function visit(page, address, play = async () => {}) {
  await page.goto(address);
  await page.waitForTimeout(START);
  await play();
  await page.goto('about:blank');
  await page.waitForTimeout(300);
}
async function tryTwice(page) {
  for (let tries = 0; tries < 2; tries++) { await page.keyboard.down('d'); await page.waitForTimeout(300); await page.keyboard.up('d'); await page.keyboard.press('r'); }
}

test('coming through the moving page is one visit, from where the player really came from', async ({ page }) => {
  await page.goto(`${LIVE}/moved#to=/play`, { referer: 'http://www.example.com/games' });
  await page.waitForURL(`${LIVE}/play`);
  await page.waitForTimeout(START);
  await page.goto('about:blank');
  await page.waitForTimeout(300);
  expect(named('$pageview')).toEqual([expect.objectContaining({ page: 'play', came_from: 'outside', $referring_domain: 'www.example.com', returning: false })]);
});

test('a level visit sends one start and one summary, with the try that was still going', async ({ page }) => {
  await visit(page, `${LIVE}/play/baby-steps`, async () => { await tryTwice(page); await page.keyboard.down('d'); await page.waitForTimeout(300); await page.mouse.click(2, 2); });
  expect(sent.map(({ event }) => event).sort()).toEqual(['$pageview', 'level_left', 'level_started']);
  expect(named('level_left')[0]).toMatchObject({ level: 'baby-steps', number: 1, tries: 3, deaths: 0, input: 'keyboard', page: 'level' });
});

for (const [event, path, play] of [
  ['level_left', '/play/baby-steps', page => page.keyboard.press('d')],
  ['editor_left', '/editor', async page => { await page.locator('#palette button', { hasText: 'Coin' }).click(); await page.locator('#page').click({ position: { x: 60, y: 60 } }); }],
]) test(`${event} tells how smoothly the page ran`, async ({ page }) => {
  await visit(page, LIVE + path, async () => { await play(page); await page.waitForTimeout(3500); });
  expect(named(event)[0]).toMatchObject({ fps: expect.any(Number), slow_share: expect.any(Number) });
});

test('level_beaten tells how smoothly the page ran', async ({ page }) => {
  await fastScreen(page);
  await visit(page, `${LIVE}/play/baby-steps`, async () => {
    // Counting frames starts two seconds after the first press.
    await page.keyboard.press('Shift'); await page.waitForTimeout(2200);
    await playRun(page, runs['baby-steps']);
  });
  expect(named('level_beaten')).toEqual([expect.objectContaining({ level: 'baby-steps', fps: 120, slow_share: 0 })]);
});

test('a visit to a player sends no names, addresses or replays', async ({ page }) => {
  await visit(page, `${LIVE}/players/Ada%20Lovelace?email=ada@example.com#H4sI-secret`);
  expect(named('$pageview')).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toMatch(/ada|lovelace|example\.com|H4sI/i);
});

test('drawing sends the step and a summary, and nothing that was written', async ({ page }) => {
  await visit(page, `${LIVE}/editor`, async () => {
    await page.getByLabel('Level title').fill('Secret maze');
    await page.getByLabel('Level title').press('Enter');
    await page.keyboard.press('Escape');
    await page.locator('#palette button', { hasText: 'Coin' }).click();
    await page.locator('#page').click({ position: { x: 60, y: 60 } });
  });
  expect(named('page_drawn')).toHaveLength(1);
  expect(named('editor_left')[0]).toMatchObject({ tools: ['coin'], strokes: 1, play_tests: 0 });
  expect(JSON.stringify(sent)).not.toMatch(/secret|maze/i);
});

test('an error in every frame is sent once', async ({ page }) => {
  await visit(page, `${LIVE}/play`, async () => {
    await page.evaluate(() => { CanvasRenderingContext2D.prototype.drawImage = () => { throw new TypeError('Broken'); }; });
    await page.waitForTimeout(500);
  });
  expect(named('error')).toEqual([expect.objectContaining({ name: 'TypeError', at: expect.stringMatching(/\.js:\d+:\d+$/) })]);
});

test('nothing is sent for a player who turned counting off', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('margin-of-error:uncounted', '1'));
  await visit(page, `${LIVE}/play/baby-steps`, () => tryTwice(page));
  expect(sent).toEqual([]);
});

test('nothing is sent when the browser asks for privacy', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
  await visit(page, `${LIVE}/play/baby-steps`, () => tryTwice(page));
  expect(sent).toEqual([]);
});

test('nothing is sent from any other address', async ({ page }) => {
  await visit(page, 'http://localhost/play/baby-steps', () => tryTwice(page));
  expect(sent).toEqual([]);
});

for (const [what, path] of [['the counts', '**/ingest/**'], ['PostHog itself', '**/assets/module.slim*']]) {
  test(`the game plays on when an ad blocker stops ${what}`, async ({ page }) => {
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    let blocked = 0;
    await page.route(path, route => { blocked++; return route.abort('blockedbyclient'); });
    await visit(page, `${LIVE}/play/baby-steps`, async () => {
      await tryTwice(page);
      await expect.poll(() => blocked, { timeout: 10_000 }).toBeGreaterThan(0);
      await expect(page.locator('#message')).toHaveText('Try again.');
    });
    expect(errors).toEqual([]);
  });
}
