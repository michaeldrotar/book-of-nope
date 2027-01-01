import { test, expect } from '@playwright/test';
import { ConvexHttpClient } from 'convex/browser';
import { loadEnv } from 'vite';
import { api } from '../convex/_generated/api.js';
import { encodeLevel, packLevel } from '../src/format.js';
import { strollLevel } from './stroll.js';

// Signs in for real, so it needs a local database (`npx convex dev`). Clerk's development copy accepts this code for test addresses.
const { VITE_CONVEX_URL } = loadEnv('development', process.cwd());
test.skip(!VITE_CONVEX_URL?.includes('127.0.0.1'), 'Accounts are not set up for local testing.');
// Clerk's development copy holds 100 accounts, so each test deletes the ones it makes. Clerk turns away frequent sign-ins,
// so this carries on from the test's own one, unless the test signed out.
const accounts = new Map();
test.afterEach(async ({ browser }) => {
  for (const [email, storageState] of accounts) {
    const context = await browser.newContext({ storageState }), page = await context.newPage();
    await page.goto('/play');
    await page.waitForFunction(() => window.Clerk?.loaded);
    if (await page.evaluate(() => !window.Clerk.user)) await signIn(page, email);
    // Signing in can reload the page, so this waits for whichever one has the player.
    await page.waitForFunction(() => window.Clerk?.user?.delete().then(() => true));
    await context.close();
  }
  accounts.clear();
});
test.setTimeout(60_000);
test.use({ actionTimeout: 8_000 });
const CODE = '424242';

const title = page => page.getByRole('textbox', { name: 'Level title' });
const signInButton = page => page.locator('stay-put-header').getByRole('link', { name: 'Sign in' });
const dialog = (page, name) => page.getByRole('dialog', { name });

