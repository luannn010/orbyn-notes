import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 1160, height: 844 }, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
async function footer(dialog, action) {
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  const submit = dialog.getByRole('button', { name: action, exact: true });
  await expect(cancel).toBeVisible();
  await expect(submit).toBeVisible();
  const geometry = await cancel.evaluate((element, submitElement) => {
    const a = element.getBoundingClientRect(), b = submitElement.getBoundingClientRect();
    return { cancel: { x: a.x, y: a.y, width: a.width }, submit: { x: b.x, y: b.y, width: b.width }, order: getComputedStyle(submitElement).order };
  }, await submit.elementHandle());
  console.log(action, JSON.stringify(geometry));
  expect(Math.abs(geometry.cancel.y - geometry.submit.y)).toBeLessThan(2);
  expect(geometry.cancel.x + geometry.cancel.width).toBeLessThanOrEqual(geometry.submit.x);
  expect(geometry.order).toBe('0');
}
try {
  await page.goto(`${process.env.NOTES_PREVIEW_URL || 'http://127.0.0.1:5188'}/tests/integration/study-source-browser.html`);
  const setup = page.getByRole('dialog', { name: 'Set up Orbyn Notes' });
  await expect(setup).toBeVisible();
  await setup.getByRole('button', { name: 'Skip', exact: true }).click();
  await setup.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Study', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'New deck', exact: true }).first().click();
  let dialog = page.getByRole('dialog', { name: 'New deck', exact: true });
  await footer(dialog, 'Create deck');
  await dialog.getByLabel('Name').fill('Phone actions');
  await dialog.getByRole('button', { name: 'Create deck', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Add card', exact: true }).first().click();
  dialog = page.getByRole('dialog', { name: 'Add card', exact: true });
  await footer(dialog, 'Add card');
  await dialog.getByLabel('Front', { exact: true }).fill('Question');
  await dialog.getByLabel('Back', { exact: true }).fill('Answer');
  await dialog.getByRole('button', { name: 'Add card', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const heading = page.locator('.study-heading > .study-actions');
  const primary = heading.locator(':scope > .primary');
  await expect(primary).toBeVisible();
  const header = await primary.evaluate(element => { const a = element.getBoundingClientRect(), b = element.parentElement.getBoundingClientRect(); return { width: a.width, parentWidth: b.width, order: getComputedStyle(element).order }; });
  console.log('Study header', JSON.stringify(header));
  expect(header.order).toBe('-1');
  expect(Math.abs(header.width - header.parentWidth)).toBeLessThan(2);
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Import cards', exact: true });
  await footer(dialog, 'Import cards');
  expect(errors).toEqual([]);
} finally { await browser.close(); }
