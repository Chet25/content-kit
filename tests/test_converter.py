import base64
import json
import unittest
import xml.etree.ElementTree as ET

from kit.converter import Converter

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
NS = (
    f'xmlns:w="{W}" xmlns:r="urn:r" xmlns:a="urn:a" xmlns:wp="urn:wp" '
    'xmlns:m="urn:m" xmlns:mc="urn:mc" xmlns:v="urn:v" xmlns:dc="urn:dc"'
)


class Pkg:
    def __init__(self, body, parts=None, rels=None, external=()):
        self.parts = {
            "word/document.xml": f"<w:document {NS}><w:body>{body}</w:body></w:document>".encode()
        }
        for name, xml in (parts or {}).items():
            tag = "w:root"
            self.parts[name] = f"<{tag} {NS}>{xml}</{tag}>".encode()
        self.rels = rels or {}
        self.external = set(external)
        self.source = {"sha256": "a" * 64, "bytes": 10, "filename": "My File.docx"}
        self.assets = []

    def xml(self, path):
        return ET.fromstring(self.parts[path]) if path in self.parts else None

    def image(self, rid, alt):
        if rid not in self.rels:
            return None
        aid = f"a_{rid}_{alt}".replace(" ", "")
        if aid not in [a["id"] for a in self.assets]:
            self.assets.append(
                {
                    "id": aid,
                    "path": "assets/" + "b" * 64 + ".png",
                    "mime": "image/png",
                    "alt": alt,
                }
            )
        return aid


def R(text, rpr=""):
    return f'<w:r><w:rPr>{rpr}</w:rPr><w:t xml:space="preserve">{text}</w:t></w:r>'


def P(content="", style=None, ppr=""):
    s = f'<w:pStyle w:val="{style}"/>' if style else ""
    return f"<w:p><w:pPr>{s}{ppr}</w:pPr>{content}</w:p>"


def NUM(num, lvl):
    return f'<w:numPr><w:ilvl w:val="{lvl}"/><w:numId w:val="{num}"/></w:numPr>'


def IMG(rid="i1", descr="Front"):
    return (
        f'<w:r><w:drawing><wp:inline><wp:docPr id="1" descr="{descr}"/>'
        f'<a:blip r:embed="{rid}"/></wp:inline></w:drawing></w:r>'
    )


def TC(text, pr=""):
    return f"<w:tc><w:tcPr>{pr}</w:tcPr>{P(R(text) if text else '')}</w:tc>"


def style(sid, name, kind="paragraph", based=None, ppr="", rpr=""):
    b = f'<w:basedOn w:val="{based}"/>' if based else ""
    return (
        f'<w:style w:type="{kind}" w:styleId="{sid}"><w:name w:val="{name}"/>{b}'
        f"<w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>"
    )


STYLES = "".join(
    [
        style("H1", "heading 1", ppr='<w:outlineLvl w:val="0"/>'),
        style("Sub", "My Sub", based="H1"),
        style("T", "Title"),
        style("Cap", "caption"),
        style("Strong", "Strong", "character", rpr="<w:b/>"),
        style("BoldP", "Bold Para", rpr="<w:b/>"),
        style("Code", "HTML Code", "character"),
    ]
)
NUMBERING = "".join(
    f'<w:abstractNum w:abstractNumId="{n}"><w:lvl w:ilvl="0"><w:numFmt w:val="{a}"/></w:lvl>'
    f'<w:lvl w:ilvl="1"><w:numFmt w:val="{b}"/></w:lvl></w:abstractNum>'
    f'<w:num w:numId="{n}"><w:abstractNumId w:val="{n}"/></w:num>'
    for n, a, b in (
        ("1", "decimal", "decimal"),
        ("2", "decimal", "bullet"),
        ("3", "bullet", "bullet"),
    )
)


def run(body, parts=None, **kw):
    all_parts = {"word/styles.xml": STYLES, "word/numbering.xml": NUMBERING}
    all_parts.update(parts or {})
    return Converter(Pkg(body, all_parts, **kw)).convert()


def codes(doc):
    return [w["code"] for w in doc["meta"]["ingest"]["warnings"]]


def data(doc):
    return [(b["type"], b["data"]) for b in doc["blocks"]]


def types(doc):
    return [b["type"] for b in doc["blocks"]]


def texts(runs):
    return "".join(r["text"] for r in runs)


