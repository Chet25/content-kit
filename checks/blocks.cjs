const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("path"),
  url = require("url");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(2600);
    const target = process.argv[2] || "web/index.html";
    await p.goto(
      target.startsWith("http")
        ? target
        : url.pathToFileURL(path.resolve(target)).href,
    );
    const doc = () => p.evaluate(() => ContentDesk.getDocument()),
      first = p.locator("#blocks p").first();
    await p.click("#blank");
    await p.fill("#title", "Today");
    assert.equal((await doc()).title, "Today");
    await first.fill("abcxyz");
    await first.press("Home");
    for (let i = 0; i < 3; i++) await first.press("ArrowRight");
    await first.press("Enter");
    assert.deepEqual(await p.locator("#blocks p").allTextContents(), [
      "abc",
      "xyz",
    ]);
    await p.keyboard.press("Backspace");
    assert.equal(await first.textContent(), "abcxyz");
    await first.press("Control+a");
    await p.click('#inline [data-command="bold"]');
    assert.equal((await doc()).blocks[0].data.runs[0].marks[0], "bold");
    await first.press("Control+a");
    await p.click("#makeLink");
    await p.fill("#url", "https://example.org/page");
    await p.press("#url", "Enter");
    assert.equal(
      (await doc()).blocks[0].data.runs[0].href,
      "https://example.org/page",
    );
    await first.press("End");
    await p.click(".active .plus");
    await p.fill("#filter", "Heading 2");
    await p.press("#filter", "Enter");
    await p.keyboard.type("Here");
    assert.equal(await p.locator("#blocks h2").textContent(), "Here");
    await p.click(".active .grip");
    await p.click('[data-action="duplicate"]');
    assert.equal(await p.locator("#blocks h2").count(), 2);
    await p.click(".active .grip");
    await p.click('[data-action="remove"]');
    await p.click('[data-action="remove"]');
    assert.equal(await p.locator("#blocks h2").count(), 1);
    await p.locator("#blocks h2").focus();
    await p.keyboard.press("Control+Enter");
    assert.equal((await doc()).blocks[2].type, "paragraph");
    await p.keyboard.press("/");
    await p.keyboard.type("check");
    await p.keyboard.press("Enter");
    assert.equal((await doc()).blocks[2].type, "custom.checklist");
    await p.click("#preview");
    assert(await p.isDisabled("#undo"));
    await p.click("#preview");
    await first.press("Control+a");
    await first.evaluate((el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "One\ntwo\n\nthree");
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData,
        }),
      );
    });
    await p.click("#preview");
    assert.equal(await first.innerText(), "One\ntwo\n\nthree");
    await p.click("#preview");
    for (const width of [320, 390, 1100]) {
      await p.setViewportSize({ width, height: 700 });
      await first.click();
      await p.click(".active .plus");
      assert(
        await p.evaluate(() => {
          const box = document.querySelector("#menu").getBoundingClientRect();
          return (
            box.left >= 0 &&
            box.right <= innerWidth &&
            box.bottom <= innerHeight + 1 &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }),
      );
      await p.keyboard.press("Escape");
    }
    await first.click();
    await p.click(".block.active .plus");
    await p.click('[data-action="table"]');
    await p.locator("#blocks td").last().press("Tab");
    assert.equal(await p.locator("#blocks tr").count(), 3);
    await first.hover();
    await p
      .locator(".grip")
      .first()
      .dragTo(p.locator(".block").last(), { targetPosition: { x: 60, y: 7 } });
    assert.equal((await doc()).blocks[0].type, "table");
    await p.click("#undo");
    assert.equal((await doc()).blocks[0].type, "paragraph");
    await first.press("Control+a");
    await p.click("#turn");
    await p.click('[data-action="h3"]');
    assert.equal((await doc()).blocks[0].data.level, 3);
    assert.deepEqual(errors, []);
    console.log(
      "PASS split, merge, inline marks and link, insert, filter, tunes, slash, focus, paste, preview, responsive menu",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
