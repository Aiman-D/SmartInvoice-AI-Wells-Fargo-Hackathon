"""Handwritten-form OCR helpers: table line removal, speck trimming, split currency, reading choice. Offline."""
import numpy as np

from app.invoice import documents as D


def test_remove_rules_keeps_text_and_drops_lines():
    img = np.zeros((300, 600), dtype=bool)
    img[100, 20:580] = True              # long horizontal table border
    img[101, 300:580] = True             # wobbles down a pixel half way
    img[20:280, 50] = True               # vertical border
    img[150:170, 200:204] = True         # a short letter stroke
    out = D._remove_rules(img)
    assert not out[100, 20:580].any() and not out[101, 300:580].any() and not out[20:280, 50].any()
    assert out[150:170, 200:204].all()


def _w(t, c):
    return {"t": t, "c": c}


def test_drop_specks_trims_ends_only():
    words = [_w("—", 0.1), _w("to", 0.95), _w("the", 0.95), _w("desk.", 0.9), _w("=", 0.17), _w("-", 0.0), _w("7", 0.2)]
    assert [w["t"] for w in D._drop_specks(words)] == ["to", "the", "desk."]
    mid = [_w("Branch", 0.9), _w("-", 0.4), _w("Vault", 0.9)]
    assert [w["t"] for w in D._drop_specks(mid)] == ["Branch", "-", "Vault"]
    assert [w["t"] for w in D._drop_specks([_w("Maintained", 0.9), _w("2", 0.85)])] == ["Maintained", "2"]


def test_split_currency_sign_is_joined():
    assert D._join_currency(["SD", "box", "2", "$", "50.00", "$100.00"]) == ["SD", "box", "2", "$50.00", "$100.00"]
    row = {"text": "SD box maintenance 2 $ 50.00 $ 100.00", "parts": [], "page": 0, "bbox": [0, 0, 1, 1],
           "method": "ocr", "conf": 0.9}
    item = D._parse_item_row(row)
    assert (item["qty"]["value"], item["unit_rate"]["value"], item["amount"]["value"]) == (2, 50.0, 100.0)


def _rec(rows, total, derived=False):
    f = lambda v: {"value": v, "source": {"method": "derived" if derived else "ocr"}}
    return {"line_items": [{"qty": f(q), "unit_rate": f(r), "amount": f(a)} for q, r, a in rows], "total": f(total)}


def test_table_adds_up():
    assert D._table_adds_up(_rec([(2, 50, 100), (3, 120, 360)], 460), "total")
    assert not D._table_adds_up(_rec([(2, 50, 100), (3, 120, 360)], 860), "total")    # misread total
    assert not D._table_adds_up(_rec([(2, None, 50), (3, None, 120)], 460), "total")  # shifted cells
    assert not D._table_adds_up(_rec([(2, 50, 100)], 100, derived=True), "total")     # our own sum
    assert not D._table_adds_up(_rec([], 460), "total")


def test_clean_reading_only_used_when_it_fixes_the_table():
    good, bad = _rec([(2, 50, 100), (3, 120, 360)], 460), _rec([(2, 50, 100)], 860)
    calls = []

    def extract(doc):
        calls.append(doc["text"])
        return dict(good if doc["text"] == "clean" else doc["rec"])

    clean = [{"text": "clean"}]
    assert D._best_reading({"text": "first", "rec": good, "clean_lines": clean}, extract, "total") == good
    assert calls == ["first"]  # a table that adds up is never re-read
    out = D._best_reading({"text": "first", "rec": bad, "clean_lines": clean}, extract, "total")
    assert out["ocr_reading"] == "table lines removed"
    worse = D._best_reading({"text": "first", "rec": bad, "clean_lines": []}, extract, "total")
    assert worse == bad  # no second reading: keep the first
