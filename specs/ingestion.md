# Ingestion Specification (Phase 0)

## 1. Scope

Ingestion converts DOCX files into content JSON 1.0. It preserves existing wording and never uses AI to rewrite it. "Must" marks a requirement.

**MVP:** single and bulk import, mapping, images, exact duplicate detection, retries, media cleanup.
**Later:** near-duplicates, other formats, image derivatives, mapping and equation editors.

## 2. Determinism

Identical file bytes, filename, parser version, options and mapping profile must yield byte-identical JSON (RFC 8785) and assets. Output holds no clock values, random IDs or machine paths.

- Block ID: `b_` plus a SHA-256 prefix over type, canonical data and occurrence among identical blocks.
- Asset ID: `a_` plus a SHA-256 prefix over file hash and alt text.
- Asset path: `assets/<sha256>.<ext>`.

Alt text belongs to the asset, so one image with two alts yields two asset records sharing a path.

Title is the first nonblank of core title, Title-styled paragraph, Heading 1 and filename stem. A source paragraph also remains a block.

## 3. Parsing and Safety

The parser must read OOXML directly, resolving styles, numbering and relationships in document order. It must:

- Disable DTDs and external entities.
- Never fetch external relationships or execute macros or embedded objects.
- Reject traversing or duplicate ZIP names.
- Enforce default limits: 100 MB compressed, 500 MB expanded, 10,000 entries, 25 MB per image, 60 seconds per file.
- Allow only `http`, `https`, `mailto`, `tel` and anchor links. Other links keep text, lose `href` and raise `LINK_BLOCKED`.

Fatal codes are `NOT_DOCX`, `ENCRYPTED`, `CORRUPT`, `MACRO_PACKAGE` and `LIMIT_EXCEEDED`. They commit nothing.

## 4. Mapping

| Source | Output |
|---|---|
| Body paragraph | `paragraph` |
| Heading style or outline level 1–6 | `heading` |
| Heading level 7–9 | level 6, `HEADING_CLAMPED` |
| Numbering | `list` with nested `children` |
| Table | `table` with `rowspan` and `colspan` |
| Picture | `image` |
| Mapped custom style | `custom.*` via versioned profile |
| Unsupported construct | `opaque` |

Font size and boldness never imply a heading. Captions come only from an adjacent Caption-styled paragraph, preferring the following one. An inline image splits its paragraph in order.

Opaque data is `{sourceType,encoding,payload,text}`, with the source XML in base64 and its visible text. Referenced parts are retained. Renderers must treat payloads as inert.

Footnotes and endnotes keep a `[n]` marker and append `custom.footnote` blocks with `{marker,runs}`. Equations and charts become `opaque`.

### Contract 1.0 limits

- `ordered` covers the whole list. A nested level of another kind raises `LIST_KIND_MIXED` and records its format in `meta.ingest.numbering`.
- Cells hold only runs. Cell paragraphs join with `\n`. A table containing images, lists or tables becomes `opaque` in MVP, trading editability for fidelity.
- Superscript, subscript and color have no marks. Text stays and `FORMAT_DROPPED` records the location. Publication review must surface these because meaning can change.

## 5. Fidelity and Normalization

Visible body text, order, hierarchy, links, supported marks, table geometry and image placement must survive.

- Apply the accepted view of tracked changes and raise `REVISIONS_PRESENT`.
- Exclude comments and hidden text, with counted warnings.
- Use cached field results.
- Read one alternate-content branch so text boxes appear once, after their anchor paragraph.
- Keep headers and footers in `meta.doc`.

Unicode form, punctuation, spelling and spacing must not change. Tabs become `\t` and manual breaks `\n`. Merge adjacent runs with equal marks and `href`, drop empty runs, and order marks as bold, italic, underline, strike, code. `code` comes only from mapped styles. Empty paragraphs are omitted and counted.

## 6. Metadata

`meta.source` holds `sha256`, `filename` and `bytes`. `meta.doc` holds available author, dates and language. `meta.ingest` holds `parserVersion`, `mappingId`, `optionsHash` and ordered `warnings` as `{code,location,detail}`.

Imports must offer to omit authors. MVP keeps image bytes unchanged and warns that embedded location data may remain.

## 7. Compatibility

MVP targets DOCX (Transitional and Strict) exported by Microsoft Word, Google Docs, LibreOffice and Pages. Legacy `.doc` is rejected. Unknown block types must survive load and save. Unknown major contract versions are rejected. Mapping changes require a parser version change. Reimport never overwrites user edits automatically.

## 8. Duplicate Detection

Within one workspace:

1. **File duplicate:** equal source SHA-256.
2. **Content duplicate:** equal hash of block types and data plus any document-derived title, ignoring block IDs.
3. **Near duplicate (later):** suggestion for human review.

