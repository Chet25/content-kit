from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest
import zipfile

from tools.build import build


class BundleTests(unittest.TestCase):
    def test_integrity(self):
        from tools.verify import inspect_folder

        with TemporaryDirectory() as tmp:
            dest = Path(tmp)
            build(dest)
            root = dest / "publisher-kit"
            with zipfile.ZipFile(dest / "publisher-kit.zip") as archive:
                archive.extractall(root)
            self.assertEqual(inspect_folder(root), [])
            (root / "kit/converter.py").unlink()
            (root / "desk.html").write_text("incomplete")
            self.assertEqual(
                inspect_folder(root),
                ["changed: desk.html", "missing: kit/converter.py"],
            )
            (root / "bundle.json").unlink()
            self.assertEqual(inspect_folder(root), ["missing: bundle.json"])

    def test_profiles(self):
        with TemporaryDirectory() as tmp:
            dest = Path(tmp)
            build(dest)
            for name in [
                "editor-only",
                "editor-word",
                "converter",
                "posting",
                "publisher-kit",
                "laravel-adapter",
                "paired-cli",
                "renderer",
                "editorjs-bridge",
            ]:
                with (
                    self.subTest(name=name),
                    zipfile.ZipFile(dest / (name + ".zip")) as bundle,
                ):
                    self.assertIsNone(bundle.testzip())
                    for item in bundle.infolist():
                        self.assertEqual(item.compress_type, zipfile.ZIP_STORED)
                        self.assertEqual(item.create_system, 3)
                    header = bundle.read("START-HERE.md").decode().splitlines()[0]
                    manifest = json.loads(bundle.read("bundle.json"))
                    self.assertEqual(header, f"# {name} - {manifest['version']}")
                    self.assertEqual(bundle.read("LICENSE"), Path("LICENSE").read_text(encoding="utf8").encode())
                    self.assertIn("START-HERE.md", manifest["files"])
                    self.assertEqual(manifest["contracts"]["document"], "1.0")
                    self.assertEqual(
                        set(manifest["components"]), set(manifest["dependencies"])
                    )
                    for component, entry in manifest["dependencies"].items():
                        self.assertTrue(
                            set(entry["requires"]) <= set(manifest["components"])
                        )
                    for path in manifest["files"]:
                        self.assertEqual(
                            manifest["bytes"][path], len(bundle.read(path))
                        )
                    for path, digest in manifest["files"].items():
                        self.assertEqual(sha256(bundle.read(path)).hexdigest(), digest)
                    if name == "renderer":
                        self.assertIn("web/renderer.js", manifest["files"])
                        self.assertNotIn("desk.html", manifest["files"])
                    if name == "editorjs-bridge":
                        self.assertIn("web/bridge.js", manifest["files"])
                        self.assertNotIn("desk.html", manifest["files"])
                    if name in ("editor-only", "editor-word"):
                        page = bundle.read("desk.html")
                        self.assertNotIn(b"<script src=", page)
                        self.assertEqual(
                            b"async function readWord(" in page, name == "editor-word"
                        )
                        self.assertFalse(
                            any(p.endswith(".py") for p in bundle.namelist())
                        )
                    if name == "editor-word":
                        self.assertEqual(bundle.read("content-kit.js"), (dest / "content-kit.js").read_bytes())
                        for file in ("content-core.js", "content-core.d.ts"):
                            self.assertEqual(bundle.read(file), (dest / file).read_bytes())
                        self.assertNotIn(b"ContentDesk", bundle.read("content-core.js"))
                        self.assertIn("docs/embed.md", manifest["files"])
                        self.assertIn("skills/integrate-content-kit/SKILL.md", manifest["files"])
                    if name == "paired-cli":
                        self.assertIn("kit/device.py", manifest["files"])
                    if name == "converter":
                        self.assertNotIn("kit/device.py", manifest["files"])
                        self.assertIn("kit/import_docx.py", manifest["files"])
                    if name == "publisher-kit":
                        for entry in [
                            "desk.html",
                            "skills/post-content/SKILL.md",
                            "kit/device.py",
                            "kit/import_docx.py",
                            "kit/package.py",
                            "kit/converter.py",
                            "docs/device.md",
                            "docs/converter.md",
                            "fixtures/tools.json",
                            "fixtures/image-inline.docx",
                        ]:
                            self.assertIn(entry, manifest["files"])
                        self.assertFalse(
                            any(p.endswith(".php") for p in bundle.namelist())
                        )
                    if name == "posting":
                        self.assertIn("skills/post-content/SKILL.md", manifest["files"])
                    if name == "laravel-adapter":
                        self.assertIn("kit/host_worker.py", manifest["files"])
                        self.assertIn(
                            "integrations/laravel/composer.json", manifest["files"]
                        )
                    for path in bundle.namelist():
                        self.assertNotIn("__pycache__", path)
                        self.assertNotIn(".env", path)
                        self.assertNotIn("..", Path(path).parts)
