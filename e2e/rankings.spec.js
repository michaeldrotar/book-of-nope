import { test, expect, devices } from '@playwright/test';
import { convexTest } from 'convex-test';
import { jsonToConvex } from 'convex/values';
import { api } from '../convex/_generated/api.js';
import schema from '../convex/schema.js';
import { packLevel } from '../src/format.js';
import { cutOff, openDevices, signInAs, standIn } from './stand-in.js';
import { recordStroll, strollLevel } from './stroll.js';

// The real functions answer here, from a database that lasts for one test. test/replays.test.js and test/admin.test.js cover them further.
const modules = Object.fromEntries(['_generated/api', 'admin', 'maps', 'replays', 'replayUploads', 'reports', 'tallies'].map(name => [`../convex/${name}.js`, () => import(`../convex/${name}.js`)]));
let database;
const as = user => user ? database.withIdentity({ subject: user, roles: user === 'owner' ? ['admin'] : [] }) : database;
const real = (kind, ...names) => Object.fromEntries(names.map(name => {
  const [file, fn] = name.split(':');
  return [name, (args, user) => as(user)[kind](api[file][fn], args)];
}));
const answers = {
  ...real('query', 'maps:gallery', 'maps:shared', 'maps:me', 'maps:myProfile', 'tallies:sorted', 'replays:standing', 'replays:leaderboard', 'replays:shared', 'reports:open', 'admin:overview', 'admin:players'),
  ...real('mutation', 'tallies:count', 'reports:send', 'reports:dismiss', 'admin:takeDown'),
  ...real('action', 'replayUploads:postTime'),
  'progress:mine': () => [], 'progress:add': () => null, 'game:manage': () => ({ levels: [], others: [], most: 50 }),
};
const site = standIn(test, answers), device = openDevices(test, answers, site);

const level = name => strollLevel(name), button = (place, name) => place.getByRole('button', { name, exact: true });
const pages = { Hill: 'hillhill01', Lake: 'lakelake01' };
test.beforeEach(async () => {
  database = convexTest(schema, modules);
  for (const title of ['Hill', 'Lake']) {
    await as('maker').mutation(api.maps.save, { page: pages[title], data: packLevel(level(title)).buffer, base: 0, beaten: true });
    await as('maker').mutation(api.maps.publish, { page: pages[title], revision: 1, maker: 'Maker' });
  }
  for (const [user, name] of [['ada', 'Ada'], ['ben', 'Ben']]) await as(user).mutation(api.maps.setName, { name });
});
const post = async (user, title) => as(user).action(api.replayUploads.postTime, { page: pages[title], watchable: true, data: (await recordStroll(level(title))).buffer });

async function win(page, title) {
  await page.goto(`${site()}/levels/${pages[title]}`);
  await expect(page).toHaveTitle(new RegExp(`^${title} - `));
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
}

const played = (user, title, tries, wins) => as(user).mutation(api.tallies.count, { notes: [{ id: `${user}${title}${tries}`, page: pages[title], tries, wins }] });
const names = async () => (await as(null).query(api.replays.leaderboard, { page: pages.Hill, paginationOpts: { numItems: 10, cursor: null } })).page.map(({ name }) => name);
const counted = async () => (await as(null).query(api.tallies.sorted, { by: 'tries', period: 'week' })).map(({ title, counts }) => [title, counts.players, counts.tries, counts.wins]);
const connect = async (page, restore) => { await restore(); await page.evaluate(() => dispatchEvent(new Event('online'))); };

test('a win goes on the leaderboard by itself, and watching a run leaves the level where it was', async ({ browser }) => {
  await post('ben', 'Hill');
  const page = await device(browser, 'ada'), placing = page.locator('#placing'), board = page.getByRole('dialog', { name: 'Leaderboard' });
  await win(page, 'Hill');
  await expect(placing).toContainText('You’re the fastest. Anyone can watch it.');
  await button(placing, 'Leaderboard').click();
  await expect(board.getByRole('listitem')).toContainText([/1\.Ben/, /1\.Ada/]);
  await board.getByRole('link', { name: 'Watch Ben’s run' }).click();
  await expect(page.getByText('Ben’s win on Hill')).toBeVisible();
  await page.goBack();
  await expect(placing).toContainText('You’re the fastest.');
  await expect(page).toHaveURL(new RegExp(`/levels/[^?]*$`));

  // Halfway through a try, which goes on afterwards.
  await page.keyboard.press('r');
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(150); await page.keyboard.up('ArrowRight');
  await button(page, 'Leaderboard').click();
  await board.getByRole('link', { name: 'Watch Ben’s run' }).click();
  await expect(page.getByText('Ben’s win on Hill')).toBeVisible();
  await button(page, 'Leaderboard').click();
  await board.getByRole('link', { name: 'Watch Ada’s run' }).click();
  await expect(page.getByText('Ada’s win on Hill')).toBeVisible();
  await button(page, 'Play this level').click();
  await expect(page.getByText('Ada’s win on Hill')).toBeHidden();
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await page.goto(`${site()}/levels`);
  await expect.poll(counted).toEqual([['Hill', 1, 2, 2]]);
});