async function signIn(page, email, button = signInButton(page)) {
  accounts.set(email);
  await button.click();
  await page.locator('.cl-modalContent input[name=identifier]').fill(email);
  const sent = page.waitForResponse(/\/prepare_(first_factor|verification)/);
  await page.locator('.cl-modalContent .cl-formButtonPrimary').click();
  await sent;
  // Clerk opens the page again once the player is in.
  const reopened = page.waitForEvent('load', { timeout: 20_000 });
  await page.locator('.cl-modalContent input[autocomplete=one-time-code]').first().pressSequentially(CODE);
  // A new account agrees to the terms first.
  const agree = page.locator('.cl-modalContent input[type=checkbox]');
  if (await Promise.race([reopened.then(() => false), agree.waitFor({ timeout: 20_000 }).then(() => true, () => false)])) {
    await agree.check();
    await page.locator('.cl-modalContent .cl-formButtonPrimary').click();
  }
  await reopened;
  await page.waitForFunction(() => window.Clerk?.user);
  accounts.set(email, await page.context().storageState());
}
async function rename(page, name) { await title(page).fill(name); await title(page).press('Tab'); }
// Adds a map with a short walk to the door.
async function openStroll(page, name) {
  await page.locator('#file').setInputFiles({ name: 'stroll.moe', mimeType: 'application/octet-stream', buffer: Buffer.from(await encodeLevel(strollLevel(name))) });
  await expect(title(page)).toHaveValue(name);
}
async function beat(page, button = page.getByRole('button', { name: 'Play test' })) {
  await button.click();
  await page.keyboard.down('ArrowRight');
  await expect(page.locator('#ending-actions')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await page.getByRole('button', { name: 'Edit' }).click();
}

test('a guest follows the steps to publish a map and replaces it with a new version', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), email = `maker-${id}+clerk_test@example.com`, name = `Stroll ${id}`;
  const share = page.locator('#share'), beaten = page.locator('#beaten');
  await page.goto('/editor');
  await openStroll(page, name);
  await expect(beaten).toHaveText('Not beaten');
  const details = page.locator('#publish-dialog'), done = details.locator('li.done');
  await share.click();
  await expect(done).toHaveCount(0);
  // Signing in comes back to the same map, now saved in the account.
  await signIn(page, email, details.getByRole('button', { name: 'Sign in' }));
  await expect(done).toHaveText(['Signed in', 'Saved to your account']);
  await expect(title(page)).toHaveValue(name);
  await expect(details.getByRole('button', { name: 'Publish' })).toBeDisabled();
  await beat(page, details.getByRole('button', { name: 'Play test' }));
  await expect(done).toHaveCount(3);
  await expect(beaten).toHaveText('Beaten');
  await details.getByRole('textbox', { name: 'Your player name' }).fill(`Maker ${id}`);
  await details.getByRole('button', { name: 'Publish' }).click();
  await expect(details.getByRole('status')).toHaveText(/^Published/);
  await expect(details.getByRole('textbox', { name: 'Level link' })).toHaveValue(/\/levels\/\w/);
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(beaten).toHaveText('Published');
  // An edit counts as a change before it is saved.
  await rename(page, `Draft ${name}`);
  await expect(beaten).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(beaten).toHaveText('Published');

  // A friend without an account finds it in the gallery.
  const friends = await browser.newContext(), friend = await friends.newPage(), playfield = friend.getByLabel('Level playfield');
  await friend.goto('/levels');
  await friend.getByRole('link', { name, exact: true }).click();
  await expect(playfield).toHaveAccessibleDescription(name);
  await expect(friend).toHaveURL(new RegExp(`/levels/[A-Z0-9]{7}-stroll-${id}$`));
  // The maker's name leads to their page, and the maker gets there from the account menu.
  await friend.getByRole('link', { name: `Maker ${id}` }).click();
  await expect(friend.getByRole('heading', { name: `Maker ${id}` })).toBeVisible();
  await friend.getByRole('link', { name }).click();
  await expect(playfield).toHaveAccessibleDescription(name);
  const own = await page.context().newPage();
  await own.goto('/levels');
  await own.getByRole('button', { name: 'Account' }).click();
  await own.getByRole('link', { name: 'Public profile' }).click();
  await expect(own.getByRole('heading', { name: `Maker ${id}` })).toBeVisible();
  await own.getByRole('link', { name, exact: true }).click();
  await expect(own.getByLabel('Level playfield')).toHaveAccessibleDescription(name);
  await own.keyboard.down('ArrowRight');
  await expect(own.locator('#ending-actions')).toBeVisible();
  await own.keyboard.up('ArrowRight');
  await own.getByRole('button', { name: 'Leaderboard' }).click();
  const board = dialog(own, 'Leaderboard');
  await board.getByRole('button', { name: /^Post / }).click();
  await expect(board.getByRole('link', { name: `Maker ${id}` })).toBeVisible({ timeout: 15_000 });
  await own.close();

  // Another device gets the map and that it was beaten. The map's own address in the editor opens it to edit, once its maker signs in.
  const devices = await browser.newContext(), phone = await devices.newPage();
  await phone.goto(friend.url().replace('/levels/', '/editor/'));
  await expect(phone.getByRole('button', { name: 'Make a copy to edit' })).toBeVisible();
  await signIn(phone, email);
  await expect(phone).toHaveURL(/\/editor\/[A-Za-z0-9]{10}$/, { timeout: 15_000 });
  await expect(title(phone)).toHaveValue(name);
  await expect(phone.locator('#beaten')).toHaveText('Published');

  // A new title arrives once it is saved, and the map stays beaten.
  const save = phone.locator('#save');
  await expect(save).toHaveAccessibleDescription(/^Saves every minute/);
  await expect(save).toHaveText('Saved');
  await rename(phone, `Better ${name}`);
  await expect(save).toHaveText('Save');
  await save.click();
  await expect(save).toHaveText('Saved');
  await expect(title(page)).toHaveValue(`Better ${name}`);
  await expect(beaten).toHaveText('Unpublished changes');

  // A change to the map has to be beaten before it replaces the published version. Undoing it goes back to the beaten one.
  await page.getByRole('button', { name: /^Block/ }).first().click();
  await page.getByLabel(/^Level canvas/).click({ position: { x: 300, y: 200 } });
  await expect(beaten).toHaveText('Not beaten');
  await share.click();
  await details.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(done).toHaveText(['Signed in', 'Saved to your account']);
  await expect(details.getByRole('button', { name: 'Publish changes' })).toBeDisabled();
  await details.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(beaten).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(beaten).toHaveText('Not beaten');
  await friend.reload();
  await expect(playfield).toHaveAccessibleDescription(name);
  await beat(page);
  await expect(beaten).toHaveText('Unpublished changes');
  await share.click();
  await details.getByRole('button', { name: 'Publish changes' }).click();
  await expect(details.getByRole('status')).toHaveText(/^Published/);
  await friend.reload();
  await expect(playfield).toHaveAccessibleDescription(`Better ${name}`);

  // Unpublishing stops the link and keeps the win.
  await details.getByRole('button', { name: 'Unpublish' }).click();
  await expect(details.getByRole('status')).toHaveText(/^Unpublished/);
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(beaten).toHaveText('Beaten');
  await friend.reload();
  await expect(friend.getByRole('alert')).toHaveText(/That level isn’t here/);

  // A reload opens the account's maps, even with an edit that was only just made.
  await rename(page, `Mine ${id}`);
  await page.reload();
  await expect(title(page)).toHaveValue(`Mine ${id}`);
  await expect(page.locator('#save')).toBeVisible();
  if (await page.locator('#save').isEnabled()) await page.locator('#save').click();
  await expect(page.locator('#save')).toHaveText('Saved');
  await share.click();
  page.once('dialog', alert => alert.accept());
  await details.getByRole('button', { name: 'Restore last published version' }).click();
  await expect(title(page)).toHaveValue(`Better ${name}`);
  await friends.close(); await devices.close();
});

