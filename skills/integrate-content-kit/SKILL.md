---
name: integrate-content-kit
description: Add Content Kit capabilities to an existing website or CMS while preserving its editing, storage, access and publishing workflows. Use for developer integration or planning. For posting content to an already configured site, use post-content.
---

# Integrate Content Kit into an existing site

Follow the checkpoints in order. Use the host's conventions for code, framework, naming, tests, storage and UI. Keep an existing route, component or schema unchanged when it already satisfies the requirement. A checkpoint can be satisfied by existing behavior plus evidence. For a planning request, inspect and propose the tests, then stop before editing the host.

Keep a short working record. A table in your task notes is enough. For each checkpoint record **verified**, **partial**, **blocked** or **out of scope**, with a file, command or observation. Return to an earlier decision when later evidence contradicts it. Carry on with independent steps when one dependency is unavailable.

Read docs/embed.md before choosing an integration. If the CMS already stores sanitized HTML and has a native form, try HTML textarea mode on a disposable record first. If the field is escaped plain text, preserve the current behavior until a rich-content migration is agreed. For Word import into an existing rich editor, use content-core.js with its TypeScript declarations, map the typed output and warnings into native blocks, and keep the current editor. For an editor swap, choose the widget. Use editor-word.zip or build dist/content-kit.js from source. Mount into the current body field and leave title, draft identity, permissions and publication with the host. Reject lossy imports before replacing a draft. Verify the host can reopen previously saved content before switching the default.

## Suggest reusable blocks

Inspect the site's existing content and templates. When a block has repeated fields, special presentation or editing rules, suggest a custom tool and name its fields. For example, an event card might include a venue, date and booking link. Keep ordinary prose in the built-in tools. Check for an existing native block first.

Follow the custom tool example in docs/embed.md. Plan insertion, validation, keyboard editing, preview and reader rendering together. Test a disposable draft through save, reload, edit and save again, including the host sanitizer. Preserve old posts and flag any required storage changes before adoption.

## 1. Establish the outcome and baseline

Translate the request into an action a real user can perform. Identify the entry point, actor, expected saved state, and where the result should appear. Distinguish adding import, replacing an editor, adding agent access and changing publication. Scope the work to the requested capabilities.

For example, a writer opens the existing post editor, imports a Word file, saves a draft, reopens it, and previews it in the site's article template. The published article remains unchanged until the site's normal approval and release process completes.

Inspect repository instructions and working changes. Use disposable data. Capture an existing post and an ordinary manual edit as controls. Record baseline test failures. Preserve unrelated changes. Do not change a live database, publish, deploy or send private files to another service without authorization.

**Proceed when** you can describe success and identify at least one existing behavior that must remain intact.

## 2. Trace one existing post in both directions

Start broad enough to find the active application, then follow one real post through its code. Check which routes are actually mounted, especially when old and new editors coexist.

- Follow the writer from the admin URL through the editor, form or client state, request payload, permission checks, validation, service, persistence, revision and media records.
- Follow the reader from the public URL and route parameters through lookup, visibility, stored version, transformation, template, component loop and CSS. Find when HTML is produced and how caches refresh.
- Find the preview, publish and rollback paths. Identify what is authoritative for an editable draft and what is authoritative for a public read. They may differ.
- Locate any existing machine-facing API and trace it separately. Identify how the site resolves users, workspaces and permitted actions before choosing an integration point.

Use concrete paths and symbols. Static sites can trace source files, front matter, build and deployment instead of a database. For multiple apps, establish which one owns each operation.

**Proceed when** you can predict which existing record or file changes on save, which stays unchanged and how the correct article is selected on read.

## 3. Inspect the kit and compare the contracts

Read README.md, registry.json and docs/map.md when available. In a download check START-HERE.md and bundle.json. Inspect the actual parser output, document schema, assets and warnings. For posting, compare the publisher skill with the actual host API. Use a small known fixture. Keep private source text out of agent logs.

Fill only the relevant rows of this mapping with real names and values.

| Concern | Kit input | Host field or function | Decision and test |
|---|---|---|---|
| Title and routing | Title, headings | Title, slug, post ID | Preserve identity on edit |
| Body | Blocks, runs, marks | Native editor nodes, markup or source files | Map both save and reopen |
| Media | Asset ID, bytes, alt, caption | Upload service and durable references | Reload without local files |
| Lifecycle | Request and receipt | Actor, revision, review state | Match permissions and state |
| Reader | Expected semantics | Preview and public projection | Compare structure and visibility |

Choose **reuse**, **translate**, **extend** or **flag unsupported** for each mismatch. Prefer a single translation boundary. A native rich-text editor can keep its own document type. A request for editor replacement can change the UI while preserving the host's read/write contracts. Never silently drop unsupported data or invent missing article content.

**Proceed when** each required field has a destination, a source of truth and a known outcome when it cannot be represented.

## 4. Decide the smallest compatible change

Choose how to implement the mappings. Reuse business services for existing validation, permissions, versions, media and side effects. Add an endpoint only if a client needs a capability the host cannot already expose. Keep authorization on the server for server-backed writes. Separate permission to import, edit, submit, approve and publish.

Document the migration, access, verification and rollback plan before host changes. If no migration is needed, say why. If storage must evolve, prefer additive changes and compatible readers before new writers. Define what happens to posts created during rollout if the change is reverted.

A local-only constraint changes the test environment. Use the host's test database, fixtures or substitutes at the external service boundary. Keep the existing application path exercised. A separate editor, parallel store or unrelated preview route is a standalone demonstration unless the user explicitly requested that architecture.

**Proceed when** you can explain which layers will change, which will be reused, and how to reverse the change without losing edits. Ask only about unresolved decisions that materially change scope, data ownership, public behavior or permissions.

## 5. Write the failing acceptance case

Use the host's test runner. Start with one representative post and one legacy post. Derive expected structure from the original document independently of the parser being tested. For a new feature, run the test and confirm it fails for the intended missing behavior. If it already passes, preserve that path and test the remaining gap.

Use the [scenario guide](references/scenarios.md) to select cases relevant to this site. Cover both allowed and denied actions whenever access changes.

**Proceed when** the test would fail if an implementation saved only to a different editor or storage path.

## 6. Implement one complete path, then expand

Connect one small article through import, native editing, normal save, independent reload and the real reader template. Verify the result before adding richer blocks, batch processing or more clients. Keep one consistent mapping across entry points. Preserve CSS and existing components wherever possible.

Handle errors before exposing the action broadly. A failed import must leave the previous working draft recoverable. A stale save must not replace a newer revision. If a skill or script is involved, check its documented request, response, limits and retry behavior against the implementation. Changing the controller without updating the client leaves the path incomplete.

**Proceed when** a second authorized session or independent host read can recover the saved content from the intended source of truth. For file-based systems verify a clean rebuild from the saved source.

## 7. Verify and hand off

Compare the original, parsed document, reopened draft, rendered preview and public projection in the test environment. Locate the first stage where each discrepancy appears. Verify older posts still render and edit. Run the relevant baseline tests again. Exercise rollback on disposable data where storage changed.

Report the exact manual route and steps, changed files, commands and outcomes, known losses, blocked checks, and any migration or rollback instructions. Distinguish a local demonstration, a tested host integration and a deployment. Never claim a later stage on evidence from an earlier one.
