import { test, expect } from '@playwright/test';
import { convexTest } from 'convex-test';
import { api } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { packLevel } from '../src/format.js';
import { cutOff, openDevices, screenful, signInAs, standIn } from './stand-in.js';
import { strollLevel } from './stroll.js';

// The real functions for replays answer here, from a database that lasts for one test. test/replays.test.js covers them further.
const modules = Object.fromEntries(['_generated/api', 'replays', 'replayUploads', 'progress'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
let database;
const as = user => user ? database.withIdentity({ subject: user }) : database;
const answers = {
  'game:level': () => ({ setUp: true, data: packLevel(strollLevel('Sunday walk')).buffer }),
  'maps:me': () => ({ name: null, address: null, key: null, joinedAt: null, siteOwner: false }),
  'replayShares:browse': () => screenful([]),
  'progress:mine': () => [], 'progress:add': () => null,
  'maps:myProfile': () => null, 'replays:standing': () => null,
  'replays:starred': (args, user) => as(user).query(api.replays.starred, args),
  'replays:star': (args, user) => as(user).mutation(api.replays.star, args),
  'replays:unstar': (args, user) => as(user).mutation(api.replays.unstar, args),
  'replays:shared': (args, user) => as(user).query(api.replays.shared, args),
  'replayUploads:upload': (args, user) => as(user).action(api.replayUploads.upload, args),
};
const site = standIn(test, answers), device = openDevices(test, answers, site);
test.beforeEach(() => { database = convexTest(schema, modules); });

const button = (place, name) => place.getByRole('button', { name, exact: true });
const saved = async user => (await as(user).query(api.replays.starred, {})).map(({ title }) => title);
const rows = page => page.getByRole('dialog', { name: 'Replays' }).getByRole('listitem');
const openStarred = page => page.goto(`${site()}/replays?view=starred`);
async function winAndStar(page) {
  await page.goto(`${site()}/play/one`);
  await expect(page).toHaveTitle(/^Sunday walk/);
  await page.keyboard.down('ArrowRight');
  await button(page, 'Star replay').click();
  await page.keyboard.up('ArrowRight');
  await expect(button(page, 'Star replay')).toHaveAttribute('aria-pressed', 'true');
}

test('a star shows up on a new device, and unstarring it there counts everywhere', async ({ browser }) => {
  const first = await device(browser, 'user_ada');
  await winAndStar(first);
  await expect.poll(() => saved('user_ada')).toEqual(['Sunday walk']);

  const second = await device(browser, 'user_ada');
  await openStarred(second);
  await expect(rows(second)).toHaveText(/Sunday walk/);
  await expect(rows(second)).not.toContainText('Only in this browser');
  await button(second, 'Watch').click();
  await expect(second.getByLabel('Level playfield')).toHaveAccessibleDescription('Sunday walk');
  await button(second, 'Close replay').click();
  second.once('dialog', question => question.dismiss());
  await button(rows(second), 'Star replay').click();
  await expect(rows(second)).toHaveCount(1);
  expect(await saved('user_ada')).toEqual(['Sunday walk']);
  second.once('dialog', question => question.accept());
  await button(rows(second), 'Star replay').click();
  await expect(rows(second)).toHaveCount(0);
  expect(await saved('user_ada')).toEqual([]);

  // The first device still has it among the last 50 finishes, and doesn't bring the star back.
  await openStarred(first);
  await expect(first.getByText('Star one of your replays to keep it here.')).toBeVisible();
  await button(first, 'Yours').click();
  await expect(button(rows(first), 'Star replay')).toHaveAttribute('aria-pressed', 'false');
  expect(await saved('user_ada')).toEqual([]);
});

test('a guest’s star goes to whoever signs in first, and to nobody else', async ({ browser }) => {
  const page = await device(browser, null), signIn = user => signInAs(page.context(), user, site());
  await winAndStar(page);
  await signIn('user_ada');
  await openStarred(page);
  await expect.poll(() => saved('user_ada')).toEqual(['Sunday walk']);
  await signIn('user_ben');
  // The page shows who is signed in once Clerk has loaded.
  await page.goto(`${site()}/play/one`);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('margin-of-error:account'))).toBe('user_ben');
  await openStarred(page);
  await expect(page.getByText('Star one of your replays to keep it here.')).toBeVisible();
  expect(await saved('user_ben')).toEqual([]);
});

test('a star that can’t be sent stays here, says so, and goes later', async ({ browser }) => {
  const page = await device(browser, 'user_ada'), bringBack = await cutOff(page.context(), 'replay');
  await winAndStar(page);
  await openStarred(page);
  await expect(page.getByText('Your account can’t be reached right now.')).toBeVisible();
  await expect(rows(page)).toContainText('Only in this browser so far');
  await bringBack();
  // An account that is full says so, and takes it once there is room.
  await as('user_ada').action(api.replayUploads.upload, { data: new ArrayBuffer(1), forSharing: true }).catch(() => {});
  const fill = replays => database.run(async ctx => ctx.db.patch('players', (await ctx.db.query('players').first())._id, { replays }));
  await fill(200);
  await openStarred(page);
  await expect(rows(page)).toContainText('Only in this browser. An account can keep up to 200 replays online.');
  await fill(0);
  await openStarred(page);
  await expect.poll(() => saved('user_ada')).toEqual(['Sunday walk']);
  await expect(rows(page)).not.toContainText('Only in this browser');
});
