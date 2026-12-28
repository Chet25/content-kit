const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  cp = require("node:child_process");
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: "<html></html>" }),
    );
    await p.goto("http://localhost/");
    await p.addScriptTag({ path: "dist/content-core.js" });
    const failures = [];
    for (const name of Object.keys(
      require("../fixtures/checksums.json"),
    ).filter((n) => n.endsWith(".docx"))) {
      const py = JSON.parse(
        cp.execFileSync(process.env.PYTHON || "python", [
          "-B",
          "-c",
          "import sys,json;sys.path.insert(0,'kit');from import_docx import Converter,Package;from pathlib import Path;print(json.dumps(Converter(Package(Path(sys.argv[1]))).convert()))",
          "fixtures/" + name,
        ]),
      );
      const { doc, reopened, html } = await p.evaluate(
        async ([name, data]) => {
          const v = await ContentCore.parseDocx(
            new File(
              [Uint8Array.from(atob(data), (c) => c.charCodeAt())],
              name,
            ),
          );
          const html = ContentCore.toHTML(v.document, {
            resolveAsset: () => "/pic.png",
          });
          const reopened = await ContentCore.fromHTML(html, {
            readAsset: async () =>
              new Blob([...v.files.values()], { type: "image/png" }),
          });
          return {
            doc: v.document,
            reopened: ContentCore.toHTML(reopened.document, {
              resolveAsset: () => "/pic.png",
            }),
            html,
          };
        },
        [name, fs.readFileSync("fixtures/" + name, "base64")],
      );
      assert.equal(reopened, html, name);
      const clean = (d) =>
        d.blocks.map(({ type, data }) => ({
          type,
          data:
            type === "image"
              ? {
                  ...data,
                  assetId: d.assets.find((a) => a.id === data.assetId).path,
                }
              : data,
        }));
      const warnings = (d) => d.meta.ingest.warnings.map((w) => w.code).sort();
      for (const [label, get] of Object.entries({
        blocks: clean,
        warnings,
        title: (d) => d.title,
        images: (d) =>
          d.assets.map(({ path, alt, mime }) => ({ path, alt, mime })),
      })) {
        if (!require("node:util").isDeepStrictEqual(get(py), get(doc)))
          failures.push(name + " " + label);
      }
      if (name === "runs-basic.docx") assert.ok(html.includes("नमस्ते café"));
      if (name === "table-merged.docx") assert.match(html, /rowspan="2"/);
    }
    assert.deepEqual(failures, []);
    assert.equal(await p.locator("iframe").count(), 0);
    console.log(
      "PASS headless DOCX, Python parity on fixtures, canonical HTML reload",
    );
  } finally {
    await browser.close();
  }
})();
