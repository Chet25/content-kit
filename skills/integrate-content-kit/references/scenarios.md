# Choosing acceptance tests

Select the rows that match the host and the requested feature. Keep the first test small enough to show exactly where the content changed.

## A comparison that catches silent loss

1. Make a disposable Word fixture. Use a title, two different heading levels, a repeated heading, a paragraph with a bold phrase, a link, a line break, a list, a table and an inline image with known alt text. Include an accented word and a non-Latin word. Keep a hand-checked expected outline beside it. Do not generate the expectation from the converter.
2. Compare the parser output to that outline. Check text in order and meaningful whitespace, heading levels, run boundaries where formatting changes, link destinations, list nesting, table coordinates and spans, image placement, alt text and captions. Compare visible meaning across formats. Internal node IDs may legitimately differ.
3. Change one distinctive phrase through the existing editor. Save, then fetch through the normal read service in a separate authorized context. Verify identity, revision, media references, the single intended edit and all untouched fields. Verify that the old public version still serves while the draft is pending.
4. Open the actual preview template. Compare its article body to the expected outline plus the edit. Scope assertions to the article so navigation and related content do not distort counts. Check actual heading tags, distinct anchors, list type, table cells, link targets, loaded image dimensions and accessible descriptions. If the template supplies the H1, map the title once. A second, distinct source heading must never vanish silently.
5. In a disposable publishing environment, complete the normal approval process. Request the real permalink in a fresh reader context and verify the expected version. For a server-rendered or static site also inspect the response before JavaScript runs. For a client-rendered site inspect the hydrated result and its data source. Compare desktop and narrow layouts with an existing post. Verify metadata and feed updates only where the site provides them.
6. Reopen and render the legacy control post. Compare its URL, visibility, content and presentation to baseline. Reverting a feature flag or reader must leave new data readable or provide a documented recovery path.

If a stage cannot run, record that boundary explicitly. A converter round trip can pass even when both directions lose the same content.

## Branches to consider

| Existing situation | Approach | Observable check |
|---|---|---|
| Native block editor | Translate into supported native nodes at import | Existing editor can open, edit, undo and save the imported post |
| HTML or Markdown storage | Use the host's serializer and rendering rules | Persisted markup survives reopen and the normal rendering pipeline |
| Static or Git-backed blog | Produce normal content files and media in a test checkout | A clean build resolves slug, assets, links and front matter |
| Headless CMS with separate frontend | Trace API version, filters, projections and client fetches | The real client receives all required fields and the draft remains private |
| Multiple locales or tenants | Resolve the destination with the host's scope rules | Identical slugs in different scopes select the correct records |
| Legacy content or schema upgrade | Read old and new shapes before migrating writers | Old drafts remain editable and a second migration run does not duplicate data |
| Missing media or unsupported tool | Preserve recoverable source and surface a specific warning | No silent omission or broken public reference |
| Media uploaded before draft failure | Use the existing staging or cleanup policy | Retry reuses valid assets and leaves unrelated media intact |
| Multiple writers or stale tabs | Use the host's revision checks | A stale write is rejected and its unsaved changes can be recovered |
| No machine-facing API | Start with a signed-in browser if that meets the request | A writer can submit, while approval still needs the correct role |
| Separate agent client | Reuse host-supported scoped authorization and the same business service | Scope, expiry, revocation and actor attribution behave consistently |
| Batch uploads | Reconcile per-file IDs and outcomes after retry | An interrupted run resumes without duplicate posts or false successes |
| Scheduled publication or cache | Use the host's scheduler and invalidation path | Old content remains until release, then the correct version appears everywhere expected |
| Missing dependencies or no shell | Check the manifest and select an available supported path | Missing components are named and the agent stops before an unsupported action |

## Minimal implementation record

Keep this in normal task notes or the host's preferred change description. Reuse existing project documents when they already answer a question.

- Requested user action and current entry point
- Existing write path and public read path, with file names or symbols
- Canonical draft and public representations
- Mapping decisions and unsupported features
- Permissions, schema impact and rollback
- Failing case, passing case, legacy control and remaining gaps
- Manual check with an actual route and a disposable fixture
