import json
import unittest
from pathlib import Path

from plan import closure, inspect_bundle, validate_document


class Profiles(unittest.TestCase):
    def setUp(self):
        self.r = json.loads(Path("registry.json").read_text())
        self.doc = json.loads(Path("examples/document.json").read_text())

    def test_partial_archive(self):
        result = inspect_bundle(self.r, "editor-word", ["browser-import", "editor"])
        self.assertEqual(
            result["missing"], ["browser-docx", "editorjs-bridge", "schema"]
        )
        self.assertEqual(
            result["required"],
            ["schema", "browser-docx", "editor", "browser-import", "editorjs-bridge"],
        )
        self.assertFalse(result["installable"])
        self.assertIn("browser-docx", result["unreleased"])

    def test_isolation(self):
        self.assertEqual(closure(self.r, ["editor"]), ["schema", "editor"])
        self.assertEqual(closure(self.r, ["posting-skill"]), ["posting-skill"])
        with self.assertRaisesRegex(ValueError, "unknown profile"):
            inspect_bundle(self.r, "bad", [])

    def test_bad_registry(self):
        self.r["components"]["schema"]["requires"] = ["editor"]
        with self.assertRaisesRegex(ValueError, "editor -> schema -> editor"):
            closure(self.r, ["editor"])
        with self.assertRaisesRegex(ValueError, "missing component"):
            closure(self.r, ["extra"])

    def test_references(self):
        validate_document(self.doc)
        self.doc["blocks"].append(self.doc["blocks"][0])
        with self.assertRaisesRegex(ValueError, "duplicate block"):
            validate_document(self.doc)
        self.doc["blocks"].pop()
        self.doc["assets"] = []
        with self.assertRaisesRegex(ValueError, "unknown asset"):
            validate_document(self.doc)

    def test_opaque(self):
        self.doc["blocks"] = [
            {
                "id": "z",
                "type": "opaque",
                "data": {
                    "sourceType": "vendor.widget",
                    "encoding": "json",
                    "payload": '{"topic":1}',
                    "text": "Fallback",
                },
            }
        ]
        validate_document(self.doc)
        self.doc["blocks"][0]["data"]["payload"] = "{"
        with self.assertRaisesRegex(ValueError, "invalid opaque"):
            validate_document(self.doc)
