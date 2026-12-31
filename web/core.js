// UI-independent browser import and HTML interchange. Never mount source markup.
const ContentCore = (() => {
  const marks = {
    strong: "bold",
    b: "bold",
    em: "italic",
    i: "italic",
    u: "underline",
    s: "strike",
    del: "strike",
    code: "code",
  };
  const tags = {
    bold: "strong",
    italic: "em",
    underline: "u",
    strike: "s",
    code: "code",
  };
  function requireValue(ok, reason) {
    if (!ok) throw Error(reason);
  }
  function url(value, image = false) {
    requireValue(
      typeof value === "string" && !/[\s\\\x00-\x1f]/.test(value),
      "Invalid URL",
    );
    if (/^\/(?!\/)/.test(value)) return value;
    if (!image && /^(#|mailto:|tel:).+/.test(value)) return value;
    requireValue(/^https?:\/\/[^/]/.test(value), "Unsupported URL");
    const parsed = new URL(value);
    requireValue(
      !parsed.username &&
        !parsed.password &&
        (!image ||
          parsed.protocol === "https:" ||
          parsed.origin === location.origin),
      "Untrusted URL",
    );
    return value;
  }
  async function parseDocx(file) {
    requireValue(file.size <= 50000000, "Word file exceeds 50 MB.");
    const raw = new Uint8Array(await file.arrayBuffer());
    const { doc, files } = await readWord(
      file.name,
      raw,
      await Archive.read(raw),
    );
    requireValue(doc.blocks.length, "Empty document");
    return { document: doc, files };
  }
  function attrs(el, allowed = []) {
    requireValue(
      el.namespaceURI === "http://www.w3.org/1999/xhtml" &&
        [...el.attributes].every((a) => allowed.includes(a.name)),
      "Unsupported attributes on " + el.localName,
    );
  }
  const children = (el) =>
    Array.from(el.childNodes).filter((n) => n.nodeType !== 3 || n.data.trim());
  function inline(nodes, active = [], href) {
    requireValue(active.length < 32, "Formatting nested too deeply");
    const runs = [];
    for (const n of nodes) {
      if (n.nodeType === 3 || n.localName === "br") {
        if (n.nodeType !== 3) attrs(n);
        const run = { text: n.nodeType === 3 ? n.data : "\n" };
        if (active.length) run.marks = [...new Set(active)];
        if (href) run.href = href;
        runs.push(run);
      } else if (n.localName === "a" && !href) {
        attrs(n, ["href"]);
        const link = url(n.getAttribute("href"));
        runs.push(
          ...inline(
            n.childNodes,
            active,
            link.startsWith("/") ? new URL(link, location.origin).href : link,
          ),
        );
      } else {
        requireValue(
          Object.hasOwn(marks, n.localName),
          "Unsupported inline content",
        );
        attrs(n);
        runs.push(
          ...inline(n.childNodes, [...active, marks[n.localName]], href),
        );
      }
    }
    return runs;
  }
  function list(el, ordered, depth = 0) {
    requireValue(
      depth < 32 && el.localName === (ordered ? "ol" : "ul"),
      "Mixed or deeply nested list",
    );
    attrs(el);
    const items = children(el).map((li) => {
      requireValue(li.localName === "li", "Invalid list item");
      attrs(li);
      const nodes = [...li.childNodes];
      let nested = [];
      if (["ul", "ol"].includes(nodes.at(-1)?.localName))
        nested = list(nodes.pop(), ordered, depth + 1);
      return { runs: inline(nodes), children: nested };
    });
    requireValue(items.length, "Empty list");
    return items;
  }
  function table(el) {
    const groups = children(el);
    requireValue(
      groups.length === 1 && groups[0].localName === "tbody",
      "Unsupported table sections",
    );
    attrs(groups[0]);
    const rows = children(groups[0]).map((row) => {
      requireValue(row.localName === "tr", "Invalid row");
      attrs(row);
      const cells = children(row).map((cell) => {
        requireValue(cell.localName === "td", "Unsupported header cell");
        attrs(cell, ["colspan", "rowspan"]);
        const span = (name) => {
          const v = cell.getAttribute(name) ?? "1";
          requireValue(/^[1-9]\d{0,2}$/.test(v), "Unsupported cell span");
          return Number(v);
        };
        return {
          runs: inline(cell.childNodes),
          rowspan: span("rowspan"),
          colspan: span("colspan"),
        };
      });
      requireValue(cells.length, "Empty row");
      return cells;
    });
    requireValue(rows.length, "Empty table");
    return rows;
  }
  // Only host-registered codecs may interpret article data. Never mount saved markup.
  function customTool(tools, type, data) {
    requireValue(
      /^custom\.[a-zA-Z0-9._-]+$/.test(type) &&
        ![
          "custom.quote",
          "custom.code",
          "custom.divider",
          "custom.checklist",
        ].includes(type) &&
        Object.hasOwn(tools, type),
      "Unsupported HTML block " + type,
    );
    const tool = tools[type];
    requireValue(
      data &&
        typeof data === "object" &&
        !Array.isArray(data) &&
        typeof tool.validate === "function" &&
        tool.validate(structuredClone(data)) === true,
      "Invalid or unvalidated data for " + type,
    );
    return tool;
  }
  async function fromHTML(html, { readAsset, signal, tools = {} } = {}) {
    requireValue(
      typeof html === "string" && html.length <= 5000000,
      "Expected HTML up to 5 million characters",
    );
    const template = document.createElement("template");
    template.innerHTML = html;
    const blocks = [],
      assets = [],
      files = new Map(),
      sources = new Map(),
      images = [];
    const add = (type, data) =>
      blocks.push({ id: crypto.randomUUID(), type, data });
    const parts = children(template.content);
    if (
      parts.length &&
      parts.every(
        (n) =>
          n.nodeType === 3 ||
          Object.hasOwn(marks, n.localName) ||
          ["br", "a"].includes(n.localName),
      )
    )
      add("paragraph", { runs: inline(template.content.childNodes) });
    else
      for (const el of parts) {
        const tag = el.localName;
        requireValue(el.nodeType === 1, "Mixed or unsupported markup");
        if (tag === "div" && el.hasAttribute("data-ck-tool")) {
          attrs(el, ["data-ck-tool", "data-ck-data"]);
          requireValue(
            [...el.childNodes].every((n) => n.nodeType === 3),
            "Expected plain fallback text",
          );
          const type = el.getAttribute("data-ck-tool");
          const data = JSON.parse(el.getAttribute("data-ck-data"));
          customTool(tools, type, data);
          add(type, data);
          continue;
        }
        if (tag === "img" || tag === "figure") {
          if (tag === "figure") attrs(el);
          const [img, cap, ...other] = tag === "figure" ? children(el) : [el];
          requireValue(
            img?.localName === "img" &&
              !other.length &&
              (!cap || cap.localName === "figcaption"),
            "Unsupported figure",
          );
          attrs(img, ["src", "alt"]);
          if (cap) attrs(cap);
          const id = crypto.randomUUID();
          const src = url(img.getAttribute("src"), true);
          images.push({ id, src, alt: img.getAttribute("alt") || "" });
          add("image", {
            assetId: id,
            caption: cap ? inline(cap.childNodes) : [],
          });
          continue;
        }
        attrs(el, tag === "blockquote" ? ["style"] : []);
        if (tag === "p") add("paragraph", { runs: inline(el.childNodes) });
        else if (/^h[1-6]$/.test(tag))
          add("heading", { level: +tag[1], runs: inline(el.childNodes) });
        else if (tag === "hr") add("custom.divider", { dataVersion: 1 });
        else if (tag === "blockquote") {
          const style = el.getAttribute("style") || "";
          requireValue(
            !style || style === "text-align:center",
            "Unsupported quote styling",
          );
          const [p, cap, ...extra] = children(el);
          const wrapped = p?.localName === "p";
          if (wrapped) {
            attrs(p);
            requireValue(
              !extra.length && (!cap || cap.localName === "footer"),
              "Unsupported quotation",
            );
            if (cap) attrs(cap);
          }
          add("custom.quote", {
            dataVersion: 1,
            runs: inline(wrapped ? p.childNodes : el.childNodes),
            caption: wrapped && cap ? inline(cap.childNodes) : [],
            alignment: style ? "center" : "left",
          });
        } else if (tag === "pre") {
          const code = el.firstChild;
          requireValue(
            el.childNodes.length === 1 &&
              code.localName === "code" &&
              !code.children.length,
            "Unsupported code block",
          );
          attrs(code);
          add("custom.code", { dataVersion: 1, code: code.textContent });
        } else if (tag === "table") add("table", { rows: table(el) });
        else if (tag === "ul" || tag === "ol") {
          add("list", { ordered: tag === "ol", items: list(el, tag === "ol") });
        } else throw Error("Unsupported element " + tag);
      }
    if (!blocks.length) add("paragraph", { runs: [] });
    requireValue(images.length <= 100, "Too many images");
    const loaded = new Map();
    let totalBytes = 0;
    for (const { id, src, alt } of images) {
      requireValue(
        typeof readAsset === "function",
        "Supply readAsset to reopen existing images.",
      );
      if (!loaded.has(src)) {
        signal?.throwIfAborted();
        const file = await readAsset(src, { signal });
        requireValue(
          file?.size > 0 &&
            file.size <= 15000000 &&
            /^image\/(png|jpeg|gif|webp)$/.test(file.type),
          "Expected a supported image up to 15 MB",
        );
        totalBytes += file.size;
        requireValue(totalBytes <= 50000000, "Images exceed 50 MB");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const path =
          "assets/" + (await Archive.hash(bytes)) + "." + file.type.slice(6);
        loaded.set(src, { path, mime: file.type });
        files.set(path, bytes);
      }
      assets.push({ id, alt, ...loaded.get(src) });
      sources.set(id, src);
    }
    return {
      document: { version: "1.0", title: "", meta: {}, blocks, assets },
      files,
      sources,
    };
  }
  function toHTML(doc, { resolveAsset, tools = {} } = {}) {
    const escape = (s) =>
      String(s)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    function inline(runs) {
      return runs
        .map((r) => {
          let text = escape(r.text).replace(/\r\n?|\n/g, "<br>");
          for (const mark of r.marks || []) {
            requireValue(Object.hasOwn(tags, mark), "Unsupported formatting");
            text = "<" + tags[mark] + ">" + text + "</" + tags[mark] + ">";
          }
          if (r.href) {
            let href = url(r.href);
            if (
              href.startsWith(location.origin + "/") &&
              !href.startsWith(location.origin + "//")
            )
              href = href.slice(location.origin.length);
            text = '<a href="' + escape(href) + '">' + text + "</a>";
          }
          return text;
        })
        .join("");
    }
    function renderList(items, ordered) {
      const tag = ordered ? "ol" : "ul";
      return (
        "<" +
        tag +
        ">" +
        items
          .map(
            (i) =>
              "<li>" +
              inline(i.runs) +
              (i.children.length ? renderList(i.children, ordered) : "") +
              "</li>",
          )
          .join("") +
        "</" +
        tag +
        ">"
      );
    }
    function cell(c) {
      let attrs = "";
      for (const key of ["rowspan", "colspan"]) {
        requireValue(
          Number.isInteger(c[key]) && c[key] > 0 && c[key] <= 999,
          "Invalid cell span",
        );
        if (c[key] > 1) attrs += " " + key + '="' + c[key] + '"';
      }
      return "<td" + attrs + ">" + inline(c.runs) + "</td>";
    }
    requireValue(doc?.version === "1.0", "Expected document 1.0");
    return doc.blocks
      .map(({ type, data: d }) => {
        if (["custom.quote", "custom.code", "custom.divider"].includes(type))
          requireValue(d.dataVersion === 1, "Unsupported tool version");
        switch (type) {
          case "paragraph":
            return "<p>" + inline(d.runs) + "</p>";
          case "heading": {
            requireValue(
              Number.isInteger(d.level) && d.level >= 1 && d.level <= 6,
              "Invalid heading",
            );
            return (
              "<h" + d.level + ">" + inline(d.runs) + "</h" + d.level + ">"
            );
          }
          case "custom.divider":
            return "<hr>";
          case "custom.code":
            return "<pre><code>" + escape(d.code) + "</code></pre>";
          case "custom.quote":
            return (
              "<blockquote" +
              (d.alignment === "center" ? ' style="text-align:center"' : "") +
              "><p>" +
              inline(d.runs) +
              "</p>" +
              (d.caption.length
                ? "<footer>" + inline(d.caption) + "</footer>"
                : "") +
              "</blockquote>"
            );
          case "list":
            return renderList(d.items, d.ordered);
          case "table":
            return (
              "<table><tbody>" +
              d.rows
                .map((row) => "<tr>" + row.map(cell).join("") + "</tr>")
                .join("") +
              "</tbody></table>"
            );
          case "image": {
            const asset = doc.assets.find((a) => a.id === d.assetId);
            requireValue(asset, "Missing asset");
            const src = url(resolveAsset?.({ ...asset }), true);
            return (
              '<figure><img src="' +
              escape(src) +
              '" alt="' +
              escape(asset.alt) +
              '">' +
              (d.caption.length
                ? "<figcaption>" + inline(d.caption) + "</figcaption>"
                : "") +
              "</figure>"
            );
          }
          default: {
            const json = JSON.stringify(d);
            const data = JSON.parse(json);
            const tool = customTool(tools, type, data);
            const text = tool.toText?.(data) ?? tool.label ?? type.slice(7);
            return `<div data-ck-tool="${escape(type)}" data-ck-data="${escape(json)}">${escape(text)}</div>`;
          }
        }
      })
      .join("");
  }
  return Object.freeze({ parseDocx, fromHTML, toHTML });
})();
