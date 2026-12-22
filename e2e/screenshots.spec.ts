import { expect, test } from '@playwright/test';

const shot = (name: string) => ({ path: `docs/screenshots/${name}.png` });

test('desktop', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Every hard rule is kept', { exact: true })).toBeVisible();
  await page.screenshot(shot('rota'));

  await page.getByRole('button', { name: 'Jonas', exact: true }).click();
  await page.locator('section:has(#ledger-title)').screenshot(shot('ledger'));
  const refusal = page.locator('.refusals details').first();
  await refusal.locator('summary').click();
  await page.locator('section:has(#requests-title)').screenshot(shot('refused-request'));

  await page
    .getByRole('gridcell')
    .getByRole('button', { name: /^Amara, Wed 10 Mar/ })
    .click();
  await page.screenshot(shot('edit-cell'));
});

test('clash', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Every hard rule is kept', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'People' }).click();
  for (const name of ['Amara', 'Bilal', 'Farah', 'Goran', 'Kavya', 'Lucía', 'Priya', 'Quinn']) {
    const form = page.locator('details.person', { hasText: name });
    await form.locator('> summary').click();
    await form.getByLabel('First day').fill('2027-04-07');
    await form.getByLabel('Last day').fill('2027-04-07');
    await form.getByRole('button', { name: 'Add leave' }).click();
    await form.locator('> summary').click();
  }
  await page.screenshot(shot('people'));
  await page.getByRole('tab', { name: 'Rota' }).click();
  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(page.getByText('No rota can keep every rule')).toBeVisible();
  await page.screenshot(shot('clash'));
  await page.getByRole('tab', { name: 'Shifts and rules' }).click();
  await page.screenshot(shot('setup'));
});

test('phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByText('Every hard rule is kept', { exact: true })).toBeVisible();
  await page.screenshot({ ...shot('phone'), fullPage: false });
  await page.locator('#ledger-title').evaluate((e) => {
    e.scrollIntoView();
  });
  await page.screenshot(shot('phone-ledger'));
});

test('paper', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Every hard rule is kept', { exact: true })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 1047, height: 718 });
  await page.screenshot(shot('print'));
});