test('a level’s leaderboard opens from the list, and a run there leads to the level', async ({ page }) => {
  await post('ada', 'Hill');
  await page.goto(`${site()}/levels`);
  await button(page, 'Leaderboard of Hill').click();
  const board = page.getByRole('dialog', { name: 'Leaderboard' });
  await expect(board.getByText('Sign in to join in.')).toBeVisible();
  await board.getByRole('link', { name: 'Watch Ada’s run' }).click();
  await expect(page.getByText('Ada’s win on Hill')).toBeVisible();
  await expect(page).toHaveURL(/\/levels\/.*hill\?watch=/);
  await expect(page.locator('#site-nav [aria-current]')).toHaveText('Levels');
  await button(page, 'Play this level').click();
  await expect(page).toHaveURL(/\/levels\/[^?]*hill$/);
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await page.goBack();
  await expect(page).toHaveURL(`${site()}/levels`);

  await page.goto(`${site()}/levels/${pages.Hill}?watch=nothinghere`);
  await expect(page.getByText('That replay isn’t here.')).toBeVisible();
  await expect(button(page, 'Leaderboard')).toBeVisible();
});

test('what someone did before signing in goes to the account that signs in next', async ({ browser }) => {
  const page = await device(browser, null), context = page.context();
  await win(page, 'Hill');
  await expect(page.locator('#placing')).toContainText('Sign in to put your wins on the leaderboard.');
  expect([await names(), await counted()]).toEqual([[], []]);
  await signInAs(context, 'ada', site());
  await page.goto(`${site()}/levels`);
  await expect.poll(names).toEqual(['Ada']);
  await expect.poll(counted).toEqual([['Hill', 1, 1, 1]]);
  await signInAs(context, 'ben', site());
  await page.goto(`${site()}/levels`);
  await expect(button(page, 'Account')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(':plays:')))).toEqual([]);
});

test('a win that waits for a connection is kept for the player it belongs to', async ({ browser }) => {
  const page = await device(browser, 'ada'), context = page.context(), placing = page.locator('#placing');
  const restore = await cutOff(context, 'replays:');
  await win(page, 'Hill');
  await expect(placing).toContainText('Your win is safe on this device, and goes there once you’re connected.');
  await restore();
  await signInAs(context, 'ben', site());
  await win(page, 'Hill');
  await expect(placing).toContainText('You’re the fastest');
  expect(await names()).toEqual(['Ben']);
  await signInAs(context, 'ada', site());
  await page.goto(`${site()}/levels`);
  await expect.poll(async () => (await names()).sort()).toEqual(['Ada', 'Ben']);
});

test('a leaderboard with nobody on it invites the first player', async ({ page }) => {
  await page.goto(`${site()}/levels/${pages.Hill}`);
  await button(page, 'Leaderboard').click();
  await expect(page.getByRole('dialog', { name: 'Leaderboard' })).toContainText('Nobody is here yet. You could be the first.');
});

// Does what the page asks of `path` once, but loses the answer.
async function loseAnswer(context, path, user) {
  let lost = false;
  await context.route('**/api/*', async route => {
    const asked = route.request().postDataJSON();
    if (lost || asked?.path !== path) return route.fallback();
    lost = true;
    await answers[path](jsonToConvex(asked.args[0]), user);
    return route.abort();
  });
}

test('a win, its tries and a report that arrive without an answer count once', async ({ browser }) => {
  const page = await device(browser, 'ada');
  await loseAnswer(page.context(), 'replayUploads:postTime', 'ada'); await loseAnswer(page.context(), 'reports:send', 'ada'); await loseAnswer(page.context(), 'tallies:count', 'ada');
  await win(page, 'Hill');
  await expect(page.locator('#placing')).toContainText('Your win is safe on this device, and goes there once you’re connected.');
  await expect(page.locator('#placing')).toContainText('You’re the fastest. Anyone can watch it.');
  await button(page, 'More for this level').click();
  await button(page, 'Report').click();
  await page.getByLabel('What’s wrong with it?').fill('Too steep.');
  await button(page, 'Send report').click();
  await expect(page.getByText('Your report goes by itself once you’re connected.')).toBeVisible();
  await expect(page.getByText('Report sent. Thank you.')).toBeVisible();
  const count = table => database.run(async ctx => (await ctx.db.query(table).collect()).length);
  expect([await count('times'), await count('runs'), await count('reports')]).toEqual([1, 1, 1]);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(':plays:')))).toEqual([]);
  expect(await counted()).toEqual([['Hill', 1, 1, 1]]);
});

