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
    "a couple": 2, "a couple of": 2, "both": 2, "no": 0, "a single": 1, "single": 1,
}

_NUM = (
    r"(?:\d+|half a dozen|a dozen|a pair(?: of)?|a couple(?: of)?|both|all|no|"
    + "|".join(w for w in WORD_NUMBERS if " " not in w and w not in ("both", "no"))
    + r")"
)
_BOX = r"(?:boxes|box)\b"
_LOCK = r"locks?\b"
_CLAIM = re.compile(
    rf"\b(?P<num>{_NUM})\s+(?:of\s+(?:the\s+)?(?P<tot>{_NUM})\s+)?"
    rf"(?:[a-z-]+\s+){{0,3}}?(?P<noun>{_BOX}|{_LOCK})",
    re.I,
)
_VERBS = [
    ("replaced", re.compile(r"\b(?:replac\w*|repl\b|install\w*|swapp?\w*|changed\s+out)", re.I)),
    ("inspected", re.compile(r"\b(?:inspect\w*|check(?:ed)?|examin\w*)", re.I)),
    ("maintained", re.compile(r"\b(?:maint\w*|servic\w*|cleaned|lubricat\w*|oiled|(?<!\d)(?<!\d\s)PM\b(?!\s*:))", re.I)),  # not "3 pm" or "PM:" (afternoon)
    # generic "it got done": counts as the service the work order asks for (box maintained, lock replaced)
    ("done", re.compile(r"\b(?:done|finished|complet\w*|perform\w*|wrapped\s+up|ok\b)", re.I)),
]
# Service each asset is bought for; a bare count with a generic or no verb means this service was done.
_DEFAULT_ACTION = {"sd_box": "maintained", "lock": "replaced"}
_HEDGE = re.compile(
    r"\b(?:may|might|maybe|possibly|perhaps|probably|unclear|unsure|not sure|unknown|"
    r"addendum states|could have|approx\w*|around(?!\s+\d{1,2}(?::\d\d)?\s*(?:am|pm)\b)|roughly|i think|i believe|several|"
    r"lost track|forgot|or so|most of|check (?:w/|with)|"
    r"see attach\w*|per attach\w*|refer to (?:the )?(?:log|logbook|attachment)|assum\w*|presumably|"
    r"please\s+(?:verify|confirm|check)|tal\s+vez|quiz[aá]s|peut[-\s][eê]tre|talvez|"
    r"different\s+(?:number|wo|work\s+order))\b|"
    r"\b\d+\s+or\s+\d+\b|\b(?:[1-9]\d?)\s*%|\?", re.I)
_BARE_COUNT = re.compile(r"\s*\d+\s+(?:boxes|box|locks?)(?:\s+total)?\s*$", re.I)
_TOTAL = re.compile(r"\b(?:total|totals|cumulative|grand|overall|in\s+all|final(?:\s+verified)?\s+counts?)\b", re.I)
_REMAINING = re.compile(r"\b(?:remaining|rest\s+of(?:\s+the)?|other)\s*$", re.I)
_BILLED = re.compile(r"\b(?:billed|invoiced|charged)\s*$", re.I)
_ADDON = re.compile(r"\b(?:extra|additional|adjacent|more)\b", re.I)
# work described as still open somewhere in the notes ("2nd lock still awaiting parts")
_WORK_OPEN = re.compile(r"\bstill\s+(?:awaiting|waiting|pending|needs?|to\s+be)\b|\bawaiting\s+(?:parts|stock|delivery|approval)\b|"
                        r"\bnot\s+yet\s+(?:installed|replaced|done|serviced|completed)\b", re.I)
_UNITS_ONLY = re.compile(r"\b\d+\s+units?\s+(?:total|in all)\b", re.I)
_CLAIMS_ALL = re.compile(r"\b(?:100\s*%|fully|all)\s+(?:complete\w*|done|finished)\b|\bjob\s+(?:is\s+)?(?:complete|done)\b", re.I)
_STILL_OPEN = re.compile(r"\b(?:still\s+need|return\s+(?:next\s+\w+\s+)?to\s+finish|remaining\b.*\b(?:next|later|tomorrow))", re.I)
_NO_WORK = re.compile(
    r"\bno\s+work\b|\bwork\s+(?:was\s+)?not\s+(?:performed|completed|done|carried\s+out)\b|"
    r"\bno\s+(?:[a-z]+\s+){1,4}work\s+(?:was\s+|were\s+)?(?:carried\s+out|performed|done|completed)\b|"
    r"\bnot\s+performed\b|\bunable\s+to\s+(?:access|complete|perform|enter|service)\b|"
    r"\b(?:could|can)\s?not\s+(?:access|enter|complete)\b(?!\s+(?:those|these|the\s+(?:remaining|rest|other|last))\b)|\bsite\s+(?:was\s+)?closed\b|"
    r"\bvisit\s+(?:was\s+)?cancel\w*|\binaccessible\b|\bnothing\s+(?:was\s+)?(?:actually\s+)?(?:done|performed)\b",
    re.I)