The default is skip and report, with "import as copy" available. Nothing is merged or deleted automatically.

## 9. Bulk Import and Retries

States are `queued`, `parsing`, `committing`, then `succeeded`, `skipped`, `failed` or `cancelled`. One failure must not stop other items.

The idempotency key covers workspace, source hash, filename, parser version, options, mapping profile and any explicit copy token. A unique constraint prevents double commits.

Only transient storage, network or worker failures retry, three times after 2, 8 and 32 seconds. Document and asset references commit atomically. Cancellation keeps committed items. Reports list every input once, in order, with state, reason, warnings and document ID.

## 10. Media Lifecycle

Assets are `staged`, `committed`, `orphaned` or `purged`.

- Detect MIME from signatures and keep original bytes.
- Display PNG, JPEG, GIF and WebP. Offer SVG, EMF, WMF and TIFF as downloads with `IMAGE_NOT_DISPLAYABLE`.
- Purge staged files after 24 hours without an active job.
- Orphan assets that no current or retained revision references. Purge after 30 days, rechecking atomically.
- A missing part becomes `opaque` with `IMAGE_MISSING`.
- Use the source description as alt, otherwise empty with `ALT_MISSING`.

## 11. Benchmark

The corpus must be redistributable, checksummed, with reviewed expected JSON.

| Set | Files | Content |
|---|---:|---|
| `core` | 60 | 15 each: text, lists, tables, images |
| `producers` | 40 | 10 documents from each of four applications |
| `adversarial` | 30 | Malicious, corrupt, limit cases |
| `large` | 10 | 100–500 pages, up to 500 images |
| `bulk` | 1,000 | Includes 50 duplicates, 20 invalid |

Release targets on 4 vCPU and 8 GB RAM:

| Metric | Target |
|---|---|
| Ordered-character recall and precision | 100% on `core` |
| Exact block type, level, nesting and spans | 100% `core`, 98% `producers` |
| Image hash and position | 100% |
| Unsupported items lacking warning or opaque block | 0 |
| Equal output hashes, 20 runs on two machines | 100% |
| p95 time per `producers` file | ≤5 seconds |
| Peak memory per `large` file | ≤1 GB |
| Lost or double commits under worker kills | 0 |

## 12. MVP Test Matrix

Fixtures are `.docx` unless shown.

| Fixture | Exact assertions |
|---|---|
| `runs-basic` | Runs are `"Hello "`, `"bold"` (`["bold"]`), `" world"` |
| `runs-split` | "Publish" split over three identical XML runs gives one run |
| `unicode-space` | `"A\u00a0“B”\tC\ne\u0301"` is code-point identical |
| `headings-9` | Levels `[1,2,3,4,5,6,6,6,6]`, three `HEADING_CLAMPED` |
| `title-fallback` | Title paragraph "Field Guide" sets `title` and remains a block |
| `list-nested` | Ordered A, child B, sibling C: A contains B, C is top-level |
| `list-mixed` | Bullet child stays under numbered item, one `LIST_KIND_MIXED` |
| `table-merged` | 3×3 merging A1:B1 and C2:C3: cell counts `[2,3,2]`, A1 `colspan=2`, C2 `rowspan=2` |
| `table-image` | One `opaque`, `text` includes all cells, image part retained |
| `image-inline` | Paragraph, image, paragraph. Asset hash equals source |
| `image-two-alts` | One PNG, alts "Front" and "Back": two IDs, one path |
| `image-no-alt` | `alt=""`, one `ALT_MISSING` |
| `revisions-comments` | Inserted text present, deleted and comment text absent |
| `footnote-one` | Text contains `[1]`, one `custom.footnote` with marker "1" |
| `equation-one` | One `opaque`, payload decodes to source fragment |
| `links-hostile` | `javascript:` link keeps text without `href`, one `LINK_BLOCKED` |
| `external-image` | Zero network requests, one `IMAGE_MISSING` |
| `xxe-entity` | `CORRUPT`, no local file content in logs or output |
| `zip-bomb` | `LIMIT_EXCEEDED`, zero committed documents and assets |
| `encrypted` | `ENCRYPTED`, zero retries |
| `repeat-run` | 20 imports give identical JSON and asset hashes |
| `dup-resaved` (pair) | Different file hashes, equal fingerprints, second `skipped` |
| `unknown-roundtrip.json` | `vendor.widget` type and data unchanged after save |
| `retry-storage` | Two injected failures: three attempts, one document |
| `bulk-mixed` (manifest) | 7 unique, 2 duplicates, 1 corrupt: 7 succeeded, 2 skipped, 1 failed |
| `orphan-shared` | File survives one of two deletions, purges 30 days after the second |

## 13. Open Decisions

Confirm size limits, retention, hidden-text policy, the opaque-table tradeoff and whether a later contract adds per-level list ordering, richer cells and more marks.
