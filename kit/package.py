"""Read bounded OOXML packages in memory. No archive entry is extracted to disk."""

from hashlib import sha256
import io
import json
from pathlib import Path
import posixpath
import re
from urllib.parse import unquote
import xml.etree.ElementTree as ET
import zipfile
import zlib


class PackageError(ValueError):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class XmlBuilder(ET.TreeBuilder):
    def doctype(self, *args):
        raise PackageError("CORRUPT")


STRICT = {
    "{http://purl.oclc.org/ooxml/wordprocessingml/main}": "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}",
    "{http://purl.oclc.org/ooxml/officeDocument/relationships}": "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}",
}


def normalize(name):
    for old, new in STRICT.items():
        if name.startswith(old):
            return new + name[len(old) :]
    return name


def signature(data):
    for prefix, kind, ext in (
        (b"\x89PNG\r\n\x1a\n", "png", "png"),
        (b"\xff\xd8\xff", "jpeg", "jpg"),
        (b"GIF89a", "gif", "gif"),
        (b"GIF87a", "gif", "gif"),
        (b"II*\0", "tiff", "tif"),
        (b"MM\0*", "tiff", "tif"),
        (b"\xd7\xcd\xc6\x9a", "wmf", "wmf"),
    ):
        if data.startswith(prefix):
            return "image/" + kind, ext
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    if data[40:44] == b" EMF":
        return "image/emf", "emf"
    if re.search(rb"<svg(?:[\s/>])", data[:1024]):
        return "image/svg+xml", "svg"
    return "application/octet-stream", "bin"


class Package:
    MAX_FILE = 100_000_000
    MAX_EXPANDED = 500_000_000
    MAX_ENTRIES = 10_000
    MAX_IMAGE = 25_000_000

    def __init__(self, path):
        self.parts, self.rels, self.external = {}, {}, set()
        self.assets, self.files, self.warnings = [], {}, []
        self._xml, self._images = {}, {}
        with Path(path).open("rb") as stream:
            raw = stream.read(self.MAX_FILE + 1)
        if len(raw) > self.MAX_FILE:
            raise PackageError("LIMIT_EXCEEDED")
        if (
            raw.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
            and "EncryptedPackage".encode("utf-16-le") in raw
        ):
            raise PackageError("ENCRYPTED")
        if not raw.startswith(b"PK"):
            raise PackageError("NOT_DOCX")
        self.source = dict(
            filename=Path(path).name, bytes=len(raw), sha256=sha256(raw).hexdigest()
        )
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                self.read_parts(archive)
        except (
            zipfile.BadZipFile,
            EOFError,
            NotImplementedError,
            zlib.error,
            UnicodeError,
        ) as exc:
            raise PackageError("CORRUPT") from exc
        types = self.xml("[Content_Types].xml")
        root = self.xml("word/document.xml")
        if types is None or root is None or not root.tag.endswith("}document"):
            raise PackageError("NOT_DOCX")
        if any("macroenabled" in e.get("ContentType", "").lower() for e in types):
            raise PackageError("MACRO_PACKAGE")
        rels = self.xml("word/_rels/document.xml.rels")
        if rels is not None:
            for rel in rels:
                rid, target = rel.get("Id"), rel.get("Target")
                if not rid or not target or rid in self.rels:
                    raise PackageError("CORRUPT")
                if rel.get("TargetMode") == "External":
                    self.external.add(rid)
                else:
                    target = unquote(target)
                    target = posixpath.normpath(posixpath.join("word", target)).lstrip(
                        "/"
                    )
                    if target.startswith("../") or "\\" in target:
                        raise PackageError("CORRUPT")
                self.rels[rid] = target

    def read_parts(self, archive):
        entries = archive.infolist()
        if (
            len(entries) > self.MAX_ENTRIES
            or sum(i.file_size for i in entries) > self.MAX_EXPANDED
        ):
            raise PackageError("LIMIT_EXCEEDED")
        names = set()
        for entry in entries:
            path = entry.orig_filename
            key = path.casefold()
            if (
                key in names
                or any(c in path for c in ("\\", ":", "\0"))
                or any(
                    piece in ("", ".", "..")
                    for piece in path.removesuffix("/").split("/")
                )
            ):
                raise PackageError("CORRUPT")
            names.add(key)
            if entry.flag_bits & 1:
                raise PackageError("ENCRYPTED")
            if key.endswith("vbaproject.bin"):
                raise PackageError("MACRO_PACKAGE")
            if key.startswith("word/media/") and entry.file_size > self.MAX_IMAGE:
                raise PackageError("LIMIT_EXCEEDED")
            if not entry.is_dir():
                if entry.compress_type not in (
                    zipfile.ZIP_STORED,
                    zipfile.ZIP_DEFLATED,
                ):
                    raise PackageError("CORRUPT")
                self.parts[path] = archive.read(entry)

    def xml(self, path):
        if path not in self.parts:
            return None
        if path not in self._xml:
            try:
                parser = ET.XMLParser(target=XmlBuilder())
                root = ET.fromstring(self.parts[path], parser=parser)
            except (ET.ParseError, LookupError, UnicodeError, ValueError) as exc:
                raise PackageError("CORRUPT") from exc
            for element in root.iter():
                element.tag = normalize(element.tag)
                if element.attrib:
                    element.attrib = {
                        normalize(k): v for k, v in element.attrib.items()
                    }
            self._xml[path] = root
        return self._xml[path]

    def image(self, rid, alt):
        def warn(code):
            self.warnings.append(
                dict(code=code, location=str(rid), detail="Review source image")
            )

        path = self.rels.get(rid)
        if rid in self.external or path not in self.parts:
            warn("IMAGE_MISSING")
            return None
        data = self.parts[path]
        if len(data) > self.MAX_IMAGE:
            raise PackageError("LIMIT_EXCEEDED")
        digest = sha256(data).hexdigest()
        if (digest, alt) in self._images:
            return self._images[digest, alt]
        mime, ext = signature(data)
        name = f"assets/{digest}.{ext}"
        if ext not in ("png", "jpg", "gif", "webp"):
            warn("IMAGE_NOT_DISPLAYABLE")
        if not alt:
            warn("ALT_MISSING")
        if name not in self.files and (b"Exif\0\0" in data or b"eXIf" in data):
            warn("IMAGE_METADATA")
        self.files[name] = data
        key = json.dumps(
            [digest, alt], ensure_ascii=False, separators=(",", ":")
        ).encode()
        aid = "a_" + sha256(key).hexdigest()[:16]
        self.assets.append(dict(id=aid, path=name, mime=mime, alt=alt))
        self._images[digest, alt] = aid
        return aid
