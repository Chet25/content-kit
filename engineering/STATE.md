# 1.0.0-rc.3 handoff

Registered tools with a create function now appear in the insertion menu. HTML fields require a validator. See docs/embed.md for the storage format and sanitizer requirements. The earlier converter rejected custom venue data as an unsupported tool version. checks/field.cjs now exercises insertion, editing, native form submission, reopening, missing registrations and invalid data in Chromium.

# 1.0.0-rc.2 handoff

The HTML field and browser core are in editor-word.zip. Checks in checks/field.cjs, checks/crud.cjs and checks/core.cjs exercise native form behavior, an ephemeral loopback HTTP test host and both converters against the five synthetic fixtures. The field test initially rejected a textarea, then caught unacknowledged warnings passing submit. The core test initially reported three differences across two fixtures. The Word reader now handles inherited formatting and the Python converter preserves structural empty cells without reporting a dropped paragraph. The early local DevByChetan trials were removed after testing. The HTTP test uses an in-memory record with fixed expected content, not a deployed CMS. No real-team speed or loss rate has been measured. See engineering/crud-pilot.md in the source tree.

# 1.0.0-rc.1 handoff

The editor-word distribution includes a single embeddable script and the integration skill. Rebuild with python tools/build.py and run node checks/slot.cjs. The first test failed because the script was absent. Browser verification covers two mounts, replacement, Word images, history, rejected import and teardown. The separate DevByChetan native trial uses the existing admin, autosave, commit, publish and article routes with local PostgreSQL and test substitutes for Supabase access, media storage and authentication. This is local integration evidence. Production authorization, other CMS platforms, load and independent review remain open.

# 0.3.0-rc.2 handoff

The desk now uses contextual block insertion, six-dot settings, drag reordering and a floating selection toolbar. See docs/browser.md. Run node checks/blocks.cjs dist/desk.html after building. The standalone desk exports files. Save draft, Ctrl+S, conflict checks and live reader updates are host features in the separate DevByChetan experiment. That local Astro adapter keeps one IndexedDB draft per browser origin. It does not publish or sync a server database. Chromium desktop and narrow viewport checks do not certify physical touch devices or other browser engines.

# 0.3.0-rc.1 handoff

23 December 2026. The private release candidate includes nine distributions. Start with publisher-kit.zip for non-developers. Verify the archive and keep the extracted folder intact. Use docs/map.md to choose smaller profiles.

- Browser and Python importers recognize styled quotations. The bridge, desk, display renderer and Laravel projection handle quote, code and flat checklist data. Local image insertion, alt edits, undo and ZIP reopen were exercised in Chromium. Full Editor.js binary plugin compatibility is outside this release.
- Independent Sonnet review identified history exhaustion, a stray line break after deletion and unclear local-image export guidance. Chromium regression cases reproduced the first two and verified the fixes and native ZIP message. Missing package files and changed files have local checks.
- See docs/benchmark.md for the 10,000-input run and scope. Earlier entries are historical. Original private files, credentials, active accounts and production databases are excluded from distribution.
- Staging still needs site-specific data mapping, role and retention decisions, real sign-in, proxy configuration, database rollback rehearsal and representative media-heavy load tests. No public license has been selected. The optional Laravel adapter is for one team. No public release, external deployment or production assurance is implied.

# 0.2.1 preview handoff

23 December 2026. Supersedes the device testing notes below.

- Independent Sonnet review of the 0.2 CLI and selected Laravel sources identified replay, pagination and origin handling issues. Regression tests initially failed in all four new cases. The CLI now normalizes HTTPS host case and default ports, reports terminal replay outcomes, paces large reads and rejects missing positions within a page or inconsistent totals.
- The Windows loopback test in checks/https_device.py verified real TLS, Passport polling, two multipart uploads, conversion to one draft, a duplicate receipt and two-page retrieval of 101 jobs including 99 seeded cancellations. A cancelled replay returned the existing job and a nonzero CLI exit. No external site or real account was used. The 10,000-position query test uses simulated replies and time.
- Next steps include real browser consent on an authorized staging host, representative load and fidelity testing, and wider independent review. The existing 1,000-input conversion benchmark does not measure host throughput.

