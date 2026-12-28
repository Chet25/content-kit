// Local HTTP integration fixture. The server accepts only the exact expected
// test content. No arbitrary HTML, real credentials or CMS connection.
const http = require("node:http"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const { chromium } = require("playwright");
const before = "<p>Original</p>",
  expected = "<p>Saved &amp; reopened</p>";
let draft = before,
  revision = 1,
  base;
const server = http.createServer(async (req, res) => {
  function send(code, data, type = "text/html") {
    res.writeHead(code, {
      "Content-Type": type + "; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(data);
  }
  if (req.url === "/content-kit.js")
    return send(200, fs.readFileSync("dist/content-kit.js"), "text/javascript");
  if (req.url === "/article")
    return send(200, "<article>" + before + "</article>");
  if (req.url === "/preview")
    return send(200, "<article>" + draft + "</article>");
  if (req.url !== "/edit") return send(404, "");
  if (req.method === "POST") {
    let body = "";
    for await (const data of req) body += data;
    const form = new URLSearchParams(body);
    if (
      req.headers.origin !== base ||
      form.get("csrf") !== "test-only" ||
      form.get("action") !== "save"
    )
      return send(403, "denied");
    if (form.get("rev") !== String(revision)) return send(409, "stale");
    if (form.get("body") !== expected) return send(422, "unexpected");
    draft = form.get("body");
    revision++;
    res.writeHead(303, { Location: "/preview" });
    res.end();
    return;
  }
  send(
    200,
    '<form action="/edit" method="post"><input name="csrf" type="hidden" value="test-only"><input name="rev" type="hidden" value="' +
      revision +
      '"><textarea name="body" required>' +
      draft.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
      '</textarea><button name="action" value="save">Save</button></form><script src="/content-kit.js"></script><script>ContentKit.mount("textarea",{format:"html"})</script>',
  );
});
(async () => {
  const b = await chromium.launch();
  try {
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    base = "http://127.0.0.1:" + server.address().port;
    async function open() {
      const page = await b.newPage();
      page.setDefaultTimeout(5000);
      await page.goto(base + "/edit");
      const body = page.frameLocator("iframe").locator("#blocks p").first();
      await body.waitFor();
      return { page, body };
    }
    const first = await open(),
      stale = await open();
    await first.body.fill("Saved & reopened");
    await first.page.click("button");
    await first.page.waitForURL(base + "/preview");
    assert.equal(
      await first.page.locator("article").innerText(),
      "Saved & reopened",
    );
    const fresh = await open();
    assert.equal(await fresh.body.innerText(), "Saved & reopened");
    await fresh.page.goto(base + "/article");
    assert.equal(await fresh.page.locator("article").innerText(), "Original");
    await stale.body.fill("Should never win");
    await stale.page.click("button");
    assert.equal(await stale.page.locator("body").innerText(), "stale");
    assert.equal((await fetch(base + "/edit", { method: "POST" })).status, 403);
    assert.equal(revision, 2);
    assert.equal(draft, expected);
    console.log(
      "PASS HTTP form POST, new browser session, preview, draft isolation, host conflict and denial",
    );
  } finally {
    await b.close();
    server.close();
  }
})();