test('a signed-in player shares a run with a short link', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), name = `Run ${id}`;
  await page.goto('/editor');
  await signIn(page, `runner-${id}+clerk_test@example.com`);
  await openStroll(page, name);
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.keyboard.down('ArrowRight');
  await page.getByRole('button', { name: 'Share replay' }).click();
  const share = dialog(page, 'Share replay'), link = share.getByRole('textbox');
  await share.getByRole('button', { name: 'Copy link' }).click();
  await expect(link).toHaveValue(/\/replays\/[A-Za-z0-9]{10}$/, { timeout: 15_000 });

  const friends = await browser.newContext(), friend = await friends.newPage();
  await friend.goto(await link.inputValue());
  await expect(friend.getByRole('button', { name: 'Play this level' })).toBeVisible();
  await expect(friend.getByLabel('Level playfield')).toHaveAccessibleDescription(name);
  await friends.close();

  // A star goes to the account by itself, for the player alone.
  await share.getByRole('button', { name: 'Close' }).click();
  const star = page.getByRole('button', { name: 'Star replay' });
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/replays?view=starred');
  const starred = dialog(page, 'Replays').getByRole('listitem');
  await expect(starred).toContainText(name);
  await expect(starred).not.toContainText('Only in this browser', { timeout: 15_000 });
});

test('what a guest beat goes into their account and shows up on a new device', async ({ browser, page }) => {
  const email = `winner-${crypto.randomUUID().slice(0, 8)}+clerk_test@example.com`, tally = page => page.locator('#tally');
  await page.goto('/play');
  await page.evaluate(async () => (await import('/src/progress.js')).finishLevel('baby-steps'));
  await signIn(page, email);
  await page.goto('/play');
  await expect(tally(page)).toHaveText(/^1 of/);
  const devices = await browser.newContext(), phone = await devices.newPage();
  await phone.goto('/play');
  await expect(tally(phone)).toHaveText(/^0 of/);
  await signIn(phone, email);
  await expect(tally(phone)).toHaveText(/^1 of/, { timeout: 15_000 });
  await devices.close();
});

test('work from before there was a connection joins what another device did', async ({ browser, page, context }) => {
  const id = crypto.randomUUID().slice(0, 8), email = `traveler-${id}+clerk_test@example.com`, clerk = 'https://*.clerk.accounts.dev/**', cut = route => route.abort();
  await page.goto('/editor');
  await signIn(page, email);
  await openStroll(page, 'Stroll');
  const save = page => page.locator('#save'), note = page => page.locator('#page-note');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(save(page)).toHaveText('Saved');
  const devices = await browser.newContext({ storageState: accounts.get(email) }), other = await devices.newPage();
  await other.goto(page.url());
  await expect(save(other)).toBeVisible({ timeout: 15_000 });

  await context.route(clerk, cut);
  await page.reload();
  await rename(page, `Drawn on a train ${id}`);
  await expect(save(page)).toHaveText('Only on this device');
  await other.getByRole('tab', { name: 'Level' }).click();
  await note(other).fill('Mind the gap'); await note(other).press('Tab');
  await save(other).click();
  await expect(save(other)).toHaveText('Saved');

  await context.unroute(clerk, cut);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(save(page)).toHaveText('Saved', { timeout: 15_000 });
  for (const device of [page, other]) {
    await expect(title(device)).toHaveValue(`Drawn on a train ${id}`);
    await expect(note(device)).toHaveValue('Mind the gap');
  }
  await devices.close();
});

