// Contextual tools for the browser desk. All icons are local.
const paths = {
  newDoc: "M13 3H5v18h14V9l-6-6v6h6M9 15h6m-3-3v6",
  new: "M4 12h16M12 4v16",
  close: "M6 6l12 12M6 18L18 6",
  more: "M5 12h.2M12 12h.2M19 12h.2",
  undo: "M8 5L3 10l5 5M3 10h11a6 6 0 016 6v2",
  redo: "M16 5l5 5-5 5M21 10H10a6 6 0 00-6 6v2",
  folder:
    "M3 6a2 2 0 012-2h5l3 3h6a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM4 11h16",
  link: "M9 14l6-6M11 6l2-2a5 5 0 017 7l-3 3M13 18l-2 2a5 5 0 01-7-7l3-3",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  down: "M12 4v16M5 13l7 7 7-7",
  up: "M12 20V4m-7 7 7-7 7 7",
  text: "M4 8V5h16v3M12 5v14m-4 0h8",
  quote: "M4 7h6v6l-4 5M4 7v6h6m4-6h6v6l-4 5m-2-11v6h6",
  code: "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
  image: "M3 4h18v16H3zM3 17l6-6 5 5 2-2 5 5M16 8h.5",
  table: "M3 4h18v16H3zM3 10h18M3 15h18M10 4v16",
  checklist: "M3 4h18v16H3zM7 12l3 3 7-7",
  divider: "M3 12h4m3 0h4m3 0h4",
  bullet: "M8 6h13M8 12h13M8 18h13M3 6h.4M3 12h.4M3 18h.4",
  number: "M10 7h11M10 17h11M3 5l2-1v5M3 14q4-2 2 1l-2 4h4",
  duplicate: "M8 8h12v13H8zM4 16V4h11",
  remove: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
};
function glyph(key) {
  const span = node("span");
  span.className = "glyph";
  span.setAttribute("aria-hidden", "true");
  if (/^h[1-6]$/.test(key)) {
    span.textContent = key.toUpperCase();
    return span;
  }
  const d =
    key === "grip"
      ? [6, 12, 18].map((y) => "M9 " + y + "h.01 M15 " + y + "h.01").join(" ")
      : paths[key];
  span.innerHTML =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
    (["grip", "more"].includes(key) ? 3.5 : 2) +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    d +
    '"/></svg>';
  return span;
}
const basic = [
  ["text", "Text"],
  ...Array.from({ length: 6 }, (_, i) => ["h" + (i + 1), "Heading " + (i + 1)]),
];
const tools = [
  ...basic.slice(0, 4),
  ["bullet", "Bulleted list"],
  ["number", "Numbered list"],
  ["checklist", "Checklist"],
  ["quote", "Quote"],
  ["image", "Image"],
  ["table", "Table"],
  ["code", "Code"],
  ["divider", "Divider"],
  ...basic.slice(4),
];
const simple = (b) => ["paragraph", "heading"].includes(b.type);
const emptyCell = () => ({ runs: [], colspan: 1, rowspan: 1 });
function makeBlock(key, runs = []) {
  const b = paragraph("");
  b.data.runs = runs;
  if (key === "text") return b;
  if (/^h[1-6]$/.test(key))
    return { ...b, type: "heading", data: { runs, level: +key[1] } };
  if (["bullet", "number"].includes(key))
    return {
      ...b,
      type: "list",
      data: { ordered: key === "number", items: [{ runs, children: [] }] },
    };
  if (key === "table")
    return {
      ...b,
      type: "table",
      data: {
        rows: Array.from({ length: 2 }, () => [emptyCell(), emptyCell()]),
      },
    };
  return {
    ...b,
    type: "custom." + key,
    data: {
      dataVersion: 1,
      ...{
        quote: { runs, caption: [], alignment: "left" },
        checklist: { items: [{ runs, checked: false }] },
        code: { code: "" },
        divider: {},
      }[key],
    },
  };
}
function adjustTitle() {
  const t = $("#title");
  t.style.height = "auto";
  t.style.height = t.scrollHeight + "px";
}
function trackText(field, update) {
  let last = 0;
  field.onblur = () => {
    last = 0;
  };
  field.oninput = () => {
    const now = Date.now();
    if (!state.dirty || now - last > 1000) record();
    last = now;
    update(field.value);
  };
}
function selectBlock(i, offset = 0) {
  choose(i);
  focusBlock({ field: 0, offset });
}
function fragments(runs, start, end = Infinity) {
  let i = 0;
  return runs.flatMap((run) => {
    const left = Math.max(0, start - i),
      right = Math.min(run.text.length, end - i);
    i += run.text.length;
    return left < right ? [{ ...run, text: run.text.slice(left, right) }] : [];
  });
}
function offsets(el) {
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer))
    return;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(range.startContainer, range.startOffset);
  return [r.toString().length, r.toString().length + range.toString().length];
}
function blockKey(e, el, runs) {
  const row = el.closest(".block"),
    i = +row.dataset.index,
    b = state.doc.blocks[i],
    prev = state.doc.blocks[i - 1];
  const bounds = offsets(el);
  if (!bounds) return false;
  const [start, end] = bounds;
  if (b.type === "table" && e.key === "Tab") {
    const fields = [...row.querySelectorAll("td")],
      idx = fields.indexOf(el),
      step = e.shiftKey ? -1 : 1;
    if (fields[idx + step]) {
      e.preventDefault();
      fields[idx + step].focus();
      return true;
    }
    if (
      !e.shiftKey &&
      idx === fields.length - 1 &&
      b.data.rows.every((r) =>
        r.every((c) => c.colspan === 1 && c.rowspan === 1),
      )
    ) {
      e.preventDefault();
      change(() => b.data.rows.push(b.data.rows[0].map(emptyCell)));
      $(".block.active tr:last-child td").focus();
      return true;
    }
  }
  if (
    e.key === "Enter" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    b.type === "custom.quote"
  ) {
    e.preventDefault();
    if (el.tagName === "P") row.querySelector("footer").focus();
    else addText();
    return true;
  }
  if (
    e.key === "/" &&
    simple(b) &&
    !el.textContent &&
    !e.ctrlKey &&
    !e.metaKey
  ) {
    e.preventDefault();
    openTools(i, "add", row.querySelector(".plus"));
    return true;
  }
  if (
    e.key === "Enter" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    !e.altKey
  ) {
    if (simple(b)) {
      e.preventDefault();
      const next = makeBlock("text", fragments(runs, end));
      change(() => {
        b.data.runs = fragments(runs, 0, start);
        state.doc.blocks.splice(i + 1, 0, next);
        state.active = i + 1;
      });
      selectBlock(i + 1);
      return true;
    }
    if (b.type === "list" || b.type === "custom.checklist") {
      const j = b.data.items.findIndex((item) => item.runs === runs);
      if (j < 0) return false;
      e.preventDefault();
      const items = b.data.items;
      if (
        !el.textContent &&
        !items[j].children?.length &&
        j === items.length - 1
      ) {
        change(() => {
          items.pop();
          state.active = i + Number(items.length > 0);
          state.doc.blocks.splice(
            state.active,
            items.length ? 0 : 1,
            paragraph(""),
          );
        });
        selectBlock(state.active);
        return true;
      }
      change(() => {
        items[j].runs = fragments(runs, 0, start);
        items.splice(j + 1, 0, {
          runs: fragments(runs, end),
          ...(b.type === "list" ? { children: [] } : { checked: false }),
        });
      });
      $(".block.active")
        .querySelectorAll("[data-run]")
        [
          Array.from(row.querySelectorAll("[data-run]")).indexOf(el) + 1
        ]?.focus();
      return true;
    }
  }
  if (
    simple(b) &&
    e.key === "Backspace" &&
    start === 0 &&
    end === 0 &&
    prev &&
    simple(prev)
  ) {
    e.preventDefault();
    const pos = prev.data.runs.reduce((n, r) => n + r.text.length, 0);
    change(() => {
      prev.data.runs.push(...runs);
      state.doc.blocks.splice(i, 1);
      state.active = i - 1;
    });
    selectBlock(i - 1, pos);
    return true;
  }
  return false;
}
function hidePopups() {
  $("#menu").hidden = true;
  $("#inline").hidden = true;
  $("#linkForm").hidden = true;
  document
    .querySelectorAll(".menu-open")
    .forEach((r) => r.classList.remove("menu-open"));
}
function positionPopup(box, rect, above = false) {
  const margin = 7,
    visual = window.visualViewport,
    w = visual?.width || innerWidth,
    h = visual?.height || innerHeight;
  box.style.maxHeight = Math.max(90, h - 16) + "px";
  const width = box.offsetWidth,
    height = box.offsetHeight;
  let top = rect.bottom + 6;
  if ((above || top + height > h - margin) && rect.top - height > margin)
    top = rect.top - height - 6;
  box.style.left =
    Math.max(
      margin,
      Math.min(
        w - width - margin,
        above ? (rect.left + rect.right - width) / 2 : rect.left,
      ),
    ) + "px";
  box.style.top = Math.max(margin, Math.min(h - margin - height, top)) + "px";
}
function openTools(i, mode, anchor) {
  if (state.preview) return;
  const rect = anchor.getBoundingClientRect();
  hidePopups();
  choose(i);
  const b = state.doc.blocks[i],
    blocks = state.doc.blocks,
    menu = $("#menu"),
    filter = $("#filter"),
    choices = $("#choices");
  const row = $(".block.active");
  row.classList.add("menu-open");
  const conversions = [
    ...basic.slice(0, 4),
    ...tools.filter(([key]) =>
      ["quote", "bullet", "number", "checklist"].includes(key),
    ),
    ...basic.slice(4),
  ];
  const actions =
    mode === "add"
      ? tools.concat(
          [...plugins]
            .filter(([, plugin]) => plugin.create)
            .map(([type, plugin]) => [type, plugin.label || type.slice(7)]),
        )
      : simple(b)
        ? mode === "convert"
          ? conversions
          : basic.slice()
        : [];
  if (mode === "tune") {
    if (b.type === "table") {
      actions.push(["row", "Add row"], ["column", "Add column"]);
    }
    if (b.type === "list")
      actions.push([
        "toggle",
        b.data.ordered ? "Bulleted list" : "Numbered list",
      ]);
    if (b.type === "custom.quote")
      actions.push([
        "align",
        b.data.alignment === "center" ? "Align left" : "Center quote",
      ]);
    actions.push(
      ["duplicate", "Duplicate"],
      ["up", "Move up"],
      ["down", "Move down"],
      ["remove", "Delete"],
    );
  }
  function apply(key, btn) {
    if (key === "remove" && !btn.classList.contains("confirm")) {
      btn.classList.add("confirm");
      btn.lastChild.textContent = "Confirm delete";
      btn.focus();
      return;
    }
    hidePopups();
    if (key === "image") {
      $("#picture").click();
      return;
    }
    if (mode === "add" && plugins.has(key)) {
      const plugin = plugins.get(key);
      try {
        const initial = plugin.create();
        if (initial?.then) throw Error("Expected synchronous block data");
        const data = JSON.parse(JSON.stringify(initial));
        if (
          !data ||
          typeof data !== "object" ||
          Array.isArray(data) ||
          (plugin.validate && !plugin.validate(structuredClone(data)))
        )
          throw Error("Invalid initial data");
        const block = { id: crypto.randomUUID(), type: key, data };
        change(() => {
          if (b.type === "paragraph" && !b.data.runs.length) blocks[i] = block;
          else blocks.splice(++state.active, 0, block);
        });
        focusBlock();
      } catch (error) {
        status("Cannot insert block. " + error.message, "error");
      }
      return;
    }
    change(() => {
      const d = b.data;
      switch (key) {
        case "up":
        case "down":
          state.active = i + (key === "up" ? -1 : 1);
          blocks.splice(state.active, 0, ...blocks.splice(i, 1));
          break;
        case "duplicate": {
          const copy = structuredClone(b);
          copy.id = crypto.randomUUID();
          if (copy.type === "image") {
            const asset = structuredClone(
              state.doc.assets.find((a) => a.id === d.assetId),
            );
            asset.id = crypto.randomUUID();
            copy.data.assetId = asset.id;
            state.doc.assets.push(asset);
          }
          blocks.splice(++state.active, 0, copy);
          break;
        }
        case "remove": {
          blocks.splice(i, 1);
          if (!blocks.length) blocks.push(paragraph(""));
          if (
            b.type === "image" &&
            !blocks.some(
              (o) => o.type === "image" && o.data.assetId === d.assetId,
            )
          ) {
            const asset = state.doc.assets.find((a) => a.id === d.assetId);
            state.doc.assets = state.doc.assets.filter((a) => a !== asset);
            if (!state.doc.assets.some((a) => a.path === asset.path))
              state.files.delete(asset.path);
          }
          break;
        }
        case "row":
          d.rows.push(d.rows[0].map(emptyCell));
          break;
        case "column":
          d.rows.forEach((r) => r.push(emptyCell()));
          break;
        case "toggle":
          d.ordered = !d.ordered;
          break;
        case "align":
          d.alignment = d.alignment === "center" ? "left" : "center";
          break;
        default:
          if (mode !== "add")
            blocks[i] = { ...makeBlock(key, d.runs), id: b.id };
          else if (b.type === "paragraph" && !d.runs.length)
            blocks[i] = makeBlock(key);
          else blocks.splice(++state.active, 0, makeBlock(key));
      }
    });
    focusBlock();
  }
  menu.hidden = false;
  filter.value = "";
  filter.hidden = mode !== "add";
  function show() {
    choices.replaceChildren();
    for (const [key, label] of actions) {
      if (host?.exclude?.includes(key)) continue;
      if (!label.toLowerCase().includes(filter.value.trim().toLowerCase()))
        continue;
      const item = button("", () => apply(key, item));
      item.dataset.action = key;
      item.append(
        glyph(
          { column: "table", row: "table", toggle: "bullet", align: "text" }[
            key
          ] || (plugins.has(key) ? "new" : key),
        ),
        node("span", label),
      );
      item.disabled =
        (key === "up" && !i) ||
        (key === "down" && i === blocks.length - 1) ||
        (["row", "column"].includes(key) &&
          b.data.rows.some((r) =>
            r.some((c) => c.colspan !== 1 || c.rowspan !== 1),
          ));
      if (
        mode !== "add" &&
        simple(b) &&
        (b.type === "heading" ? "h" + b.data.level : "text") === key
      )
        item.classList.add("current");
      choices.append(item);
    }
    if (!choices.children.length)
      choices.append(node("p", "No matching blocks"));
    positionPopup(menu, rect);
  }
  filter.oninput = show;
  show();
  choices.scrollTop = 0;
  (filter.hidden ? choices.querySelector("button:enabled") : filter)?.focus({
    preventScroll: true,
  });
  menu.onkeydown = (e) => {
    const opts = [...choices.querySelectorAll("button:enabled")];
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      hidePopups();
      focusBlock();
      return;
    }
    if (e.key === "Enter" && e.target === filter) {
      e.preventDefault();
      opts[0]?.click();
    }
    if (["ArrowUp", "ArrowDown"].includes(e.key) && opts.length) {
      e.preventDefault();
      const idx = opts.indexOf(document.activeElement);
      opts[
        (idx + (e.key === "ArrowUp" ? (idx < 0 ? 0 : -1) : 1) + opts.length) %
          opts.length
      ].focus();
    }
  };
}
let dragging = -1;
function blockControls(row, i) {
  row.dataset.index = i;
  const ctrl = node("div");
  ctrl.className = "ctrl";
  for (const [key, name, icon] of [
    ["plus", "Add block", "new"],
    ["grip", "Block settings", "grip"],
  ]) {
    const btn = button("", () =>
      openTools(i, key === "plus" ? "add" : "tune", btn),
    );
    btn.className = key;
    btn.title = name;
    btn.setAttribute("aria-label", name);
    btn.setAttribute("aria-haspopup", "dialog");
    btn.append(glyph(icon));
    ctrl.append(btn);
    if (key === "grip") {
      btn.draggable = true;
      btn.ondragstart = (e) => {
        hidePopups();
        dragging = i;
        e.dataTransfer.setData("text/plain", "Block " + (i + 1));
        e.dataTransfer.effectAllowed = "move";
        row.classList.add("dragging");
      };
      btn.ondragend = () => {
        dragging = -1;
        row.classList.remove("dragging");
        document
          .querySelectorAll(".target")
          .forEach((n) => n.classList.remove("target"));
      };
    }
  }
  row.ondragover = (e) => {
    if (dragging < 0) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    row.classList.add("target");
    row.classList.toggle(
      "below",
      e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2,
    );
  };
  row.ondragleave = (e) => {
    if (!row.contains(e.relatedTarget)) row.classList.remove("target");
  };
  row.ondrop = (e) => {
    if (dragging < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const dest = i + Number(row.classList.contains("below")),
      at = dest - Number(dest > dragging);
    const from = dragging;
    dragging = -1;
    change(() => {
      const blocks = state.doc.blocks;
      blocks.splice(at, 0, ...blocks.splice(from, 1));
      state.active = at;
    });
    focusBlock();
  };
  row.append(ctrl);
}

function initControls() {
  const panel = $("aside"),
    menu = $("#menu"),
    bar = $("#inline"),
    form = $("#linkForm"),
    url = $("#url");
  document
    .querySelectorAll("[data-icon]")
    .forEach((el) => el.replaceWith(glyph(el.dataset.icon)));
  function togglePanel(show) {
    panel.hidden = !show;
    $("#more").setAttribute("aria-expanded", String(show));
  }
  $("#more").onclick = () => togglePanel(panel.hidden);
  $("#closePanel").onclick = () => {
    togglePanel(false);
    $("#more").focus();
  };
  $("#open").onclick = () => $("#files").click();
  $("#append").onclick = () => {
    choose(state.doc.blocks.length - 1);
    addText();
  };
  $("#title").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      selectBlock(0);
    }
  };
  window.addEventListener("resize", () => {
    adjustTitle();
    hidePopups();
  });
  window.addEventListener("scroll", hidePopups);
  panel.addEventListener("click", (e) => {
    if (e.target.closest("#save,#saveEditorJS,#batchSave")) togglePanel(false);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("aside,#more")) togglePanel(false);
    if (!e.target.closest("#inline,#menu")) hidePopups();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.hidden) {
      const editingLink = !form.hidden;
      hidePopups();
      togglePanel(false);
      if (editingLink && saved?.el.isConnected) {
        saved.el.focus();
        getSelection().removeAllRanges();
        getSelection().addRange(saved.range);
      }
    }
    if (
      !state.preview &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "k" &&
      !bar.hidden
    ) {
      e.preventDefault();
      $("#makeLink").click();
    }
  });
  let saved;
  function update() {
    if (!form.hidden || !menu.hidden) return;
    const s = getSelection(),
      el = s.anchorNode?.parentElement?.closest("[data-run]");
    if (
      state.preview ||
      s.isCollapsed ||
      !el?.isContentEditable ||
      !el.contains(s.focusNode)
    ) {
      bar.hidden = true;
      return;
    }
    const range = s.getRangeAt(0);
    saved = { el, range: range.cloneRange() };
    const i = Number(el.closest(".block").dataset.index);
    choose(i);
    const block = state.doc.blocks[i];
    $("#turn").hidden = !simple(block);
    $("#turn").textContent =
      (block.type === "heading" ? "H" + block.data.level : "Text") + " \u2304";
    bar.hidden = false;
    for (const btn of bar.querySelectorAll("[data-command]"))
      btn.setAttribute(
        "aria-pressed",
        String(document.queryCommandState(btn.dataset.command)),
      );
    positionPopup(bar, range.getBoundingClientRect(), true);
  }
  document.addEventListener("selectionchange", update);
  bar.onmousedown = (e) => {
    if (e.target.closest("button")) e.preventDefault();
  };
  $("#turn").onclick = () => openTools(state.active, "convert", bar);
  for (const btn of bar.querySelectorAll("[data-command]"))
    btn.onclick = () => {
      if (saved?.el.isConnected) {
        document.execCommand(btn.dataset.command);
        update();
      }
    };
  $("#makeLink").onclick = () => {
    if (!saved?.el.isConnected) return;
    const a = saved.range.startContainer.parentElement?.closest("a");
    form.hidden = false;
    url.value = a?.dataset.href || "";
    url.setCustomValidity("");
    positionPopup(bar, saved.range.getBoundingClientRect(), true);
    url.focus();
    url.select();
  };
  url.oninput = () => url.setCustomValidity("");
  function setLink(href) {
    if (!saved?.el.isConnected) return;
    const { el, range } = saved;
    hidePopups();
    el.focus();
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    document.execCommand(href ? "createLink" : "unlink", false, href);
    for (const a of el.querySelectorAll("a[href]")) {
      a.dataset.href = a.getAttribute("href");
      a.removeAttribute("href");
    }
    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    getSelection().collapseToEnd();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const target = url.value.trim();
    if (!link(target)) {
      url.setCustomValidity("Use https://, http://, mailto:, tel: or #");
      url.reportValidity();
      return;
    }
    setLink(target);
  };
  $("#unlink").onclick = () => setLink("");
}
