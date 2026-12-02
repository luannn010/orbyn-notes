import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || "/usr/bin/chromium",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
try {
  await page.goto(
    `${process.env.NOTES_PREVIEW_URL || "http://127.0.0.1:5197"}/tests/integration/editor-controls-browser.html`,
  );
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toBeVisible();
  async function check() {
    const visible = toolbar.locator("button:visible:not(:disabled)");
    const count = await visible.count();
    await expect(
      toolbar.locator('button[tabindex="0"]:visible:not(:disabled)'),
    ).toHaveCount(1);
    await expect(
      toolbar.locator('button[tabindex="0"]:not(:visible)'),
    ).toHaveCount(0);
    await visible.first().focus();
    for (let i = 1; i < count; i++) {
      await page.keyboard.press("ArrowRight");
      await expect(visible.nth(i)).toBeFocused();
    }
    await page.keyboard.press("ArrowRight");
    await expect(visible.first()).toBeFocused();
    await page.keyboard.press("End");
    await expect(visible.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(visible.first()).toBeFocused();
  }
  await check();
  await toolbar.getByRole("button", { name: "Strikethrough" }).focus();
  await page.getByLabel("Editor pane width").selectOption("620");
  await check();
  await page.getByLabel("Editor pane width").selectOption("980");
  await toolbar.getByRole("button", { name: "Strikethrough" }).focus();
  await page.setViewportSize({ width: 900, height: 800 });
  await check();
  await toolbar.getByRole("button", { name: "Markdown", exact: true }).click();
  await check();
  await toolbar.getByRole("button", { name: "Rich", exact: true }).click();
  await check();
  console.log(
    "Toolbar keyboard navigation passed at wide, narrow container and narrow viewport widths, in Rich and Markdown modes.",
  );
} finally {
  await browser.close();
}
