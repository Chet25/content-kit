import hashlib
import json
from pathlib import Path
import unittest


class ReleaseChecks(unittest.TestCase):
    def test_sample_asset_bytes(self):
        doc = json.loads(Path("examples/document.json").read_text())
        for asset in doc["assets"]:
            path = Path("examples") / asset["path"]
            self.assertTrue(path.is_file(), path)
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), path.stem)

    def test_all_profile_specs_present(self):
        reg = json.loads(Path("registry.json").read_text())
        for profile in reg["profiles"].values():
            for component in profile["includes"]:
                self.assertTrue(Path(reg["components"][component]["spec"]).is_file())
