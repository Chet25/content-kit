const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path");
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("http://localhost/", (r) =>
      r.fulfill({ contentType: "text/html", body: "<html></html>" }),
    );
    await p.goto("http://localhost/");
    await p.setContent(
      '<form><div id="one" style="height:420px"></div><div id="two"></div></form>',
    );
    await p.addScriptTag({ path: "dist/content-kit.js" });
    await p.evaluate(async () => {
      window.changes = [];
      window.a = ContentKit.mount(one, {
        bodyOnly: true,
        onChange: (v, reason) => changes.push(reason),
      });
      window.b = ContentKit.mount(two, {
        theme: "dark",
        tools: {
          "custom.place": {
            render(data) {
              const el = document.createElement("strong");
              el.textContent = data.name;
              return el;
            },
          },
        },
        beforeImport() {
          throw Error("No replacement");
        },
      });
      await Promise.all([a.ready, b.ready]);
    });
    const frame = p.frameLocator("#one iframe");
    assert.equal(await frame.locator("#title").isVisible(), false);
    assert.equal(
      await p.locator("#one iframe").evaluate((el) => el.offsetHeight),
      420,
    );
    const first = frame.locator("#blocks p").first();
    await first.fill("Hello");
    assert.equal(await p.evaluate(() => b.getValue().document.title), "");
    assert.equal(
      await p.evaluate(() => a.getValue().document.blocks[0].data.runs[0].text),
      "Hello",
    );
    await frame.locator("#undo").click();
    await frame.locator("#redo").click();
    p.on("dialog", (d) => d.accept());
    await frame.locator("#files").setInputFiles("fixtures/image-inline.docx");
    await frame.locator("img").first().waitFor({ timeout: 4000 });
    assert.equal(await p.evaluate(() => changes.at(-1)), "import");
    const second = p.frameLocator("#two iframe");
    await second.locator("#files").setInputFiles("fixtures/image-inline.docx");
    await second
      .locator("#status[data-ready=error]")
      .waitFor({ timeout: 3000 });
    assert.equal(await p.evaluate(() => b.getValue().files.size), 0);
    assert.equal(
      await second
        .locator("body.dark")
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(16, 16, 16)",
    );
    await p.evaluate(() => {
      const v = b.getValue();
      v.document.blocks = [
        { id: "venue", type: "custom.place", data: { name: "Local venue" } },
      ];
      b.setValue(v);
    });
    assert.equal(
      await second.locator("#blocks strong").textContent({ timeout: 2000 }),
      "Local venue",
    );
    await p.evaluate(() => b.setValue(a.getValue()));
    await p
      .frameLocator("#two iframe")
      .locator("img")
      .first()
      .waitFor({ timeout: 3000 });
    await assert.rejects(p.evaluate(() => a.setValue({ document: {} })));
    assert.equal(await p.evaluate(() => a.getValue().files.size > 0), true);
    await p.evaluate(() => {
      a.destroy();
      b.destroy();
    });
    assert.equal(await p.locator("iframe").count(), 0);
    assert.deepEqual(errors, []);
    console.log("Slot passed");
  } finally {
    await browser.close();
  }
})();
