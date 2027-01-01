import { test, expect, devices } from '@playwright/test';
import { stringifyLevel } from '../src/format.js';
import { TYPES, connectSelection, emptyLevel, moveDestinations, nextId, objectKey, paintObject, paintTrigger } from '../src/level.js';

// A row of blocks on one layer, each with a trigger on the other that moves it up by its own number.
function bigLevel(count = 12, height = 18) {
  const level = emptyLevel(32, height, 'Big', ['Floors', 'Triggers']), [floors, tops] = level.layers;
  const blocks = Array.from({ length: count }, (_, i) => { const group = nextId(level); paintObject(level, floors.id, TYPES.BLOCK, i * 2 + 2, height - 2, group); return objectKey(group); });
  blocks.forEach((block, i) => {
    paintTrigger(level, tops.id, i * 2 + 2, 2, nextId(level));
    const trigger = tops.triggers.at(-1);
    connectSelection(level, trigger, new Set([block]));
    moveDestinations(level, trigger, new Set([block]), 0, -(i + 1));
  });
  return stringifyLevel(level);
}
async function open(page, level) {
  await page.addInitScript(draft => localStorage.setItem('margin-of-error:page:v1', draft), level);
  await page.goto('/editor');
  await expect(page.locator('.layer-row')).not.toHaveCount(0);
}
async function spotOf(page, x, y) {
  return page.locator('#page').evaluate(async (canvas, { x, y }) => {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const box = canvas.getBoundingClientRect(), view = canvas.getContext('2d').getTransform();
    return [box.left + (view.e + (x + .5) * 30 * view.a) * box.width / canvas.width, box.top + (view.f + (y + .5) * 30 * view.d) * box.height / canvas.height];
  }, { x, y });
}
const clickCell = async (page, x, y) => page.mouse.click(...await spotOf(page, x, y));
// How far the open list reaches over the page, in pixels.
const overlap = page => page.evaluate(() => {
  const paper = document.querySelector('#paper-wrap').getBoundingClientRect(), list = document.querySelector('.picker:popover-open').getBoundingClientRect();
  return Math.max(0, Math.min(Math.min(paper.right, list.right) - Math.max(paper.left, list.left), Math.min(paper.bottom, list.bottom) - Math.max(paper.top, list.top)));
});
const cue = (page, name) => page.getByRole('region', { name, exact: true });
const rise = (page, name) => cue(page, name).getByRole('spinbutton', { name: 'Vertical offset' });
const item = (page, name) => page.getByRole('button', { name: `Select ${name}, 1 cell` });
const search = page => page.getByRole('combobox', { name: 'Find' });
const foldAll = page => page.getByRole('button', { name: 'Fold all triggers' });
const notebook = page => page.evaluate(() => localStorage.getItem('margin-of-error:notebook:v1'));

test('a few keys go from a big level to one trigger’s values', async ({ page }) => {
  await open(page, bigLevel());
  await foldAll(page).click();
  await page.getByRole('tab', { name: 'Level', exact: true }).click();
  await page.keyboard.press('f');
  await page.keyboard.type('trigger 2');
  await expect(page.getByRole('option')).toHaveText(['Trigger 2', 'Trigger 12']);
  await page.keyboard.press('Enter');
  await expect(search(page)).toBeHidden();
  await expect(rise(page, 'Trigger 2')).toBeInViewport({ ratio: .95 });
  await expect(rise(page, 'Trigger 2')).toHaveValue('-2');
  await expect(rise(page, 'Trigger 1')).toBeHidden();
  await expect(item(page, 'Trigger 2')).toBeInViewport({ ratio: .95 });
  await expect(cue(page, 'Trigger 2').getByRole('button', { name: 'Trigger 2', exact: true })).toBeFocused();
});

