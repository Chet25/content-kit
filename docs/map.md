# Component map

Start with publisher-kit for a single handoff to a posting team. The release candidate also includes editor-only, editor-word, posting, converter, renderer, editorjs-bridge, paired-cli and laravel-adapter. Other profiles are design targets. The posting ZIP includes the Word desk so publishers without a shell can convert. The adapter ZIP also includes the desk.

Arrows mean “requires”. Dotted edges are optional. Names match registry.json. The graph omits platform services, which are listed below.

```mermaid
flowchart LR
  editor --> schema
  renderer --> schema
  editorjs-bridge --> schema
  browser-import --> browser-docx
  browser-import --> editor
  browser-docx --> schema
  cli --> python-docx
  python-docx --> schema
  batch --> publisher
  laravel --> publisher
  publisher --> schema
  pairing --> schema
  publisher -.-> pairing
  laravel -.-> batch
  batch -.-> python-docx
  posting-skill -.-> browser-import
  posting-skill -.-> publisher
  posting-skill -.-> cli
```

| If the user asks for | Profile | External requirements |
|---|---|---|
| One publisher folder for agents and people | publisher-kit | Chromium for offline use. Python 3.10+ only for CLI features. Configured host only for uploads |
| Standalone rendering | renderer | DOM-capable browser |
| Data conversion | editorjs-bridge | Browser DOM, no editor runtime |
| Local block editor and standard tools | editor-only | Browser with ES modules, local or hosted static files |
| Import Word into existing rich editors | editor-word | content-core.js, a browser and a native block mapper |
| Embed the editor in a host form | editor-word | [Mount content-kit.js](embed.md) and connect host saves |
| Edit Word documents without Python | editor-word | Chromium with ZIP deflate and XML APIs |
| Convert DOCX into files without a CMS | converter | Python environment on a machine the user controls |
| Post to an already integrated site | posting | Agent with a signed-in browser or authorized connector, or a human operating the form |
| Queue thousands of files | bulk | Host identity, storage, worker queue and a Python runtime on the host |
| Laravel session adapter | laravel-adapter | Host session, database and scheduled worker. Optional Python conversion and Passport pairing |
| Future Laravel queue | laravel-browser | Host session, CSRF, authorized writer and reviewer, database, media and queue |
| Desktop or CLI upload via pairing | paired-cli | Python CLI with an in-memory grant and a configured host |

The posting skill contains instructions. A site must already expose the matching function. The editor includes standard tools and the custom tool API. The distributed desk includes the Editor.js bridge. The parser and renderer are optional. A pure renderer can consume the same JSON on a site with no editing controls.

## Check a download

Each bundle.json lists the included IDs, dependencies, optional peers, runtime, file sizes and SHA-256 digests. Components share the package release version. The content document uses contract 1.0. An optional peer in the dependency list can be absent.

In a trusted publisher-kit extraction, run python tools/verify.py from its root. For another profile use python tools/verify.py PATH_TO_FOLDER from the source checkout. Missing and changed files are named. Without a shell, compare the required files listed in the manifest against the extracted folder. Ask the distributor for a matching complete ZIP if in doubt. A manifest inside the ZIP cannot establish its origin. Compare the archive with SHA256SUMS from a trusted release channel.

## Public distribution targets

One release train initially. A release manifest must record the registry version, exact component versions, supported contract versions, required and optional IDs, relative file paths, asset sizes and SHA-256 values. Distribute a trusted release digest separately. Every ZIP must include the selected closure, START-HERE.md, AGENTS.md, installation and removal steps, local diagnostics and license notices. Never allow parent paths or absolute paths. Verify release origin and integrity before executing scripts. An offline bundle may omit optional peers only. CI extracts each archive in an empty directory with no repository parent or global tools except declared prerequisites.

If the editor-word ZIP lacks browser-docx, identify that exact ID. Offer the matching complete archive or a consented editor-only install. If the schema is missing both profiles are blocked. A missing optional renderer does not block the editor. Never silently download a different major version.
