"""Parse completion notes / work descriptions into per-asset quantities.

Pure Python, deterministic, no network. Handles number words, synonyms for
safe deposit boxes and dual-custody locks, partial work, hedged statements and
"no work performed" notes. Used for both the work order description (what was
requested) and the invoice completion notes (what was done).
"""
from __future__ import annotations

import re

WORD_NUMBERS: dict[str, int] = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
    "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
    "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20,
    "a dozen": 12, "half a dozen": 6, "a pair": 2, "a pair of": 2,
    "a couple": 2, "a couple of": 2, "both": 2, "no": 0,
}

_NUM = (
    r"(?:\d+|half a dozen|a dozen|a pair(?: of)?|a couple(?: of)?|both|all|no|"
    + "|".join(w for w in WORD_NUMBERS if " " not in w and w not in ("both", "no"))
    + r")"
)
_BOX = r"(?:boxes|box)\b"
_LOCK = r"locks?\b"
_CLAIM = re.compile(
    rf"\b(?P<num>{_NUM})\s+(?:of\s+the\s+(?P<tot>{_NUM})\s+)?"
    rf"(?:[a-z-]+\s+){{0,3}}?(?P<noun>{_BOX}|{_LOCK})",
    re.I,
)
_VERBS = [
    ("replaced", re.compile(r"\b(?:replac\w*|install\w*|swapp?\w*)", re.I)),
    ("inspected", re.compile(r"\b(?:inspect\w*|check(?:ed)?|examin\w*)", re.I)),
    ("maintained", re.compile(r"\b(?:maint\w*|servic\w*|complet\w*|cleaned|lubricat\w*|perform\w*)", re.I)),
]
_HEDGE = re.compile(
    r"\b(?:may|might|possibly|perhaps|probably|unclear|unsure|not sure|unknown|"
    r"instead|addendum states|could have)\b", re.I)
_NO_WORK = re.compile(
    r"\bno\s+work\b|\bwork\s+(?:was\s+)?not\s+(?:performed|completed|done)\b|"
    r"\bnot\s+performed\b|\bunable\s+to\s+(?:access|complete|perform|enter|service)\b|"
    r"\b(?:could|can)\s?not\s+(?:access|enter|complete)\b|\bsite\s+(?:was\s+)?closed\b|"
    r"\bvisit\s+(?:was\s+)?cancel\w*|\binaccessible\b|\bnothing\s+(?:was\s+)?(?:done|performed)\b",
    re.I)
_NO_COUNT = re.compile(
    r"\bno\s+(?:unit\s+)?(?:count|quantity)\b|\b(?:quantity|count)\s+(?:was\s+)?not\s+(?:recorded|available|provided)\b|"
    r"\bno\s+quantity\s+recorded\b|\bunit\s+count\s+(?:is\s+)?(?:unavailable|missing)\b", re.I)
_PRIOR = re.compile(r"\b(?:used|submitted|billed|invoiced)\s+(?:also\s+)?(?:on|in|with)\s+(?:a\s+)?(?:prior|previous|earlier)\b|"
                    r"\b(?:also\s+)?used\s+on\s+a\s+(?:prior|previous)\s+submission\b|\bduplicate\s+of\b", re.I)
_OUT_OF_SCOPE = re.compile(r"\b(?:staff\s+)?lockers\b|\bother\s+branch\b|\banother\s+branch\b", re.I)
_PARTIAL = re.compile(r"\bremaining\b|\bonly\b|\bpartial\w*\b|\bnot\s+all\b|\bunavailable\b", re.I)
_EXTRA = re.compile(r"\b(?:additional|extra)\s+(?:units?|boxes|locks?)\b|\bmore than (?:authori[sz]ed|requested|specified)\b", re.I)

_BOILERPLATE = [
    re.compile(r"site\s+contact\b[^.]*\.?", re.I),
    re.compile(r"refer\s+billing\s+questions\b[^.]*\.?", re.I),
    re.compile(r"please\s+call\b[^.]*\.?", re.I),
    re.compile(r"\b(?:access|service)\s+desk:?", re.I),
    re.compile(r"\+?\d?\s*\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}"),
]


def strip_boilerplate(text: str) -> str:
    """Remove phone numbers and standard contact / billing boilerplate."""
    out = re.sub(r"\s+", " ", text or "").strip()
    for rx in _BOILERPLATE:
        out = rx.sub(" ", out)
    return re.sub(r"\s+", " ", out).strip()


def _to_int(token: str) -> int | None:
    t = re.sub(r"\s+", " ", token.lower().strip())
    if t.isdigit():
        return int(t)
    if t == "all":
        return None
    return WORD_NUMBERS.get(t)


def _verb_in(text: str, before: int | None = None, after: int | None = None) -> str | None:
    """Nearest verb group before position `before`, else first one after `after`."""
    hits = [(m.start(), name) for name, rx in _VERBS for m in rx.finditer(text)]
    hits.sort()
    if before is not None:
        prior = [h for h in hits if h[0] < before]
        if prior:
            return prior[-1][1]
    if after is not None:
        later = [h for h in hits if h[0] >= after]
        if later:
            return later[0][1]
    return None