test('a level that was wiped comes back from its earlier versions on another device', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), email = `eraser-${id}+clerk_test@example.com`, name = `Good ${id}`;
  await page.goto('/editor');
  await signIn(page, email);
  await openStroll(page, 'Stroll');
  const save = page.locator('#save');
  // Leaving the window sends the level right away.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(save).toHaveText('Saved');
  await rename(page, name);
  await expect(save).toHaveText('Save');
  // Starting a play test sends the changes before it.
  await page.getByRole('button', { name: 'Play test' }).click();
  await expect(save).toHaveText('Saved');
  await page.getByRole('button', { name: 'Edit' }).click();
  await beat(page);
  await save.click();
  await expect(save).toHaveText('Saved');
  await page.locator('#page').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await rename(page, `Wiped ${id}`);
  await save.click();
  await expect(save).toHaveText('Saved');

  const devices = await browser.newContext(), other = await devices.newPage();
  await other.goto('/editor');
  await signIn(other, email);
  await other.goto(page.url());
  await expect(title(other)).toHaveValue(`Wiped ${id}`, { timeout: 15_000 });
  await other.getByRole('tab', { name: 'Level' }).click();
  await other.getByRole('button', { name: 'Earlier versions…' }).click();
  const earlier = dialog(other, 'Earlier versions'), versions = earlier.getByRole('listitem');
  await versions.filter({ hasText: name }).getByRole('button', { name: 'Restore' }).click();
  await expect(earlier.getByRole('status')).toHaveText(/^Restored/);
  await expect(versions.first()).toContainText(`Wiped ${id}`);
  await earlier.getByRole('button', { name: 'Done' }).click();
  await expect(title(other)).toHaveValue(name);
  await expect(other.locator('#beaten')).toHaveText('Beaten');
  // The first device follows, and the restore can be undone from there.
  await expect(title(page)).toHaveValue(name);
  await devices.close();
});

test('guest maps stay on the device until they are added to the account', async ({ page }) => {
  const id = crypto.randomUUID().slice(0, 8);
  await page.goto('/editor');
  await openStroll(page, `First ${id}`);
  await openStroll(page, `Second ${id}`);
  await signIn(page, `leaver-${id}+clerk_test@example.com`);
  await dialog(page, 'Bring your levels?').getByRole('button', { name: 'Not now' }).click();
  await expect(title(page)).toHaveValue('Untitled level');

  await page.goto('/me');
  const device = page.getByRole('region', { name: 'Only in this browser' });
  await device.getByRole('button', { name: `More for First ${id}` }).click();
  await device.getByRole('button', { name: 'Add to your account' }).click();
  await expect(page.locator('#maps')).toContainText(`First ${id}`);
  await expect(device.getByRole('listitem')).toHaveText([new RegExp(`Second ${id}`)]);

  // Every page of the site knows who is signed in.
  for (const address of ['/', '/levels', '/play']) {
    await page.goto(address);
    await expect(page.getByRole('button', { name: /^Account/ })).toBeVisible({ timeout: 15_000 });
  }
  await page.waitForFunction(() => window.Clerk?.user);
  // Enter opens the account menu instead of the map that the blob stands by.
  await page.getByRole('button', { name: /^Account/ }).press('Enter');
  await expect(page.getByRole('link', { name: 'Your levels' })).toBeVisible();
  await expect(page).toHaveURL(/\/play$/);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.Clerk.signOut(); });
  await expect(signInButton(page)).toBeVisible({ timeout: 15_000 });

  // The map that was added is in the account only.
  await page.goto('/me');
  await expect(page.locator('#maps')).toContainText(`Second ${id}`);
  await expect(page.locator('#maps')).not.toContainText(`First ${id}`);
});

