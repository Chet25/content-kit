"""Black-box checks. Use only artifacts, external inputs and the standard library."""
import argparse
import base64
import json
import shutil
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from zipfile import ZipFile

# unittest comparisons remain active with Python -O.
test = TestCase()
equal = test.assertEqual
WEB = {"content-core.js", "content-core.d.ts", "content-kit.js", "desk.html"}
CLI = {"kit/import_docx.py", "kit/converter.py", "kit/package.py"}
PROFILES = {
    "editor-only": {"desk.html"},
    "editor-word": WEB,
    "converter": CLI,
    "publisher-kit": CLI | {"desk.html", "tools/verify.py", "skills/post-content/SKILL.md"},
    "posting": {"desk.html", "skills/post-content/SKILL.md"},
    "paired-cli": CLI | {"kit/device.py"},
    "laravel-adapter": CLI | {"kit/host_worker.py", "integrations/laravel/src/ContentProvider.php"},
    "renderer": {"web/renderer.js"},
    "editorjs-bridge": {"web/bridge.js"},
}
CASES = ("runs-basic", "list-styles", "image-inline", "table-merged", "3000-words", "literal")


def prepare_inputs(source, dest):
    dest.mkdir()
    for case in CASES:
        if case != "literal":
            shutil.copyfile(source / (case + ".docx"), dest / (case + ".docx"))
    # Hand-authored OOXML, independent of the repository's fixture generator.
    with ZipFile(dest / "literal.docx", "w") as out:
        out.writestr("[Content_Types].xml", """
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/word/document.xml"
    ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>""")
        out.writestr("_rels/.rels", """
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Target="word/document.xml"
    Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/>
</Relationships>""")
        out.writestr("word/document.xml", """
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>R&amp;D &lt;em&gt;東京&lt;/em&gt; 📝</w:t></w:r></w:p>
    <w:p><w:r><w:t>Repeat.</w:t></w:r></w:p>
    <w:p><w:r><w:t>Repeat.</w:t></w:r></w:p>
  </w:body>
</w:document>""")


def check_archive(z, profile, version):
    names = set(z.namelist())
    equal(len(names), len({name.casefold() for name in names}))
    equal(len(names), len(z.infolist()))
    for entry in z.infolist():
        name = entry.filename
        test.assertFalse(set(name.split("/")) & {"", ".", "..", ".env", ".git"}, name)
        test.assertFalse("\\" in name or ":" in name or name.endswith((".pem", ".key")), name)
        test.assertIn((entry.external_attr >> 16) & 0o170000, (0, 0o100000))
    test.assertTrue(PROFILES[profile] | {"AGENTS.md", "START-HERE.md", "bundle.json", "LICENSE"} <= names, profile)
    m = json.loads(z.read("bundle.json"))
    equal((m["profile"], m["version"]), (profile, version))
    equal(set(m["files"]), names - {"bundle.json"})
    equal(set(m["bytes"]), set(m["files"]))
    for name, digest in m["files"].items():
        data = z.read(name)
        equal(len(data), m["bytes"][name], name)
        equal(sha256(data).hexdigest(), digest, name)


def verify(dist, version):
    expected = WEB | {p + ".zip" for p in PROFILES}
    equal({p.name for p in dist.iterdir()}, expected | {"SHA256SUMS"})
    lines = (dist / "SHA256SUMS").read_text("ascii").splitlines()
    equal(sorted(lines), sorted(sha256((dist / n).read_bytes()).hexdigest() + "  " + n
                                for n in expected))
    for profile in PROFILES:
        with ZipFile(dist / (profile + ".zip")) as z:
            check_archive(z, profile, version)
            if profile == "editor-word":
                for name in WEB:
                    equal(z.read(name), (dist / name).read_bytes(), name)
                    test.assertIn(z.read("LICENSE"), z.read(name), name)


def runs(text):
    return [{"text": text}] if text else []


def paragraph(text):
    return ("paragraph", {"runs": runs(text)})


def cell(text="", width=1, height=1):
    return {"runs": runs(text), "colspan": width, "rowspan": height}


def listing(ordered, *items):
    return ("list", {"ordered": ordered, "items": [
        {"runs": runs(text), "children": []} for text in items]})