_NO_COUNT = re.compile(
    r"\bno\s+(?:unit\s+)?(?:count|quantity)\b|\b(?:quantity|count)\s+(?:was\s+)?not\s+(?:recorded|available|provided)\b|"
    r"\bno\s+quantity\s+recorded\b|\bunit\s+count\s+(?:is\s+)?(?:unavailable|missing)\b", re.I)
_PRIOR = re.compile(r"\b(?:used|submitted|billed|invoiced)\s+(?:also\s+)?(?:on|in|with)\s+(?:a\s+)?(?:prior|previous|earlier)\b|"
                    r"\b(?:also\s+)?used\s+on\s+a\s+(?:prior|previous)\s+submission\b|\bduplicate\s+of\b", re.I)
_OUT_OF_SCOPE = re.compile(r"\bstaff\s+lockers\b|\bother\s+branch\b|\banother\s+branch\b", re.I)
_PARTIAL = re.compile(r"\bremaining\b|\bonly\b|\bpartial\w*\b|\bnot\s+all\b|\bunavailable\b", re.I)
_EXTRA = re.compile(r"\b(?:additional|extra)\s+(?:units?|boxes|locks?)\b|\bmore than (?:authori[sz]ed|requested|specified)\b", re.I)

_BOILERPLATE = [
    re.compile(r"site\s+contact\b[^.]*\.?", re.I),
    re.compile(r"refer\s+billing\s+questions\b[^.]*\.?", re.I),
    re.compile(r"please\s+call\b[^.]*\.?", re.I),
    re.compile(r"\b(?:access|service)\s+desk:?", re.I),
    re.compile(r"\+?\d?\s*\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}"),
]


# ---------------------------------------------------------------- technician shorthand -> plain words
# Field notes say "SDB", "DC lock", "sd x4", "boxes 101-104" or list boxes one by one. These rewrite such
# forms into the plain phrasing the claim parser reads ("4 boxes", "2 locks"). Deterministic and testable.
_TYPOS = {"untis": "units", "unts": "units", "lcks": "locks", "lck": "lock", "rplaced": "replaced",
          "repalced": "replaced", "replcaed": "replaced", "maintaned": "maintained", "mantained": "maintained",
          "servcied": "serviced", "serivced": "serviced", "boxs": "boxes", "bxes": "boxes", "lokcs": "locks",
          "saf": "safe", "lok": "lock", "loks": "locks", "custdy": "custody", "replacment": "replacement",
          "replacments": "replacements", "maintnance": "maintenance", "competed": "completed",
          "checkd": "checked", "orderd": "ordered", "saef": "safe", "depsoit": "deposit", "replced": "replaced",
          "maintnence": "maintenance", "maintenence": "maintenance", "custody": "custody"}
# "cuatro (4)": a foreign number word with the digit in brackets
_FOREIGN = {"uno", "una", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce",
            "un", "une", "deux", "trois", "quatre", "cinq", "sept", "huit", "neuf", "dix", "onze", "douze",
            "um", "uma", "dois", "duas", "quatro", "seis", "sete", "oito", "nove", "dez",
            "ek", "teen", "chaar", "char", "paanch", "panch", "cheh", "chhe", "saat", "aath", "nau", "das"}
_BOX_KEY = r"(?:sdb|sd_?box(?:es)?|sd|deposit_?box(?:es)?)"
_LOCK_KEY = r"(?:dcl|dc_?lock|dual_?lock|lock|lk)"
# foreign nouns for the two assets (Spanish, French, Portuguese)
_FOREIGN_NOUNS = [(r"\bcajas?\s+de\s+seguridad\b|\bcofres?[-\s]forts?\b|\bcofres?\b|\bcaixas?\s+de\s+seguran[cç]a\b", "boxes"),
                  (r"\bcerraduras?\b|\bserrures?\b|\bfechaduras?\b", "locks")]
_BOX_WORDS = r"(?:safe\s+deposit\s+box(?:es)?|deposit\s+box(?:es)?|sd\s*b(?:ox(?:es)?|s)?|sd\s+box(?:es)?|box(?:es)?)"
_LOCK_WORDS = r"(?:dual[\s-]*custody\s+lock(?:s)?|dc\s+lock(?:s)?|lock(?:s)?)"


