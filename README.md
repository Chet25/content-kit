# Content toolkit · 1.0 release candidate 2

Convert existing Word articles into reviewable blocks and image bundles. Use the offline browser desk or the Python CLI. The optional Laravel adapter accepts individual bundles and queued uploads with human review. Self-hosted device pairing is opt-in. No paid model, agent, CMS or network connection is required for local conversion.

![Document desk example](desk-preview.png)

## Downloads

[Get the RC2 pre-release](https://github.com/Chet25/content-kit/releases/tag/v1.0.0-rc.2) and verify your download against **SHA256SUMS**. Choose **publisher-kit.zip** for offline editing, **editor-word.zip** for an existing site or **converter.zip** for Python.

## Updating an existing site

Extract **editor-word.zip** and choose the smallest integration for your existing site.

| Current editor | Use | First step |
|---|---|---|
| HTML textarea in a form | content-kit.js | `ContentKit.mount("#body", { format: "html" })` |
| Existing rich editor | content-core.js and its TypeScript declarations | `await ContentCore.parseDocx(file)` |
| Structured block field | content-kit.js | Mount into an empty container with the host's document value |

Read [mounting, media and saving](docs/embed.md) for supported markup, image upload callbacks, host responsibilities and fallback behavior. Keep plain-text fields escaped until the reader explicitly supports rich content.

Give the implementing agent this source tree and the [integration skill](skills/integrate-content-kit/SKILL.md). It traces the current writer, storage and reader paths before choosing an adapter. The [acceptance scenarios](skills/integrate-content-kit/references/scenarios.md) cover common host architectures and document fidelity.

> Add Word import to my existing blog. Follow skills/integrate-content-kit/SKILL.md and show me how to test the result locally.

## One download for a publisher

Give the publisher **publisher-kit.zip**. Extract it first. Open desk.html to work offline, or give a file-capable agent the extracted folder and the following instruction.

> Read START-HERE.md and skills/post-content/SKILL.md. Check which tools you actually have. Convert one sample locally without changing the wording. Report missing features and show me the receipt. Stop before upload.

For an authorized upload, identify the site and the intended action separately. Sign in on the site yourself. An agent without a shell can use a browser or hand the same instructions to a human. A chat with no file access cannot install the kit. The package contains no site credentials.

The [component map](docs/map.md) explains the smaller packages. The [benchmark](docs/benchmark.md) covers up to 10,000 synthetic inputs. See [what was tested](engineering/STATE.md) before adopting a host integration.

## Start with one file

**No terminal** — open [web/index.html](web/index.html) in Chromium from a local checkout. In the downloadable Word or publisher ZIP, extract the files and open desk.html. Use Open file and try [the inline image sample](fixtures/image-inline.docx). Compare with the original. Download ZIP, reopen the ZIP, and check both text and image. For multiple articles use More (...) then Choose DOCX files and download the batch ZIP. Extract the outer archive before reviewing its contents.

**Python 3.10+** — from the repository root run

    python kit/import_docx.py fixtures --out articles
    python kit/import_docx.py incoming --out articles > receipts.jsonl

Open an article ZIP in the desk. No pip packages are needed to convert. Start with synthetic documents or trusted originals. Keep originals. The browser and Python importers differ in coverage. The Python converter currently handles more complex content.

## Pick the smallest package

| Goal | Download | Start |
|---|---|---|
| Hand one folder to an SEO or posting team | publisher-kit.zip | [Publisher workflow](docs/operations.md) |
| Open JSON and content bundles | editor-only.zip | [Browser desk](docs/browser.md) |
| Convert Word files in a browser | editor-word.zip | [Browser desk](docs/browser.md) |
| Give instructions and tools to a posting agent | posting.zip | [Posting skill](skills/post-content/SKILL.md) |
| Convert DOCX files from a terminal | converter.zip | [CLI and recovery](docs/converter.md) |
| Render published blocks | renderer.zip | [Read-only display](docs/interchange.md) |
| Convert Editor.js JSON | editorjs-bridge.zip | [Interchange](docs/interchange.md) |
| Pair a terminal with a configured host | paired-cli.zip | [Device workflow](docs/device.md) |
| Queue files and review on Laravel | laravel-adapter.zip | [Host setup](integrations/laravel/README.md) |

[Dependency map](docs/map.md) · [Agent entry point](AGENTS.md) · [Publisher fallback guide](docs/operations.md) · [Verification record](engineering/STATE.md)

A successful conversion is local. Posting requires a website integration, an authenticated writer, and separate approval. Nothing is automatically sent to a site or model. The Laravel adapter is a single-team staging example. See [queue setup and recovery](docs/queue.md). Keep it separate from the older Laravel prototype.

## Developer checks

Before publishing, run the [independent download checks](checks/release/README.md).
The release workflow builds twice, tests the packaged downloads in a separate
job and reports a combined `release-ready` result. It never publishes a release.

    python plan.py editor-word --have schema editor
    python tools/build.py
    uv run --no-project --with jsonschema==4.25.1 python -m unittest discover -s tests
    node checks/core.cjs
    node checks/field.cjs
    node checks/crud.cjs
    node checks/slot.cjs
    node checks/browser.cjs dist/desk.html
    node checks/batch.cjs dist/desk.html
    node checks/bridge.cjs dist/desk.html
    node checks/blocks.cjs dist/desk.html
    node checks/tools.cjs dist/desk.html
    node checks/render.cjs
    node checks/access.cjs dist/desk.html

The planner only checks declared component IDs. Verify bundle.json file digests and compare the archive hash with a trusted release digest. The build command uses the Python standard library and writes to dist/. The accessibility check adds axe-core as a test dependency. Browser tests require Playwright with Chromium and Python available as python (or set PYTHON). Rebuilding fixtures uses python-docx 1.2.0. The Laravel smoke test needs a host Composer autoloader. The Linux benchmark is checks/benchmark.py. Only developers need these test dependencies.

## Scope

[Document schema](contracts/document.schema.json) · [Decisions](docs/decisions.md) · [Roadmap](engineering/roadmap.md)

The specs describe target behaviour, including unfinished features. Read the verification record for implemented coverage. Full Editor.js tool parity, sustained production queue benchmarks, live CMS adapters beyond the session example, production security review and cross-browser accessibility certification remain open.

## License

Content Kit is available under the [MIT License](LICENSE). Copyright (c) 2026 Chet25.
