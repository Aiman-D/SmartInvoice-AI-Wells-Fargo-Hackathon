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
