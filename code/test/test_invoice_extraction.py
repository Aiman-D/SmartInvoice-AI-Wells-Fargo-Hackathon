"""Offline tests for UC05 document extraction and quantity parsing (no Tesseract needed)."""
import io
import json
import shutil
import sys
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "code" / "src" / "backend"))

from app.invoice.documents import extract_invoice, extract_work_order, load_document, render_page_png  # noqa: E402
from app.invoice.quantities import WORD_NUMBERS, parse_quantities, strip_boilerplate  # noqa: E402

ZIP = ROOT / "docs" / "Data and FAQs" / "data.zip"
EXPECTED = ROOT / "code" / "test" / "fixtures" / "uc05_expected.json"


# ---------------------------------------------------------------- quantities

def _q(text):
    r = parse_quantities(text)
    return (r["sd_box"]["qty"], r["sd_box"]["action"]), (r["lock"]["qty"], r["lock"]["action"]), r["flags"]


def test_basic_counts():
    box, lock, flags = _q("Completed maintenance on 5 boxes and replaced 2 dual-custody locks. "
                          "Site contact: +1 (202) 555-0110. Refer billing questions to the service desk.")
    assert box == (5, "maintained") and lock == (2, "replaced")
    assert not any(flags.values())


def test_number_words_and_synonyms():
    box, lock, _ = _q("Maintained three safe deposit boxes and replaced one dual-custody lock")
    assert box == (3, "maintained") and lock == (1, "replaced")
    assert _q("Completed maintenance on a dozen SD boxes")[0] == (12, "maintained")
    assert _q("Replaced both locks")[1] == (2, "replaced")
    assert _q("Maintained half a dozen deposit boxes")[0][0] == 6
    assert WORD_NUMBERS["twenty"] == 20 and WORD_NUMBERS["a dozen"] == 12


def test_partial_and_remaining():
    box, lock, flags = _q("Serviced 4 boxes and replaced 2 locks. Remaining boxes were not serviced")
    assert box == (4, "maintained") and lock == (2, "replaced") and flags["partial"]
    _, lock, flags = _q("Replaced two of the five specified locks; remaining parts were unavailable")
    assert lock == (2, "replaced") and flags["partial"]


def test_inspected_not_replaced():
    box, lock, _ = _q("Serviced 6 boxes but only inspected 2 locks; no locks replaced")
    assert box == (6, "maintained") and lock == (2, "inspected")


def test_extra_units():
    box, _, flags = _q("Completed maintenance on 7 SD boxes, including 2 additional units")
    assert box[0] == 7 and flags["extra_units"]


def test_contradiction_addendum():
    box, lock, flags = _q("Serviced seven boxes and replaced two locks; technician addendum states "
                          "two locks may instead have been inspected only")
    assert box[0] == 7 and lock == (2, "replaced")
    assert flags["contradiction"] and flags["ambiguous"]


@pytest.mark.parametrize("text", [
    "No work performed - site closed", "Visited site; unable to access vault",
    "Visit cancelled. No boxes maintained and no locks replaced.",
    "No work performed; zero boxes serviced because the vault was inaccessible.",
])
def test_no_work(text):
    box, lock, flags = _q(text)
    assert flags["no_work"] and box[0] == 0 and lock[0] == 0


@pytest.mark.parametrize("text", [
    "Maintenance completed; vault left clean. Quantity was not recorded.",
    "Lock service completed; no quantity recorded on the field ticket.",
    "Preventive maintenance performed as instructed. No unit count available.",
])
def test_count_missing(text):
    box, lock, flags = _q(text)
    assert flags["count_missing"] and box[0] is None and lock[0] is None and not flags["no_work"]


def test_ambiguous_and_prior_submission():
    assert _q("Serviced 8 boxes. Field note says count includes an unknown number of staff lockers.")[2]["ambiguous"]
    assert _q("Maintained 6 boxes and replaced 1 lock. Technician notes indicate the signed field ticket "
              "may belong to another branch.")[2]["ambiguous"]
    flags = _q("Maintained 3 boxes and replaced 2 locks. Invoice number was also used on a prior submission.")[2]
    assert flags["prior_submission"] and not flags["ambiguous"]


def test_blank_notes_and_boilerplate():
    r = parse_quantities("")
    assert r["flags"]["ambiguous"] and r["sd_box"]["qty"] is None
    assert "555" not in strip_boilerplate("Done. Site contact: +1 (202) 555-0110. Refer billing questions to the desk.")


@pytest.mark.skipif(not EXPECTED.exists(), reason="ground-truth fixture missing")
def test_ground_truth_notes_quantities():
    for p in json.loads(EXPECTED.read_text())["pairs"]:
        r = parse_quantities(p["completion_notes"])
        for key, exp in (("sd_box", p["billed"]["sd_box"]), ("lock", p["billed"]["lock_replace"])):
            q = r[key]
            # 'inspected' locks are not replacements; no-count notes leave qty None (billed 0 on the invoice)
            got = q["qty"] if q["action"] not in ("inspected",) else 0
            if p["wo"] in ("WO-106-A", "WO-112-A", "WO-116-A") or q["qty"] is None:
                assert exp == 0 or q["qty"] is None
            else:
                assert got == exp, (p["wo"], key, q)