# 0.2 preview handoff

Updated 23 December 2026. Supersedes the 0.1 roadmap below.

- The optional Laravel worker uses a durable table, bounded retries and lease recovery. Two processes on disposable SQLite split 12 identical DOCX inputs and committed one shared draft. Coverage includes ownership, cancellation, stale claims, missing converter recovery and revoked access.
- The optional Passport path is tested in-process with Laravel 13.49 and Passport 13.14. Python client polling and multipart requests use simulated responses. A deployment over real HTTPS, multi-team isolation, grant expiry under load and rollback against a production database remain unverified.
- Chromium checked the queue view with simulated responses, browser data interchange, read-only projection, focus and keyboard reorder, and axe-core on the sample page at 320 and 1280 CSS pixels. Manual assistive technology and other browser engines are pending.
- No Azure policy, public site, real user authentication or production database was changed. No external code review was performed. Next milestones include host-specific staging tests, automated retention, wider fidelity checks and independent review.

# 0.1 preview handoff

Updated 23 December 2026. The repository contains working local import, an offline editor, an agent guide, an optional Laravel adapter, draft contracts and acceptance targets. The earlier design archive remains separate. No production data was uploaded to Azure and no live CMS was modified.

## Evidence

- The Python suite covers the ZIP reader, XML handling, converter, image references, inline runs, numbering, merged tables, captions, notes, revision handling, deterministic archives, batch receipts, component graph and packaging. The four initial corpus articles produced the same ZIP digests on local Windows and Azure Ubuntu.
- Chromium exercised a local HTML file, JSON, DOCX, ZIP, headings, lists, marks, media, custom rendering, history, failed import recovery, narrow viewport, download, reopening, offline operation and batch ZIP contents. No Firefox, Safari, Edge, assistive technology or mobile-device validation yet.
- Three private source documents were processed on the local machine only. The Python path produced 92, 89 and 103 blocks, with 1, 0 and 1 images respectively. Comparing ordered text from body runs after removing whitespace gave equal strings for each document. The direct browser path returned the same counts. These checks do not establish full fidelity. Original files are intentionally absent.
- Laravel tests exercised an in-memory SQLite database with simulated writer and reviewer identities, including uploads of Python and browser bundles. The three private conversions were accepted in isolated local checks. No real login, live database, production load or public publishing test.
- The personal Claude workers wrote independent test suites before reaching the subscription limit. The coordinator implemented and verified the runtime. No additional Claude profile or API billing was used.

## Reproducible workload

On the 4-vCPU Azure development VM running Ubuntu 24.04 and Python 3.12.3, a single run of checks/benchmark.py took **78.81 seconds** for the conversion step. All 930 unique synthetic 3,000-word files succeeded. Fifty byte duplicates were skipped and 20 malformed files failed as expected. Every successful ZIP passed its CRC check and contained 100 paragraphs totaling 3,000 words. The reported child-process peak was 23,976 KiB. An 8 GiB per-process virtual memory limit was applied through ulimit. This is not an aggregate machine memory cap.

The timer excludes dataset generation, output verification, upload, queueing, review and publication. Input has no embedded media. A preliminary run exposed a fixture generator bug and was discarded. The script now requires 930 distinct body hashes. Rerun on Linux from the source root using:

    (ulimit -v 8388608 && python3 checks/benchmark.py)

Do not extrapolate a daily publishing capacity. The planned producer, high-media, interrupted queue and sustained-load test sets are pending.

## Next work

1. Expand the fidelity corpus with approved producer exports, unsupported relationships, complex lists and image-heavy samples. Resolve differences between browser and Python imports. Verify custom mapping and source retention policy.
2. Add host-side batch orchestration and workspace isolation. Validate concurrency, DB selection, audit retention, migration and restore on a disposable host. Keep the preview adapter for small trusted teams.
3. Add standards-based self-hosted device grants only after choosing and evaluating a maintained library. The current preview requires browser login.
4. Test accessibility, editor selection and rich clipboard behaviour. Complete standalone renderer and Editor.js bridge. Publish a compatibility matrix and obtain independent review and license approval before external distribution.

See roadmap.md for the target release gates. A green preview check does not waive any gate.
