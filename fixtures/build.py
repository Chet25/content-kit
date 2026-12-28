"""Regenerate the synthetic corpus with python-docx 1.2.0. Not required for import."""

from datetime import datetime
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
from docx import Document
from docx.shared import Inches
import hashlib
import json

ROOT = Path(__file__).resolve().parent
dot = next((ROOT.parent / "examples/assets").glob("*.png"))
manifest = {}


def save(name, doc):
    doc.core_properties.author = "Fixture team"
    doc.core_properties.last_modified_by = "Fixture team"
    doc.core_properties.created = doc.core_properties.modified = datetime(2020, 1, 1)
    buffer = BytesIO()
    doc.save(buffer)
    path = ROOT / (name + ".docx")
    with ZipFile(buffer) as source, ZipFile(path, "w") as dest:
        for part in sorted(source.namelist()):
            dest.writestr(ZipInfo(part), source.read(part), compress_type=ZIP_DEFLATED)
    manifest[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()


doc = Document()
doc.core_properties.title = "Workshop notes"
doc.add_heading("Saturday", level=2)
p = doc.add_paragraph("Hello ")
p.add_run("bold").bold = True
p.add_run(" world")
doc.add_paragraph("नमस्ते café\tA\u00a0B\nend")
save("runs-basic", doc)

doc = Document()
p = doc.add_paragraph("Before")
shape = p.add_run().add_picture(str(dot), width=Inches(1))
shape._inline.docPr.set("descr", "Test pixel")
p.add_run("After")
save("image-inline", doc)

doc = Document()
table = doc.add_table(rows=3, cols=3)
table.cell(0, 0).merge(table.cell(0, 1)).text = "Top"
table.cell(1, 2).merge(table.cell(2, 2)).text = "Side"
table.cell(2, 1).text = "Finish"
save("table-merged", doc)

doc = Document()
for i in range(100):
    doc.add_paragraph(" ".join("word" + str(i * 30 + j) for j in range(30)))
save("3000-words", doc)
doc = Document()
doc.add_paragraph("First", style="List Number")
doc.add_paragraph("Second", style="List Number")
doc.add_paragraph("Extra", style="List Bullet")
save("list-styles", doc)
(ROOT / "checksums.json").write_text(
    json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
)
