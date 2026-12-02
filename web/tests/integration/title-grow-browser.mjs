import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
try {
  for (const variant of ["saved", "new"]) {
    await page.goto(
      `http://127.0.0.1:5194/tests/integration/title-grow-browser.html${variant === "new" ? "?new" : ""}`,
    );
    const title = page.getByRole("textbox", { name: "Note title" });
    await title.fill(
      "A long title with words that wrap as the available space changes ".repeat(
        4,
      ),
    );
    const metrics = () =>
      title.evaluate((el) => ({
        width: el.clientWidth,
        height: el.clientHeight,
        scroll: el.scrollHeight,
      }));
    await expect
      .poll(async () => {
        const m = await metrics();
        return m.scroll - m.height;
      })
      .toBeLessThanOrEqual(1);
    const wide = await metrics();
    await page.locator("#container").evaluate((el) => {
      el.style.width = "350px";
    });
    await expect
      .poll(async () => {
        const m = await metrics();
        return m.scroll - m.height;
      })
      .toBeLessThanOrEqual(1);
    const narrow = await metrics();
    expect(narrow.height).toBeGreaterThan(wide.height);
    await page.locator("#container").evaluate((el) => {
      el.style.width = "560px";
    });
    await expect.poll(async () => (await metrics()).height).toBe(wide.height);
    await title.fill("Short");
    expect((await metrics()).height).toBeLessThan(wide.height);
    await page.getByRole("button", { name: "Unmount" }).click();
    await page.locator("#container").evaluate((el) => {
      el.style.width = "300px";
    });
    console.log(variant, JSON.stringify({ wide, narrow }));
  }
} finally {
  await browser.close();
}
