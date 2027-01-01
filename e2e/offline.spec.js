import { test, expect } from '@playwright/test';
import { packLevel, toWire } from '../src/format.js';
import { cutOff, screenful, signInAs, standIn } from './stand-in.js';
import { strollLevel } from './stroll.js';

const LIST = '7WHD2XQ-short-walks', data = packLevel(strollLevel('Walk')).buffer;
const map = { page: 'walkwalk01', address: 'CCCCCCC-walk', title: 'Walk', maker: 'Ada', makerAddress: 'M9TQ2CH-ada', data };
const list = { address: LIST, name: 'Short walks', note: '', maker: 'Ben', makerAddress: 'N9TQ2CH-ben' };
const site = standIn(test, {
  'lists:gallery': () => screenful([{ ...list, count: 1, cover: data }]), 'lists:shared': () => ({ ...list, ...screenful([map]) }), 'lists:step': () => ({ ...list, next: null }),
  'maps:gallery': () => screenful([map]), 'maps:shared': ({ page }) => page === map.address ? map : null,
  'maps:mine': () => ({ name: 'Ada', maps: [], shared: [] }), 'maps:me': () => ({ name: 'Ada', address: map.makerAddress }), 'progress:mine': () => [],
});
const connect = async (page, restore) => { await restore(); await page.evaluate(() => dispatchEvent(new Event('online'))); };

for (const path of [`/levels/${map.address}`, `/levels/${map.address}?list=${LIST}`, `/editor/${map.address}`]) test(`a link to ${path} waits for a connection`, async ({ page, context }) => {
  const restore = await cutOff(context, '');
  await page.goto(site() + path);
  await expect(page.getByText('The level opens by itself once you’re connected.')).toBeVisible();
  expect(page.url()).toBe(site() + path);
  await connect(page, restore);
  await expect(page).toHaveTitle(/^Walk/);
  await expect(page.getByText('once you’re connected')).toBeHidden();
  expect(page.url()).toBe(site() + path);
});

test('levels and lists show up once there is a connection', async ({ page, context }) => {
  for (const [path, name] of [['/levels', 'Walk'], ['/lists', 'Short walks'], [`/lists/${LIST}`, 'Walk']]) {
    const restore = await cutOff(context, '');
    await page.goto(site() + path);
    await expect(page.getByText('It shows up by itself once you’re connected.')).toBeVisible();
    await connect(page, restore);
    await expect(page.getByRole('main').getByRole('link', { name, exact: true }).first()).toBeVisible();
    await expect(page.getByText('once you’re connected')).toBeHidden();
  }
});

test('a signed-in player finds the levels of this browser without a connection', async ({ page, context }) => {
  await signInAs(context, 'user_ada', site());
  await page.addInitScript(notebook => { localStorage.setItem('margin-of-error:account', 'user_ada'); localStorage.setItem('margin-of-error:notebook:v1:user_ada', notebook); },
    JSON.stringify({ pages: [toWire(strollLevel('Drawn here'))], ids: ['abcdefgh12'], beaten: [false], active: 0, cloud: [{ id: 'abcdefgh12', revision: 0, text: null, beaten: false }], removed: [] }));
  await cutOff(context, '');
  await page.goto(`${site()}/me`);
  await expect(page.getByText('These are the levels in this browser.')).toBeVisible();
  await expect(page.locator('#maps strong')).toHaveText(['Drawn here']);
});
