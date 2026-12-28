const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch();
  try {
    const page = await b.newPage();
    await page.addScriptTag({ path: process.argv[2] || "web/renderer.js" });
    const result = await page.evaluate(() => {
      const doc = {
        version: "1.0",
        title: "Demo",
        assets: [],
        blocks: [
          {
            type: "paragraph",
            data: {
              runs: [
                { text: "<img src=x>", href: "javascript:void(0)" },
                { text: "hello", marks: ["bold"] },
              ],
            },
          },
          { type: "opaque", data: { text: "PRIVATE", payload: "RAW" } },
          { type: "custom.note", data: { label: "review" } },
          {
            type: "list",
            data: {
              ordered: false,
              items: [{ runs: [{ text: "one" }], children: [] }],
            },
          },
          {
            type: "table",
            data: {
              rows: [[{ runs: [{ text: "a" }], colspan: 2, rowspan: 1 }]],
            },
          },
        ],
      };
      const before = JSON.stringify(doc);
      document.body.append(
        ContentRenderer.render(doc, {
          tools: { "custom.note": (d) => document.createTextNode(d.label) },
        }),
      );
      return {
        same: JSON.stringify(doc) === before,
        html: document.body.innerHTML,
      };
    });
    assert(result.same);
    assert(!/<img|href|PRIVATE|RAW|contenteditable/.test(result.html));
    for (const expected of [
      "&lt;img src=x&gt;",
      "<strong>hello</strong>",
      "review",
      "<ul>",
      'colspan="2"',
    ])
      assert(result.html.includes(expected));
    console.log("Standalone read-only renderer passed");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
