const mountedFields = new WeakSet();
function mountField(field, options) {
  if (
    !field.form ||
    field.disabled ||
    field.readOnly ||
    field.hidden ||
    mountedFields.has(field)
  )
    throw Error("Choose an editable HTML textarea in a form.");
  const form = field.form,
    required = field.required;
  const wrapper = document.createElement("div"),
    feedback = document.createElement("div");
  wrapper.style.height =
    options.height || Math.max(360, field.offsetHeight) + "px";
  feedback.setAttribute("role", "alert");
  const review = document.createElement("label"),
    ack = document.createElement("input");
  review.hidden = true;
  ack.type = "checkbox";
  review.append(
    ack,
    " I reviewed the import notes and checked the article against the source.",
  );
  const abort = new AbortController(),
    { signal } = abort;
  let instance,
    revision = 0,
    changed = false,
    pending = false,
    resetting = false,
    active = false;
  let sources = new Map();
  const uploads = new Map();
  const show = (message) => {
    feedback.textContent = message;
    feedback.hidden = !message;
  };
  const busy = () => resetting || instance?.isBusy();
  function resolveAsset(a) {
    return sources.get(a.id) ?? uploads.get(a.path);
  }
  function serialize(doc) {
    if (
      doc.blocks.every(
        (b) =>
          b.type === "paragraph" && !b.data.runs.some((r) => r.text.trim()),
      )
    )
      return "";
    return ContentCore.toHTML(doc, { resolveAsset, tools: options.tools });
  }
  function requireReview() {
    if (!review.hidden && !ack.checked)
      throw Error("Review import notes before saving.");
  }
  function sync(doc) {
    requireReview();
    const html = serialize(doc);
    if (field.maxLength >= 0 && html.length > field.maxLength)
      throw Error("Article exceeds this field's length limit.");
    if (field.value !== html) {
      field.value = html;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return html;
  }
  function update(value, reason) {
    revision++;
    changed = true;
    if (reason === "import") {
      sources.clear();
      review.hidden = !value.document.meta.ingest?.warnings?.length;
      ack.checked = false;
    }
    try {
      sync(value.document);
      show("");
    } catch (e) {
      show(e.message === "Invalid URL" ? "Save to upload images." : e.message);
    }
    options.onChange?.(value, reason);
  }
  function validate() {
    if (required && !field.value.trim())
      throw Error("Enter article content before saving.");
  }
  let inflight;
  function flush() {
    if (!inflight)
      inflight = saveValue().finally(() => {
        inflight = null;
      });
    return inflight;
  }
  async function saveValue() {
    if (!active || busy())
      throw Error("Wait for the editor to finish loading.");
    requireReview();
    const token = revision;
    if (changed) {
      const value = instance.getValue(),
        doc = value.document;
      for (const block of doc.blocks) {
        if (block.type !== "image") continue;
        const asset = doc.assets.find((a) => a.id === block.data.assetId);
        if (resolveAsset(asset)) continue;
        if (typeof options.upload !== "function")
          throw Error("Connect an image uploader before saving.");
        const bytes = value.files.get(asset.path);
        if (
          !bytes ||
          asset.path.split(".")[0] !== "assets/" + (await Archive.hash(bytes))
        )
          throw Error("Image missing or changed.");
        const file = new File([bytes], asset.path.slice(7), {
          type: asset.mime,
        });
        signal.throwIfAborted();
        if (revision !== token || busy())
          throw Error("Article changed. Save again.");
        const src = await options.upload(file, { asset: { ...asset }, signal });
        signal.throwIfAborted();
        ContentCore.toHTML(
          { ...doc, blocks: [block] },
          { resolveAsset: () => src },
        );
        uploads.set(asset.path, src);
        if (revision !== token || busy())
          throw Error("Article changed during upload. Save again.");
      }
      sync(doc);
      if (revision !== token || busy())
        throw Error("Article changed. Save again.");
    }
    validate();
    show("");
    return field.value;
  }
  function submit(event) {
    if (!active || field.disabled || event.defaultPrevented) return;
    try {
      requireReview();
      if (pending || busy())
        throw Error("Please wait for the editor to finish.");
      if (changed) {
        const doc = instance.getValue().document;
        if (
          doc.blocks.some(
            (b) =>
              b.type === "image" &&
              !resolveAsset(doc.assets.find((a) => a.id === b.data.assetId)),
          )
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const submitter = event.submitter;
          pending = true;
          show("Uploading images…");
          flush()
            .then(() => {
              pending = false;
              if (active && form.isConnected)
                form.requestSubmit(submitter || undefined);
            })
            .catch((e) => {
              pending = false;
              if (active) show(e.message);
            });
          return;
        }
        sync(doc);
      }
      validate();
      show("");
    } catch (e) {
      event.preventDefault();
      event.stopImmediatePropagation();
      show(e.message);
    }
  }
  function destroy() {
    if (signal.aborted) return;
    active = false;
    abort.abort();
    instance?.destroy();
    wrapper.remove();
    feedback.remove();
    review.remove();
    field.hidden = false;
    field.required = required;
    mountedFields.delete(field);
  }
  async function reset(event) {
    await Promise.resolve();
    if (event.defaultPrevented || !active) return;
    const token = ++revision;
    resetting = true;
    wrapper.inert = true;
    try {
      const value = await ContentCore.fromHTML(field.value, {
        tools: options.tools,
        readAsset: options.readAsset,
        signal,
      });
      if (!active || token !== revision) return;
      sources = value.sources;
      instance.setValue(value);
      review.hidden = true;
      ack.checked = false;
      changed = false;
      show("");
    } catch {
      destroy();
    } finally {
      resetting = false;
      wrapper.inert = false;
    }
  }
  mountedFields.add(field);
  const api = { destroy, flush, getValue: () => instance.getValue() };
  api.ready = (async () => {
    try {
      const original = field.value;
      const value = await ContentCore.fromHTML(original, {
        tools: options.tools,
        readAsset: options.readAsset,
        signal,
      });
      signal.throwIfAborted();
      sources = value.sources;
      wrapper.hidden = true;
      show("");
      field.after(wrapper, review, feedback);
      ack.addEventListener(
        "change",
        () => {
          if (ack.checked) {
            try {
              sync(instance.getValue().document);
              show("");
            } catch (e) {
              show(e.message);
            }
          }
        },
        { signal },
      );
      instance = mount(wrapper, {
        ...options,
        format: undefined,
        value,
        bodyOnly: true,
        confirmReplace: !!original || !!options.confirmReplace,
        exclude: [
          ...(options.exclude || []),
          "checklist",
          ...Object.keys(options.tools || {}).filter(
            (type) => !options.tools[type].validate,
          ),
        ],
        beforeImport: async (v) => {
          ContentCore.toHTML(v.document, {
            resolveAsset: () => "/pending",
            tools: options.tools,
          });
          if (
            v.document.blocks.some((b) => b.type === "image") &&
            typeof options.upload !== "function"
          )
            throw Error("Connect an image uploader before importing pictures.");
          await options.beforeImport?.(v);
        },
        onChange: update,
      });
      await instance.ready;
      if (field.value !== original)
        throw Error("Field changed during initialization.");
      field.required = false;
      field.hidden = true;
      wrapper.hidden = false;
      form.addEventListener("submit", submit, { signal, capture: true });
      form.addEventListener("reset", reset, { signal });
      active = true;
      return api;
    } catch (e) {
      destroy();
      throw e;
    }
  })();
  return api;
}
