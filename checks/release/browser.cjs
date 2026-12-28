const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const [, , inputs, ...cases] = process.argv;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const origin = "https://offline.invalid/";
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    await page.route("**/*", route => {
      if (route.request().url() === origin && route.request().isNavigationRequest())
        return route.fulfill({ contentType: "text/html", body: "<html></html>" });
      errors.push(route.request().url());
      return route.abort();
    });
    await page.goto(origin);
    await page.addScriptTag({ path: path.resolve("content-core.js") });
    const articles = {};
    for (const name of cases) {
      const filename = name + ".docx";
      const data = fs.readFileSync(path.join(inputs, filename), "base64");
      articles[name] = await page.evaluate(async ([filename, data]) => {
        const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], filename);
        const value = await ContentCore.parseDocx(file);
        if (filename === "literal.docx") {
          const html = ContentCore.toHTML(value.document);
          const body = new DOMParser().parseFromString(html, "text/html").body;
          if (body.querySelector("em") || body.firstElementChild?.textContent !== "R&D <em>東京</em> 📝")
            throw new Error("Literal markup was changed during HTML export");
        }
        const assets = Array.from(value.files, ([key, bytes]) =>
          [key, btoa(String.fromCharCode(...bytes))]);
        return [value.document, Object.fromEntries(assets)];
      }, [filename, data]);
    }
    const rejected = await page.evaluate(async () => {
      try {
        await ContentCore.parseDocx(new File(["bad"], "broken.docx"));
        return false;
      } catch {
        return true;
      }
    });
    assert.ok(rejected, "Malformed Word file was accepted");
    assert.deepEqual(errors, []);
    process.stdout.write(JSON.stringify(articles));
  } finally {
    await browser.close();
  }
})();
