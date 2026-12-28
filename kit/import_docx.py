"""Offline DOCX conversion. One JSON receipt per input, no model calls."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZipInfo

from converter import Converter
from package import Package, PackageError

VERSION = "0.1.0"


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.digest()


def encode(data):
    return json.dumps(
        data, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")


def check_refs(doc, files):
    for group in ("blocks", "assets"):
        ids = [entry["id"] for entry in doc[group]]
        if len(ids) != len(set(ids)):
            raise ValueError("Duplicate ID")
    ids = {a["id"] for a in doc["assets"]}
    for block in doc["blocks"]:
        if block["type"] == "image" and block["data"]["assetId"] not in ids:
            raise ValueError("Missing image")
    for a in doc["assets"]:
        name = a["path"]
        if (
            not name.startswith("assets/")
            or name.count("/") != 1
            or "\\" in name
            or Path(name).stem != hashlib.sha256(files[name]).hexdigest()
        ):
            raise ValueError("Invalid asset path")


def worker(src, tmp, original_name=None):
    pkg = Package(src)
    if original_name:
        pkg.source["filename"] = original_name
    doc = Converter(pkg).convert()
    if not doc["blocks"]:
        return {"state": "failed", "reason": "EMPTY"}
    check_refs(doc, pkg.files)
    meta = doc["meta"]
    meta["source"] = pkg.source
    ingest = meta.setdefault("ingest", {})
    ingest["parserVersion"] = VERSION
    warnings = ingest.setdefault("warnings", [])
    for warning in pkg.warnings:
        if warning not in warnings:
            warnings.append(warning)
    # Stored entries avoid compression-library differences across machines.
    with ZipFile(tmp, "w") as bundle:
        for path, data in [("document.json", encode(doc))] + sorted(pkg.files.items()):
            info = ZipInfo(path)
            info.create_system = 3
            info.external_attr = 0o600 << 16
            bundle.writestr(info, data)
    return {
        "state": "succeeded",
        "source": pkg.source["sha256"],
        "blocks": len(doc["blocks"]),
        "assets": len(doc["assets"]),
        "warnings": sorted({w["code"] for w in warnings}),
    }


def process(source, out, seen):
    if not source.is_file():
        return {"state": "failed", "reason": "MISSING_INPUT"}
    if source.suffix.lower() != ".docx":
        return {"state": "failed", "reason": "NOT_DOCX"}
    with tempfile.TemporaryDirectory(dir=out) as temp:
        tmp = Path(temp) / "bundle.zip"
        try:
            child = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    __file__,
                    "--worker",
                    str(source.absolute()),
                    str(tmp),
                ],
                capture_output=True,
                timeout=60,
            )
        except subprocess.TimeoutExpired:
            return {"state": "failed", "reason": "LIMIT_EXCEEDED"}
        if child.returncode != 0:
            return {"state": "failed", "reason": "WORKER_FAILED"}
        result = json.loads(child.stdout)
        if result["state"] != "succeeded":
            return result
        sha = result["source"]
        if sha in seen:
            return {
                "state": "skipped",
                "archive": seen[sha],
                "source": sha,
                "reason": "DUPLICATE_INPUT",
            }
        name = sha + ".zip"
        target = out / name
        try:
            # Atomic, no-clobber publication on local NTFS and Linux filesystems.
            os.link(tmp, target)
        except FileExistsError:
            if (
                target.is_symlink()
                or not target.is_file()
                or digest(target) != digest(tmp)
            ):
                return {"state": "failed", "reason": "OUTPUT_CONFLICT", "archive": name}
            result.update(state="skipped", reason="ALREADY_CONVERTED")
        seen[sha] = name
        return dict(result, archive=name)


def sources(inputs):
    for item in inputs:
        if item.is_dir():
            yield from sorted(
                (
                    p
                    for p in item.iterdir()
                    if p.is_file()
                    and p.suffix.lower() == ".docx"
                    and not p.name.startswith("~$")
                ),
                key=lambda p: (p.name.casefold(), p.name),
            )
        else:
            yield item


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", nargs="+", type=Path)
    parser.add_argument(
        "--out", type=Path, required=True, help="local archive directory"
    )
    args = parser.parse_args()
    seen = {}
    failed = False
    count = 0
    try:
        args.out.mkdir(parents=True, exist_ok=True)
        for count, src in enumerate(sources(args.inputs), 1):
            try:
                row = process(src, args.out, seen)
            except OSError:
                row = {"state": "failed", "reason": "IO_ERROR"}
            failed |= row["state"] == "failed"
            print(json.dumps(dict(row, index=count, file=src.name)), flush=True)
    except OSError as error:
        parser.error(str(error))
    if not count:
        parser.error("No DOCX files found")
    return int(failed)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--worker"] and len(sys.argv) == 4:
        try:
            result = worker(Path(sys.argv[2]), Path(sys.argv[3]))
        except PackageError as err:
            result = {"state": "failed", "reason": err.code}
        except (MemoryError, RecursionError):
            result = {"state": "failed", "reason": "LIMIT_EXCEEDED"}
        except OSError:
            result = {"state": "failed", "reason": "IO_ERROR"}
        print(json.dumps(result))
    else:
        sys.exit(main())
