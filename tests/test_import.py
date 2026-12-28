from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile
from plan import validate_document

FIX = Path("fixtures").resolve()
CLI = Path("kit/import_docx.py").resolve()


class ImportChecks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / "converted"

    def convert(self, *paths, status=0, out=None):
        res = subprocess.run(
            [
                sys.executable,
                "-B",
                str(CLI),
                *map(str, paths),
                "--out",
                str(out or self.out),
            ],
            capture_output=True,
            text=True,
            encoding="utf8",
            timeout=60,
            cwd=self.root,
        )
        self.assertEqual(res.returncode, status, res.stderr + res.stdout)
        return [json.loads(line) for line in res.stdout.splitlines()]

    def read(self, row):
        with ZipFile(self.out / row["archive"]) as archive:
            doc = json.loads(archive.read("document.json"))
            validate_document(doc)
            for asset in doc["assets"]:
                self.assertEqual(
                    hashlib.sha256(archive.read(asset["path"])).hexdigest(),
                    Path(asset["path"]).stem,
                )
        return doc

    def test_checksums(self):
        for name, digest in json.loads((FIX / "checksums.json").read_text()).items():
            self.assertEqual(
                hashlib.sha256((FIX / name).read_bytes()).hexdigest(), digest
            )

    def test_text(self):
        (row,) = self.convert(FIX / "runs-basic.docx")
        doc = self.read(row)
        self.assertEqual(doc["title"], "Workshop notes")
        h, p, q = doc["blocks"]
        self.assertEqual(h["data"]["level"], 2)
        self.assertEqual(
            [r["text"] for r in p["data"]["runs"]], ["Hello ", "bold", " world"]
        )
        self.assertEqual(p["data"]["runs"][1]["marks"], ["bold"])
        self.assertEqual(
            "".join(r["text"] for r in q["data"]["runs"]), "नमस्ते café\tA\u00a0B\nend"
        )
        self.assertNotIn("Hello", json.dumps(row))

    def test_image(self):
        (row,) = self.convert(FIX / "image-inline.docx")
        doc = self.read(row)
        self.assertEqual(
            [b["type"] for b in doc["blocks"]], ["paragraph", "image", "paragraph"]
        )
        self.assertEqual(doc["assets"][0]["alt"], "Test pixel")
        self.assertEqual(
            doc["assets"][0]["path"].split("/")[-1],
            next(Path("examples/assets").glob("*.png")).name,
        )

    def test_table(self):
        (row,) = self.convert(FIX / "table-merged.docx")
        rows = self.read(row)["blocks"][0]["data"]["rows"]
        self.assertEqual(list(map(len, rows)), [2, 3, 2])
        self.assertEqual(rows[0][0]["colspan"], 2)
        self.assertEqual(rows[1][-1]["rowspan"], 2)

    def test_large(self):
        (row,) = self.convert(FIX / "3000-words.docx")
        blocks = self.read(row)["blocks"]
        self.assertEqual(
            " ".join(b["data"]["runs"][0]["text"] for b in blocks).split(),
            ["word" + str(i) for i in range(3000)],
        )

    def test_bulk(self):
        pool = self.root / "in"
        pool.mkdir()
        for i in range(7):
            with (
                ZipFile(FIX / "runs-basic.docx") as z,
                ZipFile(pool / f"{i}.docx", "w") as out,
            ):
                for part in z.namelist():
                    out.writestr(
                        part, z.read(part).replace(b"Hello", f"Hello{i}".encode())
                    )
        for i in [7, 8]:
            shutil.copy(pool / "0.docx", pool / f"{i}.docx")
        (pool / "9.docx").write_bytes(b"broken")
        rows = self.convert(pool, status=1)
        self.assertEqual(
            [r["state"] for r in rows], ["succeeded"] * 7 + ["skipped"] * 2 + ["failed"]
        )
        self.assertEqual(len(list(self.out.iterdir())), 7)
        self.assertEqual(self.convert(pool / "1.docx")[0]["state"], "skipped")

    def test_repeat(self):
        src = FIX / "image-inline.docx"
        (row,) = self.convert(src)
        other = self.root / "other"
        (row2,) = self.convert(src, out=other)
        self.assertEqual(
            (self.out / row["archive"]).read_bytes(),
            (other / row2["archive"]).read_bytes(),
        )

    def test_collision(self):
        src = FIX / "runs-basic.docx"
        (row,) = self.convert(src)
        archive = self.out / row["archive"]
        archive.write_bytes(b"keep")
        (fail,) = self.convert(src, status=1)
        self.assertEqual(fail["state"], "failed")
        self.assertEqual(archive.read_bytes(), b"keep")
