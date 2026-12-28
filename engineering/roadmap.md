# Delivery gates

For the next pilot, follow [the CRUD CMS acceptance plan](crud-pilot.md). It applies these gates to an existing article form, with a separate path for sites that already have a rich editor.

Each row is a milestone with an exit test. Run failing acceptance tests first. Record test ID, input, expected value, failure cause, passing result and commit. Missing files are valid scaffolding failures only. For actual parser and editor behaviour require assertions against observed output.

| Order | Deliverable | Evidence required |
|---|---|---|
| 0 | Contract and profile design | Reproducible tests and review of open assumptions |
| 1 | Fixture corpus and document conformance | One editable sample, one media case and one opaque round-trip pass on two machines. Include malformed examples, grid geometry and link checks |
| 2 | Local Python DOCX converter | Run ingestion matrix, open output without network, retain image hashes and warnings. A failed file leaves no partial final archive |
| 3 | Renderer and editor | Keyboard, paste, undo, unknown blocks, custom plugin and import/export matrix. Isolated standalone bundle on target browsers |
| 4 | Browser importer and agent guide | Same fixtures as Python. No Python on publisher device. Demonstrate a user with only the profile ZIP and another with only a site URL |
| 5 | Host adapter and review | Laravel session integration, reversible schema change, approval audit, stale revision and idempotency tests. No implicit migration of the prototype |
| 6 | Bulk jobs and recovery | Mixed batch, interruption, cancellation, bounded resource tests, orphan recovery and per-file receipts |
| 7 | Optional device authorization | Self-hosted pairing using existing standards implementation. Confirm denial, expiry, revocation and scope tests |
| 8 | Distribution and release | Verified profile closures, reproducible ZIPs, compatibility table, benchmarks, independent review and license approval |

## Process

Work on isolated branches. One coordinator owns shared schemas. Contract changes require updated fixtures and a compatibility note first. Reviewers replay commands against the merged candidate on a separate branch. Require status checks for tests, graph and archive smoke tests before public release. Never treat a skipped platform as a pass.

Run pure tests for each change. Record benchmark runs separately with CPU and memory constraints, machine type, fixture hashes, OS, runtime, concurrency, sample size and warmup. Report p50, p95, p99, documents per minute, bytes per second, peak RSS, failures, duplicate writes and agent token usage separately for conversion, upload and commit. Increase from 1 to 10, 100 and 1,000 files before the 10,000-file stress run. Use the 8 GB memory constraint specified in the ingestion design even on larger machines and record whether it was enforced.

Verify browser support on current and previous target versions. Record pass, partial, failed or untested for each environment. Test partial bundles, no shell, missing network, expired login and interrupted sessions with a fresh agent lacking project history. Stop on unknown permissions or unsupported dependencies.

## Further work

Add richer tables, list ordering per level, more inline marks, additional standard tools (quotes, code, galleries, embeds, dividers and checklists), Markdown, HTML and site-specific adapters through versioned specs. Editor.js conversion does not imply compatibility with arbitrary plugin binaries. Benchmark and test before advertising parity.