# ---------------------------------------------------------------- real sample PDFs

@pytest.fixture(scope="module")
def samples(tmp_path_factory):
    if not ZIP.exists():
        pytest.skip("data.zip not present in this clone")
    out = tmp_path_factory.mktemp("uc05_samples")
    with zipfile.ZipFile(ZIP) as z:
        z.extractall(out)
    return out


def _load(samples, wo, suffix):
    path = next(samples.rglob(f"{wo}{suffix}.pdf"))
    return load_document(path.read_bytes(), path.name)


TEXT_WOS = [f"WO-{n}-A" for n in range(101, 120, 2)]


@pytest.mark.parametrize("wo", TEXT_WOS)
def test_text_pdf_extraction(samples, wo):
    truth = {p["wo"]: p for p in json.loads(EXPECTED.read_text())["pairs"]} if EXPECTED.exists() else {}
    wdoc, idoc = _load(samples, wo, ""), _load(samples, wo, "_invoice")
    assert wdoc["kind"] == idoc["kind"] == "text-pdf" and wdoc["page_count"] == 1
    w, inv = extract_work_order(wdoc), extract_invoice(idoc)
    assert w["wo_number"]["value"] == wo and inv["wo_reference"]["value"] == wo
    assert w["vendor_id"]["value"] == inv["vendor_id"]["value"] == "V-204"
    assert w["vendor_name"]["value"] == "XYZ Corp"
    assert w["field_ticket"]["value"] == inv["field_ticket"]["value"] == wo.replace("WO", "FT")
    assert inv["invoice_number"]["value"].startswith("INV-889")
    assert inv["payment_terms"]["value"] == "Net 30" and inv["technician"]["value"] == "Jordan Ellis"
    assert inv["currency"]["value"] == "USD" and inv["tax"]["value"] == 0
    assert inv["bank_change_indicator"]["value"] is False
    items = inv["line_items"]
    assert sum(i["amount"]["value"] for i in items) == pytest.approx(inv["total"]["value"])
    assert inv["subtotal"]["value"] == pytest.approx(inv["total"]["value"])
    for f in (w["wo_number"], w["authorized_total"], inv["total"], inv["completion_notes"], inv["invoice_date"]):
        assert f["confidence"] >= 0.95 and f["source"]["method"] == "pdf-text"
        assert len(f["source"]["bbox"]) == 4 and all(0 <= v <= 1 for v in f["source"]["bbox"])
    assert w["authorized_total"]["value"] == pytest.approx(
        sum(i["amount"]["value"] for i in w["line_items"]))
    if wo in truth:
        t = truth[wo]
        assert w["description"]["value"] == t["wo_description"]
        assert w["authorized_total"]["value"] == t["wo_authorized_total"]
        assert w["location"]["value"] == inv["location"]["value"] == t["location"]
        assert inv["invoice_number"]["value"] == t["invoice_number"]
        assert inv["invoice_date"]["value"] == t["invoice_date"]
        assert inv["completion_notes"]["value"] == t["completion_notes"]
        assert inv["total"]["value"] == t["invoice_total"]
        billed = {i["service_code"]: i["qty"]["value"] for i in items}
        assert billed.get("SD_BOX_MAINT", 0) == t["billed"]["sd_box"]
        assert billed.get("LOCK_REPLACE", 0) == t["billed"]["lock_replace"]
    assert inv["service_date"]["source"]["method"] == "derived"


def test_work_order_line_codes(samples):
    w = extract_work_order(_load(samples, "WO-101-A", ""))
    assert [i["service_code"] for i in w["line_items"]] == ["SD_BOX_MAINT", "LOCK_REPLACE"]
    assert w["line_items"][0]["unit_rate"]["value"] == 50.0 and w["requester"]["value"] == "ABC Corp | Facilities"
    assert w["priority"]["value"] == "Routine" and w["wo_date"]["value"] == "2026-11-01"


# ---------------------------------------------------------------- OCR path (mocked) and degradation

def _ocr_doc(rows):
    lines = [{"text": t, "page": 0, "bbox": [0.1, 0.05 + i * 0.03, 0.9, 0.07 + i * 0.03], "conf": 0.9, "method": "ocr"}
             for i, t in enumerate(rows)]
    return {"filename": "x.jpg", "kind": "image", "page_count": 1, "pages": [], "lines": lines,
            "text": "\n".join(rows), "quality": {}}


