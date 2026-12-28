# Editor Specification (Phase 0)

## 1. Purpose and scope

The toolkit needs an independent, unbranded, first party browser editor for nontechnical publishers and agents. It must preserve existing content and must never rewrite, summarize, or correct text with AI. All behaviour below is a requirement for future work. Nothing has been built or tested.

**MVP** means required for the first release. **Later** means deferred, and the MVP must not block it.

| MVP | Later |
|---|---|
| Paragraph, heading, list, table, image | Collaborative editing |
| Inline marks and links | Comments and tracked changes |
| Custom and unknown block preservation | Sandboxed third party plugins |
| Read-only renderer, clipboard, undo, accessibility | Merge and split of table cells |
| Editor.js import and export | Browser file parsing (for example DOCX) |

## 2. Document contract

The envelope is `{version:'1.0',title,blocks:[{id,type,data}],assets:[{id,path,mime,alt}],meta:{}}`.

An inline run is `{text,marks?:['bold','italic','underline','strike','code'],href?:string}`, where `marks` holds any subset of those values.

| Type | Data |
|---|---|
| `paragraph` | `runs` |
| `heading` | `level` (integer 1 to 6), `runs` |
| `list` | `ordered`, `items[]` of `{runs,children:[]}` |
| `table` | `rows[][]` of cells `{runs,rowspan,colspan}` |
| `image` | `assetId`, `caption` (runs) |
| `custom.*` | Defined by the plugin |
| any other | Opaque |

Requirements (MVP):

- Block IDs are unique strings and stay stable through edits, moves, save, and reload. A split keeps the ID on the first part. A paste that would duplicate an ID gets a new one.
- List `children` use the item shape recursively. `ordered` applies to all levels.
- Each table row lists only cells that start in that row. Spans are positive integers, and the resulting grid must have no overlaps or holes.
- Run order, whitespace, and Unicode code points are preserved. No Unicode normalization or typographic substitution occurs.
- Adjacent runs may merge only when marks and `href` are identical, and only in an edited block.
- Opaque data and unknown properties survive load and save with deep equality. Object key order and JSON formatting carry no meaning.
- Asset `path` is relative to the document package. Deleting an image block keeps its asset entry. Removing unused assets requires an explicit action.
- Validation reports the JSON path of each error. A malformed known block is shown as a locked placeholder and saved unchanged. An unsupported `version` or unreadable envelope stops loading without writing.

## 3. Editor behaviour

The editor owns one in-memory document. Every change goes through a transaction that validates, applies, and records its inverse. The DOM is a view and is never the source of truth. The host receives `load`, `getDocument`, `onChange`, and `destroy` operations and controls persistence.

### 3.1 Rich text (MVP)

The toolbar and shortcuts toggle bold, italic, underline, strike, code, and links. Enter splits a block or list item. Shift+Enter inserts `\n` within runs. Backspace at a block start merges compatible text blocks. Tab and Shift+Tab indent and outdent list items, and move between table cells. In a text block Tab moves focus onward. Input method composition must commit as one transaction without rerendering the active node mid-composition.

Links permit `http`, `https`, `mailto`, `tel`, fragment, and relative references. Other schemes are never made clickable. Imported unsafe values stay stored and are flagged.

### 3.2 Selection (MVP)

A position is `{blockId,path,offset}`. `path` locates a list item, cell, or caption. `offset` counts UTF-16 code units across its runs, and caret movement respects grapheme boundaries. Selections may be a caret, a text range across blocks, a set of whole blocks, or a rectangle of cells. A rectangle expands to include complete spanned cells. Toolbar use keeps the selection. Custom and opaque blocks are selected as single units from outside.

### 3.3 Clipboard (MVP)

Copy writes three flavours: a private JSON fragment (blocks plus referenced assets), semantic HTML, and plain text. Paste prefers the private fragment after validating it, then HTML, then plain text. Paste as plain text is always available.

HTML parsing uses an inert document and an allowlist. Scripts, event attributes, and remote loads must never run. Pasted words are kept. Dropped formatting or objects produce a visible notice. A remote image is never fetched automatically. It becomes a placeholder showing its alternative text and source. A pasted image file becomes an asset through a host adapter. Without an adapter, paste is refused with a message. Cross-document asset ID collisions are remapped. Cut removes content only after the clipboard write succeeds. Each paste is one undo step.

### 3.4 Undo and redo (MVP)

History covers text, formatting, structure, title, asset metadata, and plugin data. Consecutive typing in one field groups until a 1000 ms pause, a selection move, or another command. Undo restores both content and selection. A new edit clears redo. The default limit is 200 steps per session. `load` resets history.

## 4. Custom tools SDK and renderer

A plugin is trusted code registered by the host before loading. Documents can never supply or fetch code. Sandboxing is Later.

| Member | Contract |
|---|---|
| `type` | Unique name starting `custom.` |
| `dataVersion` | Integer stored by the plugin in `data` |
| `label` | Accessible menu name |
| `createData()` | Returns new JSON-serializable data |
| `validate(data)` | Returns a list of `{path,message}`, without mutation |
| `mountEditor(element, context)` | Returns `update`, `focus`, `destroy` |
| `render(data, context)` | Returns a safe node tree for read-only output |
| `toText(data)` | Returns plain text for clipboard and fallback |
| `migrate?(data)` | Runs only on explicit user action, undoable |

`context` provides `commit(nextData)`, `resolveAsset(id)`, `readOnly`, and `exit(direction)`. It exposes no other blocks. `commit` creates one transaction.

