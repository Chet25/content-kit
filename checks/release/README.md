# Checking a release candidate

Treat a missing, cancelled or failing `release-ready` result as incomplete.
Check the workflow run for the exact commit and version being released.
Use the files inside that run's `candidate` artifact, including SHA256SUMS.
Do not rebuild the ZIPs after testing. Neither the artifact name nor a passing
workflow prevents someone from manually publishing different files.

## Run locally

Use Python 3.10 or later, Node 22 and Playwright with Chromium. The build step
needs the repository. The acceptance checks need only this directory, the five
DOCX inputs in fixtures, the release files and the test runtimes. Start with
an empty output directory. Run from the repository root.

```sh
python tools/build.py
npm install --no-save playwright@1.56.1
./node_modules/.bin/playwright install chromium
python checks/release/controls.py
python checks/release/gate.py dist fixtures 1.0.0-rc.2
```

The version is an independent expectation. Update the workflow's VERSION and
the command above when preparing a new release. A tag must match vVERSION.

## What a pass means

- Two builds on one runner produced identical files. This does not establish
  reproducibility across operating systems or authenticate the author.
- All nine ZIPs contain required entry points. The file lists, sizes, digests,
  versions and standalone browser files agree. The checks reject unsafe paths,
  duplicates and unlisted content.
- The converter and publisher CLI each run from a fresh extraction. A bad
  document in a batch must leave no output for that input. Valid neighbors
  must succeed. Duplicates, repeat runs and conflicting output are checked.
- The browser reads the extracted editor-word core with external requests
  blocked. Each parser is assessed against the same written expectations.
  Those cover text order, Unicode, marks, warnings, list types, table spans,
  image bytes and alt text. The sixth input is hand-written OOXML and tests
  repeated paragraphs and literal markup. The browser also checks HTML escaping.
- The separate regression job runs the source tests and Chromium checks.
  This workflow does not exercise live CMS installations, the Laravel runtime,
  other browser engines or representative private drafts.

## Keeping the tests independent

Write down expected content from the original document before inspecting parser
output. Never regenerate expected values from a conversion or use agreement
between the parsers as evidence of fidelity. For a regression, keep a small
shareable document and demonstrate failure on the previous implementation.
Review changes to expected values, fixtures and the workflow separately from
the implementation. Those files share the same repository and can change in
the same pull request.

Run controls first. They include a valid sample, a missing entry point with
recomputed hashes, an unexpected file, a parent path, a stale version, altered
bytes and a one-character deletion at the end of a long article. If a control
stops detecting its fault, fix the test before trusting its result.
