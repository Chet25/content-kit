import hashlib
import io
import json
import os
import tempfile
import unittest
import warnings
import zipfile
from unittest import mock

from kit.package import Package, PackageError

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
SW = "http://purl.oclc.org/ooxml/wordprocessingml/main"
SR = "http://purl.oclc.org/ooxml/officeDocument/relationships"
PR = "http://schemas.openxmlformats.org/package/2006/relationships"
CT = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
DOC = f'<w:document xmlns:w="{W}"><w:body/></w:document>'
PNG = b"\x89PNG\r\n\x1a\n" + b"data"


def rels(*items):
    body = "".join(
        f'<Relationship Id="{i}" Type="{R}/image" Target="{t}"'
        + (' TargetMode="External"' if ext else "")
        + "/>"
        for i, t, ext in items
    )
    return f'<Relationships xmlns="{PR}">{body}</Relationships>'


class PackageTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = os.path.join(tmp.name, "in.docx")

    def write(self, data):
        with open(self.path, "wb") as f:
            f.write(data)
        return self.path

    def make(self, extra=(), base=True):
        parts = {"[Content_Types].xml": CT, "word/document.xml": DOC} if base else {}
        parts.update(extra)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in parts.items():
                z.writestr(name, data)
        return self.write(buf.getvalue())

    def fails(self, code, path=None):
        with self.assertRaises(PackageError) as cm:
            Package(path or self.path)
        self.assertEqual(cm.exception.code, code)
        self.assertIsInstance(cm.exception, ValueError)

    def images(self, extra, *items):
        return Package(
            self.make({"word/_rels/document.xml.rels": rels(*items), **extra})
        )

    def test_reads_parts_source_rels(self):
        p = self.images(
            {"word/media/a b.png": PNG},
            ("r1", "media/a%20b.png", False),
            ("r2", "/word/media/a b.png", False),
            ("r3", "https://x.test/a%20b", True),
        )
        with open(self.path, "rb") as f:
            raw = f.read()
        self.assertEqual(
            p.source,
            {
                "sha256": hashlib.sha256(raw).hexdigest(),
                "bytes": len(raw),
                "filename": "in.docx",
            },
        )
        self.assertEqual(p.parts["word/media/a b.png"], PNG)
        self.assertEqual(
            p.rels,
            {
                "r1": "word/media/a b.png",
                "r2": "word/media/a b.png",
                "r3": "https://x.test/a%20b",
            },
        )
        self.assertEqual(p.external, {"r3"})
        self.assertEqual((p.assets, p.files, p.warnings), ([], {}, []))
        self.assertEqual(p.xml("word/document.xml").tag, f"{{{W}}}document")
        self.assertIsNone(p.xml("word/styles.xml"))

    def test_strict_namespaces_are_normalized(self):
        doc = (
            f'<w:document xmlns:w="{SW}" xmlns:r="{SR}">'
            '<w:body r:id="r1"/></w:document>'
        )
        root = Package(self.make({"word/document.xml": doc})).xml("word/document.xml")
        self.assertEqual(root.tag, f"{{{W}}}document")
        self.assertEqual(root[0].get(f"{{{R}}}id"), "r1")

    def test_not_docx(self):
        self.write(b"plain text")
        self.fails("NOT_DOCX")
        self.make({"a.txt": "x"}, base=False)
        self.fails("NOT_DOCX")
        self.write(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 64)
        self.fails("NOT_DOCX")

    def test_encrypted(self):
        self.write(
            b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + "EncryptedPackage".encode("utf-16-le")
        )
        self.fails("ENCRYPTED")
        with open(self.make(), "rb") as f:
            data = bytearray(f.read())
        data[data.index(b"PK\x01\x02") + 8] |= 1
        self.write(bytes(data))
        self.fails("ENCRYPTED")

    def test_corrupt(self):
        self.write(b"PK\x03\x04garbage")
        self.fails("CORRUPT")
        self.make({"word/document.xml": "<unclosed>"})
        self.fails("CORRUPT")
        with open(self.make({"word/x.bin": "A" * 100}), "rb") as f:
            data = bytearray(f.read())
        data[data.index(b"PK\x01\x02") + 16] ^= 0xFF  # CRC of first entry
        self.write(bytes(data))
        self.fails("CORRUPT")

    def test_bad_names(self):
        for name in (
            "../x",
            "/x",
            "word/../x",
            "a\\b",
            "C:/x",
            "a//b",
            "WORD/document.xml",
        ):
            with self.subTest(name=name):
                self.make({name: "x"})
                # Windows normalizes backslashes when writing ZIPs. Preserve the test input.
                if name == "a\\b":
                    with open(self.path, "rb") as f:
                        raw = f.read()
                    self.write(raw.replace(b"a/b", b"a\\b"))
                self.fails("CORRUPT")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            with zipfile.ZipFile(self.make(), "a") as z:
                z.writestr("word/document.xml", DOC)
        self.fails("CORRUPT")

    def test_macro(self):
        self.make({"word/vbaProject.bin": "x"})
        self.fails("MACRO_PACKAGE")
        self.make(
            {
                "[Content_Types].xml": CT.replace(
                    "/>",
                    '><Override PartName="/word/document.xml" ContentType='
                    '"application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>',
                )
            }
        )
        self.fails("MACRO_PACKAGE")

    def test_limits(self):
        self.make({"word/media/a.png": PNG + b"0" * 1000})
        for attr in ("MAX_FILE", "MAX_EXPANDED", "MAX_ENTRIES", "MAX_IMAGE"):
            with self.subTest(attr=attr), mock.patch.object(Package, attr, 2):
                self.fails("LIMIT_EXCEEDED")

    def test_dtd_rejected_in_any_encoding(self):
        bad = '<!DOCTYPE d [<!ENTITY e SYSTEM "file:///etc/passwd">]><d>&e;</d>'
        for enc in ("utf-8", "utf-16", "utf-16-le", "utf-16-be"):
            with self.subTest(enc=enc):
                data = ('<?xml version="1.0"?>' + bad).encode(enc)
                self.make({"word/document.xml": data})
                self.fails("CORRUPT")
        p = Package(self.make({"word/styles.xml": "<!DOCTYPE d><d/>"}))
        with self.assertRaises(PackageError) as cm:
            p.xml("word/styles.xml")
        self.assertEqual(cm.exception.code, "CORRUPT")

    def test_utf16_without_dtd_is_accepted(self):
        p = Package(self.make({"word/document.xml": DOC.encode("utf-16")}))
        self.assertEqual(p.xml("word/document.xml").tag, f"{{{W}}}document")

    def test_image_assets_and_alts(self):
        p = self.images({"word/media/a.png": PNG}, ("r1", "media/a.png", False))
        front, back = p.image("r1", "Front"), p.image("r1", "Back")
        self.assertEqual(p.image("r1", "Front"), front)
        digest = hashlib.sha256(PNG).hexdigest()
        canon = json.dumps([digest, "Front"], separators=(",", ":")).encode()
        self.assertEqual(front, "a_" + hashlib.sha256(canon).hexdigest()[:16])
        self.assertNotEqual(front, back)
        path = f"assets/{digest}.png"
        self.assertEqual(
            p.assets,
            [
                {"id": front, "path": path, "mime": "image/png", "alt": "Front"},
                {"id": back, "path": path, "mime": "image/png", "alt": "Back"},
            ],
        )
        self.assertEqual(p.files, {path: PNG})
        self.assertEqual(p.warnings, [])

    def test_image_warnings(self):
        p = self.images(
            {"word/media/a.emf": b"\x01\0\0\0" + b"\0" * 36 + b" EMF"},
            ("emf", "media/a.emf", False),
            ("gone", "media/no.png", False),
            ("web", "https://x.test/a.png", True),
        )
        self.assertIsNotNone(p.image("emf", ""))
        self.assertEqual(p.assets[0]["mime"], "image/emf")
        for rid in ("gone", "web", "unknown"):
            self.assertIsNone(p.image(rid, "x"))
        self.assertEqual(
            [w["code"] for w in p.warnings],
            ["IMAGE_NOT_DISPLAYABLE", "ALT_MISSING"] + ["IMAGE_MISSING"] * 3,
        )
        self.assertTrue(
            all(set(w) == {"code", "location", "detail"} for w in p.warnings)
        )

    def test_signatures(self):
        cases = {
            "image/jpeg": b"\xff\xd8\xff\xe0",
            "image/gif": b"GIF89a",
            "image/webp": b"RIFF0000WEBP",
            "image/tiff": b"II*\0",
            "image/wmf": b"\xd7\xcd\xc6\x9a",
            "image/svg+xml": b"<svg/>",
            "application/octet-stream": b"????",
        }
        items = [(f"r{i}", f"media/{i}", False) for i in range(len(cases))]
        p = self.images(
            {f"word/media/{i}": d for i, d in enumerate(cases.values())}, *items
        )
        for i, mime in enumerate(cases):
            p.image(f"r{i}", "alt")
            self.assertEqual(p.assets[-1]["mime"], mime)

    def test_exif_warning(self):
        p = self.images(
            {"word/media/a.jpg": b"\xff\xd8\xff\xe1\0\x10Exif\0\0"},
            ("r1", "media/a.jpg", False),
        )
        p.image("r1", "a")
        p.image("r1", "b")
        self.assertEqual([w["code"] for w in p.warnings], ["IMAGE_METADATA"])


if __name__ == "__main__":
    unittest.main()
