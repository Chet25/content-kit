const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const url = require("node:url");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4500);
    await page.goto(
      url.pathToFileURL(path.resolve(process.argv[2] || "web/index.html")).href,
    );
    await page.addScriptTag({ content: require("axe-core").source });
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const violations = await page.evaluate(async () =>
        (await axe.run()).violations.map((v) => [
          v.id,
          v.impact,
          v.nodes[0].target,
        ]),
      );
      console.log(width, JSON.stringify(violations));
      assert.equal(
        violations.filter((v) => ["serious", "critical"].includes(v[1])).length,
        0,
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    const first = page.locator("#blocks p").first();
    await first.focus();
    await page.keyboard.press("Control+End");
    const original = await first.textContent();
    await page.keyboard.type("abc");
    await page.keyboard.press("Control+z");
    assert.equal(await first.textContent(), original);
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await first.textContent(), original + "abc");
    await page.keyboard.press("Alt+ArrowDown");
    assert.equal(
      await page.locator("#blocks .block").nth(1).locator("p").textContent(),
      original + "abc",
    );
    assert(await page.evaluate(() => document.activeElement.isContentEditable));
    await page.keyboard.press("Alt+ArrowUp");
    await page.keyboard.press("Control+Enter");
    assert.equal(await page.locator("#blocks .block").count(), 5);
    assert(await page.evaluate(() => document.activeElement.isContentEditable));
    console.log("Keyboard checks passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
