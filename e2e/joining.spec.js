import { test, expect } from '@playwright/test';
import { convexTest } from 'convex-test';
import { api } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { cutOff, openDevices, screenful, signInAs, standIn } from './stand-in.js';

// The real functions for levels answer here, from a database that lasts for one test. test/notebook.test.js covers how levels join an account.
const modules = Object.fromEntries(['_generated/api', 'maps', 'progress'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
let database, refusal;
const as = user => user ? database.withIdentity({ subject: user }) : database;
const real = (kind, file, names) => Object.fromEntries(names.map(name => [`${file}:${name}`, (args, user) => as(user)[kind](api[file][name], args)]));
const answers = {
  'game:levels': () => [], 'maps:gallery': () => screenful([]),
  ...real('query', 'maps', ['me', 'mine', 'yours']), ...real('query', 'progress', ['mine']), ...real('mutation', 'progress', ['add']),
  'maps:save': (args, user) => { if (refusal) throw { data: refusal }; return as(user).mutation(api.maps.save, args); },
};
const site = standIn(test, answers), device = openDevices(test, answers, site);
test.beforeEach(() => { database = convexTest(schema, modules); refusal = null; });

// Sign-in loads from its own site, which can take a while.
const SIGNED_IN = { timeout: 15_000 };
const signIn = (page, user) => signInAs(page.context(), user, site());
const account = async user => (await as(user).query(api.maps.mine, {})).maps.length;
const yours = page => page.locator('#maps strong'), toast = page => page.locator('.toast');
async function draw(page, name) {
  await page.goto(`${site()}/editor?new=1`);
  const title = page.getByRole('textbox', { name: 'Level title' });
  await title.fill(name); await title.press('Tab');
}

test('levels drawn before signing in join that account from any page, and nobody else’s', async ({ browser }) => {
  const page = await device(browser, null);
  await draw(page, 'Drawn first'); await draw(page, 'Drawn second');
  await signIn(page, 'user_ada');
  await page.goto(`${site()}/play`);
  await expect(toast(page)).toHaveText('“Drawn first” and “Drawn second” are in your account now.', SIGNED_IN);
  expect(await account('user_ada')).toBe(2);
  await page.goto(`${site()}/me`);
  await expect(yours(page)).toHaveText(['Drawn second', 'Drawn first']);
  await expect(toast(page)).toHaveCount(0);

  const other = await device(browser, 'user_ada');
  await other.goto(`${site()}/me`);
  await expect(yours(other)).toHaveText(['Drawn second', 'Drawn first']);

  await signIn(page, 'user_ben');
  await page.goto(`${site()}/me`);
  await expect(page.getByText('No levels yet.')).toBeVisible();
  expect(await account('user_ben')).toBe(0);
});

test('a level arrives once, also when the first try is cut off and two tabs are open', async ({ browser }) => {
  const page = await device(browser, null), context = page.context();
  await draw(page, 'Only one');
  await signIn(page, 'user_ada');
  const restore = await cutOff(context, 'maps:save');
  await page.goto(`${site()}/me`);
  await expect(page.locator('#maps')).toContainText('Not saved yet', SIGNED_IN);
  await expect(yours(page)).toHaveText(['Only one']);
  await restore();
  const tab = await context.newPage();
  await Promise.all([page.goto(`${site()}/play`), tab.goto(`${site()}/levels`)]);
  await expect.poll(() => account('user_ada'), SIGNED_IN).toBe(1);
  await page.goto(`${site()}/me`);
  await expect(page.locator('#maps')).not.toContainText('Not saved yet');
  await expect(yours(page)).toHaveText(['Only one']);
  expect(await account('user_ada')).toBe(1);
});

test('a level that the account refuses stays on the device until there is room', async ({ browser }) => {
  const page = await device(browser, null);
  await draw(page, 'One too many');
  await signIn(page, 'user_ada');
  refusal = 'An account holds up to 200 levels.';
  await page.goto(`${site()}/me`);
  await expect(toast(page)).toHaveText('“One too many” couldn’t go to your account, and stays on this device. An account holds up to 200 levels.', SIGNED_IN);
  await expect(page.locator('#maps')).toContainText('Not saved yet');
  refusal = null;
  await page.goto(`${site()}/play`);
  await expect(toast(page)).toHaveText('“One too many” is in your account now.', SIGNED_IN);
  expect(await account('user_ada')).toBe(1);
});
