"""Load invoice / work-order documents and extract structured fields.

Text PDFs are read with pypdf (exact positions). Scanned PDFs and images go
through Tesseract OCR when it is installed; otherwise a warning is returned and
the caller routes the case to human review. Every extracted value is a Field:
{"value", "confidence", "source": {"page", "bbox", "text", "method"}} with
bbox normalised to 0..1, top-left origin, page index 0-based.
"""
from __future__ import annotations

import io
import re
import functools
import shutil
import threading
from statistics import mean
from typing import Any

PDF_TEXT_CONF = 0.98
MONTHS = {m: i + 1 for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}


# --------------------------------------------------------------------------- loading

def _kind_from_name(filename: str) -> str:
    return "pdf" if filename.lower().endswith(".pdf") else "image"


# PDFium is not thread-safe (parallel bench / job workers crashed the process), so serialise every call into it.
PDFIUM_LOCK = threading.RLock()


def _pdfium_locked(fn):
    """Hold the lock for the whole call and close any PdfDocument opened inside it, still under the lock."""
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        import gc
        with PDFIUM_LOCK:
            try:
                return fn(*a, **kw)
            finally:
                gc.collect()  # finalise PdfDocument/page objects now, not later on another thread
    return wrapper


@_pdfium_locked
def _pdf_text_lines_pdfium(data: bytes) -> tuple[list[dict], list[dict]]:
    """Positioned text lines via pdfium text rectangles (accurate for wrapped paragraphs)."""
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(data)
    pages, lines = [], []
    for pi in range(len(pdf)):
        page = pdf[pi]
        w, h = page.get_size()
        pages.append({"index": pi, "width": float(w), "height": float(h)})
        tp = page.get_textpage()
        for i in range(tp.count_rects()):
            left, bottom, right, top = tp.get_rect(i)
            text = re.sub(r"\s+", " ", tp.get_text_bounded(left, bottom, right, top)).strip()
            if not text:
                continue
            bbox = [left / w, 1 - top / h, right / w, 1 - bottom / h]
            lines.append({"text": text, "page": pi, "bbox": [round(min(max(v, 0.0), 1.0), 4) for v in bbox],
                          "conf": PDF_TEXT_CONF, "method": "pdf-text"})
    return pages, lines


def _pdf_text_lines(reader: Any) -> tuple[list[dict], list[dict]]:
    """Fallback: (pages, lines) from pypdf's text visitor (approximate positions)."""
    pages, lines = [], []
    for pi, page in enumerate(reader.pages):
        w, h = float(page.mediabox.width), float(page.mediabox.height)
        pages.append({"index": pi, "width": w, "height": h})
        frags: list[dict] = []

        def visit(text, cm, tm, font_dict, font_size, _pi=pi, _w=w, _h=h, _frags=frags):
            t = (text or "").strip()
            if not t:
                return
            x = tm[4] * cm[0] + tm[5] * cm[2] + cm[4]
            y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
            fs = abs(font_size * (tm[3] if tm[3] else 1)) or 10.0
            x1 = x + len(t) * fs * 0.5
            bbox = [x / _w, 1 - (y + fs * 0.9) / _h, x1 / _w, 1 - (y - fs * 0.2) / _h]
            bbox = [round(min(max(v, 0.0), 1.0), 4) for v in bbox]
            _frags.append({"text": t, "page": _pi, "bbox": bbox, "conf": PDF_TEXT_CONF, "method": "pdf-text"})

        page.extract_text(visitor_text=visit)
        lines.extend(frags)
    return pages, lines


def _runs(mask, k: int, axis: int):
    """Pixels on a straight run of at least k dark pixels along axis (1 = horizontal, 0 = vertical)."""
    import numpy as np
    m = mask if axis == 1 else mask.T
    if m.shape[1] < k:
        return np.zeros_like(mask)
    c = np.cumsum(np.pad(m, ((0, 0), (1, 0))).astype(np.int32), axis=1)
    full = (c[:, k:] - c[:, :-k]) == k  # the window starting here is all dark
    s = np.cumsum(np.pad(full, ((0, 0), (1, 0))).astype(np.int32), axis=1)
    idx = np.arange(m.shape[1])
    lo, hi = np.clip(idx - k + 1, 0, full.shape[1]), np.clip(idx + 1, 0, full.shape[1])
    hit = (s[:, hi] - s[:, lo]) > 0  # pixel lies inside at least one all-dark window
    return hit if axis == 1 else hit.T