test('sorted levels and a leaderboard show up once there is a connection', async ({ page, context }) => {
  await post('ada', 'Hill'); await played('ada', 'Hill', 1, 1);
  let restore = await cutOff(context, 'tallies:');
  await page.goto(`${site()}/levels?sort=players&period=week`);
  await expect(page.getByText('It shows up by itself once you’re connected.')).toBeVisible();
  await connect(page, restore);
  await expect(page.locator('#maps strong')).toHaveText(['Hill']);
  restore = await cutOff(context, 'replays:leaderboard');
  await button(page, 'Leaderboard of Hill').click();
  const board = page.getByRole('dialog', { name: 'Leaderboard' });
  await expect(board.getByText('It shows up by itself once you’re connected.')).toBeVisible();
  await connect(page, restore);
  await expect(board.getByRole('listitem')).toContainText(['Ada']);
  await expect(board.getByText('Sign in to join in.')).toBeVisible();
});

test('levels are sorted by how much they get played, and the address keeps the sorting', async ({ page }) => {
  const titles = page.locator('#maps strong'), choose = (place, name) => page.getByRole('navigation', { name: place }).getByRole('link', { name }).click();
  await page.goto(`${site()}/levels?sort=tries&period=week`);
  await expect(page.getByText('Nobody has played a level this week yet.')).toBeVisible();
  await page.getByRole('link', { name: 'See all time' }).click();
  await expect(titles).toHaveText(['Lake', 'Hill']);
  await played('ada', 'Hill', 3, 1); await played('ben', 'Hill', 1, 1); await played('ada', 'Lake', 9, 1);
  for (const [name, sort, order, facts] of [['Most players', 'players', ['Hill', 'Lake'], '2 players'], ['Most tries', 'tries', ['Lake', 'Hill'], '9 tries'], ['Most wins', 'wins', ['Hill', 'Lake'], '2 wins'], ['Hardest', 'hardest', ['Lake', 'Hill'], '1 win in 9 tries']]) {
    await choose('Sort levels', name);
    await expect(page).toHaveURL(`${site()}/levels?sort=${sort}`);
    await expect(titles).toHaveText(order);
    await expect(page.locator('#maps > li').first()).toContainText(facts);
  }
  await choose('Count', 'This week');
  await expect(page).toHaveURL(`${site()}/levels?sort=hardest&period=week`);
  await choose('Sort levels', 'Most wins');
  await expect(page).toHaveURL(`${site()}/levels?sort=wins&period=week`);
  await expect(titles).toHaveText(['Hill', 'Lake']);
  await choose('Sort levels', 'New');
  await expect(page).toHaveURL(`${site()}/levels`);
  await expect(titles).toHaveText(['Lake', 'Hill']);
});

test('a reported level reaches the owner, who unpublishes it or says it’s fine', async ({ browser }) => {
  const page = await device(browser, 'ada');
  for (const [title, reason] of [['Hill', 'It spells something rude.'], ['Lake', 'Too wet.']]) {
    await page.goto(`${site()}/levels`);
    await expect(button(page, 'Account')).toBeVisible();
    await page.locator('#maps > li').filter({ hasText: title }).getByRole('button', { name: /^More/ }).click();
    await button(page, 'Report').click();
    await page.getByLabel('What’s wrong with it?').fill(reason);
    await button(page, 'Send report').click();
    await expect(page.getByText('Report sent. Thank you.')).toBeVisible();
  }
  const admin = await device(browser, 'owner'), reported = admin.getByRole('region', { name: 'Reported levels' });
  await admin.goto(`${site()}/admin`);
  await expect(reported).toContainText('“It spells something rude.”Ada');
  await button(reported, 'Lake is fine').click();
  await expect(reported).not.toContainText('Lake');
  await button(reported, 'Unpublish Hill').click();
  await button(admin.getByRole('dialog'), 'Unpublish').click();
  await expect(reported).toBeHidden();
  await page.goto(`${site()}/levels`);
  await expect(page.locator('#maps strong')).toHaveText(['Lake']);
});

const { defaultBrowserType, ...phone } = devices['iPhone 13'];
test.describe('on a phone', () => {
  test.use(phone);
  test('the sorting, the leaderboard and its buttons all fit', async ({ page }) => {
    for (const title of ['Hill', 'Lake']) for (const user of ['ada', 'ben']) await post(user, title);
    await page.goto(`${site()}/levels?sort=players`);
    for (const link of await page.getByRole('navigation', { name: /Sort levels|Count/ }).getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 });
    await page.goto(`${site()}/levels/${pages.Hill}`);
    await button(page, 'Leaderboard').click();
    for (const name of ['Watch Ada’s run', 'Watch Ben’s run']) await expect(page.getByRole('link', { name })).toBeInViewport({ ratio: 1 });
    for (const name of ['Close', 'Sign in']) await expect(button(page.getByRole('dialog', { name: 'Leaderboard' }), name)).toBeInViewport({ ratio: 1 });
  });
});
