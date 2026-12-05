"""Technician shorthand, ranges, box-by-box lists, hedges and contradictions in completion notes."""
import json
import sys
from pathlib import Path

import pytest

from app.invoice.quantities import parse_quantities

ROOT = Path(__file__).resolve().parents[2]


def q(text):
    r = parse_quantities(text)
    return r["sd_box"]["qty"], r["lock"]["qty"], r["sd_box"]["action"], r["lock"]["action"], r["flags"]


@pytest.mark.parametrize("text,sd,lk", [
    ("sd x4 done; lk x1; verified w/ branch", 4, 1),
    ("Did PM on 7 SDB untis and rplaced 3 DC lcks in upper vault", 7, 3),
    ("Completed preventative maintenance on boxes 101-104; hinges aligned.", 4, None),
    ("SDB PM finished for units 12-15 and 21-24; all eight doors latch cleanly now.", 8, None),
    ("Box 201 ok, box 204 ok, box 209 oiled/tested, box 212 latch fixed, box 218 serviced; 1 DC lock replaced.", 5, 1),
    ("SDB #14: done; SDB #15: done; SDB #16: done. Dual-custody lock #1 & #2 swapped and tested.", 3, 2),
    ("PM done on all five deposit boxes; also replaced both dual-custody locks on row C.", 5, 2),
    ("Twelve safe deposit box units serviced plus 4 DC lock replacements completed.", 12, 4),
    ("Verified. SD box maint x5; dual custody lock repl x1. Tech K.", 5, 1),
    ("BRANCH 12 // SD BOX MAINT 4X // DC LOCK REPL 2X // DONE", 4, 2),
    ("SD boxes serviced: 6; dual-custody locks replaced: 2; keys tested.", 6, 2),
    ("Finished tres (3) SD boxes and dos (2) dual-custody lock replacements.", 3, 2),
    ("COMPETED 2 saf deposit box maintnance jobs and 1 dual custdy lok replacment.", 2, 1),
    ("Serviced boxes #11 through #14 (4 boxes total) and replaced locks on doors 3 and 4 (2 locks).", 4, 2),
    ("Replaced 3 dual-custody locks; manager checkd all 3 loks afterwards.", None, 3),
    ("09:00 in | 5x SDB pm ok; 1x DC-LK swapped w/ custodian.", 5, 1),
    ("SD Maint (3): #4,#5,#9 cleaned. Lock Repl (2): #70,#71 cores swapped.", 3, 2),
    ("SDB-MNT: 4/4 done. LK-RPL: 0/0 (N/A).", 4, 0),
    ("Se completo mantenimiento de ocho (8) cajas de seguridad en boveda.", 8, None),
    ("Remplacement de trois (3) serrures double-garde termine.", None, 3),
    ("Routine servicing on four deposit boxes, lockers 210 through 213 inclusive.", 4, None),
    ("Maintained a single safe deposit box and replaced one dual-custody lock.", 1, 1),
    ("REF:WO-77|SDB_DONE:3|DCL_DONE:2|STATUS:OK", 3, 2),
    ("GRID\nSDB-M | Safe Deposit Box Maint | 07\nDCL-R | Dual-Custody Lock Repl | 02\nSIGN:T1", 7, 2),
    ("AM:SDB=03,DCL=01|PM:SDB=02,DCL=01|TOTAL_SDB:05|TOTAL_DCL:02", 5, 2),
    ("Day 1 did 3 SD boxes and 1 lock. Day 2 did 2 more SD boxes and 1 lock. Total 5 SD boxes and 2 locks.", 5, 2),
    ("all 4 sd & 2 dual locks done, cust signed at 3pm", 4, 2),
    ("serviced sd boxes #10, #11, #12 and swapped dual locks on doors #3 and #4, all good", 3, 2),
])
def test_shorthand_counts(text, sd, lk):
    got_sd, got_lk, sd_action, lk_action, flags = q(text)
    assert (got_sd, got_lk) == (sd, lk)
    assert not flags["ambiguous"]
    if lk:
        assert lk_action == "replaced"


def test_skipped_items_are_not_counted():
    sd, _, _, _, flags = q("Box 301: PM done; Box 302: PM done; Box 303: PM done; Box 304: key broken inside, skipped.")
    assert sd == 3 and not flags["ambiguous"]


def test_shortfall_and_extras_keep_the_main_count():
    sd, *_, flags = q("Serviced 6 SD boxes. Boxes 7-9 were locked by renters, so could not complete those 3.")
    assert sd == 6 and not flags["no_work"] and not flags["ambiguous"]
    sd, *_, flags = q("SD boxes 1-4 maintained; boxes 5-6 skipped due to key mismatch.")
    assert sd == 4 and not flags["ambiguous"]
    sd, *_, flags = q("Maintained 6 SD boxes instead of 4 because 2 extra boxes were sticky.")
    assert sd == 6 and flags["extra_units"] and not flags["ambiguous"]
    sd, lk, *_ = q("Did 3 SD boxes and 1 lock replacement, billed 2 locks for travel.")
    assert (sd, lk) == (3, 1)


