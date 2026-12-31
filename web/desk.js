const $ = (selector) => document.querySelector(selector);
const node = (tag, text) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
};
const button = (label, action) => {
  const el = node("button", label);
  el.onclick = action;
  return el;
};
const paragraph = (text) => ({
  type: "paragraph",
  id: crypto.randomUUID(),
  data: { runs: text ? [{ text }] : [] },
});
const blank = () => ({
  version: "1.0",
  title: "",
  blocks: [paragraph("")],
  assets: [],
  meta: {},
});
const state = {
  doc: blank(),
  files: new Map(),
  active: 0,
  preview: false,
  undo: [],
  redo: [],
  urls: [],
  dirty: false,
};
const status = (message, ready = "yes") => {
  $("#status").textContent = message;
  $("#status").dataset.ready = ready;
};
const link = (href) =>
  typeof href === "string" &&
  /^(?:https?:\/\/|mailto:|tel:|#)[^\s]+$/.test(href);

function valid(doc) {
  const check = Archive.check;
  check(Array.isArray(doc?.blocks) && doc.meta && typeof doc.meta === "object");
  if (doc.meta.ingest?.warnings !== undefined)
    check(
      Array.isArray(doc.meta.ingest.warnings) &&
        doc.meta.ingest.warnings.every((w) => typeof w?.code === "string"),
    );
  check(
    doc?.version === "1.0" &&
      typeof doc.title === "string" &&
      doc.blocks?.length &&
      Array.isArray(doc.assets) &&
      doc.meta,
    "Expected document version 1.0.",
  );
  const ids = new Set();
  const runs = (items) => {
    check(Array.isArray(items));
    for (const r of items)
      check(
        typeof r.text === "string" &&
          (!r.marks || Array.isArray(r.marks)) &&
          (!r.href || link(r.href)),
      );
  };
  function validateList(items, depth) {
    check(depth < 32 && Array.isArray(items));
    for (const item of items) {
      runs(item.runs);
      validateList(item.children, depth + 1);
    }
  }
  for (const a of doc.assets) {
    check(
      /^assets\/[0-9a-f]{64}\.[a-z0-9]+$/.test(a.path) &&
        typeof a.alt === "string" &&
        !ids.has(a.id),
    );
    ids.add(a.id);
  }
  const blockIds = new Set();
  for (const b of doc.blocks) {
    check(
      typeof b.id === "string" &&
        !blockIds.has(b.id) &&
        typeof b.type === "string" &&
        b.data,
    );
    blockIds.add(b.id);
    const d = b.data;
    if (["paragraph", "heading"].includes(b.type)) runs(d.runs);
    if (b.type === "heading")
      check(Number.isInteger(d.level) && d.level >= 1 && d.level <= 6);
    if (b.type === "image") {
      check(ids.has(d.assetId));
      runs(d.caption);
    }
    if (["custom.quote", "custom.code", "custom.checklist"].includes(b.type))
      check(d.dataVersion === 1, "Unsupported tool version");
    if (b.type === "custom.quote") {
      runs(d.runs);
      runs(d.caption);
      check(["left", "center"].includes(d.alignment));
    }
    if (b.type === "custom.code") check(typeof d.code === "string");
    if (b.type === "custom.checklist") {
      check(Array.isArray(d.items) && d.items.length);
      for (const item of d.items) {
        check(typeof item.checked === "boolean");
        runs(item.runs);
      }
    }
    if (b.type === "list") validateList(d.items, 0);
    if (b.type === "table") {
      check(Array.isArray(d.rows) && d.rows.length);
      for (const row of d.rows) {
        check(Array.isArray(row) && row.length);
        for (const cell of row) {
          check(
            Number.isInteger(cell.rowspan) &&
              cell.rowspan >= 1 &&
              Number.isInteger(cell.colspan) &&
              cell.colspan >= 1,
          );
          runs(cell.runs);
        }
      }
    }
  }
}

function updateHistoryButtons() {
  $("#undo").disabled = state.preview || !state.undo.length;
  $("#redo").disabled = state.preview || !state.redo.length;
}
function cursor() {
  const el = document.activeElement;
  if (!el?.isContentEditable) return null;
  const selection = getSelection();
  const range = document.createRange();
  if (!selection.rangeCount || !el.contains(selection.focusNode)) return null;
  range.selectNodeContents(el);
  range.setEnd(selection.focusNode, selection.focusOffset);
  return {
    field: [...el.closest(".block").querySelectorAll("[data-run]")].indexOf(el),
    offset: range.toString().length,
  };
}
function focusBlock(location) {
  const row = $(".block.active");
  if (!row) return;
  const target =
    row.querySelectorAll("[contenteditable]")[location?.field ?? 0] ||
    row.querySelector(
      "textarea, input:not(:disabled), select:not(:disabled)",
    ) ||
    row.querySelector("button:not(:disabled)");
  if (!target) return;
  target.focus();
  if (!target.isContentEditable || !location) return;
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  let n,
    left = location.offset;
  while ((n = walker.nextNode())) {
    if (left <= n.length) {
      getSelection().collapse(n, left);
      return;
    }
    left -= n.length;
  }
  getSelection().collapse(target, target.childNodes.length);
}
function snapshot(location = cursor()) {
  return {
    doc: structuredClone(state.doc),
    files: new Map(state.files),
    active: state.active,
    location,
  };
}
let host,
  queued = false;
function notify(reason = "edit") {
  if (!host || queued) return;
  queued = true;
  queueMicrotask(() => {
    if (!queued) return;
    queued = false;
    if (window.frameElement && host.onChange)
      host.onChange(ContentDesk.snapshotValue(), reason);
  });
}
function record(location) {
  notify();
  state.undo.push(snapshot(location));
  if (state.undo.length > 60) state.undo.shift();
  state.redo = [];
  state.dirty = true;
  status("Unsaved changes");
  updateHistoryButtons();
}
function restore(from, to) {
  if (state.preview || !from.length) return;
  to.push(snapshot());
  const saved = from.pop();
  state.doc = saved.doc;
  state.files = saved.files;
  state.active = saved.active;
  state.dirty = true;
  status("Unsaved changes");
  render();
  focusBlock(saved.location);
  notify();
}
$("#undo").onclick = () => restore(state.undo, state.redo);
$("#redo").onclick = () => restore(state.redo, state.undo);
trackText($("#title"), (value) => {
  state.doc.title = value.replace(/[\r\n]+/g, " ");
  adjustTitle();
});
function choose(i) {
  state.active = i;
  document
    .querySelectorAll(".block")
    .forEach((el, n) => el.classList.toggle("active", i === n));
}
function change(action) {
  record();
  action();
  render();
}
function addText() {
  change(() => state.doc.blocks.splice(++state.active, 0, paragraph("")));
  focusBlock();
}
$("#picture").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file || busy || state.preview) return;
  busy = true;
  $("main").inert = true;
  try {
    Archive.check(file.size <= 4194304, "Choose an image up to 4 MiB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const starts = (...prefix) => prefix.every((v, i) => bytes[i] === v);
    const ext = starts(137, 80, 78, 71, 13, 10, 26, 10)
      ? "png"
      : starts(255, 216, 255)
        ? "jpeg"
        : starts(71, 73, 70, 56)
          ? "gif"
          : starts(82, 73, 70, 70) &&
              String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
            ? "webp"
            : null;
    Archive.check(ext, "Choose a PNG, JPEG, GIF or WebP.");
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    const path = "assets/" + (await Archive.hash(bytes)) + "." + ext;
    const id = crypto.randomUUID();
    Archive.check(
      state.doc.assets.length < 100,
      "This document already has 100 image references.",
    );
    change(() => {
      state.files.set(path, bytes);
      state.doc.assets.push({ id, path, mime: "image/" + ext, alt: "" });
      const active = state.doc.blocks[state.active];
      const replace = active.type === "paragraph" && !active.data.runs.length;
      state.doc.blocks.splice(
        replace ? state.active : ++state.active,
        replace ? 1 : 0,
        {
          id: crypto.randomUUID(),
          type: "image",
          data: { assetId: id, caption: [] },
        },
      );
    });
  } catch (err) {
    status("Image import failed. " + err.message, "error");
  } finally {
    busy = false;
    $("main").inert = false;
  }
};
$("#preview").onclick = () => {
  state.preview = !state.preview;
  render();
};
function editable(tag, runs) {
  const el = node(tag);
  el.dataset.run = "";
  for (const r of runs) {
    let piece = document.createTextNode(r.text);
    for (const [mark, wrap] of Object.entries({
      bold: "strong",
      italic: "em",
      underline: "u",
      strike: "s",
      code: "code",
    })) {
      if (r.marks?.includes(mark)) {
        const n = node(wrap);
        n.append(piece);
        piece = n;
      }
    }
    if (link(r.href)) {
      const a = node("a");
      a.dataset.href = r.href;
      if (state.preview) {
        a.href = r.href;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
      }
      a.append(piece);
      piece = a;
    }
    el.append(piece);
  }
  if (state.preview) return el;
  el.contentEditable = "true";
  el.spellcheck = false;
  el.setAttribute(
    "aria-label",
    tag === "td"
      ? "Table cell"
      : tag === "figcaption"
        ? "Image caption"
        : "Block text",
  );
  let before = null;
  el.onbeforeinput = () => {
    before = cursor();
  };
  el.onpaste = (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!text) return;
    const s = getSelection();
    if (!s.rangeCount) return;
    const range = s.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return;
    before = cursor();
    range.deleteContents();
    const part = document.createTextNode(text);
    range.insertNode(part);
    s.collapse(part, text.length);
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }),
    );
  };
  el.ondrop = (e) => e.preventDefault();
  el.onkeydown = (e) => {
    if (e.isComposing) return;
    if (blockKey(e, el, runs)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      restore(state.redo, state.undo);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) restore(state.redo, state.undo);
      else restore(state.undo, state.redo);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      addText();
      return;
    }
    if (e.altKey && ["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const from = state.active,
        to = from + dir;
      if (to < 0 || to >= state.doc.blocks.length) return;
      const location = cursor();
      change(() => {
        state.doc.blocks.splice(to, 0, state.doc.blocks.splice(from, 1)[0]);
        state.active = to;
      });
      focusBlock(location);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      document.execCommand("insertText", false, "\n");
    }
  };
  let last = 0;
  el.onblur = () => {
    last = 0;
  };
  el.oninput = (event) => {
    const next = [];
    function visit(n, marks = [], href) {
      if (n.nodeType === 3 || n.nodeName === "BR") {
        const text = n.nodeName === "BR" ? "\n" : n.nodeValue;
        if (!text) return;
        const run = { text };
        if (marks.length) run.marks = Array.from(new Set(marks));
        if (href) run.href = href;
        next.push(run);
        return;
      }
      if (n !== el && ["DIV", "P"].includes(n.nodeName)) {
        if (n.previousSibling) next.push({ text: "\n" });
        if (n.childNodes.length === 1 && n.firstChild.nodeName === "BR") return;
      }
      const mark = {
        B: "bold",
        STRONG: "bold",
        EM: "italic",
        I: "italic",
        U: "underline",
        S: "strike",
        STRIKE: "strike",
        CODE: "code",
      }[n.nodeName];
      for (const part of n.childNodes)
        visit(part, mark ? [...marks, mark] : marks, n.dataset?.href || href);
    }
    // Chromium inserts a placeholder line break after the last character is deleted.
    if (!(event.inputType?.startsWith("delete") && el.innerHTML === "<br>"))
      visit(el);
    const now = Date.now();
    if (
      !state.dirty ||
      now - last > 1000 ||
      event.inputType === "insertFromPaste" ||
      event.inputType?.startsWith("format")
    )
      record(before);
    last = now;
    runs.splice(0, runs.length, ...next);
  };
  return el;
}
function list(items, ordered) {
  const out = node(ordered ? "ol" : "ul");
  for (const item of items) {
    const li = node("li");
    li.append(editable("span", item.runs));
    if (item.children.length) li.append(list(item.children, ordered));
    out.append(li);
  }
  return out;
}
const plugins = new Map();
window.ContentDesk = Object.freeze({
  attach(options) {
    host = options;
    document.body.classList.add("embedded");
    if (options.theme === "dark") document.body.classList.add("dark");
    if (options.bodyOnly) document.body.classList.add("body-only");
    document.addEventListener("input", (e) => {
      if (e.target.closest("main")) notify();
    });
    for (const [type, tool] of Object.entries(options.tools || {}))
      ContentDesk.register(type, tool);
    ContentDesk.replaceValue(options.value || { document: blank() });
  },
  isBusy: () => busy,
  snapshotValue() {
    const entries = new Map(state.files);
    let files;
    return {
      document: structuredClone(state.doc),
      get files() {
        return (files ??= structuredClone(entries));
      },
    };
  },
  replaceValue(value) {
    if (busy) throw Error("Wait for import to finish.");
    const { document: doc, files = new Map() } = structuredClone(value);
    Archive.check(files instanceof Map, "Expected an image map.");
    openDoc(doc, files, "Host document");
    queued = false;
  },
  register(type, plugin) {
    if (
      !/^custom\.[a-z0-9._-]+$/i.test(type) ||
      [
        "custom.quote",
        "custom.code",
        "custom.divider",
        "custom.checklist",
      ].includes(type) ||
      plugins.has(type) ||
      !plugin ||
      (plugin.create !== undefined && typeof plugin.create !== "function") ||
      (plugin.validate !== undefined &&
        typeof plugin.validate !== "function") ||
      (plugin.label !== undefined && typeof plugin.label !== "string") ||
      typeof plugin.render !== "function"
    )
      throw Error("Invalid or duplicate tool");
    plugins.set(type, plugin);
    render();
  },
  getDocument() {
    return structuredClone(state.doc);
  },
  openJSON(document) {
    if (state.dirty || busy)
      throw Error("Save changes or wait for the current import first.");
    openDoc(structuredClone(document), new Map(), "Host document");
  },
});
function content(block) {
  const d = block.data;
  if (block.type === "custom.divider" && d.dataVersion === 1) return node("hr");
  if (block.type === "custom.quote") {
    const q = node("blockquote");
    q.style.textAlign = d.alignment;
    const caption = editable("footer", d.caption);
    caption.setAttribute("aria-label", "Quote attribution");
    q.append(editable("p", d.runs));
    if (d.caption.length || !host?.exclude?.includes("attribution"))
      q.append(caption);
    return q;
  }
  if (block.type === "custom.code") {
    if (state.preview) {
      const pre = node("pre");
      pre.append(node("code", d.code));
      return pre;
    }
    const area = node("textarea");
    area.setAttribute("aria-label", "Code");
    area.value = d.code;
    area.rows = Math.min(20, Math.max(3, d.code.split("\n").length));
    area.spellcheck = false;
    let last = 0;
    area.onblur = () => {
      last = 0;
    };
    area.oninput = () => {
      const now = Date.now();
      if (!state.dirty || now - last > 1000) record();
      last = now;
      d.code = area.value;
    };
    return area;
  }
  if (block.type === "custom.checklist") {
    const group = node("div");
    group.className = "checklist";
    d.items.forEach((item, i) => {
      const row = node("div"),
        box = node("input");
      box.type = "checkbox";
      box.setAttribute("aria-label", "Item " + (i + 1) + " complete");
      box.checked = item.checked;
      box.disabled = state.preview;
      box.onchange = () => {
        record();
        item.checked = box.checked;
      };
      row.append(box, editable("span", item.runs));
      if (!state.preview && d.items.length > 1) {
        const remove = button("Remove", () =>
          change(() => d.items.splice(i, 1)),
        );
        remove.setAttribute("aria-label", "Remove item " + (i + 1));
        row.append(remove);
      }
      group.append(row);
    });
    if (!state.preview)
      group.append(
        button("Add item", () => {
          change(() => d.items.push({ runs: [], checked: false }));
          $(".active .checklist div:last-of-type span")?.focus();
        }),
      );
    return group;
  }
  if (block.type === "paragraph") return editable("p", d.runs);
  if (block.type === "heading") return editable("h" + d.level, d.runs);
  if (block.type === "list") return list(d.items, d.ordered);
  if (block.type === "table") {
    const frame = node("div"),
      table = node("table");
    frame.className = "grid";
    for (const row of d.rows) {
      const tr = node("tr");
      for (const cell of row) {
        const td = editable("td", cell.runs);
        td.colSpan = cell.colspan;
        td.rowSpan = cell.rowspan;
        tr.append(td);
      }
      table.append(tr);
    }
    frame.append(table);
    return frame;
  }
  if (block.type === "image") {
    const figure = node("figure");
    const asset = state.doc.assets.find((a) => a.id === d.assetId);
    const bytes = state.files.get(asset.path);
    if (
      bytes &&
      ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(
        asset.mime,
      )
    ) {
      const img = node("img");
      img.alt = asset.alt;
      img.src = URL.createObjectURL(new Blob([bytes], { type: asset.mime }));
      state.urls.push(img.src);
      img.onerror = () => img.replaceWith(node("span", "Image unavailable"));
      figure.append(img);
    } else
      figure.append(
        node("span", "Image reference · " + (asset.alt || asset.id)),
      );
    if (!state.preview) {
      const alt = node("input");
      alt.className = "image-alt";
      alt.placeholder = "Describe this image";
      alt.setAttribute("aria-label", "Alternative text");
      alt.maxLength = 500;
      alt.value = asset.alt;
      trackText(alt, (value) => {
        asset.alt = value;
        const img = figure.querySelector("img");
        if (img) img.alt = value;
      });
      figure.append(alt);
    }
    figure.append(editable("figcaption", d.caption));
    return figure;
  }
  const plugin = plugins.get(block.type);
  if (plugin) {
    try {
      const copy = structuredClone(d);
      if (plugin.validate && !plugin.validate(copy))
        throw Error("Invalid data");
      const element = plugin.render(copy, {
        readOnly: state.preview,
        commit(next) {
          if (
            state.preview ||
            !state.doc.blocks.includes(block) ||
            !next ||
            typeof next !== "object" ||
            Array.isArray(next)
          )
            throw Error("Unavailable");
          const parsed = JSON.parse(JSON.stringify(next));
          if (plugin.validate && !plugin.validate(parsed))
            throw Error("Invalid data");
          change(() => {
            block.data = parsed;
          });
        },
      });
      if (element instanceof Node) return element;
      if (host && element instanceof parent.Node)
        return document.adoptNode(element);
    } catch {
      /* The serialized block remains available for recovery. */
    }
  }
  const locked = node("div", "Read only · " + (d.sourceType || block.type));
  locked.className = "notice";
  if (typeof d.text === "string") locked.append(node("p", d.text));
  return locked;
}
function render() {
  state.urls.forEach((url) => URL.revokeObjectURL(url));
  state.urls = [];
  const doc = state.doc;
  $("#title").value = doc.title;
  $("#title").readOnly = state.preview;
  $("#preview").setAttribute("aria-pressed", String(state.preview));
  $("#preview").textContent = state.preview ? "Edit" : "Preview";
  $("#append").hidden = state.preview;
  hidePopups();
  adjustTitle();
  $("#blocks").replaceChildren();
  doc.blocks.forEach((block, i) => {
    const row = node("section");
    row.className = "block";
    row.addEventListener("focusin", () => choose(i));
    row.onclick = () => {
      if (row.isConnected) choose(i);
    };
    if (!state.preview) blockControls(row, i);
    row.append(content(block));
    if (block.type === "paragraph")
      row.querySelector("p").dataset.hint = "Type / for blocks";
    $("#blocks").append(row);
  });
  choose(Math.min(state.active, doc.blocks.length - 1));
  updateHistoryButtons();
  const warnings = new Map();
  function warn(key) {
    warnings.set(key, (warnings.get(key) || 0) + 1);
  }
  for (const w of doc.meta.ingest?.warnings || []) warn(String(w.code));
  for (const a of doc.assets)
    if (!state.files.has(a.path)) warn("IMAGE_FILE_MISSING");
  for (const b of doc.blocks)
    if (
      !plugins.has(b.type) &&
      ![
        "paragraph",
        "heading",
        "table",
        "list",
        "image",
        "custom.divider",
        "custom.quote",
        "custom.code",
        "custom.checklist",
      ].includes(b.type)
    )
      warn("READ_ONLY_BLOCK");
  if (host) {
    let notes = $("#importNotes");
    if (!notes) {
      notes = node("details");
      notes.id = "importNotes";
      $("main").prepend(notes);
    }
    notes.hidden = !warnings.size;
    notes.replaceChildren(
      node("summary", "Review import notes (" + warnings.size + ")"),
    );
    for (const [key, count] of warnings)
      notes.append(
        node("p", key.replaceAll("_", " ").toLowerCase() + " (" + count + ")"),
      );
  }
  $("#flags").textContent = warnings.size ? String(warnings.size) : "";
  $("#issues").replaceChildren();
  if (!warnings.size)
    $("#issues").textContent =
      "No flags recorded. Compare with the source before posting.";
  for (const [key, count] of warnings) {
    const issue = node(
      "div",
      key.replaceAll("_", " ").toLowerCase() + " × " + count,
    );
    issue.className = "notice";
    $("#issues").append(issue);
  }
  $("#metrics").replaceChildren();
  for (const [label, n] of Object.entries({
    Blocks: doc.blocks.length,
    Images: doc.assets.length,
    Flags: warnings.size,
  })) {
    const stat = node("div");
    stat.append(node("strong", n), label);
    $("#metrics").append(stat);
  }
}
function openDoc(doc, files, name) {
  Archive.check(
    Array.isArray(doc?.meta?.ingest?.warnings ?? []),
    "Invalid review notes.",
  );
  valid(doc);
  Object.assign(state, {
    doc,
    files,
    active: 0,
    undo: [],
    redo: [],
    dirty: false,
    preview: false,
  });
  $("#file").textContent = name;
  render();
  status("Ready for review");
}
let busy = false;
async function load(file) {
  if (!file || busy) return;
  if (host && (state.dirty || host.confirmReplace || state.doc.meta.ingest)) {
    if (!confirm("Replace the current article body with this file?")) return;
  } else if (state.dirty && !confirm("Replace unsaved changes?")) return;
  busy = true;
  status("Reading file…", "loading");
  $("main").inert = true;
  try {
    Archive.check(
      file.size <= 50000000,
      "Use the converter for files over 50 MB.",
    );
    const raw = new Uint8Array(await file.arrayBuffer());
    let doc,
      files = new Map();
    if (/\.json$/i.test(file.name)) {
      doc = JSON.parse(Archive.decode(raw));
      if (
        Array.isArray(doc?.blocks) &&
        !doc.assets &&
        (!doc.version || String(doc.version).startsWith("2."))
      ) {
        doc = ContentBridge.fromEditorJS(
          doc,
          file.name.replace(/\.json$/i, ""),
        ).document;
      }
    } else {
      const parts = await Archive.read(raw);
      if (parts.has("document.json")) {
        doc = JSON.parse(Archive.decode(parts.get("document.json")));
        valid(doc);
        for (const a of doc.assets) {
          const bytes = parts.get(a.path);
          Archive.check(
            bytes &&
              a.path.startsWith("assets/" + (await Archive.hash(bytes)) + "."),
            "Missing or changed image in bundle.",
          );
          files.set(a.path, bytes);
        }
      } else {
        Archive.check(
          typeof readWord === "function",
          "Use the Word edition to import DOCX files.",
        );
        ({ doc, files } = await readWord(file.name, raw, parts));
      }
    }
    valid(doc);
    if (host && !window.frameElement) return;
    if (host?.beforeImport)
      await host.beforeImport(structuredClone({ document: doc, files }));
    if (host && !window.frameElement) return;
    openDoc(doc, files, file.name);
    notify("import");
  } catch (e) {
    status("Import failed. " + e.message, "error");
  } finally {
    busy = false;
    $("main").inert = false;
  }
}
$("#files").onchange = (e) => {
  load(e.target.files[0]);
  e.target.value = "";
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  load(e.dataTransfer.files[0]);
};
window.onbeforeunload = (e) => {
  if (!host && state.dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
$("#blank").onclick = () => {
  if (!state.dirty || confirm("Replace unsaved changes?"))
    openDoc(blank(), new Map(), "New article");
};
function save(bundle) {
  if (busy) return;
  const doc = state.doc;
  if (!doc.title.trim()) {
    status("Add an article title.", "error");
    return;
  }
  if (bundle && doc.assets.some((a) => !state.files.has(a.path))) {
    status(
      "Open the original bundle to include images. JSON export is still available.",
      "error",
    );
    return;
  }
  const blob = bundle
    ? Archive.pack(doc, state.files)
    : new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob),
    a = node("a");
  a.href = url;
  a.download = "article." + (bundle ? "zip" : "json");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  if ($("#store")) {
    status(
      state.dirty ? "Downloaded. Draft still unsaved." : "Downloaded a copy.",
    );
    return;
  }
  state.dirty = !bundle && state.files.size > 0;
  status(
    state.dirty
      ? "JSON exported. Save a bundle for images."
      : "Download requested",
  );
}
$("#saveEditorJS").onclick = () => {
  try {
    const result = ContentBridge.toEditorJS(state.doc);
    if (!result.output) {
      status(
        "Export stopped. " +
          result.issues.map((i) => i.path + ": " + i.reason).join(" "),
        "error",
      );
      return;
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result.output, null, 2)], {
        type: "application/json",
      }),
    );
    const a = node("a");
    a.href = url;
    a.download = "editorjs.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    status(
      "Editor.js blocks exported. Keep a native bundle for the title, media and source metadata.",
    );
  } catch (error) {
    status(error.message, "error");
  }
};
$("#save").onclick = () => save(false);
$("#bundle").onclick = () => save(true);
const demo = blank();
demo.title = "The neighbourhood repair café";
demo.blocks = [
  paragraph(
    "This Saturday, the library will open its workshop to anyone with a broken household item. Volunteers will help visitors mend a torn seam, repair a chair or bring a favourite lamp back to life.",
  ),
  {
    id: "intro",
    type: "heading",
    data: { level: 2, runs: [{ text: "What to bring" }] },
  },
  paragraph(
    "Bring one item, its manual if you have it, and any spare parts. The first workshop begins at 10 am.",
  ),
  {
    id: "hours",
    type: "paragraph",
    data: {
      runs: [
        { text: "Admission is free.", marks: ["bold"] },
        { text: " The last repair starts at 11:30 am." },
      ],
    },
  },
];
initControls();
openDoc(demo, new Map(), "Example article");
