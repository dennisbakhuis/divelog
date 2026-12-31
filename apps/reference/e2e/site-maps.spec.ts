import { expect, test, type Page } from '@playwright/test';
import { OWNER_COOKIE, SITE_NAME, SITE_SLUG } from './fixtures.mjs';

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test.describe('site maps', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: OWNER_COOKIE, value: '1', url: baseURL! }]);
  });

  test('Start from OpenStreetMap, then Save map, gives the site a map', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto(`/admin/sites/${SITE_SLUG}/maps`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('tab', { name: 'Maps', selected: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start from OpenStreetMap' }).click();
    const editor = page.getByRole('dialog', { name: 'Map editor' });
    await expect(editor.getByRole('status')).toHaveText('New, not saved');
    await expect(editor.locator('.line.shoreline')).toHaveCount(1);
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('status')).toHaveText('Saved');
    await expect(editor.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.locator('.map-row').first()).toContainText(SITE_NAME);
    await expect(page.locator('.map-row').first()).toContainText('revision 1');
    await expect(page.getByText('new · not saved yet')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save map', exact: true })).toBeDisabled();
    expect(errors.filter((e) => !e.includes('404'))).toEqual([]);
  });

  test('single-key shortcuts leave the fields alone and can be switched off', async ({ page }) => {
    await page.goto(`/admin/sites/${SITE_SLUG}/maps`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Blank stick map' }).click();
    const editor = page.getByRole('dialog', { name: 'Map editor' });
    const drawing = editor.getByRole('application');
    const tool = (name: string) =>
      editor.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name });
    await expect(tool('Station')).toHaveAttribute('aria-pressed', 'true');

    const find = editor.getByRole('combobox', { name: 'Find' });
    await find.focus();
    await page.keyboard.press('l');
    await expect(find).toHaveValue('l');
    await expect(tool('Station')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    await drawing.focus();
    await page.keyboard.press('l');
    await expect(tool('Line')).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('?');
    await editor.getByRole('checkbox', { name: 'Letters without Cmd' }).uncheck();
    await drawing.focus();
    await page.keyboard.press('a');
    await expect(tool('Line')).toHaveAttribute('aria-pressed', 'true');
  });
});
