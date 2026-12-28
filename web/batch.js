// Use one document at a time and retain only output bytes until download.
let batchArchive;
const batchSummary = $("#batchSummary"),
  batchSave = $("#batchSave");
$("#batch").onchange = async (event) => {
  const inputs = Array.from(event.target.files);
  event.target.value = "";
  if (!inputs.length) return;
  batchSave.disabled = true;
  batchArchive = null;
  if (
    inputs.length > 100 ||
    inputs.reduce((n, f) => n + f.size, 0) > 50000000
  ) {
    batchSummary.textContent =
      "Choose up to 100 files and 50 MB total, or use the CLI.";
    return;
  }
  const results = [],
    bundles = new Map(),
    seen = new Map();
  let total = 0;
  event.target.disabled = true;
  try {
    for (const [i, file] of inputs.entries()) {
      batchSummary.textContent =
        "Reading " + (i + 1) + " of " + inputs.length + "…";
      const receipt = { index: i + 1, file: file.name, state: "failed" };
      results.push(receipt);
      try {
        Archive.check(/\.docx$/i.test(file.name), "Expected a DOCX file.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const key = await Archive.hash(bytes);
        receipt.source = key;
        if (seen.has(key)) {
          receipt.state = "skipped";
          receipt.archive = seen.get(key);
          receipt.reason = "DUPLICATE_INPUT";
          continue;
        }
        const { doc, files } = await readWord(
          file.name,
          bytes,
          await Archive.read(bytes),
        );
        valid(doc);
        const pack = Archive.pack(doc, files);
        Archive.check(
          total + pack.size <= 100000000,
          "Output limit reached. Split the batch.",
        );
        const archive = key + ".zip";
        bundles.set(archive, new Uint8Array(await pack.arrayBuffer()));
        total += pack.size;
        seen.set(key, archive);
        Object.assign(receipt, {
          archive,
          state: "succeeded",
          blocks: doc.blocks.length,
          assets: doc.assets.length,
          warnings: [...new Set(doc.meta.ingest.warnings.map((w) => w.code))],
        });
      } catch (err) {
        receipt.reason = err.message;
      }
    }
    batchArchive = Archive.pack(results, bundles, "report.json");
    batchSave.disabled = false;
    batchSummary.textContent = ["succeeded", "skipped", "failed"]
      .map(
        (label) =>
          results.filter((r) => r.state === label).length + " " + label,
      )
      .join(" · ");
  } finally {
    event.target.disabled = false;
  }
};
batchSave.onclick = () => {
  if (!batchArchive) return;
  const a = document.createElement("a");
  const url = URL.createObjectURL(batchArchive);
  a.href = url;
  a.download = "converted-articles.zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
