const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const url = require("node:url");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const external = [];
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) external.push(r.url());
    });
    await page.goto(
      url.pathToFileURL(path.resolve(process.argv[2] || "web/index.html")).href,
    );
    const src = JSON.parse(fs.readFileSync("fixtures/editorjs.json"));
    const result = await page.evaluate((input) => {
      const { document: doc, issues } = ContentBridge.fromEditorJS(input);
      const original = ContentBridge.toEditorJS(doc);
      doc.blocks[0].data.runs[0].text = "<Updated> ";
      const changed = ContentBridge.toEditorJS(doc);
      doc.blocks[3].data.rows[0][0].colspan = 2;
      const lossy = ContentBridge.toEditorJS(doc);
      const unsupported = ContentBridge.fromEditorJS({
        blocks: [
          {
            type: "paragraph",
            data: { text: '<img src="https://example.org/never">' },
          },
          { type: "list", data: { style: "unordered", items: ["Legacy"] } },
          {
            type: "paragraph",
            data: { text: '<a href="javascript:void(0)">No</a>' },
          },
        ],
      });
      return { doc, issues, original, changed, lossy, unsupported };
    }, src);
    assert.deepEqual(result.original.output, src);
    assert.equal(
      result.doc.blocks[2].data.items[0].children[0].runs[0].text,
      "Nested",
    );
    assert.equal(result.doc.blocks[1].data.runs[0].marks[0], "bold");
    assert.match(result.changed.output.blocks[0].data.text, /&lt;Updated&gt;/);
    assert.equal(result.lossy.output, null);
    assert(result.lossy.issues.some((i) => i.id === "d"));
    assert.deepEqual(
      result.unsupported.document.blocks.map((b) => b.type),
      ["opaque", "list", "opaque"],
    );
    assert(result.issues.every((i) => i.path && i.id && i.reason));
    await page.locator("#files").setInputFiles("fixtures/editorjs.json");
    await page.waitForSelector("#blocks h2 em");
    const pending = page.waitForEvent("download");
    if (!(await page.locator("#saveEditorJS").isVisible()))
      await page.click("#more");
    await page.locator("#saveEditorJS").click();
    const downloaded = JSON.parse(
      fs.readFileSync(await (await pending).path()),
    );
    assert.deepEqual(downloaded, src);
    assert.deepEqual(external, []);
    console.log("Editor.js interchange passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
