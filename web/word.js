// A conservative browser subset. Keep unfamiliar structures as inert data.
async function readWord(name, bytes, parts) {
  const { hash, encode, decode, check } = Archive;
  const xml = (path) => {
    const raw = parts.get(path);
    if (!raw) return null;
    const source = decode(raw);
    check(!/<!DOCTYPE/i.test(source));
    const root = new DOMParser().parseFromString(source, "application/xml");
    check(!root.querySelector("parsererror"), "Unreadable Word XML.");
    return root.documentElement;
  };
  const all = (e, n) => Array.from(e?.getElementsByTagNameNS("*", n) || []);
  const first = (e, n) => all(e, n)[0];
  const attr = (e, n = "val") =>
    Array.from(e?.attributes || []).find((a) => a.localName === n)?.value;
  const items = (e, n) =>
    Array.from(e?.children || []).filter((c) => c.localName === n);
  const root = xml("word/document.xml"),
    body = first(root, "body");
  check(
    body && parts.has("[Content_Types].xml"),
    "Choose a Word .docx file or a content bundle.",
  );
  const warnings = [],
    files = new Map(),
    assets = [],
    blocks = [];
  const warn = (code) =>
    warnings.push({ code, location: "body/" + blocks.length, detail: "" });
  const rels = new Map(
    all(xml("word/_rels/document.xml.rels"), "Relationship").map((r) => [
      attr(r, "Id"),
      r,
    ]),
  );
  const styles = new Map(
    all(xml("word/styles.xml"), "style").map((s) => [attr(s, "styleId"), s]),
  );
  function add(type, data) {
    blocks.push({ id: "b_" + (blocks.length + 1), type, data });
  }
  function opaque(e) {
    const raw = encode(new XMLSerializer().serializeToString(e));
    const pieces = [];
    for (let i = 0; i < raw.length; i += 16384)
      pieces.push(String.fromCharCode(...raw.subarray(i, i + 16384)));
    add("opaque", {
      sourceType: e.localName,
      encoding: "base64",
      payload: btoa(pieces.join("")),
      text: all(e, "t")
        .map((t) => t.textContent)
        .join(""),
    });
    warn("UNSUPPORTED_CONTENT");
  }
  async function image(e) {
    const rel = rels.get(attr(first(e, "blip"), "embed"));
    const target = attr(rel, "Target") || "";
    const file = parts.get(
      decodeURIComponent(
        target.startsWith("/") ? target.slice(1) : "word/" + target,
      ),
    );
    if (!file || attr(rel, "TargetMode") === "External") {
      warn("IMAGE_MISSING");
      opaque(e);
      return;
    }
    const alt = attr(first(e, "docPr"), "descr") || "";
    const ext =
      file[0] === 137
        ? "png"
        : file[0] === 255
          ? "jpeg"
          : file[0] === 71
            ? "gif"
            : file[0] === 82
              ? "webp"
              : "bin";
    const digest = await hash(file),
      path = "assets/" + digest + "." + ext;
    const id =
      "a_" + (await hash(encode(JSON.stringify([digest, alt])))).slice(0, 16);
    if (!assets.some((a) => a.id === id))
      assets.push({
        id,
        path,
        mime: ext === "bin" ? "application/octet-stream" : "image/" + ext,
        alt,
      });
    if (!alt) warn("ALT_MISSING");
    if (ext === "bin") warn("IMAGE_NOT_DISPLAYABLE");
    files.set(path, file);
    add("image", { assetId: id, caption: [] });
  }
  function styleChain(id) {
    const chain = [],
      seen = new Set();
    while (styles.has(id) && !seen.has(id)) {
      seen.add(id);
      const style = styles.get(id);
      chain.unshift(style);
      id = attr(first(style, "basedOn"));
    }
    return chain;
  }
  function runs(r, href, paragraphStyle) {
    const pr = first(r, "rPr"),
      sid = attr(first(pr, "rStyle")) || "";
    const applied = [...styleChain(paragraphStyle), ...styleChain(sid)];
    const settings = new Map();
    for (const prop of [...applied.map((s) => items(s, "rPr")[0]), pr])
      for (const setting of prop?.children || [])
        settings.set(setting.localName, (attr(setting) ?? "1").toLowerCase());
    const on = (k) =>
      settings.has(k) &&
      !["0", "off", "false", "none"].includes(settings.get(k));
    if (on("vanish") || on("webHidden")) {
      warn("HIDDEN_TEXT_EXCLUDED");
      return [];
    }
    const text = Array.from(r.children)
      .map(
        (n) =>
          ({
            t: n.textContent,
            br: "\n",
            cr: "\n",
            tab: "\t",
            noBreakHyphen: "\u2011",
          })[n.localName] || "",
      )
      .join("");
    const marks = ["bold", "italic", "underline", "strike"].filter((_, i) =>
      on(["b", "i", "u", "strike"][i]),
    );
    if (["vertAlign", "highlight", "color"].some((k) => settings.has(k)))
      warn("FORMAT_DROPPED");
    if (
      /^(code|htmlcode)$/i.test(sid) ||
      applied.some((s) => /^html code$/i.test(attr(first(s, "name")) || ""))
    )
      marks.push("code");
    if (sid && !styles.has(sid)) warn("FORMAT_REVIEW");
    const item = { text };
    if (marks.length) item.marks = marks;
    if (href && /^(https?:\/\/|mailto:|tel:|#)[^\s]+$/.test(href))
      item.href = href;
    else if (href) warn("LINK_BLOCKED");
    return text ? [item] : [];
  }
  function table(e) {
    if (
      [
        "drawing",
        "pict",
        "tbl",
        "numPr",
        "hyperlink",
        "del",
        "oMath",
        "sdt",
      ].some((k) => first(e, k))
    )
      return opaque(e);
    const rows = [],
      open = new Map();
    for (const tr of items(e, "tr")) {
      let col = 0;
      const row = [];
      for (const tc of items(tr, "tc")) {
        const colspan = Number(attr(first(tc, "gridSpan")) || 1);
        const merge = first(tc, "vMerge");
        if (merge && attr(merge) !== "restart") {
          if (!open.has(col) || first(tc, "t")) return opaque(e);
          open.get(col).rowspan++;
        } else {
          const cell = { colspan, rowspan: 1, runs: [] };
          items(tc, "p").forEach((p, i) => {
            if (i) cell.runs.push({ text: "\n" });
            cell.runs.push(
              ...all(p, "r").flatMap((r) =>
                runs(r, undefined, attr(first(p, "pStyle"))),
              ),
            );
          });
          row.push(cell);
          if (merge) open.set(col, cell);
          else open.delete(col);
        }
        col += colspan;
      }
      if (!row.length) return opaque(e);
      rows.push(row);
    }
    add("table", { rows });
  }
  let title = "",
    h1 = "";
  const numbering = xml("word/numbering.xml");
  const formats = new Map(
    all(numbering, "abstractNum").map((n) => [attr(n, "abstractNumId"), n]),
  );
  const ids = new Map(
    all(numbering, "num").map((n) => [
      attr(n, "numId"),
      attr(first(n, "abstractNumId")),
    ]),
  );
  let listBlock = null,
    listId = "",
    stack = [];
  for (const p of body.children) {
    if (p.localName === "sectPr") continue;
    if (p.localName === "tbl") {
      table(p);
      continue;
    }
    if (p.localName !== "p") {
      opaque(p);
      continue;
    }
    const sid = attr(first(p, "pStyle")) || "",
      style = styles.get(sid);
    const label = attr(first(style, "name")) || sid;
    const heading = label.match(/^heading\s*([1-9])$/i);
    const rawLevel =
      Number(
        attr(first(p, "outlineLvl")) ?? attr(first(style, "outlineLvl")) ?? 9,
      ) + 1;
    const level = heading ? Number(heading[1]) : rawLevel < 10 ? rawLevel : 0;
    if (level > 6) warn("HEADING_CLAMPED");
    const number = first(p, "numPr") || first(style, "numPr");
    const num =
      attr(first(number, "numId")) ||
      (/list (number|bullet)/i.test(label) ? sid : "");
    const depth = Number(attr(first(number, "ilvl")) || 0);
    const formatNode = all(formats.get(ids.get(num)), "lvl").find(
      (n) => Number(attr(n, "ilvl")) === depth,
    );
    const format =
      attr(first(formatNode, "numFmt")) ||
      (/bullet/i.test(label) ? "bullet" : "decimal");
    if (num && num !== "0" && first(p, "drawing")) {
      opaque(p);
      warn("LIST_REVIEW");
      continue;
    }
    if (
      first(p, "pict") &&
      !first(p, "t") &&
      /^(t|true|1)$/i.test(attr(first(p, "rect"), "hr"))
    ) {
      add("custom.divider", { dataVersion: 1 });
      continue;
    }
    if (
      [
        "oMath",
        "object",
        "footnoteReference",
        "endnoteReference",
        "pict",
        "AlternateContent",
        "sym",
        "sdt",
        "txbxContent",
      ].some((k) => first(p, k))
    ) {
      opaque(p);
      continue;
    }
    let batch = [];
    function flush() {
      if (!batch.length) return;
      const text = batch
        .map((r) => r.text)
        .join("")
        .trim();
      if (level === 1 && !h1) h1 = text;
      if (/^title$/i.test(label) && !title) title = text;
      if (level) add("heading", { level: Math.min(6, level), runs: batch });
      else if (num && num !== "0") {
        const ordered = format !== "bullet";
        if (!listBlock || blocks.at(-1) !== listBlock || listId !== num) {
          add("list", { ordered, items: [] });
          listBlock = blocks.at(-1);
          listId = num;
          stack = [];
        }
        if (depth > stack.length || !Number.isInteger(depth) || depth < 0)
          warn("LIST_DEPTH_ADJUSTED");
        if (
          ordered !== listBlock.data.ordered ||
          !["bullet", "decimal"].includes(format)
        )
          warn("LIST_REVIEW");
        stack = stack.slice(0, Math.max(0, depth));
        const item = { runs: batch, children: [] };
        const entries = stack.length
          ? stack.at(-1).children
          : listBlock.data.items;
        entries.push(item);
        stack.push(item);
      } else if (
        [label, sid].some((name) => /^(intense ?)?quote$/i.test(name))
      ) {
        add("custom.quote", {
          dataVersion: 1,
          caption: [],
          alignment: "left",
          runs: batch,
        });
      } else add("paragraph", { runs: batch });
      batch = [];
    }
    for (const run of all(p, "r")) {
      if (run.closest("del,moveFrom")) {
        warn("REVISIONS_PRESENT");
        continue;
      }
      const drawing = first(run, "drawing");
      if (drawing) {
        flush();
        if (first(run, "t") || all(run, "drawing").length > 1) opaque(run);
        else await image(drawing);
        continue;
      }
      const link = run.parentElement;
      const href =
        link.localName === "hyperlink"
          ? attr(rels.get(attr(link, "id")), "Target") ||
            "#" + attr(link, "anchor")
          : "";
      batch.push(...runs(run, href, sid));
    }
    flush();
  }
  const core = first(xml("docProps/core.xml"), "title")?.textContent.trim();
  const doc = {
    version: "1.0",
    title: core || title || h1 || name.replace(/\.docx$/i, "") || "Untitled",
    blocks,
    assets,
    meta: {
      source: {
        filename: name,
        bytes: bytes.length,
        sha256: await hash(bytes),
      },
      ingest: { parserVersion: "browser-preview-1", warnings },
    },
  };
  return { doc, files };
}
