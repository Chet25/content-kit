const { chromium } = require("playwright");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const url = require("node:url");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    const source = JSON.parse(fs.readFileSync("fixtures/tools.json"));
    await page.goto(
      url.pathToFileURL(path.resolve(process.argv[2] || "web/index.html")).href,
    );
    const round = await page.evaluate((input) => {
      const { document, issues } = ContentBridge.fromEditorJS(input);
      ContentDesk.openJSON(document);
      return { issues, original: ContentBridge.toEditorJS(document).output };
    }, source);
    assert.deepEqual(round.issues, []);
    assert.deepEqual(round.original, source);
    const area = page.locator("#blocks textarea");
    await area.pressSequentially("x".repeat(65));
    await page.locator("#undo").click();
    assert.equal(await area.inputValue(), source.blocks[1].data.code);
    const footer = page.locator("blockquote footer");
    await footer.press("Control+a");
    await footer.press("Backspace");
    assert.deepEqual(
      await page.evaluate(
        () => ContentDesk.getDocument().blocks[0].data.caption,
      ),
      [],
    );
    await page.locator("#undo").click();
    assert.equal(await page.locator("blockquote em").innerText(), "small");
    assert.equal(
      await page.locator("#blocks textarea").inputValue(),
      source.blocks[1].data.code,
    );
    await page.locator("#blocks textarea").fill("<demo>\n  exact");
    await page
      .locator("blockquote [contenteditable]")
      .first()
      .fill("New quote");
    await page.locator('input[type="checkbox"]').first().check();
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await page.locator(".checklist [contenteditable]").last().fill("Submit");
    const edited = await page.evaluate(
      () => ContentBridge.toEditorJS(ContentDesk.getDocument()).output,
    );
    assert.deepEqual(edited.blocks[0].data, {
      ...source.blocks[0].data,
      text: "New quote",
    });
    assert.equal(edited.blocks[1].data.code, "<demo>\n  exact");
    assert.deepEqual(
      edited.blocks[2].data.items.map((i) => i.checked),
      [true, true, false],
    );
    await page.locator("#preview").click();
    assert.equal(
      await page.locator("pre code").textContent(),
      "<demo>\n  exact",
    );
    await page.locator("#preview").click();
    for (const tool of ["quote", "code", "checklist", "divider"]) {
      await page.click(".active .plus");
      await page.click('[data-action="' + tool + '"]');
    }
    assert.equal(
      (await page.evaluate(() => ContentDesk.getDocument())).blocks.length,
      7,
    );
    await page.locator("#undo").click();
    await page.locator("#redo").click();
    const image = "examples/assets/" + fs.readdirSync("examples/assets")[0];
    await page.setInputFiles("#picture", image);
    await page.waitForSelector("#blocks img");
    await page.locator(".image-alt").fill("Pixel");
    await page.locator(".image-alt").blur();
    await page.locator("#undo").click();
    await page.locator("#undo").click();
    assert.equal(
      (await page.evaluate(() => ContentDesk.getDocument())).assets.length,
      0,
    );
    await page.locator("#redo").click();
    await page.locator("#redo").click();
    const doc = await page.evaluate(() => ContentDesk.getDocument());
    assert.equal(doc.assets[0].alt, "Pixel");
    if (!(await page.locator("#saveEditorJS").isVisible()))
      await page.click("#more");
    await page.locator("#saveEditorJS").click();
    assert.match(await page.locator("#status").innerText(), /Download ZIP/);
    const saving = page.waitForEvent("download");
    await page.locator("#bundle").click();
    const file =
      process.env.KIT_TOOL_ZIP ||
      path.join(
        require("node:os").tmpdir(),
        "kit-tools-" + process.pid + ".zip",
      );
    await (await saving).saveAs(file);
    await page.locator("#blank").click();
    await page.setInputFiles("#files", file);
    await page.waitForSelector("#blocks img");
    assert.deepEqual(await page.evaluate(() => ContentDesk.getDocument()), doc);
    await page.addScriptTag({
      content: fs.readFileSync(process.argv[3] || "web/renderer.js", "utf8"),
    });
    const view = await page.evaluate(
      () => ContentRenderer.render(ContentDesk.getDocument()).outerHTML,
    );
    assert(
      view.includes("<blockquote") &&
        view.includes("&lt;demo&gt;") &&
        view.includes("Submit"),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS quote, code, checklist, insert, local image, history, ZIP reopen, renderer",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
