"""Write the organiser-format outcome workbook."""
from __future__ import annotations

import json

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

HEADERS = ["WO#", "Description", "Completion Notes", "Classification",
           "Classification rationale", "Payment Request(JSON)"]
_KEYS = [("wo", "WO#", "wo_number"), ("description",), ("completion_notes", "Completion Notes"),
         ("classification",), ("rationale", "classification_rationale"), ("payment_request", "payment_json")]
_WIDTHS = [14, 40, 55, 16, 70, 60]


def _get(row: dict, keys: tuple, default=""):
    for k in keys:
        if row.get(k) not in (None, ""):
            return row[k]
    return default


def write_outcome_xlsx(rows: list, dest) -> None:
    """rows: dicts with wo, description, completion_notes, classification, rationale, payment_request
    (dict or JSON string; only written when classification is Authorised). dest: path or BytesIO."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Classification"  # same sheet name as the organisers' outcome.xlsx template
    ws.append(HEADERS)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="B31B1B")
        c.alignment = Alignment(wrap_text=True, vertical="center")
    for r in rows:
        cls = _get(r, ("classification",))
        pay = _get(r, ("payment_request", "payment_json"), "")
        if cls != "Authorised" or not pay:
            pay = ""
        elif not isinstance(pay, str):
            pay = json.dumps(pay, indent=2)
        ws.append([_get(r, ("wo", "WO#", "wo_number")), _get(r, ("description",)),
                   _get(r, ("completion_notes", "Completion Notes")), cls,
                   _get(r, ("rationale", "classification_rationale")), pay])
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    for i, w in enumerate(_WIDTHS):
        ws.column_dimensions[chr(65 + i)].width = w
    ws.freeze_panes = "A2"
    wb.save(dest)