test('finding a block selects it in Layers, and looking without picking changes nothing', async ({ page }) => {
  await open(page, bigLevel());
  const floors = page.getByRole('button', { name: 'Items on Floors' });
  await floors.click();
  await expect(item(page, 'Block 1')).toBeHidden();
  await page.getByRole('button', { name: 'Find (F)' }).click();
  await search(page).fill('block 1');
  await page.getByRole('option', { name: 'Block 1', exact: true }).click();
  await expect(item(page, 'Block 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(item(page, 'Block 1')).toBeInViewport({ ratio: .95 });

  await page.keyboard.press('f');
  await search(page).fill('trigger');
  await page.keyboard.press('Escape');
  await expect(item(page, 'Block 1')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(floors).toHaveAttribute('aria-expanded', 'false');
});

test('the list leaves the whole page in view', async ({ page }) => {
  await open(page, bigLevel());
  for (const [width, height] of [[1360, 900], [820, 700], [700, 900]]) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press('f');
    await expect(page.locator('#paper-wrap')).toBeInViewport({ ratio: .99 });
    expect(await overlap(page)).toBe(0);
    await page.keyboard.press('Escape');
  }
});

test('selecting on the page opens what is folded, and folding stays out of the level', async ({ page }) => {
  await open(page, bigLevel());
  await page.locator('#title').fill('Bigger'); await page.locator('#title').press('Enter');
  const before = await notebook(page);
  await foldAll(page).click();
  for (const name of ['Floors', 'Triggers']) await page.getByRole('button', { name: `Items on ${name}` }).click();
  expect(await notebook(page)).toBe(before);
  await expect(page.locator('#undo')).toBeEnabled();
  await page.reload();
  await expect(page.locator('.layer-item:visible, .cue-row:visible')).toHaveCount(0);

  await page.getByRole('button', { name: 'Select', exact: false }).first().click();
  await clickCell(page, 20, 2);
  await expect(item(page, 'Trigger 10')).toBeInViewport({ ratio: .95 });
  await expect(rise(page, 'Trigger 10')).toBeInViewport({ ratio: .95 });
  await expect(item(page, 'Block 1')).toBeHidden();
  await clickCell(page, 2, 16);
  await expect(item(page, 'Block 1')).toBeInViewport({ ratio: .95 });
  await expect(item(page, 'Trigger 10')).toBeHidden();
  await expect(rise(page, 'Trigger 10')).toBeHidden();

  // Picking in a list keeps the list still, so what opened stays open.
  const names = name => cue(page, name).getByRole('button', { name, exact: true });
  await names('Trigger 1').click();
  await names('Trigger 2').click();
  await expect(rise(page, 'Trigger 1')).toBeVisible();
  await expect(rise(page, 'Trigger 2')).toBeVisible();
});

test('a small level has nothing to fold or find', async ({ page }) => {
  await open(page, bigLevel(4));
  await expect(page.locator('.cue')).toHaveCount(4);
  await expect(page.locator('.fold:visible')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Find (F)' })).toBeHidden();
  await page.keyboard.press('f');
  await expect(search(page)).toBeHidden();
});

test.describe('on a phone', () => {
  const { defaultBrowserType, ...phone } = devices['iPhone 13'];
  test.use(phone);
  test('finding a trigger brings its values onto the screen', async ({ page }) => {
    await open(page, bigLevel());
    await page.getByRole('button', { name: 'Find (F)' }).tap();
    await search(page).fill('trigger 7');
    await page.getByRole('option', { name: 'Trigger 7', exact: true }).tap();
    await expect(rise(page, 'Trigger 7')).toBeInViewport({ ratio: .95 });
  });
  test('what is highlighted stays clear of the list where the page is too tall for both', async ({ page }) => {
    await open(page, bigLevel(12, 64));
    await page.getByRole('button', { name: 'Find (F)' }).tap();
    for (const [name, y] of [['block 7', 62], ['trigger 7', 2], ['block 3', 62]]) {
      await search(page).fill(name);
      await expect.poll(async () => {
        const [, at] = await spotOf(page, 2, y), list = await page.locator('.picker:popover-open').boundingBox();
        const header = await page.locator('stay-put-header').boundingBox();
        return at > header.y + header.height && at < list.y;
      }).toBe(true);
    }
  });
});
