# Put Content Kit inside an existing editor

Use editor-word.zip for a website that lets you mount JavaScript. Copy content-kit.js into the host's static assets. It includes the editor, standard tools, Word parser and Editor.js JSON bridge. It has no npm, Python, CDN or API requirement. Serve the file as JavaScript over HTTPS or localhost. The host must permit a same-origin srcdoc frame and inline scripts and styles inside it. Keep strict site policies intact. Use an approved extension or import API when embedding is unavailable.

## HTML textarea in a traditional CMS

Use this route only if the existing field stores HTML and the reader renders sanitized HTML. Preserve the existing form action, method, hidden fields, security tokens, revision and named submit buttons. Keep escaped text fields in plain text mode until you have a migration plan.

```html
<!-- Inside the site's existing form. Keep its original textarea and name. -->
<textarea id="body" name="body" required></textarea>
<script src="/content-kit.js"></script>
<script>
  const editor = ContentKit.mount("#body", { format: "html", height: "65vh" })
  editor.ready.catch(error => console.warn("Original field active", error.message))
</script>
```

Supply the saved value through the host's normal escaped textarea binding. The original field stays available while the editor boots. An unsupported element, attribute or missing media reader rejects startup and leaves the field in place. Submitting without edits retains the initial textarea value. Edits normalize supported markup. The host owns the title, slug, draft status and permissions. Check imported titles and heading levels against the host before publishing.

Native submit and requestSubmit go through the form handler. Use `await editor.flush()` before a custom save or constructing FormData. It returns the current HTML or rejects if review, validation or uploads are incomplete. Direct form.submit() bypasses submit handlers. Avoid sending the raw field from a click listener. Preserve the host's unsaved change guard. Call destroy() after a successful save or intentional discard. The original field is restored on teardown.

### Existing media library

Pass callbacks to the same mount call when using images. This example assumes the host already has a session-aware upload client. Replace the media path and response mapping with the site's conventions.

```js
const editor = ContentKit.mount("#body", {
  format: "html",
  async upload(file, { signal, asset }) {
    const saved = await cms.media.upload(file, { signal, alt: asset.alt })
    return saved.url
  },
  async readAsset(src, { signal }) {
    const url = new URL(src, location.origin)
    if (url.origin !== location.origin || !url.pathname.startsWith("/media/")) {
      throw Error("Unknown media location")
    }
    const result = await fetch(url, { signal, redirect: "error" })
    if (!result.ok) throw Error("Image unavailable")
    return result.blob()
  }
})
await editor.ready
```

Approve read locations explicitly. Existing images need a resolver returning PNG, JPEG, WebP or GIF blobs. Set upload limits and enforce permissions, media type checks, CSRF, idempotency and cleanup on the server. Use durable URLs. Uploads run on save and reuse successful uploads by asset path within the mount. A failed upload stops the submit. Fix the error and save again. If an edit arrives during upload the writer must resubmit the new revision. A flagged import requires acknowledgement. A generic form cannot enforce site approval rules or distinguish a publish action from a draft action.

### Supported body HTML

Basic paragraphs, H1 through H6, links, line breaks, bold, italic, underline, strike, inline code, uniform nested lists, simple quotes, pre/code, horizontal rules, figures with captions and tables with td spans are supported. Expect normalized markup after editing. Browser HTML parsing can repair malformed input. Verify whitespace and presentation using the host's real template. Preserve line breaks and tabs with appropriate host styles. Unknown widgets, arbitrary styles and classes, mixed list kinds, header cells, checklists and opaque blocks need a native adapter or the original field. HTML export is a body fragment. It excludes the document title and ingestion metadata. Keep the original document and review record separately.

Always validate and sanitize on the server. The browser adapter cannot secure the site's write endpoint. Test the sanitized saved result in a new session before enabling this on existing records.

## Keep an existing rich editor

Load only `content-core.js` for browser APIs without a UI or iframe. The accompanying `content-core.d.ts` describes the browser global. This build needs browser DOM and ZIP decompression APIs. It supports local Word conversion and HTML interchange without mounting an editor.

```js
const value = await ContentCore.parseDocx(file)
const warnings = value.document.meta.ingest?.warnings ?? []
// Review the warnings and map value.document and value.files to native blocks.
// After uploading media, use the host's map of durable URLs, keyed by asset path.
const html = ContentCore.toHTML(value.document, {
  resolveAsset: asset => mediaURLs.get(asset.path)
})
```

`await ContentCore.fromHTML(html, { readAsset })` returns a document, files and a sources Map keyed by asset ID. The HTML body has no title. Set a real title from the host before validating a complete document for posting. The same three conversion methods are on ContentKit when the full widget is loaded. Choose one script.

## Mount in an empty container for structured data

The host owns the title, form, draft identity, permissions, saves and publication. Give the container a height. With no explicit height the browser uses the frame's minimum height of 240px. The editor scrolls inside its container.