class RunsTest(unittest.TestCase):
    def test_quote_style_and_unicode(self):
        text = "A &amp; B  \u0915\u093f\u0924\u093e\u092c"
        doc = run(P(R(text, "<w:i/>"), "IntenseQuote"))
        block = doc["blocks"][0]
        self.assertEqual(block["type"], "custom.quote")
        self.assertEqual(
            block["data"]["runs"],
            [{"text": text.replace("&amp;", "&"), "marks": ["italic"]}],
        )
        self.assertEqual(block["data"]["caption"], [])
        self.assertEqual(block["data"]["alignment"], "left")

    def test_marks_and_merge(self):
        d = run(P(R("Hello ") + R("bo", "<w:b/>") + R("ld", "<w:b/>") + R(" world")))
        self.assertEqual(
            d["blocks"][0]["data"]["runs"],
            [
                {"text": "Hello "},
                {"text": "bold", "marks": ["bold"]},
                {"text": " world"},
            ],
        )

    def test_style_inheritance_toggle_and_code(self):
        d = run(
            P(
                R("a")
                + R("b", '<w:rStyle w:val="Strong"/>')
                + R("c", '<w:b w:val="0"/>')
                + R(
                    "d",
                    '<w:rStyle w:val="Code"/><w:b w:val="0"/><w:strike/><w:i/><w:u w:val="single"/>',
                ),
                "BoldP",
            )
        )
        self.assertEqual(
            [r.get("marks") for r in d["blocks"][0]["data"]["runs"]],
            [["bold"], None, ["italic", "underline", "strike", "code"]],
        )
        self.assertEqual(texts(d["blocks"][0]["data"]["runs"]), "abcd")

    def test_whitespace_breaks_and_strict_namespace(self):
        pkg = Pkg(
            P(
                R("A\u00a0“B”")
                + "<w:r><w:tab/><w:t>C</w:t><w:br/><w:t>e\u0301</w:t></w:r>"
            )
        )
        pkg.parts["word/document.xml"] = pkg.parts["word/document.xml"].replace(
            W.encode(), b"http://purl.oclc.org/ooxml/wordprocessingml/main"
        )
        d = Converter(pkg).convert()
        self.assertEqual(
            d["blocks"][0]["data"]["runs"], [{"text": "A\u00a0“B”\tC\ne\u0301"}]
        )

    def test_hidden_format_dropped_empty(self):
        d = run(
            P(R("x", "<w:vanish/>") + R("2", '<w:vertAlign w:val="superscript"/>'))
            + P()
        )
        self.assertEqual(texts(d["blocks"][0]["data"]["runs"]), "2")
        for code in ("HIDDEN_TEXT_EXCLUDED", "FORMAT_DROPPED", "EMPTY_PARAGRAPHS"):
            self.assertIn(code, codes(d))


class HeadingTitleTest(unittest.TestCase):
    def test_levels_clamped(self):
        d = run(
            "".join(P(R("h"), ppr=f'<w:outlineLvl w:val="{i}"/>') for i in range(9))
        )
        self.assertEqual(
            [b["data"]["level"] for b in d["blocks"]], [1, 2, 3, 4, 5, 6, 6, 6, 6]
        )
        self.assertEqual(codes(d).count("HEADING_CLAMPED"), 3)

    def test_inherited_heading_and_title_priority(self):
        d = run(P(R("Head"), "Sub") + P(R("Field Guide"), "T"))
        self.assertEqual(types(d), ["heading", "paragraph"])
        self.assertEqual(d["title"], "Field Guide")
        core = {
            "docProps/core.xml": "<dc:title>Core</dc:title><dc:creator>Ann</dc:creator><dc:language>en</dc:language>"
        }
        d = run(P(R("Field Guide"), "T"), core)
        self.assertEqual((d["title"], d["meta"]["doc"]["author"]), ("Core", "Ann"))
        self.assertEqual(run(P(R("Head"), "H1"))["title"], "Head")
        self.assertEqual(run(P(R("x")))["title"], "My File")

    def test_headers_footers_and_meta(self):
        d = run(
            P(R("x")),
            {"word/header1.xml": P(R("Top")), "word/footer1.xml": P(R("Bottom"))},
        )
        self.assertEqual(
            (d["meta"]["doc"]["headers"], d["meta"]["doc"]["footers"]),
            (["Top"], ["Bottom"]),
        )
        self.assertEqual(d["meta"]["source"]["sha256"], "a" * 64)
        self.assertEqual(d["version"], "1.0")