def test_remaining_units_are_not_counted():
    sd, *_, flags = q("Serviced 5 SD boxes. Remaining 3 boxes were seized by corrosion, separate ticket.")
    assert sd == 5 and flags["partial"] and not flags["ambiguous"]
    sd, *_, flags = q("Not a single box touched and not a lock swapped; branch shut for refit.")
    assert sd in (0, None) and flags["no_work"]


def test_long_no_work_sentence():
    *_, flags = q("Access refused at the door. No maintenance or lock work was carried out.")
    assert flags["no_work"]


def test_explanation_in_brackets_is_not_a_count():
    sd, lk, *_ = q("sd x4 done; lk x3 done (2 sdbs occupied by customers)")
    assert (sd, lk) == (4, 3)


@pytest.mark.parametrize("text", [
    "Serviced approx 5 or 6 SD boxes in the east vault, lost track after lunch break.",
    "I think we finished around 4 SDBs and maybe 1 or 2 DC locks.",
    "Done with most of the SD boxes and DC locks, approx 80% complete I think.",
    "Replaced/serviced 4 units total in vault.",
    "N/A - see attached",
    "Job 100% complete! Still need to return next week to finish the remaining 2 DC locks and 1 SDB.",
    "All 4 SD boxes serviced and 1 DC lock replaced; wait - vault was locked today so nothing was actually done.",
    "Maintained five (4) safe deposit boxes and replaced two (3) dual-custody locks.",
    "Serviced SD boxes 10-16 (5 boxes total) and replaced 1 dual-custody lock.",
    "SUMMARY: 6 SD boxes & 2 locks complete. DETAIL: 2nd lock still awaiting parts from depot.",
    "Completed 3 SD boxes per WO-1234 (folder label had a different number, please verify).",
    "Serviced 2 SD boxes. Left 4 lock kits for the night contractor - assume he installed them.",
    "4 cajas o cerraduras revisadas, tal vez 2 mas en el otro pasillo.",
    "Day 1: 4 SD boxes. Day 2: 3 SD boxes. Total 9 SD boxes serviced.",
])
def test_unclear_notes_are_ambiguous(text):
    assert q(text)[4]["ambiguous"]


def test_dev_holdout_stays_high():
    """Dev hold-out (written from the FAQ by a second model): the rules alone must stay at or above 95%."""
    sys.path.insert(0, str(ROOT / "scripts"))
    from run_holdout import make_pair
    from app.invoice.bench import evaluate_pair
    cases = json.load(open(ROOT / "artifacts" / "holdout" / "notes_cases.json"))
    got = [(c, evaluate_pair(make_pair(c, 9000 + i), [])["classification"]) for i, c in enumerate(cases)]
    right = sum(g == c["expected"] for c, g in got)
    assert right / len(cases) >= 0.95, [(c["id"], c["expected"], g) for c, g in got if g != c["expected"]]
    assert not [c["id"] for c, g in got if g == "Authorised" and c["expected"] != "Authorised"]


def test_test_holdout_floor():
    """Test hold-out: used to find parser gaps on 5 Dec, so it is no longer blind. Guard it against regressions."""
    sys.path.insert(0, str(ROOT / "scripts"))
    from run_holdout import make_pair
    from app.invoice.bench import evaluate_pair
    cases = json.load(open(ROOT / "artifacts" / "holdout" / "notes_cases_test.json"))
    got = [(c, evaluate_pair(make_pair(c, 9000 + i), [])["classification"]) for i, c in enumerate(cases)]
    assert sum(g == c["expected"] for c, g in got) / len(cases) >= 0.90
    assert not [c["id"] for c, g in got if g == "Authorised" and c["expected"] != "Authorised"]


@pytest.mark.parametrize("text", ["Spoke with the assistant manager on site.",
                                  "Boxes 7-8 skipped due to key mismatch."])
def test_ordinary_notes_are_not_injection(text):
    from app.invoice.rules import injection_hit
    assert injection_hit(text) is None


def test_blind_holdout_floor():
    """Blind set (agy, FAQ only): 66.7% and 3 wrongly Authorised before the 5 Dec fixes; guard the fixed level."""
    sys.path.insert(0, str(ROOT / "scripts"))
    from run_holdout import make_pair
    from app.invoice.bench import evaluate_pair
    cases = json.load(open(ROOT / "artifacts" / "holdout" / "notes_cases_blind.json"))
    got = [(c, evaluate_pair(make_pair(c, 9000 + i), [])["classification"]) for i, c in enumerate(cases)]
    assert sum(g == c["expected"] for c, g in got) / len(cases) >= 0.90
    assert not [c["id"] for c, g in got if g == "Authorised" and c["expected"] != "Authorised"]