def check_article(case, doc, files):
    equal(doc["version"], "1.0")
    warnings = [w["code"] for w in doc["meta"]["ingest"]["warnings"]]
    equal(warnings, ["FORMAT_DROPPED"] if case == "runs-basic" else [], case)
    if case != "image-inline":
        equal((doc["assets"], files), ([], {}))
    if case == "runs-basic":
        equal(doc["title"], "Workshop notes")
        expected = [
            ("heading", {"level": 2, "runs": [{"text": "Saturday", "marks": ["bold"]}]}),
            ("paragraph", {"runs": [{"text": "Hello "}, {"text": "bold", "marks": ["bold"]},
                                    {"text": " world"}]}),
            paragraph("नमस्ते café\tA\u00a0B\nend"),
        ]
    elif case == "literal":
        expected = [paragraph("R&D <em>東京</em> 📝"), paragraph("Repeat."), paragraph("Repeat.")]
    elif case == "image-inline":
        asset, = doc["assets"]
        pixel = "431ced6916a2a21a156e38701afe55bbd7f88969fbbfc56d7fe099d47f265460"
        equal((asset["alt"], asset["mime"]), ("Test pixel", "image/png"))
        equal(files, {asset["path"]: pixel})
        expected = [paragraph("Before"), ("image", {"assetId": asset["id"], "caption": []}),
                    paragraph("After")]
    elif case == "list-styles":
        expected = [listing(True, "First", "Second"), listing(False, "Extra")]
    elif case == "table-merged":
        expected = [("table", {"rows": [
            [cell("Top", width=2), cell()],
            [cell(), cell(), cell("Side", height=2)],
            [cell(), cell("Finish")],
        ]})]
    else:
        equal(case, "3000-words")
        expected = [paragraph(" ".join(f"word{j}" for j in range(i, i + 30)))
                    for i in range(0, 3000, 30)]
    equal([(b["type"], b["data"]) for b in doc["blocks"]], expected, case)


def check_cli(root, inputs):
    out = root / "articles"
    def run(paths, status):
        result = subprocess.run([sys.executable, "-E", "-s", "-B", "kit/import_docx.py",
                                 *paths, "--out", out], cwd=root, capture_output=True, timeout=90)
        equal(result.returncode, status, (result.stdout, result.stderr))
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        equal([r["file"] for r in rows], [p.name for p in paths])
        return rows

    bad = root / "broken.docx"
    bad.write_bytes(b"not a Word document")
    paths = [inputs / (case + ".docx") for case in CASES]
    rows = run([bad, *paths, paths[0]], 1)
    equal(rows[0]["state"], "failed")
    equal((rows[-1]["state"], rows[-1]["reason"]), ("skipped", "DUPLICATE_INPUT"))
    names = [sha256(p.read_bytes()).hexdigest() + ".zip" for p in paths]
    equal(sorted(p.name for p in out.iterdir()), sorted(names))
    for case, name, row in zip(CASES, names, rows[1:-1], strict=True):
        equal((row["state"], row["archive"]), ("succeeded", name))
        with ZipFile(out / name) as z:
            equal(len(z.namelist()), len(set(z.namelist())))
            files = {n: sha256(z.read(n)).hexdigest() for n in z.namelist() if n != "document.json"}
            check_article(case, json.loads(z.read("document.json")), files)
    equal(run(paths[:1], 0)[0]["reason"], "ALREADY_CONVERTED")
    target = out / names[0]
    target.write_bytes(b"existing user data")
    equal(run(paths[:1], 1)[0]["reason"], "OUTPUT_CONFLICT")
    equal(target.read_bytes(), b"existing user data")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dist", type=Path)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("version")
    args = parser.parse_args()
    verify(args.dist, args.version)
    print("Verified all release files and nine profiles", flush=True)
    with TemporaryDirectory() as tmp:
        inputs = Path(tmp).resolve() / "inputs"
        prepare_inputs(args.inputs, inputs)
        exercise(args.dist, inputs)


def exercise(dist, inputs):
    for profile in ("converter", "publisher-kit", "editor-word"):
        with TemporaryDirectory() as tmp, ZipFile(dist / (profile + ".zip")) as z:
            root = Path(tmp).resolve()
            z.extractall(root)
            if profile == "editor-word":
                result = subprocess.check_output(
                    ["node", Path(__file__).with_name("browser.cjs").resolve(), inputs, *CASES],
                    cwd=root, timeout=90)
                articles = json.loads(result)
                equal(set(articles), set(CASES))
                for case, (doc, files) in articles.items():
                    check_article(case, doc, {n: sha256(base64.b64decode(data)).hexdigest()
                                              for n, data in files.items()})
            else:
                check_cli(root, inputs)
            print("Verified", profile, flush=True)


if __name__ == "__main__":
    main()