class ListTest(unittest.TestCase):
    def test_nested(self):
        d = run(
            P(R("A"), ppr=NUM(1, 0))
            + P(R("B"), ppr=NUM(1, 1))
            + P(R("C"), ppr=NUM(1, 0))
        )
        ((kind, body),) = data(d)
        self.assertEqual((kind, body["ordered"], len(body["items"])), ("list", True, 2))
        self.assertEqual(texts(body["items"][0]["children"][0]["runs"]), "B")

    def test_mixed_and_separate(self):
        d = run(
            P(R("A"), ppr=NUM(2, 0))
            + P(R("B"), ppr=NUM(2, 1))
            + P(R("C"), ppr=NUM(3, 0))
        )
        self.assertEqual([b["data"]["ordered"] for b in d["blocks"]], [True, False])
        self.assertEqual(codes(d).count("LIST_KIND_MIXED"), 1)
        self.assertEqual(d["meta"]["ingest"]["numbering"][0]["format"], "bullet")


class TableTest(unittest.TestCase):
    def test_table_quote_preserves_inline_text(self):
        doc = run(
            "<w:tbl><w:tr><w:tc>"
            + P(R("Inside", "<w:b/>"), "Quote")
            + "</w:tc></w:tr></w:tbl>"
        )
        self.assertEqual(doc["blocks"][0]["type"], "table")
        self.assertEqual(
            doc["blocks"][0]["data"]["rows"][0][0]["runs"],
            [{"text": "Inside", "marks": ["bold"]}],
        )

    def test_merged(self):
        rows = [
            [TC("a", '<w:gridSpan w:val="2"/>'), TC("b")],
            [TC("c"), TC("d"), TC("e", '<w:vMerge w:val="restart"/>')],
            [TC("f"), TC("g"), TC("", "<w:vMerge/>")],
        ]
        d = run(
            "<w:tbl>" + "".join(f"<w:tr>{''.join(r)}</w:tr>" for r in rows) + "</w:tbl>"
        )
        out = d["blocks"][0]["data"]["rows"]
        self.assertEqual([len(r) for r in out], [2, 3, 2])
        self.assertEqual((out[0][0]["colspan"], out[1][2]["rowspan"]), (2, 2))

    def test_image_table_is_opaque(self):
        d = run(
            f"<w:tbl><w:tr>{TC('one')}<w:tc>{P(IMG())}</w:tc>{TC('two')}</w:tr></w:tbl>",
            rels={"i1": "word/media/a.png"},
        )
        self.assertEqual(types(d), ["opaque"])
        text = d["blocks"][0]["data"]["text"]
        self.assertTrue("one" in text and "two" in text)
        self.assertEqual(len(d["assets"]), 1)
        self.assertIn(b"blip", base64.b64decode(d["blocks"][0]["data"]["payload"]))


class ImageTest(unittest.TestCase):
    def test_horizontal_rule(self):
        doc = run(P('<w:r><w:pict><v:rect w:hr="t"/></w:pict></w:r>'))
        self.assertEqual(data(doc), [("custom.divider", {"dataVersion": 1})])

    rels = {"i1": "word/media/a.png"}

    def test_inline_split_and_captions(self):
        d = run(P(R("before") + IMG() + R("after")), rels=self.rels)
        self.assertEqual(types(d), ["paragraph", "image", "paragraph"])
        d = run(P(R("Old"), "Cap") + P(IMG()) + P(R("New"), "Cap"), rels=self.rels)
        self.assertEqual(types(d), ["paragraph", "image"])
        self.assertEqual(texts(d["blocks"][1]["data"]["caption"]), "New")
        d = run(P(R("Only"), "Cap") + P(IMG()), rels=self.rels)
        self.assertEqual(texts(d["blocks"][0]["data"]["caption"]), "Only")

    def test_alt_missing_and_external(self):
        d = run(P(IMG(descr="")), rels=self.rels)
        self.assertEqual(
            (d["assets"][0]["alt"], codes(d).count("ALT_MISSING")), ("", 1)
        )
        d = run(P(IMG()), rels={"i1": "http://x/a.png"}, external=["i1"])
        self.assertEqual(
            (types(d), d["assets"], codes(d)), (["opaque"], [], ["IMAGE_MISSING"])
        )


