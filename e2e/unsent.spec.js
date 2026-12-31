import { test, expect } from '@playwright/test';
import { standIn } from './stand-in.js';

// Nobody can sign in here, because the stand-in answers for the database but not for Clerk.
const site = standIn(test, {});
const save = page => page.locator('#save'), title = page => page.getByRole('textbox', { name: 'Level title' });

test('the editor says when a level is only on this device because sign-in can’t load', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('margin-of-error:account', 'user_ada'));
  await page.goto(`${site()}/editor`);
  await expect(title(page)).toHaveValue('Untitled level');
  await expect(save(page)).toHaveText('Saved');
  await title(page).fill('Drawn offline');
  await title(page).press('Tab');
  await expect(save(page)).toHaveText('Only on this device');
  await expect(save(page)).toHaveAttribute('title', /Sign-in could not load.*only on this device/, { timeout: 15_000 });
  // It is still here after a reload, which tries to sign in again.
  await save(page).click();
  await expect(save(page)).toHaveText('Only on this device');
  await expect(title(page)).toHaveValue('Drawn offline');
});

test('a guest’s editor doesn’t mention an account', async ({ page }) => {
  await page.goto(`${site()}/editor`);
  await title(page).fill('Drawn by a guest');
  await title(page).press('Tab');
  await expect(title(page)).toHaveValue('Drawn by a guest');
  await expect(save(page)).toBeHidden();
});
