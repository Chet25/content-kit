"""Build release bundles locally from the reviewed checkout."""

import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def page(word=True):
    html = (ROOT / "web/index.html").read_text(encoding="utf8")
    if not word:
        start = html.index('<hr><p class="micro">Batch conversion')
        end = html.index('<hr><p class="micro">Local preview')
        html = html[:start] + html[end:]
        html = html.replace(".docx,.zip,.json", ".zip,.json").replace(
            "a DOCX, content ZIP", "a content ZIP"
        )
        html = html.replace(
            "For complex documents use the Python converter, then open its ZIP here.",
            "For Word input, use the editor-word profile or convert to ZIP first.",
        )
    html = html.replace(
        '<link rel="stylesheet" href="desk.css">',
        "<style>" + (ROOT / "web/desk.css").read_text(encoding="utf8") + "</style>",
    )

    def inline(match):
        name = match[1]
        if not word and name in ("batch.js", "word.js"):
            return ""
        script = (ROOT / "web" / name).read_text(encoding="utf8")
        return "<script>" + script.replace("</script", "<\\/script") + "</script>"

    return re.sub(r'<script src="([^"]+)"></script>', inline, html).encode()


def core():
    return "\n".join(
        (ROOT / "web" / name).read_text(encoding="utf8")
        for name in ("archive.js", "word.js", "core.js")
    )


def core_script():
    return ("(() => {\n" + core() + "\nwindow.ContentCore = ContentCore;\n})();\n").encode()


def slot():
    source = (ROOT / "web/slot.js").read_text(encoding="utf8")
    source = source.replace("/* CORE */", core()).replace(
        "/* FIELD */", (ROOT / "web/field.js").read_text(encoding="utf8")
    )
    return source.replace('/* DESK */ ""', json.dumps(page().decode())).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def serialize(data):
    return (json.dumps(data, indent=2, sort_keys=True) + "\n").encode()


