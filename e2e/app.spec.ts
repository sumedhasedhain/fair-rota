import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const verdict = (page: Page) => page.getByText('Every hard rule is kept', { exact: true });
const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
const cell = (page: Page, name: RegExp) => page.getByRole('gridcell').getByRole('button', { name });

const noViolations = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]!.html}`)).toEqual([]);
};
const saved = async (page: Page, button: string) => {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
};
/** A lead on Night on Tue 2 March: one of two people, and the only one with the skill. */
const nightLead = async (page: Page) => {
  const name = await page.evaluate(() => {
    const { people, rota } = JSON.parse(localStorage.getItem('fair-rota')!);
    const on = people.filter((p: { id: string }) => rota[`2027-03-02|${p.id}`] === 'night');
    const leads = on.filter((p: { skills: string[] }) => p.skills.includes('Lead'));
    return leads.length === 1 ? leads[0].name : null;
  });
  if (name === null) throw new Error('The sample rota has no such cell. Choose another date.');
  return name as string;
};
/** Every lead is away on 7 April, so the night before cannot have one. */
const sendLeadsAway = async (page: Page) => {
  await page.evaluate(() => {
    const plan = JSON.parse(localStorage.getItem('fair-rota')!);
    for (const p of plan.people)
      if (p.skills.length > 0) p.leave.push({ from: '2027-04-07', to: '2027-04-07' });
    localStorage.setItem('fair-rota', JSON.stringify(plan));
  });
  await page.reload();
};

let problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('request', (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:4213\/|blob:|data:)/.test(r.url())) problems.push(r.url());
  });
  await page.goto('/');
  await expect(verdict(page)).toBeVisible();
});
test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('opens on a finished sample rota, and every page passes axe', async ({ page }) => {
  await expect(page.getByText('Sample data, invented')).toBeVisible();
  await expect(cell(page, /./)).toHaveCount(20 * 56);
  await noViolations(page);
  await cell(page, /^Amara, Tue 2 Mar/).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await noViolations(page);
  await page.keyboard.press('Escape');
  await tab(page, 'People');
  await page.locator('details.person > summary').first().click();
  await noViolations(page);
  await tab(page, 'Shifts and rules');
  await noViolations(page);
  await tab(page, 'Files');
  await noViolations(page);
});

test('checks a manual edit at once, locks it, keeps it on rebuild and undoes it', async ({
  page,
}) => {
  const name = await nightLead(page);
  await cell(page, new RegExp(`^${name}, Tue 2 Mar: Night`)).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Breaks: Night on Tue 2 Mar has 1 of 2 people')).toBeVisible();
  await dialog.getByRole('radio', { name: /^Off/ }).check();
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await expect(page.locator('.verdict')).toHaveText(/Every hard rule is kept/);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.verdict')).toHaveText('2 broken rules');
  await expect(page.locator('.broken')).toContainText('Night on Tue 2 Mar has 1 of 2 people');
  await expect(verdict(page)).toBeHidden();

  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(verdict(page)).toBeVisible();
  await expect(cell(page, new RegExp(`^${name}, Tue 2 Mar: off\\. locked`))).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.verdict')).toHaveText('2 broken rules');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cell(page, new RegExp(`^${name}, Tue 2 Mar: Night$`))).toBeVisible();
});

test('explains an impossible rota, then shows the gaps of a partial one', async ({ page }) => {
  await sendLeadsAway(page);
  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(page.getByRole('heading', { name: 'No rota can keep every rule' })).toBeVisible();
  await expect(page.getByText('One place on Tue 6 Apr cannot be filled')).toBeVisible();
  await expect(page.getByText('Night on Tue 6 Apr (until Wed 7 Apr, 07:30) needs 1')).toBeVisible();
  await expect(page.locator('.reasons li')).toHaveCount(9);
  await noViolations(page);
  await page.getByRole('button', { name: /^Fill what can be filled, leave 3 empty/ }).click();
  await expect(page.locator('.verdict')).toHaveText(/broken rules/);
  await expect(page.locator('td.short')).toHaveCount(3);
  await noViolations(page);
});

test('says so when it cannot decide, and can be cancelled', async ({ page }) => {
  await tab(page, 'Shifts and rules');
  await page.getByLabel('Least rest between shifts, hours').fill('48');
  await page.keyboard.press('Tab');
  await tab(page, 'Rota');
  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(page.getByText(/Looking for a rota|Checking whether one can exist/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Build rota' })).toBeVisible();
  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(page.getByText('No rota found, and no proof that there is none')).toBeVisible({
    timeout: 40_000,
  });
});

test('gives reasons in the ledger and for a refused request', async ({ page }) => {
  await page.getByRole('button', { name: 'Jonas', exact: true }).click();
  await expect(
    page.getByText(/Weekends: an even split is \d.* This rota gives 0, so the gap is now −/),
  ).toContainText('Jonas never works on the days that have these shifts');
  await expect(page.getByText(/Hours: \d+(\.\d)? h in this rota/)).toBeVisible();
  await expect(page.getByText(/balances the number of shifts, not hours/)).toBeVisible();
  const refusal = page.locator('.refusals details').first();
  await refusal.locator('summary').click();
  await expect(refusal.getByText(/already working that day/)).toBeVisible();
  await expect(refusal.getByText(/^Tried: each colleague who is off that day/)).toBeVisible();
});

test('moves through the grid with the keyboard', async ({ page }) => {
  await cell(page, /^Amara, Mon 1 Mar/).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, /^Bilal, Tue 2 Mar/)).toBeFocused();
  await page.keyboard.press('End');
  await expect(cell(page, /^Bilal, Sun 25 Apr/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Bilal, Sun 25 Apr' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cell(page, /^Bilal, Sun 25 Apr/)).toBeFocused();
  await page.getByRole('button', { name: 'Week by week' }).click();
  await expect(page.getByRole('heading', { name: 'Week 8 of 8' })).toBeVisible();
  await cell(page, /^Bilal, Mon 19 Apr/).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await expect(cell(page, /^Bilal, Sun 18 Apr/)).toBeFocused();
});

test('exports files, and the next rota reads the CSV back', async ({ page }) => {
  await tab(page, 'Files');
  const csv = await saved(page, 'Download CSV');
  expect(csv.name).toBe('riverside-clinic-2027-03-01.csv');
  expect(csv.text.trim().split('\r\n')).toHaveLength(417);
  await page.getByLabel('For').selectOption({ label: 'Tove' });
  const ics = await saved(page, 'Download calendar');
  expect(ics.text.match(/BEGIN:VEVENT/g)).toHaveLength(csv.text.match(/,Tove,/g)!.length);
  expect(ics.text).not.toContain('Amara');
  const copy = await saved(page, 'Save a copy');

  await page.getByLabel('For').selectOption({ label: 'Everyone' });

  const upload = (label: RegExp, name: string, text: string) =>
    page
      .getByLabel(label)
      .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  await upload(/^Previous rota/, 'same.csv', csv.text);
  await expect(page.getByRole('alert')).toContainText('this rota starts on 2027-03-01');

  await tab(page, 'Shifts and rules');
  await page.getByLabel('First day').fill('2027-04-26');
  await page.keyboard.press('Tab');
  await tab(page, 'Files');
  await upload(/^Previous rota/, 'previous.csv', csv.text);
  await expect(page.getByText('Read 416 shifts, Mon 1 Mar to Sun 25 Apr 2027.')).toBeVisible();
  await expect(page.getByRole('alert')).toBeEmpty();
  await tab(page, 'Rota');
  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(verdict(page)).toBeVisible();
  await page.getByRole('button', { name: 'Tove', exact: true }).click();
  await expect(
    page.getByText(/All shifts: an even split is 2\d\.\d, less the gap of/),
  ).toBeVisible();

  await tab(page, 'Files');
  await upload(/^Open a copy/, 'bad.json', '{"version":1}');
  await expect(page.getByRole('alert')).toContainText('Nothing was changed. Shifts is missing');
  await upload(/^Open a copy/, 'copy.json', copy.text);
  await expect(page.getByText('Opened Riverside clinic.')).toBeVisible();
  await expect(page.getByText('Mon 1 Mar to Sun 25 Apr')).toBeVisible();
});

test('leaves the rota alone while the keyboard passes over the choices', async ({ page }) => {
  const before = await page.evaluate(() => localStorage.getItem('fair-rota'));
  const name = await nightLead(page);
  await cell(page, new RegExp(`^${name}, Tue 2 Mar: Night`)).click();
  await page.getByRole('radio', { name: /^Night/ }).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: /^Off/ })).toBeChecked();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(verdict(page)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('fair-rota'))).toBe(before);
});

test('warns about an old file, and has no calendar for someone without shifts', async ({
  page,
}) => {
  await tab(page, 'People');
  await page.getByLabel('Add people, one name on each line').fill('Uma');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await tab(page, 'Files');
  await page.getByLabel('For').selectOption({ label: 'Uma' });
  await expect(page.getByText('Uma has no shifts in this rota.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download calendar' })).toBeDisabled();
  await page.getByLabel(/^Previous rota/).setInputFiles({
    name: 'old.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Date,Start,End,Person\n2021-03-01,08:00,16:00,Amara\n'),
  });
  await expect(page.getByRole('alert')).toContainText('its last shift is 2190 days before');
  const said = page.getByRole('status').filter({ hasText: 'Read 1 shift, Mon 1 Mar 2021.' });
  await expect(said).toContainText('Not in the file, so they start level: Bilal');
  await expect(said).toContainText('no gap columns');
});

test('prints four weeks to a page and warns on paper about broken rules', async ({ page }) => {
  const name = await nightLead(page);
  await cell(page, new RegExp(`^${name}, Tue 2 Mar: Night`)).click();
  await page.getByRole('radio', { name: /^Off/ }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText(/^This rota breaks 2 rules/)).toBeVisible();
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(3);
});

test('starts from nothing, and keeps the work after a reload', async ({ page }) => {
  await tab(page, 'Files');
  await page.getByRole('button', { name: 'Start an empty rota' }).click();
  await tab(page, 'Rota');
  await expect(page.getByRole('heading', { name: 'Who is on this rota?' })).toBeVisible();
  await noViolations(page);
  await page.getByRole('button', { name: 'Add people' }).click();
  await page.getByLabel('Add people, one name on each line').fill('Ann\nBen\nann');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('“ann” is used twice');
  await page.getByLabel('Add people, one name on each line').fill('Ann\nBen\n<b>Cy</b>');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'People (3)' })).toBeVisible();
  await tab(page, 'Rota');
  await page.getByRole('button', { name: 'Add shifts' }).click();
  await page.getByRole('button', { name: 'Add a shift' }).click();
  await page.getByLabel('Weeks', { exact: true }).fill('99');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('alert')).toContainText('must be a whole number from 1 to 12');
  await expect(page.getByLabel('Weeks', { exact: true })).toHaveValue('4');
  await tab(page, 'Rota');
  await page.getByRole('button', { name: 'Build rota' }).click();
  await expect(verdict(page)).toBeVisible();
  await page.reload();
  await expect(verdict(page)).toBeVisible();
  await expect(page.getByRole('rowheader', { name: '<b>Cy</b>' }).first()).toBeVisible();
});

test('recovers from unreadable saved data and says so', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('fair-rota', '{"version":1,');
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('could not be read');
  expect(await page.evaluate(() => localStorage.getItem('fair-rota-unreadable'))).toBe(
    '{"version":1,',
  );
});

test('works on a phone: a week fits, cells are large, nothing overflows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Week 1 of 8' })).toBeVisible();
  const box = (await cell(page, /^Amara, Sun 7 Mar/).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(38);
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(cell(page, /^Tove, Sun 14 Mar/)).toBeVisible();
  for (const name of ['Rota', 'People', 'Shifts and rules', 'Files']) {
    await tab(page, name);
    if (name === 'People') await page.locator('details.person > summary').first().click();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide, name).toBeLessThanOrEqual(390);
    await noViolations(page);
  }
  await tab(page, 'Rota');
  await page.getByRole('button', { name: 'All weeks' }).click();
  const name = page.getByRole('rowheader', { name: 'Amara' }).first();
  await page.locator('.scroll.dense').evaluate((e) => (e.scrollLeft = 600));
  expect((await name.boundingBox())!.x).toBeLessThan(20);
});