def _count_ids(spec: str) -> int:
    """'101-104, 107 and 110-111' -> 7 (ranges count inclusively, single ids count once)."""
    n = 0
    for a, b in re.findall(r"#?(\d+)(?:\s*(?:-|to|through)\s*#?(\d+))?", spec):
        n += (int(b) - int(a) + 1) if b and 0 < int(b) - int(a) < 60 else 1
    return n


def _word_and_digit(m: re.Match) -> str:
    """'four (4)' -> '4'; 'cuatro (4)' -> '4'; 'five (4)' -> '5 or 4' (conflict, read as hedged)."""
    word, digit = m[1].lower(), int(m[2])
    if word in WORD_NUMBERS and word not in ("no", "both"):
        return str(digit) if WORD_NUMBERS[word] == digit else f"{WORD_NUMBERS[word]} or {digit}"
    return str(digit) if word in _FOREIGN else m.group(0)


def _key_values(t: str) -> str:
    """Form and table lines: 'SDB_DONE:4', 'TOTAL_DCL:04', 'sd_box=6', 'SDB-M | Safe Deposit Box Maint | 08'."""
    def kv(m: re.Match) -> str:
        noun = "locks" if re.match(_LOCK_KEY, m["key"], re.I) else "boxes"
        return f" {'total ' if m['tot'] else ''}{int(m['n'])} {noun} "
    t = re.sub(rf"(?<![a-z])(?P<tot>(?:total|sum|final)_)?(?P<key>{_BOX_KEY}|{_LOCK_KEY})(?:[_-][a-z]+)*\s*[:=]\s*0*(?P<n>\d+)\b",
               kv, t, flags=re.I)
    t = re.sub(rf"(?<![a-z])(?P<tot>)(?P<key>{_BOX_KEY}|{_LOCK_KEY})(?:[_-][a-z]+)*\s*\|[^|\n]*\|\s*(?:[a-z]+\s*\()?0*(?P<n>\d+)\)?",
               kv, t, flags=re.I)
    return t.replace("_", " ")


def normalise_notes(text: str) -> str:
    t = re.sub(r"[\u2013\u2014]", "-", text or "")
    t = re.sub(r"[A-Za-z]+", lambda m: _TYPOS.get(m.group(0).lower(), m.group(0)), t)
    t = re.sub(r"\bnot\s+(?:a\s+single|one|a)\s+(?=(?:safe|deposit|sd|box|boxes|dual|lock|locks)\b)", "no ", t, flags=re.I)
    t = _key_values(t)
    for rx, word in _FOREIGN_NOUNS:
        t = re.sub(rx, word, t, flags=re.I)
    t = re.sub(r"\bDC[-\s]?LK\b|\bLK\b", "lock", t)
    t = re.sub(r"\bSDB\s+units?\b|\bSD\s+units?\b|\bsafe\s+deposit\s+box\s+units?\b", "boxes", t, flags=re.I)
    t = re.sub(r"\bSDBs?\b", "boxes", t, flags=re.I)
    t = re.sub(r"\bDC\s+(?=lock)", "dual-custody ", t, flags=re.I)
    t = re.sub(r"\b(?:DC|lk)\s+lock", "lock", t, flags=re.I)
    # "sd x4", "x4 sd", "lk x1", "locks x2"
    t = re.sub(r"\b(?:sd|boxes|box)\s*[x\u00d7]\s*(\d+)\b", r"\1 boxes", t, flags=re.I)
    t = re.sub(r"\b(?:lk|lks|locks?|dc)\s*[x\u00d7]\s*(\d+)\b", r"\1 locks", t, flags=re.I)
    t = re.sub(r"\b[x\u00d7]\s*(\d+)\s+(?:sd|boxes|box)\b", r"\1 boxes", t, flags=re.I)
    t = re.sub(r"\b(\d+)\s*[x\u00d7]\s+(?=(?:sdbs?|sd|boxes|box|locks?)\b)", r"\1 ", t, flags=re.I)
    t = re.sub(r"\b(?:sdb?|boxes|box)\s+([a-z]+)\s*\((\d+)\)", r"\2 boxes \1", t, flags=re.I)
    t = re.sub(r"\blocks?\s+([a-z]+)\s*\((\d+)\)", r"\2 locks \1", t, flags=re.I)
    t = re.sub(r"\b(sdb?|boxes|box|locks?)[-\w]*\s*:\s*(\d+)\s*/\s*(\d+)",
               lambda m: f"{m[2]}{'' if m[2] == m[3] else ' of ' + m[3]} {'locks' if m[1].lower().startswith('lock') else 'boxes'}",
               t, flags=re.I)
    t = re.sub(r"\b(\d+)\s+sd\b(?!\s*(?:box|deposit))", r"\1 boxes", t, flags=re.I)
    t = re.sub(r"\blocks?\s+on\s+(?:the\s+)?(?:doors?|lockers?|cabinets?)\s+(#?\d+(?:\s*(?:,\s*and|,|&|and)\s*#?\d+)+)",
               lambda m: f"{len(re.findall(chr(92) + 'd+', m[1]))} locks", t, flags=re.I)
    # "box maint x6", "SD BOX MAINT 3X", "lock repl x2" -> "6 boxes maint"
    t = re.sub(r"\b(box(?:es)?|locks?)\s+([a-z]+)\s*(?:[x\u00d7]\s*(\d+)|(\d+)\s*[x\u00d7])(?![a-z\d])",
               lambda m: f"{m[3] or m[4]} {'boxes' if m[1].lower().startswith('box') else 'locks'} {m[2]}", t, flags=re.I)
    # log style "SD boxes serviced: 5", "lock replacements: 0"
    t = re.sub(r"\b(box(?:es)?|locks?)((?:\s+[a-z]+){0,2})\s*:\s*(\d+)\b",
               lambda m: f"{m[3]} {'boxes' if m[1].lower().startswith('box') else 'locks'}{m[2]}", t, flags=re.I)
    t = re.sub(r"\b([a-z]+)\s*\((\d+)\)", _word_and_digit, t, flags=re.I)
    # ranges: "boxes 101-104", "units 12-15 and 21-24", "boxes 101-106 inclusive"
    rng = r"#?\d+\s*(?:-|to|through)\s*#?\d+"
    t = re.sub(rf"\b(?:boxes|units|box)\s+(?:#\s*)?((?:{rng})(?:\s*(?:,|and|&)\s*(?:{rng}))*)(?:\s+inclusive)?",
               lambda m: f"{_count_ids(m.group(1))} boxes", t, flags=re.I)
    t = _enumerated(t)
    t = re.sub(r"\s*\n\s*", ". ", t)  # one line of a form or table is one statement
    # "all five boxes" -> "five boxes" (the count is stated; 'all' alone stays a count from the work order)
    t = re.sub(r"\ball\s+(?=(?:" + "|".join(w for w in WORD_NUMBERS if " " not in w) + r"|\d+)\b)", "", t, flags=re.I)
    return t


