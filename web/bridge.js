// Browser-only data interchange. No dependency on Editor.js or its tool runtime.
window.ContentBridge = (() => {
  const tags = {
    b: "bold",
    strong: "bold",
    i: "italic",
    em: "italic",
    u: "underline",
    s: "strike",
    strike: "strike",
    code: "code",
  };
  const tagFor = {
    bold: "b",
    italic: "i",
    underline: "u",
    strike: "s",
    code: "code",
  };
  const externalLink = (s) =>
    /^(https?:\/\/|mailto:|tel:|#)[^\s\x00-\x1f]+$/.test(s);
  const escape = (s) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  function demand(condition, reason) {
    if (!condition) throw Error(reason);
  }
  function inline(html) {
    demand(typeof html === "string", "Missing inline text");
    // A template keeps the fragment inert. No source nodes are attached to the page.
    const template = document.createElement("template");
    template.innerHTML = html;
    const runs = [];
    function read(n, marks = [], href, depth = 0) {
      demand(depth < 40, "Formatting too deeply nested");
      if (n.nodeType === 3 || n.nodeName === "BR") {
        const text = n.nodeType === 3 ? n.data : "\n";
        if (!text) return;
        const r = { text };
        if (marks.length) r.marks = [...new Set(marks)];
        if (href) r.href = href;
        runs.push(r);
        return;
      }
      const t = n.localName;
      if (t === "a") {
        href = n.getAttribute("href");
        demand(
          href && externalLink(href) && n.attributes.length === 1,
          "Unsupported link",
        );
      } else {
        demand(
          Object.hasOwn(tags, t) && !n.attributes.length,
          "Unsupported inline markup",
        );
        marks = [...marks, tags[t]];
      }
      for (const child of n.childNodes) read(child, marks, href, depth + 1);
    }
    for (const child of template.content.childNodes) read(child);
    return runs;
  }
  function text(runs) {
    return runs
      .map((r) => {
        let s = escape(r.text).replaceAll("\n", "<br>");
        for (const mark of r.marks || []) {
          demand(Object.hasOwn(tagFor, mark), "Unsupported mark");
          const t = tagFor[mark];
          s = "<" + t + ">" + s + "</" + t + ">";
        }
        if (r.href) {
          demand(externalLink(r.href), "Unsupported link");
          s = '<a href="' + escape(r.href) + '">' + s + "</a>";
        }
        return s;
      })
      .join("");
  }
  function list(items, depth = 0) {
    demand(Array.isArray(items) && depth < 30, "Unsupported list nesting");
    return items.map((i) => {
      if (typeof i === "string") return { runs: inline(i), children: [] };
      demand(
        !Object.keys(i.meta || {}).length &&
          Object.keys(i).every((k) => ["meta", "content", "items"].includes(k)),
        "List item metadata needs its original tool",
      );
      return {
        runs: inline(i.content),
        children: list(i.items || [], depth + 1),
      };
    });
  }
  function parse(block, id) {
    const d = block.data;
    switch (block.type) {
      case "quote":
        demand(
          ["left", "center"].includes(d.alignment ?? "left"),
          "Unsupported alignment",
        );
        return {
          id,
          type: "custom.quote",
          data: {
            dataVersion: 1,
            runs: inline(d.text),
            caption: inline(d.caption ?? ""),
            alignment: d.alignment ?? "left",
          },
        };
      case "code":
        demand(typeof d.code === "string", "Expected literal code");
        return {
          id,
          type: "custom.code",
          data: { dataVersion: 1, code: d.code },
        };
      case "checklist":
        demand(Array.isArray(d.items) && d.items.length, "Expected checklist");
        return {
          id,
          type: "custom.checklist",
          data: {
            dataVersion: 1,
            items: d.items.map((item) => {
              demand(
                typeof item.checked === "boolean" &&
                  Object.keys(item).every((k) =>
                    ["text", "checked"].includes(k),
                  ),
                "Unsupported checklist settings",
              );
              return { checked: item.checked, runs: inline(item.text) };
            }),
          },
        };
      case "header":
        demand(
          Number.isInteger(d.level) && d.level >= 1 && d.level <= 6,
          "Unsupported heading",
        );
        return {
          id,
          type: "heading",
          data: { level: d.level, runs: inline(d.text) },
        };
      case "paragraph":
        return { id, type: "paragraph", data: { runs: inline(d.text) } };
      case "list":
        demand(
          ["ordered", "unordered"].includes(d.style) &&
            !Object.keys(d.meta || {}).length &&
            d.items?.length,
          "List metadata needs its original tool",
        );
        return {
          id,
          type: "list",
          data: { ordered: d.style === "ordered", items: list(d.items) },
        };
      case "table":
        demand(
          d.content?.length &&
            d.content[0].length &&
            d.content.every((row) => row.length === d.content[0].length),
          "Nonrectangular table",
        );
        return {
          id,
          type: "table",
          data: {
            rows: d.content.map((row) =>
              row.map((c) => ({ colspan: 1, rowspan: 1, runs: inline(c) })),
            ),
          },
        };
      case "delimiter":
        return { id, type: "custom.divider", data: { dataVersion: 1 } };
      case "image":
        throw Error(
          "Remote image retained as a reference. No image was downloaded.",
        );
      default:
        throw Error("Original tool required for editing");
    }
  }
  function fromEditorJS(input, title = "Untitled") {
    demand(
      Array.isArray(input?.blocks) && input.blocks.length,
      "Missing blocks",
    );
    const { blocks, ...envelope } = structuredClone(input);
    const issues = [],
      source = [],
      ids = new Set();
    const converted = blocks.map((b, i) => {
      demand(
        typeof b?.type === "string" &&
          b.type.length &&
          b.data &&
          typeof b.data === "object",
        "Invalid block",
      );
      const id =
        typeof b.id === "string" &&
        /^[A-Za-z0-9_-]+$/.test(b.id) &&
        !ids.has(b.id)
          ? b.id
          : crypto.randomUUID();
      ids.add(id);
      try {
        const item = parse(b, id);
        source.push({ id, block: b, baseline: JSON.stringify(item) });
        return item;
      } catch (error) {
        issues.push({ id, path: "blocks[" + i + "]", reason: error.message });
        return {
          id,
          type: "opaque",
          data: {
            sourceType: "editorjs." + b.type,
            encoding: "json",
            payload: JSON.stringify(b),
            text: "",
          },
        };
      }
    });
    return {
      document: {
        version: "1.0",
        title,
        blocks: converted,
        assets: [],
        meta: { editorjs: { envelope, source, issues } },
      },
      issues,
    };
  }
  function outputList(items) {
    return items.map((i) => ({
      content: text(i.runs),
      meta: {},
      items: outputList(i.children),
    }));
  }
  function emit(b, original) {
    if (original?.baseline === JSON.stringify(b))
      return structuredClone(original.block);
    const d = b.data;
    let type = b.type,
      data;
    switch (type) {
      case "custom.quote":
        demand(d.dataVersion === 1, "Unsupported quote version");
        type = "quote";
        data = {
          text: text(d.runs),
          caption: text(d.caption),
          alignment: d.alignment,
        };
        break;
      case "custom.code":
        demand(d.dataVersion === 1, "Unsupported code version");
        type = "code";
        data = { code: d.code };
        break;
      case "custom.checklist":
        demand(d.dataVersion === 1, "Unsupported checklist version");
        type = "checklist";
        data = {
          items: d.items.map((item) => ({
            text: text(item.runs),
            checked: item.checked,
          })),
        };
        break;
      case "heading":
        type = "header";
        data = { level: d.level, text: text(d.runs) };
        break;
      case "paragraph":
        data = { text: text(d.runs) };
        break;
      case "list":
        data = {
          style: d.ordered ? "ordered" : "unordered",
          meta: {},
          items: outputList(d.items),
        };
        break;
      case "custom.divider":
        type = "delimiter";
        data = {};
        break;
      case "table":
        data = {
          withHeadings: original?.block?.data?.withHeadings || false,
          content: d.rows.map((row) =>
            row.map((c) => {
              demand(
                c.colspan === 1 && c.rowspan === 1,
                "Merged cells are not supported",
              );
              return text(c.runs);
            }),
          ),
        };
        break;
      case "opaque":
        demand(
          d.sourceType.startsWith("editorjs.") && d.encoding === "json",
          "Unsupported opaque content",
        );
        return JSON.parse(d.payload);
      default:
        throw Error(
          type === "image"
            ? "Local image. Use Download ZIP to keep the article and its media."
            : "No mapping for " + type,
        );
    }
    const prior = original?.block;
    return {
      ...prior,
      id: b.id,
      type,
      data: { ...(type === prior?.type ? prior.data : {}), ...data },
    };
  }
  function toEditorJS(doc) {
    const origin = doc.meta?.editorjs;
    const lookup = new Map((origin?.source || []).map((o) => [o.id, o]));
    const issues = [],
      blocks = [];
    doc.blocks.forEach((b, i) => {
      try {
        blocks.push(emit(b, lookup.get(b.id)));
      } catch (error) {
        issues.push({
          id: b.id,
          path: "blocks[" + i + "]",
          reason: error.message,
        });
      }
    });
    return {
      output: issues.length
        ? null
        : {
            ...structuredClone(origin?.envelope || { version: "2.31.7" }),
            blocks,
          },
      issues,
    };
  }
  return Object.freeze({ fromEditorJS, toEditorJS });
})();
