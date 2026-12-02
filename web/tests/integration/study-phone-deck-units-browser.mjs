import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto(`${process.env.NOTES_PREVIEW_URL || 'http://127.0.0.1:5186'}/tests/integration/collections-browser.html`);
  await page.getByRole('button', { name: 'New deck', exact: true }).first().click();
  let dialog = page.getByRole('dialog', { name: 'New deck' });
  await dialog.getByLabel('Name').fill('A long deck title for checking the study phone row layout');
  await dialog.getByRole('button', { name: 'Create deck' }).click();
  await page.getByRole('button', { name: 'Add card', exact: true }).first().click();
  dialog = page.getByRole('dialog', { name: 'Add card' });
  await dialog.getByLabel('Front', { exact: true }).fill('One question');
  await dialog.getByLabel('Back', { exact: true }).fill('One answer');
  await dialog.getByRole('button', { name: 'Add card', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Study' }).click();
  const row = page.getByRole('row').filter({ hasText: 'A long deck title' });
  await expect(row.getByRole('cell').nth(2)).toHaveText('1 card', { useInnerText: true });
  await expect(row.getByRole('cell').nth(3)).toHaveText('1 due');
  const badge = row.getByText('1 due', { exact: true });
  const style = await badge.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color, height: element.getBoundingClientRect().height }));
  console.log('phone badge', style);
  expect(style.height).toBe(22);
  expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
  for (const [theme, color] of [['light', 'rgb(29, 78, 216)'], ['dark', 'rgb(96, 165, 250)'], ['dim', 'rgb(147, 197, 253)']]) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await expect(badge).toHaveCSS('color', color);
  }
  await page.getByRole('button', { name: 'Study 1 card', exact: true }).click();
  await page.getByRole('button', { name: 'Show answer', exact: true }).click();
  await page.getByRole('button', { name: /^Good/ }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row.getByRole('cell').nth(2)).toHaveText('1 card', { useInnerText: true });
  await expect(row.getByRole('cell').nth(3)).toHaveText('Nothing due');
  await page.getByRole('button', { name: 'New deck', exact: true }).first().click();
  dialog = page.getByRole('dialog', { name: 'New deck' });
  await dialog.getByLabel('Name').fill('Empty deck');
  await dialog.getByRole('button', { name: 'Create deck' }).click();
  await page.getByRole('button', { name: 'Back to Study' }).click();
  const empty = page.getByRole('row').filter({ hasText: 'Empty deck' });
  await expect(empty.getByRole('cell').nth(2)).toHaveText('0 cards', { useInnerText: true });
  await expect(empty.getByRole('cell').nth(3)).toHaveText('Nothing due');
  await page.setViewportSize({ width: 1160, height: 844 });
  await expect(row.getByRole('cell').nth(2)).toHaveText('1', { useInnerText: true });
  await expect(row.getByRole('cell').nth(3)).toHaveText('Nothing due');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('13px Geist'))).toBe(true);
  expect(errors).toEqual([]);
} finally { await browser.close(); }
