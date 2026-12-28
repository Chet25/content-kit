// Run tests/queue.php first with KIT_TEST_HTML set. No external website receives requests.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(5000);
    const html = fs.readFileSync(process.env.KIT_TEST_HTML, "utf8");
    const errors = [],
      positions = [];
    let state = "queued";
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.hostname !== "localhost") return route.abort();
      if (url.pathname.endsWith("/import"))
        return route.fulfill({ contentType: "text/html", body: html });
      if (req.method() === "POST") {
        assert(req.headers()["x-csrf-token"]);
        if (url.pathname.endsWith("/imports")) {
          const body = req.postDataBuffer().toString("latin1");
          const pos = body.match(/name="position"\r\n\r\n(\d+)/)[1];
          positions.push(Number(pos));
          return route.fulfill({ status: 202, json: { jobId: pos, state } });
        }
        if (url.pathname.endsWith("/cancel")) {
          state = "cancelled";
          return route.fulfill({ json: { cancelled: 2 } });
        }
      }
      return route.fulfill({
        json: {
          counts: { [state]: 2 },
          positions: [0, 1],
          items: [
            { jobId: "a", state, warnings: [] },
            { jobId: "b", state, warnings: ["REVIEW"] },
          ],
        },
      });
    });
    await p.goto("http://localhost/content-kit/import");
    await p
      .locator("#files")
      .setInputFiles([
        "fixtures/list-styles.docx",
        "fixtures/image-inline.docx",
      ]);
    await p.locator("#send").click();
    await p.getByText("2 queued", { exact: true }).waitFor();
    assert.deepEqual(positions, [0, 1]);
    const batch = await p.locator("#batch").inputValue();
    assert.equal(new URL(p.url()).searchParams.get("batch"), batch);
    await p.reload();
    await p.getByText("2 queued", { exact: true }).waitFor();
    assert.equal(await p.locator("#batch").inputValue(), batch);
    p.once("dialog", (d) => d.accept());
    await p.locator("#cancel").click();
    await p.getByText("2 cancelled", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Queue UI passed with simulated server responses");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
