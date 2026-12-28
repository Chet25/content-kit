# Can an existing CMS publish a Word draft faster?

Start with a writer who already has an approved document. Measure how long it takes to produce a correct, reviewable draft through the existing CMS. Measure direct typing separately. A time saving on import says nothing about writing from scratch.

## Choose the smallest useful integration

| Existing body field | First integration | What must survive |
|---|---|---|
| HTML textarea with a rich HTML reader | Mount the single-file editor, load supported saved HTML and export sanitized HTML through the same form | Existing articles, layout, links, media and form validation |
| Plain text escaped by the template | Keep plain text for simple documents. Flag formatting loss. Offer an explicit rich-content migration if needed | Existing escaping, old records and rollback |
| Plate or another structured editor | Use a UI-independent importer with a typed document, image bytes and warnings. Write a native adapter | Native block IDs, custom content, review metadata, undo and existing autosave |
| Hosted CMS | Check the approved extension, media, draft and read APIs first | Host access controls and human review. Fall back to manual transfer if writes are unavailable |

The first target is the HTML textarea. Keep authorization, CSRF protection, validation, routes, save buttons, templates and publication rules in the host. Inspect schema capacity and sanitization first. A new column is justified only by a recorded mismatch. Keep the original field usable if initialization fails. Do not put HTML into an escaped text column and enable raw template output.

## First failing tests, in order

Each row describes a proposed acceptance test. Run on disposable records in the same application, with the original writer and reader as controls. Record the observed failure before editing runtime code.

| ID | Exercise | Pass condition |
|---|---|---|
| C01 | Open an existing article, leave it untouched and submit an unrelated field. Repeat with the editor script unavailable. | Original body stays intact. Unsupported HTML offers the original field before any destructive conversion. |
| C02 | Import a Word file, edit a paragraph, submit the original form, reopen in a fresh session, edit again and preview through the native template. | One draft survives both saves. No duplicate title. Order, marks, links, lists, table geometry and text survive. Existing slug, owner, SEO and publication state remain intact. |
| C03 | Upload a repeated image with different captions. Interrupt the upload, retry and reopen. | Submit waits for durable media. Failure is visible and recoverable. No duplicate uploads on retry, lost captions, blob URLs or local paths in stored HTML. |
| C04 | Exercise disallowed markup, links and untrusted media references through both the UI and the normal server validation tests. | Server enforces an explicit allowlist. Invalid content is rejected or reported. Denied users cannot save. The rendered page has no active imported content. |
| C05 | Open two revisions, expire a session, return a validation error and retry. | Edits remain recoverable. Stale saves cannot overwrite newer work. A draft never changes the public article until authorized publication. |
| C06 | Compare document, importer output, stored body and native reader. Check a merged table, styled heading, missing alt, unsupported footnote and unknown native block. | Each discrepancy identifies the source location, affected stage, consequence and resolution. Unresolved losses block automatic submission. Neither counts nor parser agreement alone prove fidelity. |
| C07 | Remove the integration and open old and newly saved posts in the original CMS. | Posts remain readable and editable. Rollback requires no private editor runtime in the reader. |

Run C01–C07 on Chromium, Firefox and WebKit. Record skipped environments as untested. Check keyboard entry from title to body, paste, undo, menu positioning and narrow screens. Reuse DevByChetan's separation of draft saving, revision conflict handling and commit/publish as a design reference. Do not recreate the blog.

## Converter baseline at 220f938

Compared the Chromium browser reader in web/index.html and the Python Converter against the five checksum-listed DOCX fixtures. Ordered text runs matched on all five. Comparing block type and data while ignoring block IDs and resolving image IDs to asset paths gave four matches.

| Fixture | Observed difference | Regression expectation |
|---|---|---|
| runs-basic.docx | Python marks the Saturday H2 bold and reports FORMAT_DROPPED. The browser omits the mark and warning. | Inspect the Word style and direct formatting separately. Define how inherited emphasis is represented. Compare both paths against the source and check the warning's actual cause. |
| table-merged.docx | Matching table data. Python reports EMPTY_PARAGRAPHS four times, browser none. | Distinguish required empty cell paragraphs from intentionally blank content. Require equivalent actionable review information. |
| image-inline.docx, list-styles.docx, 3000-words.docx | Matching normalized blocks and warning codes | Keep as controls. Verify media bytes, alt text and final output independently. |

## Twenty-document pilot

1. Obtain 20 approved, representative documents from the actual team. Include everyday files and difficult cases such as exports, heavy images, pasted formatting, links, tables, multiple languages and revisions. Assign opaque IDs. Keep source files and private results outside version control.
2. Before testing, have a reviewer record the expected content, formatting and accepted transformations for each document. Give both methods the same source, destination permissions, network, metadata and publication criteria.
3. Use one practice document outside the sample. Run both methods for each sample on separate disposable drafts. Alternate which method runs first. Where possible rotate operators and have a second person check the rendered results without seeing the method.
4. Start when the writer opens the article task. Stop after correcting issues, saving, reopening and verifying the native preview. Include uploads, waits, retries and manual corrections. Record setup time separately. Use [the worksheet](crud-pilot.csv) once per document. Record failures even when a run never completes.
5. Calculate each completed pair's saving as 100 × (1 − kit seconds / manual seconds). Report the median paired saving, total time for each method, completion counts, flagged losses, missed losses and blockers. Report incomplete pairs separately. Never treat missing times as zero.
6. Proposed adoption threshold from the review — all 20 complete, median paired saving at least 50%, zero unflagged losses and no unresolved blocking defects. Show slow outliers and corrected losses. This threshold is a pilot decision, not an advertised result or throughput guarantee.

## After the pilot

Share the same import contract with browser, CLI and agent workflows. Next validate a bidirectional Plate adapter against real custom blocks, then verify retryable bulk drafts and compact per-file receipts. Keep optional editorial suggestions, re-import merging, additional formats and channel exports separate from this pilot.

Before a public release, the owner chooses a license and reviews bundled rights. Verify production permissions, tenancy, deployment and rollback, obtain independent security review and run the separate load tests in the roadmap. A successful single-site pilot does not certify those properties.
