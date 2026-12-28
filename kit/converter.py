"""Semantic DOCX to portable content blocks. No filesystem or network access."""

import base64
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET


def local(key):
    return key.rsplit("}", 1)[-1]


def attr(node, name="val", default=""):
    if node is not None:
        for key, value in node.attrib.items():
            if local(key) == name:
                return value
    return default


def child(node, name):
    if node is not None:
        return node.find("{*}" + name)


def value(node, name, default=""):
    return attr(child(node, name), default=default)


def first(node, name):
    return node.find(".//{*}" + name)


def plain(node):
    if local(node.tag) in ("del", "moveFrom", "instrText", "delText"):
        return ""
    if local(node.tag) == "t":
        return node.text or ""
    if child(child(node, "rPr"), "vanish") is not None:
        return ""
    return "".join(plain(x) for x in node)


def span(runs, text, marks=(), href=""):
    if not text:
        return
    style = {}
    if marks:
        style["marks"] = list(marks)
    if href:
        style["href"] = href
    if (
        runs
        and runs[-1].get("marks") == style.get("marks")
        and runs[-1].get("href") == style.get("href")
    ):
        runs[-1]["text"] += text
    else:
        runs.append(dict(text=text, **style))


class Converter:
    def __init__(self, pkg):
        self.pkg = pkg
        self.blocks, self.notes, self.warnings = [], [], []
        self.titles = {}
        self.location = "body"
        self.ingest = dict(
            mappingId="default",
            warnings=self.warnings,
            optionsHash=sha256(b"{}").hexdigest(),
            numbering=[],
        )
        self.styles = {}
        styles = pkg.xml("word/styles.xml")
        if styles is not None:
            self.styles = {
                attr(s, "styleId"): s for s in styles if local(s.tag) == "style"
            }
        self.formats, self.nums = {}, {}
        numbering = pkg.xml("word/numbering.xml")
        if numbering is not None:
            for n in numbering:
                if local(n.tag) == "num":
                    self.nums[attr(n, "numId")] = value(n, "abstractNumId")
                if local(n.tag) == "abstractNum":
                    for level in n.findall("{*}lvl"):
                        self.formats[attr(n, "abstractNumId"), attr(level, "ilvl")] = (
                            value(level, "numFmt")
                        )
        self.stack = []
        self.current_num = None

    def warn(self, code, detail=""):
        self.warnings.append(dict(code=code, location=self.location, detail=detail))

    def chain(self, sid):
        seen, items = set(), []
        while sid in self.styles and sid not in seen:
            seen.add(sid)
            node = self.styles[sid]
            items.append(node)
            sid = value(node, "basedOn")
        return items[::-1]

    def run_style(self, parents, run):
        pr = child(run, "rPr")
        sid = value(pr, "rStyle")
        styles = parents + self.chain(sid)
        options = {}
        for prop in [child(s, "rPr") for s in styles] + [pr]:
            if prop is not None:
                for setting in prop:
                    options[local(setting.tag)] = attr(setting, default="1")
        active = lambda name: (
            options.get(name, "0").lower() not in ("false", "0", "off", "none")
        )
        if active("vanish") or active("webHidden"):
            self.warn("HIDDEN_TEXT_EXCLUDED")
            return None
        if any(k in options for k in ("vertAlign", "highlight", "color")):
            self.warn("FORMAT_DROPPED")
        marks = [
            mark
            for key, mark in (
                ("b", "bold"),
                ("i", "italic"),
                ("u", "underline"),
                ("strike", "strike"),
            )
            if active(key)
        ]
        if sid.lower() in ("code", "htmlcode") or any(
            value(s, "name").lower() == "html code" for s in styles
        ):
            marks.append("code")
        return marks

    def opaque(self, node, code="UNSUPPORTED_CONTENT"):
        if code:
            self.warn(code, local(node.tag))
        return (
            "opaque",
            dict(
                sourceType=local(node.tag),
                encoding="base64",
                payload=base64.b64encode(ET.tostring(node, encoding="utf-8")).decode(),
                text=plain(node),
            ),
        )

    def picture(self, node):
        if attr(first(node, "rect"), "hr").lower() in ("1", "true", "t"):
            return "custom.divider", {"dataVersion": 1}
        prop = first(node, "docPr")
        ref = first(node, "blip")
        if ref is None:
            ref = first(node, "imagedata")
        if ref is None:
            return self.opaque(node)
        rid = attr(ref, "embed") or attr(ref, "id") or attr(ref, "link")
        alt = attr(prop, "descr") or attr(prop, "title")
        aid = None if rid in self.pkg.external else self.pkg.image(rid, alt)
        if not aid:
            return self.opaque(
                node,
                "IMAGE_MISSING"
                if rid in self.pkg.external or not hasattr(self.pkg, "warnings")
                else None,
            )
        if not alt and not hasattr(self.pkg, "warnings"):
            self.warn("ALT_MISSING")
        return "image", dict(assetId=aid, caption=[])

    def safe_link(self, target):
        if re.fullmatch(r"(?:https?://|mailto:|tel:|#)[^\s\x00-\x1f]+", target):
            return target
        self.warn("LINK_BLOCKED")
        return ""

    def paragraph(self, p):
        props = child(p, "pPr")
        sid = value(props, "pStyle")
        parents = self.chain(sid)
        names = [value(s, "name").lower() for s in parents] + [sid.lower()]
        level = None
        num, depth = "", 0
        for pr in [child(s, "pPr") for s in parents] + [props]:
            outline = value(pr, "outlineLvl")
            if outline.isdigit():
                level = int(outline) + 1
            numbered = child(pr, "numPr")
            if numbered is not None:
                num = value(numbered, "numId", num)
                depth = int(value(numbered, "ilvl", str(depth)))
        if level is None:
            for name in names:
                match = re.fullmatch(r"heading\s*([1-9])", name)
                if match:
                    level = int(match[1])
        if level and 6 < level < 10:
            self.warn("HEADING_CLAMPED")
            level = 6
        if level and level > 9:
            level = None
        results, runs, boxes, fields = [], [], [], []

        def flush():
            if runs:
                data = dict(runs=runs.copy())
                kind = "paragraph"
                if level:
                    kind = "heading"
                    data["level"] = level
                elif "caption" in names:
                    kind = "caption"
                elif num and num != "0":
                    kind = "item"
                    data.update(num=num, depth=depth)
                elif any(
                    name in {"quote", "intensequote", "intense quote"} for name in names
                ):
                    kind = "custom.quote"
                    data.update(dataVersion=1, caption=[], alignment="left")
                results.append((kind, data))
                runs.clear()

        def walk(node, marks=(), href=""):
            tag = local(node.tag)
            if tag in (
                "rPr",
                "pPr",
                "del",
                "moveFrom",
                "delText",
                "commentReference",
                "proofErr",
            ):
                return
            if tag == "r":
                marks = self.run_style(parents, node)
                if marks is None:
                    return
            if tag == "hyperlink":
                rid = attr(node, "id")
                href = self.safe_link(
                    self.pkg.rels.get(rid, "") if rid else "#" + attr(node, "anchor")
                )
            if tag == "fldChar":
                event = attr(node, "fldCharType")
                if event == "begin":
                    fields.append(["", None])
                elif fields and event == "end":
                    fields.pop()
                elif fields and event == "separate":
                    link = re.search(r'HYPERLINK\s+"([^"]+)"', fields[-1][0], re.I)
                    fields[-1][1] = self.safe_link(link[1]) if link else ""
                return
            if tag == "instrText":
                if fields:
                    fields[-1][0] += node.text or ""
                return
            if tag in ("t", "tab", "br", "cr", "noBreakHyphen", "softHyphen"):
                text = {
                    "tab": "\t",
                    "br": "\n",
                    "cr": "\n",
                    "noBreakHyphen": "\u2011",
                    "softHyphen": "\u00ad",
                }.get(tag, node.text)
                if not fields or fields[-1][1] is not None:
                    span(runs, text, marks, href or (fields[-1][1] if fields else ""))
                return
            if tag in ("footnoteReference", "endnoteReference"):
                self.notes.append((tag.removesuffix("Reference"), attr(node, "id")))
                span(runs, f"[{len(self.notes)}]", marks, href)
                return
            if tag == "AlternateContent":
                if len(node):
                    walk(node[0], marks, href)
                return
            if tag in ("drawing", "pict", "object", "oMath", "oMathPara", "sym"):
                box = first(node, "txbxContent")
                if box is not None:
                    boxes.append(box)
                else:
                    flush()
                    results.append(
                        self.picture(node)
                        if tag in ("drawing", "pict")
                        else self.opaque(node)
                    )
                return
            for sub in node:
                walk(sub, marks, href)

        walk(p)
        flush()
        for box in boxes:
            for sub in box:
                if local(sub.tag) == "p":
                    results.extend(self.paragraph(sub))
        if not results:
            self.warn("EMPTY_PARAGRAPHS")
        title = "".join(
            r["text"] for _, d in results for r in d.get("runs", [])
        ).strip()
        if title and ("title" in names or level == 1):
            self.titles.setdefault(1 if "title" in names else 2, title)
        return results

    def table(self, node):
        if any(
            first(node, t) is not None
            for t in ("tbl", "drawing", "pict", "numPr", "oMath", "object")
        ):
            for sub in node.iter():
                if local(sub.tag) in ("drawing", "pict"):
                    self.picture(sub)
            return self.opaque(node)
        rows, previous = [], {}
        width = None
        for tr in node.findall("{*}tr"):
            row, next_merges, col = [], {}, 0
            for tc in tr.findall("{*}tc"):
                pr = child(tc, "tcPr")
                size = int(value(pr, "gridSpan", "1"))
                if not 1 <= size <= 10000:
                    return self.opaque(node)
                merge = child(pr, "vMerge")
                if merge is not None and attr(merge) != "restart":
                    if (
                        col not in previous
                        or previous[col]["colspan"] != size
                        or plain(tc)
                    ):
                        return self.opaque(node)
                    previous[col]["rowspan"] += 1
                    next_merges[col] = previous[col]
                else:
                    runs = []
                    for i, p in enumerate(tc.findall("{*}p")):
                        if i:
                            span(runs, "\n")
                        # Word requires a paragraph even in a blank cell. The cell
                        # and its paragraph separators have already been retained.
                        if not len(p):
                            continue
                        for kind, data in self.paragraph(p):
                            if kind not in ("paragraph", "custom.quote"):
                                return self.opaque(node)
                            runs.extend(data["runs"])
                    cell = dict(runs=runs, rowspan=1, colspan=size)
                    if merge is not None:
                        next_merges[col] = cell
                    row.append(cell)
                col += size
            if not row or (width is not None and col != width):
                return self.opaque(node)
            rows.append(row)
            width, previous = col, next_merges
        return ("table", dict(rows=rows)) if rows else self.opaque(node)

    def append(self, kind, data):
        if kind != "item":
            self.current_num = None
            self.blocks.append(dict(type=kind, data=data))
            return
        num, depth = data.pop("num"), data.pop("depth")
        fmt = self.formats.get((self.nums.get(num), str(depth)), "decimal")
        ordered = fmt != "bullet"
        if self.current_num != num:
            self.current_num = num
            self.stack = []
            self.blocks.append(dict(type="list", data=dict(ordered=ordered, items=[])))
        group = self.blocks[-1]["data"]
        if ordered != group["ordered"]:
            self.warn("LIST_KIND_MIXED")
            self.ingest["numbering"].append(dict(location=self.location, format=fmt))
        if depth > len(self.stack) or depth < 0:
            self.warn("LIST_DEPTH_ADJUSTED")
        self.stack = self.stack[: max(0, depth)]
        items = self.stack[-1]["children"] if self.stack else group["items"]
        data["children"] = []
        items.append(data)
        self.stack.append(data)

    def convert(self):
        root = self.pkg.xml("word/document.xml")
        body = child(root, "body")
        if body is None:
            raise ValueError("Document lacks body")
        if any(
            local(n.tag) in ("ins", "del", "moveFrom", "moveTo") for n in body.iter()
        ):
            self.warn("REVISIONS_PRESENT")
        if "word/comments.xml" in self.pkg.parts:
            self.warn("COMMENTS_EXCLUDED")
        parts = []
        join = False
        for i, node in enumerate(body):
            self.location = f"body/{i}"
            tag = local(node.tag)
            if tag == "sectPr":
                continue
            if tag == "p":
                new = self.paragraph(node)
                if join and new and parts and new[0][0] == parts[-1][0] == "paragraph":
                    parts[-1][1]["runs"].extend(new.pop(0)[1]["runs"])
                join = child(child(child(node, "pPr"), "rPr"), "del") is not None
                parts.extend(new)
            else:
                join = False
                parts.append(self.table(node) if tag == "tbl" else self.opaque(node))

        used = set()
        for i, (kind, data) in enumerate(parts):
            if kind == "image":
                for pos in (i + 1, i - 1):
                    if (
                        0 <= pos < len(parts)
                        and parts[pos][0] == "caption"
                        and pos not in used
                    ):
                        data["caption"] = parts[pos][1]["runs"]
                        used.add(pos)
                        break
        for i, (kind, data) in enumerate(parts):
            self.location = f"block/{i}"
            if i not in used:
                self.append("paragraph" if kind == "caption" else kind, data)
        for index, (kind, num) in enumerate(self.notes, 1):
            notes = self.pkg.xml(f"word/{kind}s.xml")
            note = (
                next((n for n in notes if attr(n, "id") == num), None)
                if notes is not None
                else None
            )
            if note is None:
                self.warn("NOTE_MISSING")
            else:
                runs = []
                span(runs, plain(note))
                self.append("custom.footnote", dict(marker=str(index), runs=runs))
        counts = Counter()
        for block in self.blocks:
            base = [block["type"], block["data"]]
            key = self.canonical(base)
            prefix = self.canonical(base + [counts[key]])
            block["id"] = "b_" + sha256(prefix).hexdigest()[:16]
            counts[key] += 1

        props = {}
        core = self.pkg.xml("docProps/core.xml")
        if core is not None:
            for n in core:
                tag = local(n.tag)
                if tag == "title" and (n.text or "").strip():
                    self.titles[0] = n.text.strip()
                elif tag in ("creator", "created", "modified", "language"):
                    props["author" if tag == "creator" else tag] = n.text
        for name in sorted(self.pkg.parts):
            match = re.fullmatch(r"word/(header|footer)\d+\.xml", name)
            if match:
                props.setdefault(match[1] + "s", []).append(plain(self.pkg.xml(name)))
        self.titles[3] = Path(self.pkg.source["filename"]).stem.strip() or "Untitled"
        return dict(
            version="1.0",
            title=self.titles[min(self.titles)],
            blocks=self.blocks,
            assets=self.pkg.assets,
            meta=dict(doc=props, source=self.pkg.source, ingest=self.ingest),
        )

    @staticmethod
    def canonical(value):
        return json.dumps(
            value, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode()