def _empty() -> dict:
    return {"qty": None, "action": None, "evidence": "", "confidence": 0.0}


def parse_quantities(text: str) -> dict:
    """Return per-asset quantities, flags and notes for a note / description."""
    raw = text or ""
    clean = strip_boilerplate(raw)
    notes: list[str] = []
    flags = {"no_work": False, "partial": False, "ambiguous": False,
             "contradiction": False, "extra_units": False,
             "count_missing": False, "prior_submission": False}
    claims: dict[str, list[dict]] = {"sd_box": [], "lock": []}

    if not clean:
        flags["ambiguous"] = True
        return {"sd_box": _empty(), "lock": _empty(), "flags": flags,
                "notes": ["No completion notes provided"]}

    if _NO_WORK.search(clean):
        flags["no_work"] = True
        notes.append("Notes state that no work was performed")
    if _NO_COUNT.search(clean):
        flags["count_missing"] = True
        notes.append("Notes do not record a quantity")
    if _PRIOR.search(clean):
        flags["prior_submission"] = True
        notes.append("Notes say the invoice number was used on a prior submission")
    if _OUT_OF_SCOPE.search(clean):
        flags["ambiguous"] = True
        notes.append("Notes mention out-of-scope assets or another branch")
    if _EXTRA.search(clean):
        flags["extra_units"] = True
        notes.append("Notes mention additional units beyond the stated count")

    for sentence in re.split(r"[.;]\s*|\s[-–—]\s", clean):
        sentence = sentence.strip()
        if not sentence:
            continue
        hedged = bool(_HEDGE.search(sentence))
        if hedged:
            flags["ambiguous"] = True
            notes.append(f"Hedged statement: \"{sentence}\"")
        if _PARTIAL.search(sentence):
            flags["partial"] = True
        carried: str | None = None
        for clause in re.split(r"\s+(?:and|but)\s+", sentence, flags=re.I):
            own = _verb_in(clause, before=len(clause))
            if own:
                carried = own
            for m in _CLAIM.finditer(clause):
                noun = "sd_box" if re.match(_BOX, m["noun"], re.I) else "lock"
                qty = _to_int(m["num"])
                total = _to_int(m["tot"]) if m["tot"] else None
                action = _verb_in(clause, before=m.start(), after=m.end()) or carried
                if noun == "lock" and action == "maintained":
                    action = "inspected"  # lock servicing is not lock replacement
                if noun == "sd_box" and action == "inspected":
                    action = "maintained"
                if total is not None and qty is not None and qty < total:
                    flags["partial"] = True
                    notes.append(f"{qty} of {total} {noun.replace('_', ' ')} completed")
                if m["num"].lower() == "all":
                    notes.append(f"'all' {noun.replace('_', ' ')}: count must come from the work order")
                digits = m["num"].isdigit()
                claims[noun].append({
                    "qty": qty, "action": action, "hedged": hedged, "evidence": sentence,
                    "confidence": 0.5 if qty is None else (0.92 if digits else 0.85),
                })

    result: dict = {"flags": flags, "notes": notes}
    for noun, items in claims.items():
        firm = [c for c in items if not c["hedged"] and (c["qty"] or 0) > 0]
        hedged_pos = [c for c in items if c["hedged"] and (c["qty"] or 0) > 0]
        zero = [c for c in items if c["qty"] == 0]
        unknown = [c for c in items if c["qty"] is None]
        chosen: dict | None = None
        if firm:
            chosen = dict(firm[0])
            if any((c["qty"], c["action"]) != (chosen["qty"], chosen["action"]) for c in firm[1:]):
                flags["ambiguous"] = True
                notes.append(f"Conflicting {noun.replace('_', ' ')} statements")
            for h in hedged_pos:
                if (h["qty"], h["action"]) != (chosen["qty"], chosen["action"]):
                    flags["contradiction"] = flags["ambiguous"] = True
                    notes.append(f"Contradiction on {noun.replace('_', ' ')}: \"{h['evidence']}\"")
                    chosen["confidence"] = 0.5
        elif hedged_pos:
            chosen = dict(hedged_pos[0], confidence=0.4)
            flags["ambiguous"] = True
        elif zero:
            chosen = dict(zero[0], action="none")
        elif unknown:
            chosen = dict(unknown[0])
        if chosen is None and flags["no_work"]:
            chosen = {"qty": 0, "action": "none", "evidence": clean, "confidence": 0.8}
        result[noun] = ({k: chosen[k] for k in ("qty", "action", "evidence", "confidence")}
                        if chosen else _empty())

    qtys = [result[n]["qty"] for n in ("sd_box", "lock")]
    if not flags["no_work"] and any(q == 0 for q in qtys) and all(q in (0, None) for q in qtys) \
            and not flags["ambiguous"]:
        flags["no_work"] = True
        notes.append("All completed quantities are zero")
    if flags["no_work"] and any((q or 0) > 0 for q in qtys):
        flags["contradiction"] = flags["ambiguous"] = True
        notes.append("Notes say no work performed but also report completed units")
    if all(q is None for q in qtys) and not flags["no_work"] and not flags["count_missing"]:
        flags["count_missing"] = True
        notes.append("No quantity found in the notes")
    return result