_ITEM = re.compile(r"\b(?P<kind>box(?:es)?|lock(?:s)?)\s*#?\s*(?P<id>\d{1,4})\b(?!\s*(?:boxes|locks|units))", re.I)
_SKIP = re.compile(r"\b(?:skipp\w*|unavailable|seized|remain\w*|undone|unserviced|deferred|still\s+have|locked\s+(?:by|out)|not\s+done|could\s?n[o']t|unable|no\s+access|no\s+key|left|broken|failed|pending|"
                   r"deferred|postponed|rescheduled|customer\s+present|occupied)\b", re.I)
_UNSURE = re.compile(r"\?|\bmaybe\b|\bcheck\b|\bunsure\b|\bnot\s+sure\b", re.I)


def _enumerated(t: str) -> str:
    """Box-by-box notes ('Box 201 ok, box 204 ok, box 209 oiled') -> one count per asset.
    Items whose own segment says skipped/broken are not counted; unsure items make the note hedged."""
    hits = list(_ITEM.finditer(t))
    out = t
    for kind in ("box", "lock"):
        mine = [m for m in hits if m["kind"].lower().startswith(kind)]
        # also "#1 & #2" right after a lock/box word: "Dual-custody lock #1 & #2 swapped"
        if len(mine) < 2:
            m2 = re.search(rf"\b{kind}(?:s|es)?\s*#\s*\d+(?:\s*(?:,\s*and|,|&|and)\s*#\s*\d+)+", t, re.I)
            if m2:
                n = len(re.findall(r"#\s*\d+", m2.group(0)))
                out = out.replace(m2.group(0), f"{n} {kind}{'es' if kind == 'box' else 's'}")
            continue
        done, unsure, ids = 0, False, set()
        for i, m in enumerate(mine):
            end = mine[i + 1].start() if i + 1 < len(mine) else len(t)
            seg = t[m.end():end]
            seg = re.split(r"(?<=[.;])\s+(?=[A-Z])", seg)[0]
            if m["id"] in ids:
                continue
            ids.add(m["id"])
            if _UNSURE.search(seg):
                unsure = True
            elif not _SKIP.search(seg):
                done += 1
        span = t[mine[0].start():mine[-1].end()]
        noun = "boxes" if kind == "box" else "locks"
        phrase = f"{done} {noun} completed" + (" (some items unclear?)" if unsure else "")
        out = out.replace(span, phrase, 1)
    return out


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
    clean = strip_boilerplate(normalise_notes(raw))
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
    if _UNITS_ONLY.search(clean) and not re.search(r"\b(?:boxes|box|locks?)\b", clean, re.I):
        flags["ambiguous"] = True
        notes.append("Notes give a unit total without saying boxes or locks")
    if _CLAIMS_ALL.search(clean) and _STILL_OPEN.search(clean):
        flags["contradiction"] = flags["ambiguous"] = True
        notes.append("Notes say the job is complete but also that work remains")
    if _WORK_OPEN.search(clean):
        flags["partial"] = flags["ambiguous"] = True
        notes.append("Notes say some work is still open")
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
        in_total = False
        # "(2 boxes occupied)" explains a shortfall and is not a count; "(3 boxes serviced)" is a count.
        claim_text = re.sub(r"\(([^)]*)\)", lambda m: m.group(1) if _verb_in(m.group(1), after=0)
                            or _BARE_COUNT.match(m.group(1)) else " ", sentence)
        for clause in re.split(r"\s+(?:and|but|plus|also)\s+|,\s+|\s+&\s+", claim_text, flags=re.I):
            own = _verb_in(clause, before=len(clause))
            in_total = in_total or bool(_TOTAL.search(clause))
            if own:
                carried = own
            for m in _CLAIM.finditer(clause):
                noun = "sd_box" if re.match(_BOX, m["noun"], re.I) else "lock"
                if _REMAINING.search(clause[max(0, m.start() - 20):m.start()]):
                    flags["partial"] = True
                    continue  # "remaining 3 boxes": units not done
                if _BILLED.search(clause[max(0, m.start() - 20):m.start()]):
                    continue  # "billed 3 locks" says what was invoiced, not what was done
                tail = clause[m.end():m.end() + 25]
                sk = _SKIP.search(tail)
                if sk and not _verb_in(tail[:sk.start()], after=0):
                    flags["partial"] = True
                    continue  # "boxes 207-210 skipped": units not done
                if _ADDON.search(m.group(0)) or re.search(r"\balso\b", clause[:m.start()], re.I):
                    flags["extra_units"] = True  # extra units on top of the main count
                    addon = True
                else:
                    addon = False
                qty = _to_int(m["num"])
                total = _to_int(m["tot"]) if m["tot"] else None
                after = _verb_in(clause[m.end():m.end() + 30], after=0)
                action = after if after and after != "done" else (
                    _verb_in(clause, before=m.start(), after=m.end()) or carried)
                if action in (None, "done"):
                    action = _DEFAULT_ACTION[noun]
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
                    "qty": qty, "action": action, "hedged": hedged, "evidence": sentence, "addon": addon,
                    "total": in_total and bool(_TOTAL.search(clause[:m.start()]) or not _TOTAL.search(clause)),
                    "confidence": 0.5 if qty is None else (0.92 if digits else 0.85),
                })

    result: dict = {"flags": flags, "notes": notes}
    for noun, items in claims.items():
        firm = [c for c in items if not c["hedged"] and (c["qty"] or 0) > 0]
        totals = [c for c in firm if c["total"]]
        if totals:
            # a stated total wins over the day-by-day parts, but only if the parts add up to it
            parts = [c["qty"] for c in firm if not c["total"]]
            if parts and sum(parts) != totals[0]["qty"] and totals[0]["qty"] not in parts:
                flags["ambiguous"] = True
                notes.append(f"{noun.replace('_', ' ')} parts ({'+'.join(map(str, parts))}) do not add up to the total")
            firm = [totals[0]] + [c for c in totals[1:] if c["qty"] != totals[0]["qty"]]
        if any(not c["addon"] for c in firm):
            firm = [c for c in firm if not c["addon"]]  # add-ons explain extra billing; the main count decides
        hedged_pos = [c for c in items if c["hedged"] and (c["qty"] or 0) > 0]
        zero = [c for c in items if c["qty"] == 0]
        unknown = [c for c in items if c["qty"] is None]
        chosen: dict | None = None
        if firm:
            chosen = dict(firm[0])
            # a later "checked all 4 locks" confirms the work; it does not contradict it
            if any((c["qty"], c["action"]) != (chosen["qty"], chosen["action"])
                   and not (c["action"] == "inspected" and c["qty"] == chosen["qty"]) for c in firm[1:]):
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