def build(dest):
    dest.mkdir(exist_ok=True, parents=True)
    registry = json.loads((ROOT / "registry.json").read_text())
    shared = [
        "AGENTS.md",
        "registry.json",
        "docs/map.md",
        "docs/benchmark.md",
        "docs/interchange.md",
        "docs/device.md",
        "docs/queue.md",
        "docs/operations.md",
        "docs/decisions.md",
        "engineering/STATE.md",
        "engineering/roadmap.md",
    ]
    common = shared + [
        "contracts/*.json",
        "examples/*.json",
        "examples/assets/*.png",
        "specs/*.md",
    ]
    packages = {
        "renderer": (
            "Load web/renderer.js on your page. See docs/interchange.md.",
            common + ["web/renderer.js", "docs/interchange.md"],
        ),
        "editorjs-bridge": (
            "Load web/bridge.js in a browser. See docs/interchange.md.",
            common + ["web/bridge.js", "fixtures/editorjs.json", "docs/interchange.md"],
        ),
        "editor-only": (
            "Open desk.html locally in Chromium. Load an article ZIP or document JSON. Save a bundle to preserve images.",
            common + ["docs/browser.md"],
        ),
        "editor-word": (
            "For an existing site start with docs/embed.md and content-kit.js. For offline use open desk.html in Chromium and try fixtures/image-inline.docx.",
            common + ["docs/browser.md", "docs/embed.md", "skills/integrate-content-kit/SKILL.md",
                      "skills/integrate-content-kit/references/*.md", "fixtures/*.docx", "fixtures/checksums.json"],
        ),
        "posting": (
            "Give skills/post-content/SKILL.md to your agent. Follow docs/operations.md if it cannot run tools. The included desk.html opens Word files locally.",
            common
            + [
                "skills/post-content/*",
                "docs/browser.md",
                "fixtures/image-inline.docx",
            ],
        ),
        "converter": (
            "Use Python 3.10+ and run python kit/import_docx.py fixtures --out articles. See docs/converter.md for warnings and retries.",
            common
            + [
                "kit/import_docx.py",
                "kit/package.py",
                "kit/converter.py",
                "fixtures/*.docx",
                "fixtures/checksums.json",
                "docs/converter.md",
            ],
        ),
        "paired-cli": (
            "Read docs/device.md. Use only a configured site and its public client ID.",
            common
            + [
                "kit/device.py",
                "kit/import_docx.py",
                "kit/package.py",
                "kit/converter.py",
                "docs/device.md",
                "docs/converter.md",
            ],
        ),
        "laravel-adapter": (
            "Read integrations/laravel/README.md before making any changes to your host. This preview requires a separate test application.",
            common
            + [
                "integrations/laravel/**/*",
                "kit/host_worker.py",
                "kit/import_docx.py",
                "kit/converter.py",
                "kit/package.py",
                "docs/device.md",
                "docs/converter.md",
                "fixtures/*.docx",
                "docs/browser.md",
                "fixtures/checksums.json",
            ],
        ),
    }
    packages["publisher-kit"] = (
        "Open desk.html in Chromium and try fixtures/image-inline.docx. No setup is needed for offline use. For an agent, keep this folder together and point it to skills/post-content/SKILL.md. If Python is available, see docs/converter.md. For a configured website see docs/device.md. Stop at a local bundle without site authorization.",
        sorted(set(packages["posting"][1] + packages["paired-cli"][1])),
    )
    # Standalone browser downloads must retain the notice outside the ZIPs.
    license_text = (ROOT / "LICENSE").read_text(encoding="utf8").encode()
    banner = b"/*!\n" + license_text + b"*/\n"
    standalone = {
        "desk.html": page() + b"\n<!--\n" + license_text + b"-->\n",
        "content-kit.js": banner + slot(),
        "content-core.js": banner + core_script(),
        "content-core.d.ts": banner + (ROOT / "web/content-core.d.ts").read_bytes(),
    }
    for name, (intro, patterns) in packages.items():
        files = {
            p.relative_to(ROOT).as_posix(): p.read_bytes()
            for pat in patterns
            for p in ROOT.glob(pat)
            if p.is_file()
            and p.suffix
            in {".js", ".css", ".py", ".php", ".json", ".md", ".png", ".docx"}
        }
        if name in (
            "editor-word",
            "editor-only",
            "laravel-adapter",
            "posting",
            "publisher-kit",
            "editorjs-bridge",
        ):
            files["fixtures/tools.json"] = (ROOT / "fixtures/tools.json").read_bytes()
        if name in (
            "editor-word",
            "editor-only",
            "laravel-adapter",
            "posting",
            "publisher-kit",
        ):
            files["desk.html"] = page(False) if name == "editor-only" else standalone["desk.html"]
        if name == "editor-word":
            files.update(standalone)
        if name == "publisher-kit":
            files["tools/verify.py"] = (ROOT / "tools/verify.py").read_bytes()
        files["LICENSE"] = license_text
        files["START-HERE.md"] = (
            f"# {name} - {registry['release']}\n\n"
            + intro
            + "\n\nUse trusted documents. Keep original files and verify results before publishing. Remove the extracted folder to remove standalone tools. Keep saved bundles separately. The Laravel adapter also requires host rollback steps.\n"
        ).encode()
        components = registry["profiles"][name]["includes"]
        manifest = dict(
            profile=name,
            version=registry["release"],
            components=components,
            contracts={"document": "1.0"},
            dependencies={
                k: dict(
                    version=registry["release"],
                    **{
                        field: registry["components"][k][field]
                        for field in ("requires", "optional", "runtime")
                    },
                )
                for k in components
            },
            bytes={k: len(v) for k, v in files.items()},
            files={k: digest(v) for k, v in files.items()},
        )
        files["bundle.json"] = serialize(manifest)
        with zipfile.ZipFile(dest / (name + ".zip"), "w") as z:
            for path, data in sorted(files.items()):
                # Avoid OS-specific ZIP metadata and compressor version differences.
                info = zipfile.ZipInfo(path)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                z.writestr(info, data, compress_type=zipfile.ZIP_STORED)
    for filename, content in standalone.items():
        (dest / filename).write_bytes(content)
    (dest / "SHA256SUMS").write_text(
        "".join(
            digest(p.read_bytes()) + "  " + p.name + "\n"
            for p in [dest / (n + ".zip") for n in packages] + [dest / "desk.html", dest / "content-kit.js", dest / "content-core.js", dest / "content-core.d.ts"]
        ),
        encoding="ascii",
        newline="\n",
    )


if __name__ == "__main__":
    build(ROOT / "dist")
