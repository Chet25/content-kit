// Development-only test. Supply Playwright via NODE_PATH or install locally.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1300, height: 880 },
    });
    page.setDefaultTimeout(5000);
    const errors = [],
      external = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) external.push(r.url());
    });
    await page.goto(
      pathToFileURL(path.resolve(process.argv[2] || "web/index.html")).href,
    );
    const quote = await page.evaluate(async () => {
      const xml =
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="IntenseQuote"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t>A &amp; B  \u0915\u093f\u0924\u093e\u092c</w:t></w:r></w:p></w:body></w:document>';
      const raw = Archive.encode(xml);
      const { doc } = await readWord(
        "quote.docx",
        raw,
        new Map([
          ["[Content_Types].xml", raw],
          ["word/document.xml", raw],
        ]),
      );
      return doc.blocks[0];
    });
    assert.equal(quote.type, "custom.quote");
    assert.deepEqual(quote.data.runs, [
      { text: "A & B  \u0915\u093f\u0924\u093e\u092c", marks: ["italic"] },
    ]);
    const output = fs.mkdtempSync(path.join(os.tmpdir(), "ck-"));
    cp.execFileSync(process.env.PYTHON || "python", [
      "-B",
      "kit/import_docx.py",
      "fixtures",
      "--out",
      output,
    ]);
    const load = async (file) => {
      await page.locator("#files").setInputFiles(file);
      await page.waitForFunction(
        () => document.querySelector("#status").dataset.ready === "yes",
      );
    };
    const download = async () => {
      const transfer = page.waitForEvent("download");
      if (!(await page.locator("#save").isVisible())) await page.click("#more");
      await page.locator("#save").click();
      const tmp = await (await transfer).path();
      return JSON.parse(fs.readFileSync(tmp, "utf8"));
    };
    const bundle = fs
      .readdirSync(output)
      .find((name) => name.startsWith("178e"));
    await load(path.join(output, bundle));
    await page.waitForFunction(
      () => document.querySelector("#blocks img")?.naturalWidth === 1,
    );
    assert.equal(await page.locator("#blocks figure").count(), 1);
    await load("fixtures/runs-basic.docx");
    assert.equal(await page.locator("#title").inputValue(), "Workshop notes");
    assert.equal(
      await page.locator("#blocks p strong").first().textContent(),
      "bold",
    );
    assert.equal(
      await page.locator("#blocks h2 strong").textContent(),
      "Saturday",
    );
    await page.locator("#title").fill("Revised");
    await page.locator("#title").blur();
    await page.locator("#undo").click();
    assert.equal(await page.locator("#title").inputValue(), "Workshop notes");
    await page.locator("#redo").click();
    const doc = await download();
    assert.equal(doc.title, "Revised");
    assert.equal(doc.blocks[1].data.runs[1].text, "bold");
    await load("fixtures/list-styles.docx");
    assert.equal(await page.locator("#blocks ol li").count(), 2);
    assert.equal(await page.locator("#blocks ul li").count(), 1);
    await load("fixtures/table-merged.docx");
    assert.equal(await page.locator('#blocks td[rowspan="2"]').count(), 1);
    await load("fixtures/image-inline.docx");
    await page.waitForFunction(
      () => document.querySelector("#blocks img")?.naturalWidth === 1,
    );
    await load("examples/document.json");
    const custom = await download();
    assert.deepEqual(
      custom.blocks.at(-1),
      JSON.parse(fs.readFileSync("examples/document.json")).blocks.at(-1),
    );
    await page.evaluate(() =>
      window.ContentDesk.register("custom.venue", {
        render: (data) => document.createTextNode("Venue: " + data.name),
      }),
    );
    assert.equal(
      await page
        .locator("#blocks .block")
        .last()
        .innerText()
        .then((s) => s.includes("Venue: Library")),
      true,
    );
    await page.setViewportSize({ width: 360, height: 700 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.locator("#files").setInputFiles({
      name: "broken.docx",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("broken"),
    });
    await page.waitForFunction(
      () => document.querySelector("#status").dataset.ready === "error",
    );
    assert.deepEqual((await download()).blocks, custom.blocks);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      "PASS offline browser, DOCX, archive, JSON, media, table, history, mobile, import recovery",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
