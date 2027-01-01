import { test, expect } from '@playwright/test';
import { build, preview } from 'vite';
import vercel from '../vercel.json' with { type: 'json' };
import { fromWire, stringifyLevel, toWire } from '../src/format.js';
import { strollLevel } from './stroll.js';

// Every address opens the same build, as on the site. The old ones send each link to the moving page, by the rule in vercel.json.
const FIRST = 'https://www.playmarginoferror.com', PREVIEW = 'https://playmarginoferror.vercel.app', MIDDLE = 'https://marginoferror.stayputgames.com', NOW = 'https://bookofnope.stayputgames.com';
const [{ source, has: [{ value: old }] }] = vercel.redirects, kept = new RegExp(`^${source.match(/\((.*)\)$/)[1]}$`);
let server, site;
test.beforeAll(async ({}, testInfo) => {
  const options = { logLevel: 'silent', define: { 'import.meta.env.VITE_CONVEX_URL': '"https://database.test"' }, build: { outDir: testInfo.outputPath('site') } };
  await build(options);
  server = await preview({ ...options, preview: { host: '127.0.0.1', port: 0, allowedHosts: true } });
  site = server.resolvedUrls.local[0].replace(/\/$/, '');
});
test.afterAll(() => server?.close());
test.beforeEach(async ({ context }) => {
  for (const address of [FIRST, PREVIEW, MIDDLE, NOW]) await context.route(`${address}/**`, async route => {
    const url = new URL(route.request().url());
    if (new RegExp(`^${old}$`).test(url.host) && kept.test(url.pathname.slice(1))) {
      url.searchParams.set('to', decodeURIComponent(url.pathname));
      // Not every browser lets a test answer with a redirect.
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(`/moved${url.search}`)} + location.hash)</script>` });
    }
    // A page that has already left doesn't need its files any more.
    try { await route.fulfill({ response: await route.fetch({ url: site + url.pathname + url.search }) }); } catch { /* It's gone. */ }
  });
  for (const elsewhere of ['https://www.stayputgames.com/**', 'https://database.test/**']) await context.route(elsewhere, route => route.abort());
});

const SAVES = 'margin-of-error:', PROGRESS = `${SAVES}progress:v1`, NOTEBOOK = `${SAVES}notebook:v1`, SOUND = `${SAVES}sound:v1`;
const SILENT = { silenced: true, music: { volume: 30, muted: true }, effects: { volume: 40, muted: false } };
const read = (page, key) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
// Opens a link that goes on to another address by itself. Some pages then change their own address, so what counts is what the browser asked for.
async function follow(page, link, end) {
  const asked = [], note = request => { if (request.isNavigationRequest()) asked.push(request.url().split('#')[0]); };
  page.on('request', note);
  await page.goto(link, { waitUntil: 'commit' }).catch(() => {});
  // A page that is about to leave has no main part.
  await page.waitForFunction(now => location.origin === now && location.pathname !== '/moved' && document.readyState !== 'loading' && document.querySelector('main'), NOW);
  page.off('request', note);
  expect(asked).toContain(end.split('#')[0]);
  if (end.includes('#')) expect(page.url()).toBe(end);
}
// Keeps things at an address without playing there. The pictures there don't run the game.
async function save(page, address, things) {
  await page.goto(`${address}/og-image.png`);
  await page.evaluate(things => { for (const [key, value] of Object.entries(things)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); }, things);
}
const things = (name, done) => ({
  [NOTEBOOK]: { pages: [toWire(strollLevel(name))], ids: ['abcdefgh12'], beaten: [true], active: 0 }, [PROGRESS]: { done: [done], at: done },
  [SOUND]: SILENT,
});
async function putReplay(page, address, name, date, length = 60) {
  await page.goto(`${address}/og-image.png`);
  await page.evaluate(async ({ name, date, level, length }) => {
    const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const opening = indexedDB.open('margin-of-error:replays', 1);
    opening.onupgradeneeded = () => { opening.result.createObjectStore('entries', { keyPath: 'id', autoIncrement: true }); opening.result.createObjectStore('recordings'); };
    const db = await done(opening), change = db.transaction(['entries', 'recordings'], 'readwrite');
    const frames = Float32Array.from({ length: length * 8 }, () => Math.random());
    const id = await done(change.objectStore('entries').add({ name, tries: 1, date, starred: true, recent: true }));
    await done(change.objectStore('recordings').add({ level, physics: 0, runs: [{ frames, tracks: [], duration: length / 60, outcome: 'won' }] }, id));
    db.close();
  }, { name, date, level: strollLevel(name), length });
}
async function replays(page) {
  await page.goto(`${NOW}/replays`);
  return page.evaluate(() => new Promise(resolve => {
    const opening = indexedDB.open('margin-of-error:replays');
    opening.onsuccess = () => { opening.result.transaction('entries').objectStore('entries').getAll().onsuccess = ({ target }) => { opening.result.close(); resolve(target.result.map(({ name }) => name)); }; };
  }));
}
const levels = async page => (await read(page, NOTEBOOK)).pages.length;
const collected = page => page.waitForFunction(() => localStorage.getItem('book-of-nope:brought') === '1');

async function play(page, address) {
  await save(page, address, { [`${SAVES}page:v1`]: stringifyLevel(strollLevel('Sunday walk')), [PROGRESS]: { done: ['baby-steps'], at: 'baby-steps' }, [SOUND]: SILENT });
}
async function expectEverything(page) {
  expect((await read(page, PROGRESS)).done).toEqual(['baby-steps']);
  expect(await read(page, SOUND)).toMatchObject({ silenced: true, music: { volume: 30 } });
  await page.goto(`${NOW}/editor`);
  await expect(page.getByRole('textbox', { name: 'Level title' })).toHaveValue('Sunday walk');
}

for (const address of [FIRST, PREVIEW, MIDDLE]) test(`an old link to ${new URL(address).host} opens the same page at the new address, with everything saved`, async ({ page }) => {
  await play(page, address);
  await putReplay(page, address, 'Sunday walk', 1);
  await follow(page, `${address}/play?list=abc#here`, `${NOW}/play?list=abc#here`);
  await collected(page);
  await expectEverything(page);
  expect(await replays(page)).toEqual(['Sunday walk']);
  // Coming by an old link again brings back nothing that was deleted since.
  await page.evaluate(key => localStorage.removeItem(key), PROGRESS);
  await follow(page, `${address}/levels`, `${NOW}/levels`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await read(page, PROGRESS)).toBeNull();
});

test('old links open what they pointed to', async ({ context }) => {
  for (const path of ['/levels/7WHD2XQ-stairs?list=7WHD2XQ-spooky', '/lists/7WHD2XQ-spooky-maps', '/players/7WHD2XQ-ada', '/players/Ada%20L', '/players/a%2Fb', '/replays/abcdefgh12', '/editor/abcdefgh12']) {
    const page = await context.newPage();
    await follow(page, MIDDLE + path, NOW + path);
    await page.close();
  }
});

for (const path of ['/play', '/editor/abcdefgh12', '/levels', '/replays']) test(`the first visit to ${path} brings everything along`, async ({ page }) => {
  await save(page, MIDDLE, things('Sunday walk', 'baby-steps'));
  await putReplay(page, MIDDLE, 'Sunday walk', 1);
  await page.goto('about:blank');
  await follow(page, `${NOW}${path}?a=b`, `${NOW}${path}?a=b`);
  await collected(page);
  expect(await read(page, PROGRESS)).toEqual({ done: ['baby-steps'], at: 'baby-steps' });
  if (path.startsWith('/editor')) await expect(page.getByRole('textbox', { name: 'Level title' })).toHaveValue('Sunday walk');
  expect(await replays(page)).toEqual(['Sunday walk']);
  // It is one step in the browser's history.
  await page.goBack();
  await page.goBack();
  expect(page.url()).toBe('about:blank');
});

test('a signed-in player keeps what their account doesn’t have yet', async ({ page }) => {
  const cloud = [{ id: 'abcdefgh12', revision: 3, text: null, beaten: false }];
  await save(page, MIDDLE, { [`${SAVES}account`]: 'user_ada', [`${NOTEBOOK}:user_ada`]: { ...things('Not sent yet', '')[NOTEBOOK], cloud, removed: [] }, [SOUND]: SILENT });
  await follow(page, `${NOW}/editor/abcdefgh12`, `${NOW}/editor/abcdefgh12`);
  await expect(page.getByRole('textbox', { name: 'Level title' })).toHaveValue('Not sent yet');
  expect(await read(page, `${NOTEBOOK}:user_ada`)).toMatchObject({ cloud });
});

test('someone new starts playing, and the old address is asked once', async ({ page }) => {
  const visits = [];
  page.on('request', request => { if (request.isNavigationRequest() && request.url().startsWith(MIDDLE)) visits.push(request.url()); });
  await follow(page, `${NOW}/play`, `${NOW}/play`);
  await collected(page);
  await page.goto(`${NOW}/editor`);
  await expect(page.getByRole('textbox', { name: 'Level title' })).toBeVisible();
  expect(visits).toHaveLength(1);
});

test('different things at both addresses are brought together', async ({ page }) => {
  await save(page, MIDDLE, { ...things('Old walk', 'baby-steps'), [`${SAVES}uncounted`]: '1' });
  await putReplay(page, MIDDLE, 'Old walk', 1);
  await save(page, NOW, { ...things('New walk', 'mind-the-margin'), [SOUND]: { silenced: true, music: { volume: 99, muted: true } } });
  await putReplay(page, NOW, 'New walk', 2);
  await follow(page, `${NOW}/play`, `${NOW}/play`);
  await collected(page);
  expect(await levels(page)).toBe(2);
  expect((await read(page, PROGRESS)).done.sort()).toEqual(['baby-steps', 'mind-the-margin']);
  expect((await read(page, SOUND)).music.volume).toBe(99);
  expect(await read(page, `${SAVES}uncounted`)).toBe(1);
  expect(await replays(page)).toEqual(['Old walk', 'New walk']);
});

for (const [trouble, cut] of [['can’t be reached', route => route.abort()], ['is slow', async route => { await new Promise(resolve => setTimeout(resolve, 5000)); await route.fallback().catch(() => {}); }]])
  test(`the game opens when the old address ${trouble}, and older saves join later`, async ({ page, context }) => {
    await save(page, MIDDLE, things('Old walk', 'baby-steps'));
    await putReplay(page, MIDDLE, 'Old walk', 1);
    await context.route(`${MIDDLE}/moved**`, cut);
    await page.goto(`${NOW}/editor`);
    const title = page.getByRole('textbox', { name: 'Level title' });
    await expect(title).not.toHaveValue('');
    await title.fill('Drawn meanwhile');
    await title.press('Tab');
    await context.unroute(`${MIDDLE}/moved**`, cut);
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await expect(page.getByText('Your older levels and progress arrived.')).toBeVisible({ timeout: 10_000 });
    await expect(title).toHaveValue('Drawn meanwhile');
    await page.goto(`${NOW}/play`);
    await collected(page);
    expect((await read(page, NOTEBOOK)).pages.map(level => fromWire(level).name)).toEqual(expect.arrayContaining(['Drawn meanwhile', 'Old walk']));
    expect((await read(page, PROGRESS)).done).toEqual(['baby-steps']);
    expect(await replays(page)).toEqual(['Old walk']);
  });

test('what comes from the first address later still gets here', async ({ page }) => {
  await save(page, MIDDLE, things('Old walk', 'baby-steps'));
  await follow(page, `${NOW}/play`, `${NOW}/play`);
  await collected(page);
  await save(page, FIRST, things('Oldest walk', 'mind-the-margin'));
  await follow(page, `${FIRST}/play`, `${NOW}/play`);
  await expect.poll(() => levels(page)).toBe(2);
  expect((await read(page, PROGRESS)).done.sort()).toEqual(['baby-steps', 'mind-the-margin']);
});

test('large replays arrive too', async ({ page }) => {
  await save(page, MIDDLE, things('Sunday walk', 'baby-steps'));
  for (let date = 1; date < 3; date++) await putReplay(page, MIDDLE, `Walk ${date}`, date, 12_000);
  await follow(page, `${NOW}/play`, `${NOW}/play`);
  await collected(page);
  expect(await replays(page)).toEqual(['Walk 1', 'Walk 2']);
});

test('everything can be copied and pasted', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test use the clipboard.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await play(page, MIDDLE);
  await page.goto(`${MIDDLE}/moved`);
  await page.getByRole('button', { name: 'Copy my things' }).click();
  await page.waitForURL(`${NOW}/moved#paste`);
  await page.getByRole('button', { name: 'Paste' }).click();
  await page.waitForURL(`${NOW}/`);
  await expectEverything(page);
});

test('a link from anywhere else brings nothing without a yes', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test use the clipboard.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await play(page, FIRST);
  await page.goto(`${FIRST}/moved`);
  await page.getByRole('button', { name: 'Copy my things' }).click();
  await page.waitForURL(`${MIDDLE}/moved`);
  const code = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto('about:blank');
  await page.goto(`${MIDDLE}/moved#${new URLSearchParams({ to: '/play', saved: code })}`);
  await page.getByRole('button', { name: 'Bring them' }).click();
  await page.waitForURL(`${NOW}/play`);
  await collected(page);
  await expectEverything(page);
});