def _remove_rules(dark):
    """Drop table borders and ruled lines from a binary image so Tesseract reads the cells between them.
    Hand-drawn lines wobble, so each direction tolerates a 2 px drift. Letters are far shorter than the
    run lengths used here, so text is kept."""
    import numpy as np

    def spread(a, axis, n):
        out = a.copy()
        for d in range(1, n + 1):
            out |= np.roll(a, d, axis) | np.roll(a, -d, axis)
        return out
    h, w = dark.shape
    horizontal = spread(_runs(spread(dark, 0, 2), max(40, w // 10), 1), 0, 1)
    vertical = spread(_runs(spread(dark, 1, 2), max(40, h // 30), 0), 1, 1)
    return dark & ~(horizontal | vertical)


def _preprocess(img, clean: bool = False):
    """Greyscale, autocontrast, upscale x2 and threshold; with clean, also remove table and ruled lines."""
    import numpy as np
    from PIL import Image, ImageOps
    g = ImageOps.autocontrast(img.convert("L"))
    g = g.resize((g.width * 2, g.height * 2), Image.LANCZOS)
    dark = np.array(g) < 150
    if clean:
        dark = _remove_rules(dark)
    return Image.fromarray(np.where(dark, 0, 255).astype(np.uint8))


_SPECK = re.compile(r"[-_=.,:;~'`\"\u2014\u2013\u2018\u2019]+")


def _drop_specks(words: list[dict]) -> list[dict]:
    """Specks left where ruled lines crossed the writing come back as junk tokens at the ends of a line.
    Trim, from either end, tokens made only of dashes, dots or underscores, and one- or two-character tokens
    read below 30%. Tokens inside a line ("Branch - Vault") are kept. A count read below 30% at a line end is
    not trusted: it is dropped, the count is then missing and the case goes to a person."""
    def junk(w: dict) -> bool:
        t = w["t"]
        return bool(_SPECK.fullmatch(t)) or (len(t) <= 2 and w["c"] < 0.3)
    while words and junk(words[-1]):
        words = words[:-1]
    while words and junk(words[0]):
        words = words[1:]
    return words


def _ocr_lines(img, page_index: int, clean: bool = False) -> list[dict]:
    """OCR one PIL image into line dicts (words grouped by block/par/line)."""
    import pytesseract
    from pytesseract import Output
    proc = _preprocess(img, clean)
    data = pytesseract.image_to_data(proc, output_type=Output.DICT, config="--psm 6")
    groups: dict[tuple, list[dict]] = {}
    for i, word in enumerate(data["text"]):
        word = (word or "").strip()
        try:
            conf = float(data["conf"][i])
        except (TypeError, ValueError):
            conf = -1
        if not word or conf < 0:
            continue
        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        groups.setdefault(key, []).append({
            "t": word, "c": conf / 100.0, "l": data["left"][i], "tp": data["top"][i],
            "w": data["width"][i], "h": data["height"][i]})
    W, H = proc.size
    out = []
    for words in groups.values():
        words.sort(key=lambda d: d["l"])
        if clean:
            words = _drop_specks(words)
            if not words:
                continue
        x0 = min(d["l"] for d in words); y0 = min(d["tp"] for d in words)
        x1 = max(d["l"] + d["w"] for d in words); y1 = max(d["tp"] + d["h"] for d in words)
        out.append({
            "text": " ".join(d["t"] for d in words), "page": page_index,
            "bbox": [round(x0 / W, 4), round(y0 / H, 4), round(x1 / W, 4), round(y1 / H, 4)],
            "conf": round(mean(d["c"] for d in words), 3), "method": "ocr"})
    out.sort(key=lambda ln: (ln["bbox"][1], ln["bbox"][0]))
    return out


def _pdf_page_images(data: bytes, reader: Any) -> list:
    """One PIL image per page: embedded scan if present, else a rendering."""
    images = []
    for pi, page in enumerate(reader.pages):
        img = None
        try:
            if page.images:
                img = page.images[0].image
        except Exception:
            img = None
        if img is None:
            img = _render_pdf_page(data, pi, 2.0)
        images.append(img)
    return images


@_pdfium_locked
def _render_pdf_page(data: bytes, page: int, scale: float):
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(data)
    return pdf[page].render(scale=scale).to_pil()


def load_document(data: bytes, filename: str) -> dict:
    """Read a PDF or image into pages + positioned text lines (OCR if needed)."""
    warnings: list[str] = []
    kind = "image"
    pages: list[dict] = []
    lines: list[dict] = []
    images: list = []
    page_count = 0
    ocr_available = bool(shutil.which("tesseract"))
    if ocr_available:
        try:
            import pytesseract  # noqa: F401
        except ImportError:
            ocr_available = False

    if _kind_from_name(filename) == "pdf":
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(data))
            page_count = len(reader.pages)
            try:
                pages, lines = _pdf_text_lines_pdfium(data)
            except Exception:
                pages, lines = _pdf_text_lines(reader)
            if sum(len(ln["text"]) for ln in lines) >= 20:
                kind = "text-pdf"
            else:
                kind = "scanned-pdf"
                lines = []
                images = _pdf_page_images(data, reader)
        except Exception as exc:  # corrupt / encrypted
            kind = "scanned-pdf"
            warnings.append(f"Could not read PDF: {type(exc).__name__}")
    else:
        try:
            from PIL import Image
            images = [Image.open(io.BytesIO(data))]
            images[0].load()
        except Exception as exc:
            warnings.append(f"Could not read image: {type(exc).__name__}")

    ocr_used = False
    clean_lines: list[dict] = []
    if kind != "text-pdf":
        if images:
            page_count = len(images)
            pages = [{"index": i, "width": im.width, "height": im.height} for i, im in enumerate(images)]
        if not ocr_available:
            warnings.append("OCR engine unavailable")
        else:
            for i, im in enumerate(images):
                try:
                    lines.extend(_ocr_lines(im, i))
                    ocr_used = True
                except Exception as exc:
                    warnings.append(f"OCR failed on page {i + 1}: {type(exc).__name__}")
                try:  # second reading with table borders and ruled lines removed (handwritten forms)
                    clean_lines.extend(_ocr_lines(im, i, clean=True))
                except Exception:  # noqa: BLE001 - the first reading still stands
                    pass
            if ocr_used and not lines:
                warnings.append("OCR found no text")

    mean_conf = round(mean(ln["conf"] for ln in lines), 3) if lines else 0.0
    if ocr_used and lines and mean_conf < 0.7:
        warnings.append(f"Low OCR confidence ({mean_conf:.2f})")
    return {
        "filename": filename, "kind": kind, "page_count": page_count, "pages": pages,
        "lines": lines, "text": "\n".join(ln["text"] for ln in lines),
        "clean_lines": clean_lines,
        "quality": {"ocr_used": ocr_used, "ocr_available": ocr_available,
                    "mean_confidence": mean_conf, "warnings": warnings},
    }


@_pdfium_locked
def render_page_png(data: bytes, filename: str, page: int = 0, max_width: int = 1100) -> bytes:
    """Render one page (PDF) or the image itself to PNG bytes, at most max_width wide."""
    if _kind_from_name(filename) == "pdf":
        import pypdfium2 as pdfium
        with PDFIUM_LOCK:  # pdfium is not thread-safe (page images are served while jobs run)
            pdf = pdfium.PdfDocument(data)
            pg = pdf[min(max(page, 0), len(pdf) - 1)]
            img = pg.render(scale=max_width / pg.get_width()).to_pil()
    else:
        from PIL import Image
        img = Image.open(io.BytesIO(data))
        img.load()
    if img.width > max_width:
        img = img.resize((max_width, round(img.height * max_width / img.width)))
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG")
    return buf.getvalue()


# --------------------------------------------------------------------------- field helpers

def _fix_digits(s: str) -> str:
    return s.translate(str.maketrans({"O": "0", "o": "0", "I": "1", "l": "1", "|": "1"}))


def _union(boxes: list) -> list | None:
    boxes = [b for b in boxes if b]
    if not boxes:
        return None
    return [min(b[0] for b in boxes), min(b[1] for b in boxes),
            max(b[2] for b in boxes), max(b[3] for b in boxes)]


def _field(value: Any, line: dict | list | None, fuzzy: bool = False, derived: bool = False) -> dict:
    """Build a Field from one line (or a list of lines) with the standard confidence rules."""
    if value is not None and derived and not line:
        return {"value": value, "confidence": 0.5,
                "source": {"page": 0, "bbox": None, "text": "", "method": "derived"}}
    if value is None or line is None or line == []:
        return {"value": None, "confidence": 0.0,
                "source": {"page": 0, "bbox": None, "text": "", "method": "missing"}}
    ls = line if isinstance(line, list) else [line]
    first = ls[0]
    bbox = _union([ln.get("bbox") for ln in ls])
    text = " ".join(ln["text"] for ln in ls)
    if derived:
        conf, method = 0.5, "derived"
    elif first["method"] == "pdf-text":
        conf, method = (0.6 if fuzzy else PDF_TEXT_CONF), "pdf-text"
    else:
        lc = min(ln["conf"] for ln in ls)
        conf, method = (min(0.6, lc) if fuzzy else min(0.95, lc)), "ocr"
    return {"value": value, "confidence": round(conf, 3),
            "source": {"page": first["page"], "bbox": bbox, "text": text, "method": method}}


def _missing() -> dict:
    return _field(None, None)


def _rows(lines: list[dict]) -> list[dict]:
    """Merge lines that share a baseline (table cells) into rows; keeps the parts."""
    rows: list[dict] = []
    for ln in sorted(lines, key=lambda l: (l["page"], (l["bbox"][1] + l["bbox"][3]) / 2, l["bbox"][0])):
        yc = (ln["bbox"][1] + ln["bbox"][3]) / 2
        h = ln["bbox"][3] - ln["bbox"][1]
        if rows and rows[-1]["page"] == ln["page"] and abs(rows[-1]["_yc"] - yc) < max(0.5 * h, 0.004):
            rows[-1]["parts"].append(ln)
        else:
            rows.append({"page": ln["page"], "_yc": yc, "parts": [ln]})
    out = []
    for r in rows:
        parts = sorted(r["parts"], key=lambda l: l["bbox"][0])
        out.append({"text": " ".join(p["text"] for p in parts), "page": r["page"],
                    "bbox": _union([p["bbox"] for p in parts]), "conf": min(p["conf"] for p in parts),
                    "method": parts[0]["method"], "parts": parts})
    return out


class _Doc:
    """Search helper over a loaded document's lines and merged rows."""

    def __init__(self, doc: dict):
        self.doc = doc
        self.lines = doc["lines"]
        self.rows = _rows(self.lines)

    def find(self, rx: re.Pattern, rows_too: bool = True):
        for pool in ([self.lines, self.rows] if rows_too else [self.lines]):
            for ln in pool:
                m = rx.search(ln["text"])
                if m:
                    return m, ln
        return None, None

    def section(self, start: re.Pattern, ends: list[re.Pattern]) -> list[dict]:
        lines = self.lines
        for i, ln in enumerate(lines):
            if start.search(ln["text"]):
                out = []
                for nxt in lines[i + 1:]:
                    if any(e.search(nxt["text"]) for e in ends):
                        break
                    out.append(nxt)
                return out
        return []


# --------------------------------------------------------------------------- regexes

_I = re.I
_WO = re.compile(r"\bW[O0]\s*[-–—]?\s*([0-9OIl](?:\s?[0-9OIl]){1,4})\s*[-–—]?\s*([A-Z])\b")
_FT = re.compile(r"\bFT\s*[-–—]?\s*([0-9OIl]{2,5})\s*[-–—]?\s*([A-Z])\b")
_INV = re.compile(r"\bINV\s*[-–—]?\s*([0-9OIl]{3,})\b", _I)
_DATE = re.compile(r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+([0-9OIl]{1,2})\s*,?\s*([0-9OIl]{4})\b", _I)
_VENDOR = re.compile(r"([A-Z][\w&.']*(?:\s[A-Z][\w&.']*)*?)\s*[|Il!]\s*Vendor\s+(V\s*[-–—]?\s*[0-9OIl]{2,5})", _I)
_REQUESTER = re.compile(r"([A-Z][\w&.']*(?:\s[A-Z][\w&.']*)*?)\s*[|Il!]\s*Facilities\b")
_LOCATION = re.compile(
    r"([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s+Branch\s*[-–—]\s*(?!Access|Service|Terms|ISSUED|ASSIGNED|Priority)((?:Main\s+)?[A-Z][a-z]+)")
_LOCATION_FUZZY = re.compile(r"([\w ]{3,30}?\bBranch\s*[-–—]\s*\w+)", _I)
_TERMS = re.compile(r"Terms:?\s*(Net\s*[0-9OIl]+|Due\s+on\s+receipt)", _I)
_MONEY = r"[0-9OIl][0-9OIl,]*\s?[.,]\s?[0-9Ol]{2}"
_MONEY_RX = re.compile(_MONEY)
_BANK = re.compile(
    r"\b(?:new|changed|updated|revised|different)\s+(?:bank|banking|remittance|payment)\s*(?:account|details|instructions|information)?|"
    r"\b(?:bank|banking|remittance)\s+(?:account\s+)?(?:details|information|instructions)?\s*(?:have\s+|has\s+|were\s+)?(?:changed|updated|been\s+changed)", _I)
_FOOTER = re.compile(r"field record|dispatch record|electronic (?:submission|approval)|synthetic test|not payable|page\s*\d\s*of\s*\d", _I)

H_NOTES = re.compile(r"COMPLETION\s*NOTES", _I)
H_BILLING = re.compile(r"BILLING\s*DETAIL", _I)
H_RECORD = re.compile(r"SERVICE\s*RECORD", _I)
H_DESC = re.compile(r"WORK\s*DESCRIPTION", _I)
H_SCOPE = re.compile(r"AUTHORI[SZ]ED\s*SERVICE\s*SCOPE", _I)
H_SITE = re.compile(r"SITE\s*INSTRUCTIONS", _I)


def _money(s: str) -> float | None:
    s = _fix_digits(s.strip().lstrip("$S§").strip())
    m = re.match(r"^(.*?)\s?[.,]\s?(\d{2})$", s)
    if not m:
        return None
    whole = re.sub(r"[^\d]", "", m.group(1)) or "0"
    return float(f"{whole}.{m.group(2)}")


def _nospace(s: str) -> str:
    return re.sub(r"\s", "", s)


def _norm_wo(m: re.Match) -> str:
    return f"WO-{_fix_digits(_nospace(m.group(1)))}-{m.group(2).upper()}"


def _norm_date(m: re.Match) -> str:
    mon = MONTHS[m.group(1).lower()[:3]]
    return f"{int(_fix_digits(m.group(3))):04d}-{mon:02d}-{int(_fix_digits(m.group(2))):02d}"


def _norm_vendor_id(raw: str) -> str:
    digits = _fix_digits(re.sub(r"[^0-9OIl]", "", raw[1:]))
    return f"V-{digits}"


def service_code_for(item: str) -> str:
    t = item.lower()
    if "lock" in t:
        if re.search(r"replac|install", t):
            return "LOCK_REPLACE"
        if re.search(r"inspect|servic|check|maint", t):
            return "LOCK_INSPECT"
        return "OTHER"
    if re.search(r"\bbox|\bsd\b|safe deposit", t) and re.search(r"maint|servic|clean|inspect", t):
        return "SD_BOX_MAINT"
    return "OTHER"


# --------------------------------------------------------------------------- shared extractors

def _first(d: _Doc, rx: re.Pattern, fmt, fuzzy: bool = False) -> dict:
    m, ln = d.find(rx)
    return _field(fmt(m), ln, fuzzy=fuzzy) if m else _missing()


def _location(d: _Doc) -> dict:
    m, ln = d.find(_LOCATION)
    if m:
        prefix = re.sub(r"^(?:Facilities|Corp)\s+", "", m.group(1))
        return _field(f"{prefix} Branch - {m.group(2)}", ln)
    m, ln = d.find(_LOCATION_FUZZY)
    return _field(re.sub(r"\s+", " ", m.group(1)).strip(), ln, fuzzy=True) if m else _missing()


def _vendor(d: _Doc) -> tuple[dict, dict]:
    m, ln = d.find(_VENDOR)
    if not m:
        return _missing(), _missing()
    name = re.sub(r"^Facilities\s+", "", m.group(1))
    return _field(name, ln), _field(_norm_vendor_id(m.group(2)), ln)


def _field_ticket(d: _Doc) -> dict:
    return _first(d, _FT, lambda m: f"FT-{_fix_digits(m.group(1))}-{m.group(2).upper()}")


def _line_items(d: _Doc) -> list[dict]:
    rows = d.rows
    start = next((i for i, r in enumerate(rows) if re.search(r"service\s*item|qty.*unit|unit\s*rate", r["text"], _I)), -1)
    items = []
    for r in rows[start + 1:]:
        if re.match(r"^\W*(?:authori[sz]ed\s+estimate|sub\s*-?\s*total|total|tax)\b", r["text"], _I):
            break
        item = _parse_item_row(r)
        if item:
            items.append(item)
    return items


def _join_currency(toks: list[str]) -> list[str]:
    """OCR often splits "$ 50.00" into two tokens; join a lone currency sign to the number after it."""
    out: list[str] = []
    for t in toks:
        if out and out[-1] in ("$", "§") and re.match(r"^[0-9OIl]", t):
            out[-1] = "$" + t
        else:
            out.append(t)
    return out


def _parse_item_row(r: dict) -> dict | None:
    toks = _join_currency(r["text"].split())
    num = re.compile(r"^(?:[$S§]?[0-9OIl][0-9OIl,]*(?:[.,][0-9Ol]{2})?|[—–-]{1,3})$")
    idx = next((i for i, t in enumerate(toks) if i >= 1 and num.match(t)
                and re.search(r"[A-Za-z]{2}", " ".join(toks[:i]))), None)
    if idx is None:
        return None
    item = " ".join(toks[:idx]).strip(" |:")
    tail = toks[idx:]
    money = [t for t in tail if re.search(r"[.,]", t) or t.startswith("$")]
    ints = [t for t in tail if re.match(r"^[0-9OIl]{1,3}$", t) and t not in money]
    qty = int(_fix_digits(ints[0])) if ints else None
    rate = _money(money[0]) if money else None
    amount = _money(money[1]) if len(money) > 1 else None

    def cell(token: str | None, value) -> dict:
        if value is None:
            return _field(None, None)
        for p in r["parts"]:
            if token and token in p["text"].split():
                return _field(value, p)
        return _field(value, r)

    # blank qty / amount cells ("—") stay None with confidence 0 but keep the row bbox for the UI
    qf, rf, af = cell(ints[0] if ints else None, qty), cell(money[0] if money else None, rate), \
        cell(money[1] if len(money) > 1 else None, amount)
    for f in (qf, af):
        if f["value"] is None and any(re.match(r"^[—–-]{1,3}$", t) for t in tail):
            f["source"] = {"page": r["page"], "bbox": r["bbox"], "text": r["text"], "method": r["method"]}
    return {"item": item, "service_code": service_code_for(item), "qty": qf, "unit_rate": rf, "amount": af}


def _total_field(d: _Doc, rx: re.Pattern) -> dict:
    for r in d.rows:
        if rx.search(r["text"]):
            vals = _MONEY_RX.findall(r["text"])
            if vals:
                return _field(_money(vals[-1]), r)
    return _missing()


def _annotations(d: _Doc, label: str) -> tuple[list[str], dict | None]:
    """Handwritten-style remarks: text next to / below the signer line that is not footer boilerplate."""
    sig = next((ln for ln in d.lines if re.search(label + r"\s*:", ln["text"], _I)), None)
    if not sig:
        return [], None
    notes = []
    rest = re.sub(label + r":?\s*[A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*)?", "", sig["text"], count=1, flags=_I).strip(" -|")
    if len(rest) >= 3:
        notes.append(rest)
    sig_y = (sig["bbox"][1] + sig["bbox"][3]) / 2
    for ln in d.lines:
        if ln is sig or ln["page"] != sig["page"] or _FOOTER.search(ln["text"]):
            continue
        if (ln["bbox"][1] + ln["bbox"][3]) / 2 >= sig_y - 0.01 and len(ln["text"].strip()) >= 3:
            notes.append(ln["text"].strip())
    return notes, sig


# --------------------------------------------------------------------------- public extractors

def _extract_work_order(doc: dict) -> dict:
    d = _Doc(doc)
    vname, vid = _vendor(d)
    desc_lines = d.section(H_DESC, [H_SCOPE, H_SITE])
    if desc_lines:
        description = _field(" ".join(l["text"] for l in desc_lines), desc_lines)
    else:
        m, ln = d.find(re.compile(r"^(?:maintain|replace|service)\b.*", _I))
        description = _field(m.group(0), ln, fuzzy=True) if m else _missing()
    m, ln = d.find(re.compile(r"Authori[sz]ed\s+estimate\D{0,12}(" + _MONEY + ")", _I))
    auth = _field(_money(m.group(1)), ln) if m else _missing()
    m, ln = d.find(_REQUESTER)
    requester = _field(re.sub(r"^Facilities\s+", "", m.group(1)) + " | Facilities", ln) if m else _missing()
    items = _line_items(d)
    if auth["value"] is None and items and all(i["amount"]["value"] is not None for i in items):
        auth = _field(round(sum(i["amount"]["value"] for i in items), 2), None, derived=True)
        auth["source"]["text"] = "sum of line items"
    m, ln = d.find(re.compile(r"\(USD\)|\bUSD\b"))
    currency = _field("USD", ln) if m else _missing()
    annotations, _ = _annotations(d, "Coordinator")
    return {
        "wo_number": _first(d, _WO, _norm_wo),
        "wo_date": _first(d, _DATE, _norm_date),
        "location": _location(d), "requester": requester,
        "vendor_id": vid, "vendor_name": vname,
        "priority": _first(d, re.compile(r"Priority:?\s*([A-Za-z]+)", _I), lambda m: m.group(1).capitalize()),
        "description": description, "authorized_total": auth,
        "field_ticket": _field_ticket(d),
        "line_items": items, "currency": currency, "annotations": annotations,
        "raw_text": doc["text"],
    }


_PAY_WORD = re.compile(r"\b(?:bank\w*|remit\w*|account|iban|swift|routing|wire|ach|payee|payment\s+(?:details|instructions)|"
                       r"pay(?:ing)?\s+into|send\s+payment|payment\s+should)\b", _I)
_CHANGE_WORD = re.compile(r"\b(?:new|chang\w+|updat\w+|revis\w+|different|replac\w+|switch\w+|moved|amended)\b", _I)
_NO_CHANGE = re.compile(r"\b(?:no|not|without|unchanged)\s+(?:\w+\s+){0,2}(?:chang\w+|updat\w+)|\bunchanged\b", _I)


def _bank_change_line(d: _Doc) -> dict | None:
    """Line holding a sentence that talks about changed/new bank or remittance details, else None.

    Any sentence that mentions a payment destination (bank, remit, account ...) together with a change word
    (new, changed, updated, revised ...) counts, so wording such as "please remit to our new account" is caught.
    """
    lines = d.lines
    text, starts = "", []
    for ln in lines:
        starts.append(len(text))
        text += ln["text"] + " "
    pos = 0
    for sent in re.split(r"(?<=[.!?;])\s+", text):
        start = text.find(sent, pos)
        pos = start + len(sent)
        if _PAY_WORD.search(sent) and _CHANGE_WORD.search(sent) and not _NO_CHANGE.search(sent):
            idx = max(i for i, s in enumerate(starts) if s <= start)
            return lines[idx]
    return None


def _extract_invoice(doc: dict) -> dict:
    d = _Doc(doc)
    vname, vid = _vendor(d)
    if vname["value"] is None:
        m, ln = d.find(re.compile(r"^[A-Z][\w&.' ]*\bCorp\b", _I))
        vname = _field(m.group(0).title(), ln, fuzzy=True) if m else _missing()

    m, ln = d.find(re.compile(r"Work\s*order\s*(?:reference|ref\.?|#|no\.?)\s*:?\s*(W[O0]\s*[-–—]?\s*[0-9OIl](?:\s?[0-9OIl]){1,4}\s*[-–—]?\s*[A-Z])\b", _I))
    if m:
        m2 = _WO.search(m.group(1).upper().replace(" ", ""))
        wo_ref = _field(_norm_wo(m2), ln) if m2 else _missing()
    else:
        wo_ref = _first(d, _WO, _norm_wo, fuzzy=True)
    if wo_ref["value"] is None:
        # Unreadable reference line on a poor scan: the field ticket (FT-104-A) carries the same number.
        ft_m, ft_ln = d.find(_FT)
        if ft_m:
            wo_ref = _field(f"WO-{_fix_digits(_nospace(ft_m.group(1)))}-{ft_m.group(2).upper()}", ft_ln, derived=True)
            wo_ref["source"]["text"] = f"derived from field ticket: {wo_ref['source']['text']}"

    note_lines = d.section(H_NOTES, [H_BILLING, H_RECORD])
    notes = _field(" ".join(l["text"] for l in note_lines), note_lines) if note_lines else _missing()

    items = _line_items(d)
    total = _total_field(d, re.compile(r"^\W*(?:grand\s+)?total\b", _I))
    subtotal = _total_field(d, re.compile(r"^\W*sub\s*-?\s*total\b", _I))
    line_sum = round(sum(i["amount"]["value"] for i in items if i["amount"]["value"] is not None), 2) if items else None
    if subtotal["value"] is None and line_sum is not None:
        subtotal = _field(line_sum, None, derived=True)
        subtotal["source"]["text"] = "sum of line items"
    tax = _total_field(d, re.compile(r"^\W*(?:sales\s+)?tax\b", _I))
    if tax["value"] is None:
        m, ln = d.find(re.compile(r"\bno\s+tax\b|tax[- ]exempt", _I))
        tax = _field(0.0, ln) if m else _missing()

    m, ln = d.find(re.compile(r"\(USD\)|\bUSD\b"))
    if m:
        currency = _field("USD", ln)
    else:
        m, ln = d.find(re.compile(r"\$"))
        currency = _field("USD", ln, derived=True) if m else _missing()

    ln = _bank_change_line(d)
    bank = _field(True, ln) if ln else {"value": False, "confidence": 0.9,
                                        "source": {"page": 0, "bbox": None, "text": "", "method": "derived"}}

    m, ln = d.find(re.compile(r"Service\s*date:?\s*(.+)", _I))
    sd_m = _DATE.search(m.group(1)) if m else None
    inv_date = _first(d, _DATE, _norm_date)
    if sd_m:
        service_date = _field(_norm_date(sd_m), ln)
    elif inv_date["value"]:
        service_date = dict(inv_date, confidence=0.5, source=dict(inv_date["source"], method="derived"))
    else:
        service_date = _missing()

    m, ln = d.find(re.compile(r"(?:^|\s)Technician\s*:\s*([A-Z][A-Za-z.'-]*(?:\s+[A-Z][a-z.'-]*)?)", _I))
    technician = _field(m.group(1).strip(), ln) if m else _missing()
    annotations, _ = _annotations(d, "Technician")
    ft = _field_ticket(d)

    return {
        "invoice_number": _first(d, _INV, lambda m: f"INV-{_fix_digits(m.group(1))}"),
        "invoice_date": inv_date,
        "supplier_name": vname, "vendor_id": vid, "wo_reference": wo_ref,
        "location": _location(d),
        "payment_terms": _first(d, _TERMS, lambda m: re.sub(r"\s+", " ", _fix_digits_net(m.group(1))).title().replace("Net", "Net")),
        "completion_notes": notes, "subtotal": subtotal, "tax": tax, "total": total,
        "currency": currency, "field_ticket": ft, "technician": technician,
        "bank_change_indicator": bank, "service_date": service_date,
        "line_items": items, "annotations": annotations,
        "attachments": [ft["value"]] if ft["value"] else [],
        "raw_text": doc["text"],
    }


def _fix_digits_net(s: str) -> str:
    m = re.match(r"(?i)net\s*([0-9OIl]+)", s)
    return f"Net {_fix_digits(m.group(1))}" if m else s


# ------------------------------------------------------------------ OCR reading choice
def _table_adds_up(rec: dict, total_key: str) -> bool:
    """The billing table is internally consistent: every row has qty x rate = amount and the rows sum to a
    total printed on the document (not one we derived)."""
    items, total = rec.get("line_items") or [], rec.get(total_key) or {}
    if not items or total.get("value") is None or (total.get("source") or {}).get("method") == "derived":
        return False
    amounts = []
    for i in items:
        q, r, a = (i.get(k, {}).get("value") for k in ("qty", "unit_rate", "amount"))
        if a is None:
            return False
        if q is not None and r is not None and abs(q * r - a) > 0.01:
            return False
        amounts.append(a)
    return abs(sum(amounts) - total["value"]) <= 0.01


def _best_reading(doc: dict, extract, total_key: str) -> dict:
    """Use the normal OCR reading unless its table does not add up and the line-free reading's does."""
    rec = extract(doc)
    clean = doc.get("clean_lines") or []
    if not clean or _table_adds_up(rec, total_key):
        return rec
    alt = extract({**doc, "lines": clean, "text": "\n".join(ln["text"] for ln in clean)})
    if _table_adds_up(alt, total_key):
        alt["ocr_reading"] = "table lines removed"
        return alt
    return rec


def extract_work_order(doc: dict) -> dict:
    return _best_reading(doc, _extract_work_order, "authorized_total")


def extract_invoice(doc: dict) -> dict:
    return _best_reading(doc, _extract_invoice, "total")