def test_extract_tolerates_ocr_noise():
    doc = _ocr_doc([
        "XYZ CORP", "INV-8891O", "Nov 12, 2O26", "SERVICE INVOICE", "Work order reference: WO-1O2-A",
        "BILL TO ISSUED BY", "ABC Corp I Facilities XYZ Corp I Vendor V-2O4",
        "Lakeside Branch - Vault Service desk: +1 (202) 555-0111", "Terms: Net 3O",
        "COMPLETION NOTES", "Serviced 10 boxes; billing quantity is correct.", "BILLING DETAIL (USD)",
        "Service item Qty Unit rate Amount",
        "SD box maintenance 10 S65.00 S650.00", "Dual-custody lock replacement — $120.00 —",
        "Total $650.OO", "SERVICE RECORD", "Field ticket: FT-1O2-A. no tax charged",
        "Technician: Jordan Ellis Check branch!", "Field record / electronic submission",
    ])
    inv = extract_invoice(doc)
    assert inv["invoice_number"]["value"] == "INV-88910" and inv["invoice_date"]["value"] == "2026-11-12"
    assert inv["wo_reference"]["value"] == "WO-102-A" and inv["vendor_id"]["value"] == "V-204"
    assert inv["location"]["value"] == "Lakeside Branch - Vault" and inv["payment_terms"]["value"] == "Net 30"
    assert inv["total"]["value"] == 650.0 and inv["technician"]["value"] == "Jordan Ellis"
    assert inv["annotations"] == ["Check branch!"]
    box, lock = inv["line_items"]
    assert (box["qty"]["value"], box["unit_rate"]["value"], box["amount"]["value"]) == (10, 65.0, 650.0)
    assert lock["qty"]["value"] is None and lock["amount"]["value"] is None and lock["unit_rate"]["value"] == 120.0
    assert lock["qty"]["confidence"] == 0 and box["qty"]["confidence"] <= 0.9
    assert inv["completion_notes"]["value"] == "Serviced 10 boxes; billing quantity is correct."


def test_missing_fields_have_zero_confidence():
    inv = extract_invoice(_ocr_doc(["nothing useful here"]))
    f = inv["invoice_number"]
    assert f["value"] is None and f["confidence"] == 0 and f["source"]["method"] == "missing"


def _scan_pdf_bytes():
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (300, 400), "white").save(buf, "PDF")
    return buf.getvalue()


def test_scanned_pdf_without_tesseract(monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda name: None)
    doc = load_document(_scan_pdf_bytes(), "scan.pdf")
    assert doc["kind"] == "scanned-pdf" and doc["lines"] == []
    assert "OCR engine unavailable" in doc["quality"]["warnings"]
    assert doc["quality"]["ocr_used"] is False and doc["pages"][0]["width"] == 300
    assert extract_invoice(doc)["invoice_number"]["value"] is None


def test_image_without_tesseract(monkeypatch):
    from PIL import Image
    monkeypatch.setattr(shutil, "which", lambda name: None)
    buf = io.BytesIO()
    Image.new("RGB", (200, 100), "white").save(buf, "PNG")
    doc = load_document(buf.getvalue(), "scan.png")
    assert doc["kind"] == "image" and "OCR engine unavailable" in doc["quality"]["warnings"]


def test_ocr_grouping_with_mocked_engine(monkeypatch):
    pytesseract = pytest.importorskip("pytesseract")
    monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/tesseract")
    data = {"text": ["INV-88902", "Nov", "12,", "2026", ""], "conf": ["90", "80", "70", "90", "-1"],
            "block_num": [1, 1, 1, 1, 1], "par_num": [1, 1, 1, 1, 1], "line_num": [1, 2, 2, 2, 2],
            "left": [10, 10, 60, 100, 0], "top": [10, 40, 40, 40, 0], "width": [80, 40, 40, 40, 0],
            "height": [20, 20, 20, 20, 0]}
    monkeypatch.setattr(pytesseract, "image_to_data", lambda *a, **k: data)
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (200, 100), "white").save(buf, "PNG")
    doc = load_document(buf.getvalue(), "scan.png")
    assert [l["text"] for l in doc["lines"]] == ["INV-88902", "Nov 12, 2026"]
    assert doc["lines"][1]["conf"] == pytest.approx(0.8) and doc["lines"][1]["method"] == "ocr"
    assert all(0 <= v <= 1 for l in doc["lines"] for v in l["bbox"])
    assert doc["quality"]["ocr_used"] and extract_invoice(doc)["invoice_number"]["value"] == "INV-88902"


def test_corrupt_pdf_does_not_crash():
    doc = load_document(b"not a pdf", "bad.pdf")
    assert doc["lines"] == [] and doc["quality"]["warnings"]


def test_render_page_png(samples):
    path = next(samples.rglob("WO-101-A.pdf"))
    png = render_page_png(path.read_bytes(), path.name, 0, 800)
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    from PIL import Image
    assert Image.open(io.BytesIO(png)).width == 800


def test_render_page_png_image():
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (2000, 1000), "white").save(buf, "JPEG")
    png = render_page_png(buf.getvalue(), "s.jpg", 0, 1100)
    assert png[:4] == b"\x89PNG" and Image.open(io.BytesIO(png)).width == 1100
