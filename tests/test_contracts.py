import json
import unittest
from pathlib import Path
from jsonschema import Draft202012Validator as Schema


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


class ContractTests(unittest.TestCase):
    def test_document(self):
        schema = read("contracts/document.schema.json")
        Schema.check_schema(schema)
        v = Schema(schema)
        doc = read("examples/document.json")
        v.validate(doc)
        for patch in (
            {"version": "2.0"},
            {"title": ""},
            {"blocks": []},
            {
                "assets": [
                    {"id": "i", "path": "../photo.png", "mime": "image/png", "alt": ""}
                ]
            },
        ):
            self.assertFalse(v.is_valid(doc | patch), patch)
        for kind, data in [
            ("paragraph", {"runs": [{"text": "x", "href": "javascript:void(0)"}]}),
            ("heading", {"level": 7, "runs": [{"text": "x"}]}),
            ("paragraph", {"runs": [{"text": "x", "marks": ["invalid"]}]}),
            ("image", {"url": "https://example.org"}),
            ("unknown", {}),
            ("table", {"rows": [[]]}),
        ]:
            block = {"id": "x", "type": kind, "data": data}
            self.assertFalse(v.is_valid(doc | {"blocks": [block]}), kind)

    def test_graph(self):
        reg = read("registry.json")
        components = reg["components"]

        def resolve(key, path=()):
            self.assertNotIn(key, path)
            node = components[key]
            self.assertTrue(Path(node["spec"]).is_file())
            for dep in node["optional"]:
                self.assertIn(dep, components)
            result = {key}
            for dep in node["requires"]:
                result.update(resolve(dep, path + (key,)))
            return result

        for key in components:
            resolve(key)
        for name, profile in reg["profiles"].items():
            actual = set().union(*(resolve(root) for root in profile["roots"]))
            self.assertEqual(sorted(actual), profile["includes"], name)
            self.assertFalse(actual.intersection(profile["excludes"]), name)
        self.assertEqual(resolve("editor"), {"editor", "schema"})
        self.assertNotIn("editor", resolve("batch"))
        self.assertNotIn("python-docx", resolve("browser-import"))

    def test_jobs(self):
        schema = read("contracts/receipt.schema.json")
        Schema.check_schema(schema)
        v = Schema(schema)
        done = read("examples/receipt.json")
        v.validate(done)
        for patch in ({"state": "published"}, {"draftId": None}, {"state": "unknown"}):
            self.assertFalse(v.is_valid(done | patch))
        self.assertTrue(v.is_valid({"jobId": "j", "state": "queued"}))
        self.assertFalse(v.is_valid({"jobId": "j", "state": "failed"}))


if __name__ == "__main__":
    unittest.main()