test('a player puts a private list together, publishes it and deletes it', async ({ browser, page }) => {
  const id = crypto.randomUUID().slice(0, 8), email = `lister-${id}+clerk_test@example.com`;
  await page.goto('/levels');
  await signIn(page, email);
  // The maps are published straight to the database, because the first test covers doing that by hand.
  const database = new ConvexHttpClient(VITE_CONVEX_URL), pages = ['A', 'B', 'C'].map(letter => `${letter}${id}0`);
  database.setAuth(await page.evaluate(() => window.Clerk.session.getToken()));
  for (const map of pages) {
    await database.mutation(api.maps.save, { page: map, data: packLevel(strollLevel(`${map[0]} ${id}`)).buffer, base: 0, beaten: true });
    await database.mutation(api.maps.publish, { page: map, revision: 1, maker: `Lister ${id}` });
  }

  // Signing in from the dialog comes back to it.
  const devices = await browser.newContext(), phone = await devices.newPage(), adding = dialog(phone, 'Add to list');
  await phone.goto('/levels');
  await phone.getByRole('button', { name: `More for A ${id}` }).click();
  await phone.getByRole('button', { name: 'Add to list' }).click();
  await signIn(phone, email, adding.getByRole('button', { name: 'Sign in' }));
  await adding.getByRole('textbox', { name: 'New list' }).fill(`Quick ${id}`);
  await adding.getByRole('button', { name: 'Make list' }).click();
  await expect(adding.getByRole('checkbox', { name: `Quick ${id}` })).toBeChecked();

  // A blank list is filled by searching.
  await phone.goto('/lists');
  await phone.getByRole('link', { name: 'Make a list' }).click();
  await expect(phone.locator('#lists li')).toContainText(`Quick ${id}`);
  await expect(phone.locator('#lists li')).toContainText('Private');
  await phone.getByRole('textbox', { name: 'Name of the new list' }).fill(`Picks ${id}`);
  await phone.getByRole('button', { name: 'Make list' }).click();
  for (const letter of ['A', 'B', 'C']) {
    await phone.getByRole('searchbox', { name: 'Add levels' }).fill(`${letter} ${id}`);
    await phone.getByRole('button', { name: `Add ${letter} ${id}`, exact: true }).click();
    await expect(phone.getByRole('button', { name: `Remove ${letter} ${id}` })).toBeVisible();
  }
  const maps = phone.locator('#maps strong'), inOrder = (letters, titles = maps) => expect(titles).toHaveText([...letters].map(letter => `${letter} ${id}`));
  const saved = () => expect(phone.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await inOrder('ABC');
  await phone.getByRole('button', { name: `Move later: A ${id}` }).click();
  await inOrder('BAC');
  await expect(phone.getByRole('button', { name: `Move later: A ${id}` })).toBeFocused();
  const card = letter => phone.locator('#maps li').filter({ hasText: `${letter} ${id}` });
  await card('C').scrollIntoViewIfNeeded();
  await card('C').locator('.grip').hover();
  const target = await card('B').locator('.picture').boundingBox();
  await phone.mouse.down();
  await phone.mouse.move(target.x + 20, target.y + 20, { steps: 5 });
  await inOrder('CBA');
  await phone.mouse.up();
  await saved();
  await phone.getByRole('button', { name: `Remove A ${id}` }).click();
  await inOrder('CB');
  await phone.getByRole('textbox', { name: 'Name' }).fill(`Best ${id}`);
  await phone.getByRole('button', { name: 'Done' }).click();
  await expect(phone.getByRole('heading', { name: `Best ${id}` })).toBeVisible();
  await expect(phone).toHaveURL(new RegExp(`-best-${id}$`));
  await phone.reload();
  await inOrder('CB');

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(phone.url());
  await expect(guest.getByRole('alert')).toContainText('That list isn’t here');
  await phone.getByRole('button', { name: 'Publish' }).click();
  await dialog(phone, 'Publish this list?').getByRole('button', { name: 'Publish' }).click();
  await expect(phone.getByText('Everyone can see this list.')).toBeVisible();
  await guest.reload();
  await inOrder('CB', guest.locator('#maps strong'));
  await guest.context().close();

  await phone.getByRole('button', { name: 'Edit', exact: true }).click();
  await phone.getByRole('button', { name: 'Delete list' }).click();
  await dialog(phone, 'Delete this list?').getByRole('button', { name: 'Delete list' }).click();
  await expect(phone).toHaveURL(/\/me\?view=lists$/);
  await expect(phone.locator('#lists li')).toHaveCount(1);
  await database.mutation(api.lists.remove, { address: (await database.query(api.lists.around, { page: pages[0] }))[0].address });
  for (const map of pages) await database.mutation(api.maps.remove, { page: map });
  await devices.close();
});

test('two players find each other, share a draft and transfer it', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const id = crypto.randomUUID().slice(0, 8), owner = `Owner ${id}`, friend = `Friend ${id}`, title = `Walk ${id}`;
  const other = await browser.newContext(), invited = await other.newPage();
  async function chooseName(on, name) {
    await on.goto('/me');
    await signIn(on, `${name.replace(' ', '-')}+clerk_test@example.com`);
    await on.getByRole('textbox', { name: 'Player name' }).fill(name);
    await on.getByRole('button', { name: 'Save name' }).click();
    await expect(on.getByRole('heading', { name })).toBeVisible();
  }
  await chooseName(page, owner);
  await chooseName(invited, friend);
  await page.goto('/editor');
  await openStroll(page, title);
  await page.locator('#share').click();
  await page.getByText('Share with players').click();
  const access = dialog(page, /with players/);
  await access.getByRole('searchbox', { name: 'Find someone to credit' }).fill(friend);
  await access.getByText(`Credit ${friend}`).click();
  await expect(access.getByRole('button', { name: `Remove credit for ${friend}` })).toBeVisible();
  await access.getByRole('searchbox', { name: 'Find a player' }).fill(friend);
  await access.getByText(`Share with ${friend}`).click();
  const role = access.getByRole('combobox', { name: `Role for ${friend}` });
  await expect(role).toHaveValue('player');
  const shared = invited.getByRole('region', { name: 'Shared with you' });
  await invited.reload();
  await expect(shared.getByRole('listitem')).toContainText(`${title}Player · with ${owner}`);
  await shared.getByRole('link', { name: title }).click();
  await expect(invited.getByRole('button', { name: 'Make a copy to edit' })).toBeVisible();
  await expect(invited.getByRole('textbox', { name: 'Level title' })).toBeHidden();
  await role.selectOption('editor');
  await expect(role).toHaveValue('editor');
  await invited.goto('/me');
  await expect(shared.getByRole('listitem')).toContainText('Editor');
  await shared.getByRole('link', { name: title }).click();
  await expect(invited.getByRole('textbox', { name: 'Level title' })).toBeEditable();
  await expect(invited.getByRole('textbox', { name: 'Level title' })).toHaveValue(title);
  await access.getByRole('button', { name: 'Done' }).click();
  await page.locator('#publish-dialog').getByRole('button', { name: 'Close' }).click();
  const note = page.getByRole('textbox', { name: 'Level note' });
  for (const on of [page, invited]) await on.getByRole('tab', { name: 'Level' }).click();
  await note.fill('Draw on the left.');
  await note.press('Tab');
  await expect(page.locator('#save')).toHaveAccessibleDescription(/^Saves every minute/);
  await rename(invited, `New ${title}`);
  await expect(invited.getByText(`Editing with ${owner}`)).toBeVisible();
  await expect(invited.getByRole('textbox', { name: 'Level note' })).toHaveValue('Draw on the left.', { timeout: 15000 });
  await expect(page.getByRole('textbox', { name: 'Level title' })).toHaveValue(`New ${title}`, { timeout: 10000 });
  await invited.getByRole('button', { name: 'Undo' }).click();
  await expect(invited.getByRole('textbox', { name: 'Level note' })).toHaveValue('Draw on the left.');
  await expect(page.getByRole('textbox', { name: 'Level title' })).toHaveValue(title, { timeout: 10000 });
  await invited.getByRole('button', { name: 'Redo' }).click();
  await expect(page.getByRole('textbox', { name: 'Level title' })).toHaveValue(`New ${title}`, { timeout: 10000 });
  await page.locator('#share').click();
  await page.getByText('Share with players').click();
  page.once('dialog', alert => alert.accept());
  await role.selectOption('owner');
  await expect(role).toHaveValue('owner');
  page.once('dialog', alert => alert.accept());
  await access.getByRole('combobox', { name: `Role for ${owner}` }).selectOption('remove');
  await expect(access).toBeHidden();
  await expect(invited.getByText(`Editing with ${owner}`)).toBeHidden();
  await invited.getByRole('button', { name: 'Delete level…' }).click();
  await invited.getByRole('button', { name: 'Delete level', exact: true }).click();
  await expect(invited).toHaveURL('/me');
  await invited.getByRole('button', { name: `Restore New ${title}` }).click();
  await expect(invited.locator('#maps')).toContainText(`New ${title}`);
  await invited.goto('/levels');
  await invited.getByRole('searchbox').fill(owner);
  await invited.getByRole('link', { name: owner }).click();
  await expect(invited.getByRole('heading', { name: owner })).toBeVisible();
  await other.close();
});