Example, `custom.callout`:

```json
{"id":"c1","type":"custom.callout","data":{"dataVersion":1,"tone":"note","runs":[{"text":"Doors open at 9."}]}}
```

`createData` returns tone `note` and empty runs. `validate` accepts tones `note` or `warning`. The editor view offers a labelled tone menu and a text field. `render` returns an `aside` containing the tone name and formatted runs. `toText` returns the run text.

If a plugin is missing, throws, rejects its data, or finds a newer `dataVersion`, a labelled placeholder appears. The stored block stays unchanged and can be moved, copied, or deliberately deleted.

The **read-only renderer (MVP)** is usable without the editor. It emits semantic headings, lists, tables, and figures, escapes all text, mutates no input, loads no editing controls, and shows placeholders for unsupported blocks. It omits opaque data from output.

## 5. Editor.js boundaries

Editor.js is an interchange format only. The core must have no runtime dependency on it. Adapters are separate, explicit, and return `{document,issues}` on import or `{output,issues}` on export. Each issue names a block ID, path, and reason. Supported tool versions must be pinned and verified against their documentation before implementation.

| Editor.js | Toolkit | Boundary rule |
|---|---|---|
| `paragraph.text` | paragraph runs | Parse supported inline HTML |
| `header` | heading | Keep level |
| `list` | list | Accept string and nested item forms |
| `table.content` | table | Spans of 1. Preserve `withHeadings` in `meta` |
| `image` | image and asset | Never fetch the URL. Keep it for explicit asset resolution |
| other | opaque `editorjs.<type>` | Keep original data |

Source fields without a toolkit equivalent are kept under `meta.editorjs`, keyed by block ID. A block with unsupported inline markup or list metadata becomes opaque as a whole, so nothing is silently stripped. Export restores opaque `editorjs.*` blocks exactly. Spans, mixed marks unsupported by the target, unresolved assets, and custom blocks must be reported before export. Lossy export requires confirmation and never alters the source document.

## 6. Accessibility (MVP)

The target is WCAG 2.2 AA. All functions work by keyboard, including block reordering through menu commands. Focus is visible and returns predictably after dialogs, deletion, and undo. Controls have names and states. Escape leaves a table or custom tool. Status messages use a polite live region and do not announce every keystroke. The layout works at 320 CSS pixels and 200% zoom, apart from table scrolling. Images have editable `alt`. Empty `alt` is allowed for decoration and prompts confirmation. Manual checks with NVDA and VoiceOver are release gates.

## 7. Distribution and parsing

The MVP ships as self-hosted ES modules and CSS with separate editor and renderer entry points, plus a static demo page. It requires no framework, account, server, telemetry, or CDN, and works offline after its files are available over a local or hosted web server. Direct `file://` use is Later. Current and previous major versions of Chrome, Edge, Firefox, and Safari are the targets.

Browser file parsing is optional and separately loaded. The editor must work fully without it. A parser returns the same `{document,issues}` shape, and an external tool or agent may produce the JSON instead. Agents receive no bypass around validation.

## 8. Test matrix

All entries are MVP acceptance requirements. Fixtures are to be authored. "Equal" means deep JSON equality.

| Fixture | Action | Exact assertions |
|---|---|---|
| `roundtrip-core.json` | Load, save | Output equals input |
| `unicode-runs.json` | Load, save | Text `  é é 👩‍💻 שלום ` has identical code points and spaces |
| `opaque.json` | Move, undo | Opaque block equals input, original index restored |
| `spans-valid.json` | Render | Cell has `rowspan="2"` and `colspan="2"` |
| `spans-overlap.json` | Load, save | One grid error, block equals input |
| `rich-toggle.json` | Bold offsets 0–5 of `Hello world` | Runs are bold `Hello`, plain ` world` |
| `selection-cross.json` | Delete from paragraph `p1` offset 2 (`abcd`) to `p2` offset 2 (`efgh`) | One paragraph `p1`, text `abgh` |
| `undo-typing.json` | Type `abc` within 1000 ms, undo, redo | Undo equals input, redo adds `abc`, caret follows it |
| `paste-hostile.html` | Paste `<p onclick="x()">Safe<script>x()</script></p>` | Text is `Safe`, `x` never called, no handler stored |
| `paste-remote.html` | Paste remote image | Zero network requests, placeholder shows alt |
| `clipboard-two-docs.json` | Copy image between documents with colliding asset IDs | New asset ID, image references it, original unchanged |
| `callout.json` | Change tone, undo | Tone is `warning`, then `note` |
| `plugin-missing.json` | Load, save | Placeholder visible, block equals input |
| `plugin-throws.json` | Render | Sibling paragraph renders, one issue reported |
| `renderer-xss.json` | Render `<img src=x onerror=x()>` and `javascript:` link | Markup appears as text, no `img`, no clickable link |
| `editorjs-basic.json` | Import, export | Block types, order, text, and levels equal source |
| `editorjs-unknown.json` | Import, export | Unknown tool data equals source |
| `export-spans.json` | Export | Span issue listed, no output accepted without confirmation |
| `keyboard-only.json` | Insert, format, reorder, delete | All succeed without pointer events, focus never falls to `body` |
| `a11y-all.json` | Automated scan and zoom check | No serious or critical violations, controls reachable at 200% |
| `standalone-offline` | Serve locally, block external network | Edit and render succeed, zero external requests |
| `no-parser` | Exclude parser module | Load, edit, save succeed, no parser request |
