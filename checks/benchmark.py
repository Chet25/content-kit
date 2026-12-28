"""Measure an actual mixed local batch. Each successful document contains 3000 words."""

from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from tempfile import TemporaryDirectory
import json, sys, subprocess, time, shutil
import resource
import hashlib

with TemporaryDirectory() as folder:
    root = Path(folder)
    source = root / "in"
    source.mkdir()
    with ZipFile("fixtures/3000-words.docx") as doc:
        parts = {key: doc.read(key) for key in doc.namelist()}
    hashes = set()
    for i in range(930):
        with ZipFile(source / f"{i:04}.docx", "w", ZIP_DEFLATED) as out:
            for name, data in parts.items():
                if name == "word/document.xml":
                    assert data.count(b"word0 ") == 1
                    data = data.replace(b"word0 ", f"article{i} ".encode())
                    hashes.add(hashlib.sha256(data).hexdigest())
                out.writestr(name, data)
    assert len(hashes) == 930
    for i in range(50):
        shutil.copyfile(source / f"{i:04}.docx", source / f"copy{i}.docx")
    for i in range(20):
        (source / f"broken{i}.docx").write_bytes(b"invalid")
    start = time.monotonic()
    proc = subprocess.run(
        [sys.executable, "-B", "kit/import_docx.py", source, "--out", root / "out"],
        capture_output=True,
        text=True,
    )
    elapsed = time.monotonic() - start
    rows = [json.loads(line) for line in proc.stdout.splitlines()]
    counts = {
        s: sum(r["state"] == s for r in rows)
        for s in ["succeeded", "skipped", "failed"]
    }
    assert (
        proc.returncode == 1
        and len(rows) == 1000
        and counts == dict(succeeded=930, skipped=50, failed=20)
    ), counts
    assert all(r.get("reason") == "NOT_DOCX" for r in rows if r["state"] == "failed")
    outputs = list((root / "out").glob("*.zip"))
    assert len(outputs) == 930
    for path in outputs:
        with ZipFile(path) as bundle:
            assert not bundle.testzip()
            doc = json.loads(bundle.read("document.json"))
            assert len(doc["blocks"]) == 100
            assert (
                len(
                    " ".join(
                        b["data"]["runs"][0]["text"] for b in doc["blocks"]
                    ).split()
                )
                == 3000
            )
    print(
        json.dumps(
            dict(
                seconds=elapsed,
                counts=counts,
                peakChildKiB=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss,
            )
        )
    )
