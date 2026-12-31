// Standalone semantic renderer. No network access unless the host resolves media.
window.ContentRenderer = Object.freeze({
  render(doc, { tools = {}, resolveAsset = () => null } = {}) {
    if (doc.version !== "1.0" || !Array.isArray(doc.blocks))
      throw Error("Expected content document 1.0");
    const root = document.createElement("article");
    const append = (parent, tag, text) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      parent.append(el);
      return el;
    };
    function inline(parent, runs) {
      parent.style.whiteSpace = "pre-wrap";
      for (const run of runs) {
        let n = document.createTextNode(run.text);
        for (const [mark, tag] of Object.entries({
          bold: "strong",
          italic: "em",
          underline: "u",
          strike: "s",
          code: "code",
        })) {
          if (run.marks?.includes(mark)) {
            const wrap = document.createElement(tag);
            wrap.append(n);
            n = wrap;
          }
        }
        if (
          typeof run.href === "string" &&
          /^(?:https?:\/\/|mailto:|tel:|#)[^\s\x00-\x1f]+$/.test(run.href)
        ) {
          const a = document.createElement("a");
          a.href = run.href;
          a.rel = "noopener noreferrer";
          a.append(n);
          n = a;
        }
        parent.append(n);
      }
    }
    function list(parent, items, ordered) {
      const ul = append(parent, ordered ? "ol" : "ul");
      for (const item of items) {
        const li = append(ul, "li");
        inline(li, item.runs);
        if (item.children?.length) list(li, item.children, ordered);
      }
    }
    append(root, "h1", doc.title);
    for (const { type, data: d } of doc.blocks) {
      switch (type) {
        case "paragraph":
          inline(append(root, "p"), d.runs);
          break;
        case "heading":
          inline(
            append(
              root,
              [1, 2, 3, 4, 5, 6].includes(d.level) ? "h" + d.level : "p",
            ),
            d.runs,
          );
          break;
        case "list":
          list(root, d.items, d.ordered);
          break;
        case "table": {
          const table = append(root, "table");
          for (const row of d.rows) {
            const tr = append(table, "tr");
            for (const cell of row) {
              const td = append(tr, "td");
              td.rowSpan = cell.rowspan;
              td.colSpan = cell.colspan;
              inline(td, cell.runs);
            }
          }
          break;
        }
        case "image": {
          const a = doc.assets.find((a) => a.id === d.assetId);
          const fig = append(root, "figure");
          const src = a && resolveAsset(structuredClone(a));
          if (
            typeof src === "string" &&
            /^(https:\/\/|blob:|\/(?![\/\\]))/.test(src)
          ) {
            const image = append(fig, "img");
            image.src = src;
            image.alt = a.alt;
          } else append(fig, "span", a?.alt || "Image unavailable");
          if (d.caption?.length) inline(append(fig, "figcaption"), d.caption);
          break;
        }
        case "custom.quote": {
          const quote = append(root, "blockquote");
          quote.style.textAlign = d.alignment === "center" ? "center" : "left";
          inline(append(quote, "p"), d.runs);
          if (d.caption.length) inline(append(quote, "footer"), d.caption);
          break;
        }
        case "custom.code":
          append(append(root, "pre"), "code", d.code);
          break;
        case "custom.checklist": {
          const list = append(root, "ul");
          for (const item of d.items) {
            const label = append(append(list, "li"), "label");
            const box = append(label, "input");
            box.type = "checkbox";
            box.disabled = true;
            box.checked = item.checked;
            box.defaultChecked = item.checked;
            inline(label, item.runs);
          }
          break;
        }
        case "custom.divider":
          append(root, "hr");
          break;
        default: {
          if (type.startsWith("custom.") && Object.hasOwn(tools, type)) {
            try {
              const tool = tools[type];
              const data = structuredClone(d);
              if (tool.validate && !tool.validate(data))
                throw Error("Invalid data");
              const rendered =
                typeof tool === "function"
                  ? tool(data)
                  : tool.render(data, { readOnly: true });
              if (rendered instanceof Node) {
                root.append(rendered);
                break;
              }
            } catch {
              /* Leave the fallback in place. */
            }
          }
          append(root, "span", "Unsupported block");
        }
      }
    }
    return root;
  },
});
