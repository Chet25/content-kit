"""Run from the source root. Measures offline conversion only, on synthetic inputs."""

import hashlib
import json
import math
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED


def plan(size, workers):
    duplicates, invalid = size * 5 // 100, size * 2 // 100
    return [
        tuple(
            n // workers + int(i < n % workers)
            for n in (size - duplicates - invalid, duplicates, invalid)
        )
        for i in range(workers)
    ]


def percentiles(values):
    ordered = sorted(values)
    return [
        round(ordered[math.ceil(len(values) * p / 100) - 1], 3) for p in (50, 95, 99)
    ]


def generate(folder, shard, mix, parts):
    folder.mkdir()
    unique, copies, broken = mix
    for i in range(unique):
        with ZipFile(folder / f"{i:04}.docx", "w") as archive:
            for name, data in parts.items():
                if name == "word/document.xml":
                    data = data.replace(b"word0 ", f"article{shard}-{i} ".encode())
                archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    for i in range(copies):
        shutil.copyfile(folder / f"{i:04}.docx", folder / f"copy{i}.docx")
    for i in range(broken):
        (folder / f"broken{i}.docx").write_bytes(b"invalid")


def convert(folder):
    start = time.monotonic()
    rows = []
    with subprocess.Popen(
        [sys.executable, "-B", "kit/import_docx.py", folder, "--out", folder / "out"],
        stdout=subprocess.PIPE,
        text=True,
    ) as child:
        for line in child.stdout:
            now = time.monotonic()
            rows.append((json.loads(line), (now - start) * 1000))
            start = now
    assert child.returncode == int(any(r["state"] == "failed" for r, _ in rows))
    return rows


def run(size, parts):
    mixes = plan(size, 4 if size >= 100 else 1)
    with tempfile.TemporaryDirectory() as tmp:
        folders = [Path(tmp) / str(i) for i in range(len(mixes))]
        for i, (folder, mix) in enumerate(zip(folders, mixes)):
            generate(folder, i, mix, parts)
        total_bytes = sum(p.stat().st_size for f in folders for p in f.glob("*.docx"))
        with ThreadPoolExecutor(len(folders)) as pool:
            start = time.monotonic()
            batches = list(pool.map(convert, folders))
            elapsed = time.monotonic() - start
        print(f"Converted {size}, checking output", file=sys.stderr, flush=True)
        latencies = []
        outputs = set()
        for folder, rows, mix in zip(folders, batches, mixes):
            assert len(rows) == sum(mix)
            assert (
                tuple(
                    sum(r["state"] == s for r, _ in rows)
                    for s in ("succeeded", "skipped", "failed")
                )
                == mix
            )
            assert len(list((folder / "out").glob("*.zip"))) == mix[0]
            for row, ms in rows:
                latencies.append(ms)
                src = folder / row["file"]
                if row["state"] == "failed":
                    assert row["reason"] == "NOT_DOCX" and src.name.startswith("broken")
                    continue
                sha = hashlib.sha256(src.read_bytes()).hexdigest()
                assert row["archive"] == sha + ".zip"
                if row["state"] == "skipped":
                    assert sha in outputs and row["reason"] == "DUPLICATE_INPUT"
                    continue
                assert sha not in outputs
                outputs.add(sha)
                with ZipFile(folder / "out" / row["archive"]) as bundle:
                    doc = json.loads(bundle.read("document.json"))
                expected = f"article{folder.name}-{int(src.stem)} " + reference
                actual = " ".join(
                    "".join(r["text"] for r in b["data"]["runs"]) for b in doc["blocks"]
                )
                assert len(doc["blocks"]) == 100 and actual == expected
        print(
            json.dumps(
                dict(
                    inputs=size,
                    workers=len(folders),
                    seconds=round(elapsed, 3),
                    counts=[sum(c) for c in zip(*mixes)],
                    inputBytes=total_bytes,
                    inputsPerMinute=round(60 * size / elapsed, 2),
                    bytesPerSecond=round(total_bytes / elapsed),
                    receiptGapMs=percentiles(latencies),
                    verified=len(outputs),
                )
            ),
            flush=True,
        )


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O")
    fixture = Path("fixtures/3000-words.docx")
    with ZipFile(fixture) as src:
        parts = {n: src.read(n) for n in src.namelist()}
    words = " ".join(
        n.text
        for n in ElementTree.fromstring(parts["word/document.xml"]).iter()
        if n.tag.endswith("}t")
    )
    assert words.startswith("word0 ") and len(words.split()) == 3000
    reference = words[6:]
    print(
        json.dumps(
            dict(
                python=platform.python_version(),
                os=platform.platform(),
                fixtureSHA256=hashlib.sha256(fixture.read_bytes()).hexdigest(),
            )
        ),
        flush=True,
    )
    for size in map(int, sys.argv[1:] or [1, 10, 100, 1000, 10000]):
        run(size, parts)