```html
<div id="post-body" style="height:65vh"></div>
<script src="/content-kit.js"></script>
<script>
  const editor = ContentKit.mount(document.querySelector("#post-body"), {
    bodyOnly: true,
    confirmReplace: true,
    onChange(value, reason) {
      // Pass this snapshot to the host's existing draft controller.
      // "import" includes the source title. Preserve an existing host title and slug.
      console.log(reason, value.document.blocks.length)
    }
  })
  editor.ready.catch(error => console.error(error.message))
</script>
```

This smoke test edits in memory. Connect the host's save action before enabling the editor for writers. A minimal working integration has these steps.

1. Load the existing post through the host's authorized read path. Map its body to document contract 1.0 and supply the result as the mount option `value: { document, files }`. Omit value to start blank. Keep the original editor available for unsupported posts.
2. Map native media to assets. Each asset path is `assets/<sha256>.<extension>` for its actual bytes. Supply a Map from path to Uint8Array as files. Fetch only from the host's trusted media store. Handle permissions, missing images, size and type checks. A JSON field alone cannot preserve image bytes.
3. Use an async `beforeImport(value)` to test the conversion before replacing the open draft. Throw an Error with a short explanation to cancel. This runs for the file picker and drops. Ordinary typing and image insertion go through onChange. A host should validate those edits too. Avoid side effects in preflight or clean up any abandoned uploads.
4. On change, debounce writes through the host's normal autosave. Await pending image uploads and map each asset to a durable media ID. Check the revision before saving. Discard stale responses. Keep the latest unsaved value and show failures. Block publish and navigation while uploads or saves are outstanding. The host owns the unsaved changes prompt.
5. Reopen in a fresh session. Compare source, stored body and actual rendered article, including image alt, captions, headings, links, tables, lists and non-English text. Confirm draft edits leave the public article unchanged. Exercise a denied write. Restore the original body component to roll back.

## API and limits

- Await `editor.ready` before calling `editor.getValue()` for a snapshot or `editor.setValue(value)` for an intentional replacement. Replacement resets history without emitting onChange. Call `editor.destroy()` when removing the field. Handle ready rejection if unmounting during startup.
- `onChange(value, reason)` receives edit or import. File bytes are copied on first access to value.files. Avoid reading files on every keystroke. The editor does not await onChange. Catch save errors in the host.
- `bodyOnly` hides the title field. `theme: "dark"` fits dark admin screens. Use `exclude: ["h1","h5","h6","align","attribution"]` to hide selected menu actions and empty quote attribution. This is a UI convenience. Validate the document independently.
- Supply trusted custom renderers via `tools: {"custom.example": plugin}`. See docs/browser.md. Never execute tools supplied in article data. The iframe isolates styles and is same-origin with the host. It provides no security boundary for untrusted code.
- Use the developer skill in skills/integrate-content-kit and its scenario guide for CMS, legacy data and rollback decisions. A service that exposes only a write API can accept mapped drafts from an external importer. With neither an extension point nor a supported write API, use its documented manual import flow. Verify conversion losses on that service.

## Custom blocks in a form

For repeated content such as a venue, give writers a named insertion menu entry and a dedicated editor. The same tool object works in document mode and with ContentRenderer.render(documentValue, { tools }). The standalone renderer calls render with readOnly set to true. Existing renderer functions still work.

```js
const tools = {
  "custom.venue": {
    label: "Venue",
    create: () => ({ dataVersion: 1, name: "New venue" }),
    validate: d => d?.dataVersion === 1 && typeof d.name === "string" &&
      d.name.length <= 120,
    toText: d => d.name,
    render(d, { readOnly, commit }) {
      if (readOnly) return document.createTextNode(d.name)
      const input = document.createElement("input")
      input.setAttribute("aria-label", "Venue")
      input.maxLength = 120
      input.value = d.name
      input.onchange = () => commit({ ...d, name: input.value })
      return input
    }
  }
}
const editor = ContentKit.mount("#body", { format: "html", tools })
await editor.ready
```

Use synchronous callbacks and JSON object data. The plus and slash menus list tools with create(). Set exclude to ["custom.venue"] to hide insertion while keeping saved venues readable. Reserve custom.quote, custom.code, custom.divider and custom.checklist for built-ins. Each host tool owns its version checks. In TypeScript, extend ContentCore.BlockData through declaration merging for your block type.

HTML mode requires validate() returning true. Pass the same tools map to ContentCore.fromHTML and ContentCore.toHTML when calling them directly. The saved div carries data-ck-tool and data-ck-data (escaped JSON). Its visible content is escaped plain text from toText(), falling back to the label or type name. Use the reader renderer for richer presentation. The JSON is authoritative. Store only public content in those attributes.

Verify that the CMS sanitizer preserves the div and both attributes through a complete save and reopen. If it strips metadata, use a native mapping or document storage. Missing tools or invalid data reject import so the original textarea remains available. Revalidate on the server and use trusted renderers only.
