"""Negative controls. A plausible but wrong release must fail verification."""
import unittest
from io import BytesIO
from zipfile import ZipFile
import json
from hashlib import sha256

from gate import check_archive, check_article


class Controls(unittest.TestCase):
    def test_resealed_archive(self):
        # Recompute all inner checksums so a checksum-only test would pass.
        for change in ("valid", "unlicensed", "missing", "extra", "unsafe", "stale", "tampered"):
            with self.subTest(change=change):
                files = dict.fromkeys(["AGENTS.md", "START-HERE.md", "web/renderer.js"], b"ok")
                if change != "unlicensed":
                    files["LICENSE"] = b"sample license"
                if change == "missing":
                    del files["web/renderer.js"]
                if change == "unsafe":
                    files["../outside"] = b"data"
                manifest = {
                    "profile": "renderer", "version": "old" if change == "stale" else "1.0.0-rc.3",
                    "files": {k: sha256(v).hexdigest() for k, v in files.items()},
                    "bytes": {k: len(v) for k, v in files.items()},
                }
                if change == "extra":
                    files["unexpected"] = b"extra"
                if change == "tampered":
                    files["web/renderer.js"] = b"no"
                buf = BytesIO()
                with ZipFile(buf, "w") as z:
                    z.writestr("bundle.json", json.dumps(manifest))
                    for name, data in files.items():
                        z.writestr(name, data)
                with ZipFile(buf) as z:
                    if change == "valid":
                        check_archive(z, "renderer", "1.0.0-rc.3")
                    else:
                        with self.assertRaises(AssertionError):
                            check_archive(z, "renderer", "1.0.0-rc.3")

    def test_silent_truncation(self):
        blocks = [{"type": "paragraph", "data": {"runs": [{"text": " ".join(
            f"word{j}" for j in range(i, i + 30))}]}} for i in range(0, 3000, 30)]
        doc = {"version": "1.0", "blocks": blocks, "assets": [], "meta": {"ingest": {"warnings": []}}}
        check_article("3000-words", doc, {})
        blocks[-1]["data"]["runs"][0]["text"] = blocks[-1]["data"]["runs"][0]["text"][:-1]
        with self.assertRaises(AssertionError):
            check_article("3000-words", doc, {})


if __name__ == "__main__":
    unittest.main()
