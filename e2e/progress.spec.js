import { test, expect } from '@playwright/test';
import { convexTest } from 'convex-test';
import { api } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { packLevel } from '../src/format.js';
import { cutOff, openDevices, screenful, signInAs, standIn } from './stand-in.js';
import { strollLevel } from './stroll.js';

// The real functions for progress answer here, from a database that lasts for one test. test/progress.test.js covers them further.
const modules = {
  '../convex/_generated/api.js': () => import('../convex/_generated/api.js'),
  '../convex/progress.js': () => import('../convex/progress.js'),
};
let database;
const as = user => database.withIdentity({ subject: user });

const LIST = '7WHD2XQ-short-walks', data = packLevel(strollLevel('Walk')).buffer;
const levels = ['one', 'two', 'three'].map(id => ({ id, title: `Level ${id}`, note: '' }));
const maps = ['One', 'Two', 'Three'].map((title, index) => ({ page: `walkwalk0${index}`, address: `${'CDF'[index].repeat(7)}-${title.toLowerCase()}`, title, maker: '', makerAddress: null, data }));
const list = { address: LIST, name: 'Short walks', note: '', maker: 'Ben', makerAddress: 'N9TQ2CH-ben' };
const answers = {
  'game:levels': () => levels, 'game:level': () => ({ setUp: true, data }),
  'maps:gallery': () => screenful(maps), 'maps:shared': ({ page }) => maps.find(map => map.address === page) ?? null,
  'maps:me': () => ({ name: null, address: null, key: null, joinedAt: null, siteOwner: false }), 'maps:myProfile': () => null, 'tallies:count': () => null, 'replays:standing': () => null,
  'lists:shared': () => ({ ...list, ...screenful(maps) }), 'lists:own': () => null,
  'lists:step': ({ map: address }) => ({ ...list, next: maps[maps.findIndex(map => map.address === address) + 1]?.address ?? null }),
  'progress:mine': (args, user) => as(user).query(api.progress.mine, args),
  'progress:add': (args, user) => as(user).mutation(api.progress.add, args),
};
const site = standIn(test, answers);
test.beforeEach(() => { database = convexTest(schema, modules); });
const device = openDevices(test, answers, site), signIn = (context, user) => signInAs(context, user, site());

async function win(page, path) {
  await page.goto(site() + path);
  await expect(page).toHaveTitle(/^(Walk|One|Two) - /);
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
}
const saved = async (user, name = 'game') => (await as(user).query(api.progress.mine, {})).find(({ list }) => list === name)?.done ?? [];
const tally = page => page.locator('#tally');
const openMap = page => page.goto(`${site()}/play`);

test('a new device carries on where the last one left off, and the first one hears back', async ({ browser }) => {
  const first = await device(browser, 'user_ada');
  await win(first, '/play/one');
  await expect.poll(() => saved('user_ada')).toEqual(['one']);
  await openMap(first);
  await expect(first.getByRole('heading', { level: 2 })).toHaveText('2. Level two');

  const second = await device(browser, 'user_ada');
  await openMap(second);
  await expect(tally(second)).toHaveText('1 of 3 done');
  await win(second, '/play/two');
  await expect.poll(() => saved('user_ada')).toEqual(['one', 'two']);
  await win(second, `/levels/${maps[0].address}?list=${LIST}`);
  await expect.poll(() => saved('user_ada', '7WHD2XQ')).toEqual([maps[0].page]);

  // The first device was open all along. Coming back to it brings the news, and its own older copy erases nothing.
  await first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(tally(first)).toHaveText('2 of 3 done');
  await first.goto(`${site()}/lists/${LIST}`);
  await expect(first.getByText('✓ Beaten')).toHaveCount(1);
  await expect(first.getByRole('link', { name: 'Carry on' })).toHaveAttribute('href', /DDDDDDD-two/);
  await first.goto(`${site()}/levels`);
  await expect(first.getByText('✓ Beaten')).toHaveCount(1);
  expect(await saved('user_ada')).toEqual(['one', 'two']);
});

test('opening the map on a new device leaves the player’s place alone', async ({ browser }) => {
  await as('user_ada').mutation(api.progress.add, { records: [{ list: 'game', done: ['one', 'two'], at: 'three', movedAt: 1000 }] });
  const page = await device(browser, 'user_ada');
  await openMap(page);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('3. Level three');
  await page.reload();
  await expect(tally(page)).toHaveText('2 of 3 done');
  const [{ at, movedAt }] = await as('user_ada').query(api.progress.mine, {});
  expect([at, movedAt]).toEqual(['three', 1000]);
});

test('a guest’s wins go to whoever signs in first, and to nobody else', async ({ browser }) => {
  const page = await device(browser, null), context = page.context();
  await win(page, '/play/one');
  expect(await saved('user_ada')).toEqual([]);
  await signIn(context, 'user_ada');
  await openMap(page);
  await expect.poll(() => saved('user_ada')).toEqual(['one']);
  await expect(tally(page)).toHaveText('1 of 3 done');

  await signIn(context, null);
  await openMap(page);
  await expect(tally(page)).toHaveText('0 of 3 done');
  await signIn(context, 'user_ben');
  await openMap(page);
  await win(page, '/play/one');
  await win(page, '/play/two');
  await expect.poll(() => saved('user_ben')).toEqual(['one', 'two']);
  expect(await saved('user_ada')).toEqual(['one']);
  // Straight from one player to the other, without signing out in between.
  await signIn(context, 'user_ada');
  await openMap(page);
  await expect(tally(page)).toHaveText('1 of 3 done');
});

test('wins from before accounts kept them go into the account that is signed in', async ({ browser }) => {
  const page = await device(browser, 'user_ada');
  await page.addInitScript(() => {
    if (localStorage.getItem('margin-of-error:account')) return;
    localStorage.setItem('margin-of-error:account', 'user_ada');
    localStorage.setItem('margin-of-error:progress:v1', JSON.stringify({ done: ['one'], at: 'one' }));
  });
  await openMap(page);
  await expect(tally(page)).toHaveText('1 of 3 done');
  await expect.poll(() => saved('user_ada')).toEqual(['one']);
});

test('a win that can’t be sent stays in the browser until it gets through', async ({ browser }) => {
  const page = await device(browser, 'user_ada');
  // Only progress fails, so that the levels still open.
  const bringBack = await cutOff(page.context(), 'progress:');
  await win(page, '/play/one');
  await openMap(page);
  await expect(tally(page)).toHaveText('1 of 3 done');
  expect(await saved('user_ada')).toEqual([]);
  await bringBack();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => saved('user_ada')).toEqual(['one']);
});

test('the map and the homepage say when progress isn’t reaching the account', async ({ browser }) => {
  const page = await device(browser, 'user_ada'), context = page.context(), note = page.getByText('Your progress isn’t reaching your account right now.');
  await openMap(page);
  await expect(tally(page)).toHaveText('0 of 3 done');
  await expect(note).toHaveCount(0);
  for (const path of ['/play', '/']) {
    const restore = await cutOff(context, 'progress');
    await page.goto(site() + path);
    await expect(note).toBeVisible();
    await restore();
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await expect(note).toHaveCount(0);
  }
  await signIn(context, null);
  await cutOff(context, '');
  await openMap(page);
  await expect(tally(page)).toHaveText('0 of 10 done');
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await expect(note).toHaveCount(0);
});