class OtherTest(unittest.TestCase):
    def test_links(self):
        def link(attr, text):
            return f"<w:hyperlink {attr}>{R(text)}</w:hyperlink>"

        d = run(
            P(
                link('r:id="ok"', "a")
                + link('r:id="bad"', "b")
                + link('w:anchor="sec"', "c")
            ),
            rels={"ok": "https://example.com/", "bad": "javascript:alert(1)"},
            external=["ok", "bad"],
        )
        self.assertEqual(
            [r.get("href") for r in d["blocks"][0]["data"]["runs"]],
            ["https://example.com/", None, "#sec"],
        )
        self.assertEqual(codes(d), ["LINK_BLOCKED"])

    def test_fields_use_cached_result(self):
        fld = lambda t: f'<w:r><w:fldChar w:fldCharType="{t}"/></w:r>'
        d = run(
            P(
                fld("begin")
                + '<w:r><w:instrText> HYPERLINK "https://e.com" </w:instrText></w:r>'
                + fld("separate")
                + R("shown")
                + fld("end")
                + R(" tail")
            )
        )
        self.assertEqual(
            d["blocks"][0]["data"]["runs"],
            [{"text": "shown", "href": "https://e.com"}, {"text": " tail"}],
        )

    def test_revisions_and_comments(self):
        d = run(
            P(
                f"<w:ins>{R('new')}</w:ins><w:del><w:r><w:delText>old</w:delText></w:r></w:del>"
                '<w:commentRangeStart w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>'
            )
            + P(R("joined "), ppr="<w:rPr><w:del/></w:rPr>")
            + P(R("up")),
            {"word/comments.xml": P(R("secret"))},
        )
        self.assertEqual(
            [texts(b["data"]["runs"]) for b in d["blocks"]], ["new", "joined up"]
        )
        self.assertNotIn("secret", json.dumps(d))
        self.assertIn("REVISIONS_PRESENT", codes(d))
        self.assertIn("COMMENTS_EXCLUDED", codes(d))

    def test_footnote_and_endnote(self):
        note = lambda tag, t: (
            f'<w:{tag} w:id="2"><w:p><w:r><w:{tag}Ref/></w:r>{R(t)}</w:p></w:{tag}>'
        )
        d = run(
            P(
                R("Text")
                + '<w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:endnoteReference w:id="2"/></w:r>'
            ),
            {
                "word/footnotes.xml": note("footnote", "Foot"),
                "word/endnotes.xml": note("endnote", "End"),
            },
        )
        self.assertEqual(texts(d["blocks"][0]["data"]["runs"]), "Text[1][2]")
        self.assertEqual(
            data(d)[1:],
            [
                ("custom.footnote", {"marker": "1", "runs": [{"text": "Foot"}]}),
                ("custom.footnote", {"marker": "2", "runs": [{"text": "End"}]}),
            ],
        )

    def test_equation_and_textbox_and_unknown(self):
        d = run(P(R("a") + "<m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath>"))
        self.assertEqual(types(d), ["paragraph", "opaque"])
        self.assertEqual(d["blocks"][1]["data"]["text"], "x=1")
        self.assertIn(b"x=1", base64.b64decode(d["blocks"][1]["data"]["payload"]))
        box = f"<w:txbxContent>{P(R('boxed'))}</w:txbxContent>"
        d = run(
            P(
                f"<w:r><mc:AlternateContent><mc:Choice><w:drawing>{box}</w:drawing></mc:Choice>"
                f"<mc:Fallback><w:pict><v:textbox>{box}</v:textbox></w:pict></mc:Fallback>"
                "</mc:AlternateContent></w:r>" + R("anchor")
            )
        )
        self.assertEqual(
            [texts(b["data"]["runs"]) for b in d["blocks"]], ["anchor", "boxed"]
        )
        d = run('<w:altChunk r:id="c"/>')
        self.assertEqual((types(d), codes(d)), (["opaque"], ["UNSUPPORTED_CONTENT"]))

    def test_deterministic_ids(self):
        body = P(R("same")) + P(R("same"))
        a, b = run(body), run(body)
        self.assertEqual(a, b)
        ids = [x["id"] for x in a["blocks"]]
        self.assertEqual(len(set(ids)), 2)
        self.assertTrue(all(i.startswith("b_") and len(i) == 18 for i in ids))


if __name__ == "__main__":
    unittest.main()
