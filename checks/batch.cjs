const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const fs = require("node:fs");
const cp = require("node:child_process");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      pathToFileURL(path.resolve(process.argv[2] || "web/index.html")).href,
    );
    const upload = async (file) => {
      await page.locator("#files").setInputFiles(file);
      await page.waitForFunction(
        () => document.querySelector("#status").dataset.ready === "yes",
      );
    };
    const download = async (id) => {
      const event = page.waitForEvent("download");
      await page.locator(id).click();
      return await (await event).path();
    };
    await upload("fixtures/image-inline.docx");
    await page.locator("#blocks p").first().fill("Edited text");
    await page.locator("#blocks p").first().blur();
    const bundle = await download("#bundle");
    if (process.env.KIT_BUNDLE) fs.copyFileSync(bundle, process.env.KIT_BUNDLE);
    await upload({
      name: "article.zip",
      mimeType: "application/zip",
      buffer: fs.readFileSync(bundle),
    });
    assert.equal(
      await page.locator("#blocks p").first().innerText(),
      "Edited text",
    );
    await page.waitForFunction(
      () => document.querySelector("#blocks img")?.naturalWidth === 1,
    );
    const data = (name) => ({
      name: name + ".docx",
      mimeType: "application/octet-stream",
      buffer: fs.readFileSync("fixtures/" + name + ".docx"),
    });
    const sample = data("runs-basic");
    await page
      .locator("#batch")
      .setInputFiles([
        sample,
        data("image-inline"),
        { ...sample, name: "Copy.docx" },
        { ...sample, name: "Bad.docx", buffer: Buffer.from("bad") },
      ]);
    await page.waitForFunction(
      () => document.querySelector("#batchSave")?.disabled === false,
    );
    await page.click("#more");
    const zip = await download("#batchSave");
    const result = cp.execFileSync(process.env.PYTHON || "python", [
      "-c",
      `import io,sys,json,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert not z.testzip()
 rows=json.loads(z.read('report.json'))
 for r in rows:
  if r['state']=='succeeded':
   with zipfile.ZipFile(io.BytesIO(z.read(r['archive']))) as a:
    assert not a.testzip()
    doc=json.loads(a.read('document.json'))
    assert all(asset['path'] in a.namelist() for asset in doc['assets'])
 print(json.dumps([r['state'] for r in rows]))`,
      zip,
    ]);
    assert.deepEqual(JSON.parse(result), [
      "succeeded",
      "succeeded",
      "skipped",
      "failed",
    ]);
    assert.deepEqual(errors, []);
    console.log(
      "PASS edit, bundle reopen, media, mixed batch, receipt ordering",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
