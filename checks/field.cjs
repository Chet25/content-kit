const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    const errors = [],
      requests = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.route("**/*", (r) => {
      const url = r.request().url();
      if (url === "http://localhost/")
        return r.fulfill({
          contentType: "text/html",
          body: '<form id="post"><input name="id" value="42"><textarea id="body" name="body" required></textarea><button name="action" value="draft">Save</button></form>',
        });
      requests.push(url);
      return r.abort();
    });
    await page.goto("http://localhost/");
    await page.addScriptTag({ path: "dist/content-kit.js" });
    const original =
      '<h2>Before &amp; after</h2>\n<p><b>Bold</b> <a href="/blog/test">link</a></p><p>Change me</p>';
    await page.evaluate(async (html) => {
      const field = document.querySelector("#body");
      field.defaultValue = html;
      window.saves = [];
      window.editor = ContentKit.mount("#body", { format: "html" });
      await editor.ready;
      field.form.addEventListener("submit", (e) => {
        e.preventDefault();
        saves.push(Object.fromEntries(new FormData(e.target, e.submitter)));
      });
    }, original);
    const frame = page.frameLocator("iframe"),
      save = () => page.click("button");
    await save();
    assert.deepEqual(await page.evaluate(() => saves[0]), {
      id: "42",
      body: original,
      action: "draft",
    });
    await frame.locator("#blocks p").last().fill("Body <sample> & more");
    await save();
    const saved = await page.evaluate(() => saves.at(-1).body);
    assert.match(saved, /Body &lt;sample&gt; &amp; more/);
    assert.match(saved, /<strong>Bold<\/strong>/);
    assert.match(saved, /href="\/blog\/test"/);
    await page.evaluate(async () => {
      editor.destroy();
      window.editor = ContentKit.mount("#body", { format: "html" });
      await editor.ready;
    });
    assert.equal(
      await frame.locator("#blocks p").last().innerText(),
      "Body <sample> & more",
    );
    await page.evaluate(() => document.querySelector("form").reset());
    await frame.locator("#blocks p").getByText("Change me").waitFor();
    await page.evaluate(() => editor.destroy());
    for (const raw of [
      '<div class="callout">Keep</div>',
      '<p onclick="x()">bad</p>',
      '<p><a href="javascript:void(0)">link</a></p>',
      '<img src="https://other.invalid/pixel">',
    ]) {
      const result = await page.evaluate(async (html) => {
        const el = document.querySelector("#body");
        el.value = html;
        try {
          await ContentKit.mount(el, { format: "html" }).ready;
          return false;
        } catch {
          return (
            !el.hidden &&
            el.value === html &&
            el.required &&
            !document.querySelector("iframe")
          );
        }
      }, raw);
      assert.ok(result, raw);
    }
    await page.evaluate(async () => {
      document.querySelector("#body").value = "";
      window.attempts = 0;
      window.editor = ContentKit.mount("#body", {
        format: "html",
        upload: async (file) => {
          attempts++;
          window.uploaded = file;
          if (attempts === 1) throw Error("Upload failed");
          await new Promise((resolve) => setTimeout(resolve, 70));
          return "/media/photo.png";
        },
      });
      await editor.ready;
    });
    await save();
    assert.equal(await page.evaluate(() => saves.length), 2);
    await frame.locator("#files").setInputFiles("fixtures/image-inline.docx");
    await frame.locator("#blocks img").waitFor();
    await save();
    await page.waitForFunction(() => attempts === 1);
    assert.equal(await page.evaluate(() => saves.length), 2);
    await save();
    await page.waitForFunction(() => saves.length === 3);
    assert.equal(await page.evaluate(() => saves[2].action), "draft");
    assert.match(
      await page.evaluate(() => saves[2].body),
      /src="\/media\/photo.png"/,
    );
    await page.evaluate(async () => {
      editor.destroy();
      window.editor = ContentKit.mount("#body", {
        format: "html",
        readAsset: async () => uploaded,
      });
      await editor.ready;
    });
    await frame.locator("#blocks img").waitFor();
    await frame.locator(".image-alt").fill("new alt");
    await save();
    assert.match(await page.evaluate(() => saves[3].body), /alt="new alt"/);
    assert.equal(await page.evaluate(() => attempts), 2);
    await frame.locator("#files").setInputFiles("fixtures/runs-basic.docx");
    await frame.locator("#blocks h2").waitFor();
    await save();
    assert.equal(await page.evaluate(() => saves.length), 4);
    await page.getByRole("checkbox", { name: /reviewed/ }).check();
    await save();
    assert.match(
      await page.evaluate(() => saves[4].body),
      /<h2><strong>Saturday/,
    );
    await page.evaluate(async () => {
      editor.destroy();
      document.querySelector("#body").value = "";
      window.editor = ContentKit.mount("#body", {
        format: "html",
        upload: () =>
          new Promise((resolve) => {
            window.finishUpload = resolve;
          }),
      });
      await editor.ready;
    });
    await frame.locator("#files").setInputFiles("fixtures/image-inline.docx");
    await frame.locator("#blocks img").waitFor();
    await save();
    await page.waitForFunction(() => typeof window.finishUpload === "function");
    await frame.locator(".image-alt").fill("edit during upload");
    await page.evaluate(() => finishUpload("/media/final.png"));
    await page
      .getByRole("alert")
      .filter({ hasText: "changed during upload" })
      .waitFor();
    assert.equal(await page.evaluate(() => saves.length), 5);
    await save();
    assert.match(
      await page.evaluate(() => saves[5].body),
      /alt="edit during upload"/,
    );
    await page.evaluate(async () => {
      editor.destroy();
      document.querySelector("#body").value = "";
      window.tools = {
        "custom.venue": {
          label: "Venue",
          create: () => ({ name: "Paris", dataVersion: 2 }),
          validate: (d) => typeof d.name === "string" && d.dataVersion === 2,
          toText: (d) => d.name,
          render(d, { commit }) {
            const button = document.createElement("button");
            button.textContent = d.name;
            button.onclick = () => commit({ ...d, name: '<venue>"&' });
            return button;
          },
        },
      };
      window.editor = ContentKit.mount("#body", { format: "html", tools });
      await editor.ready;
    });
    await frame.locator("#blocks p").press("/");
    await frame.locator("#filter").fill("Ven");
    await frame.locator('[data-action="custom.venue"]').click();
    await frame.getByText("Paris", { exact: true }).click();
    await save();
    const markup = await page.evaluate(() => saves.at(-1).body);
    assert.match(markup, /data-ck-tool="custom.venue"/);
    assert.ok(!markup.includes("<venue>"));
    const block = await page.evaluate(async () => {
      editor.destroy();
      window.editor = ContentKit.mount("#body", { format: "html", tools });
      await editor.ready;
      return editor.getValue().document.blocks[0];
    });
    assert.equal(block.type, "custom.venue");
    assert.deepEqual(block.data, { name: '<venue>"&', dataVersion: 2 });
    await assert.rejects(
      page.evaluate((html) => ContentKit.fromHTML(html), markup),
      /Unsupported HTML block/,
    );
    await assert.rejects(
      page.evaluate(
        (html) => ContentKit.fromHTML(html, { tools }),
        markup.replace("dataVersion&quot;:2", "dataVersion&quot;:3"),
      ),
      /Invalid or unvalidated/,
    );
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log(
      "PASS native form, HTML round trip, reset, fallback, image retry and reload",
    );
  } finally {
    await browser.close();
  }
})();
