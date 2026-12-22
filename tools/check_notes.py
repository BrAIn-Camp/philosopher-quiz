"""Check rewritten notes in data/notes against a batch file. Usage: python tools/check_notes.py [batch number ...]"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
BAD = re.compile(r"\u2014|\u2013 | - |\binferred\b|rather than|\bemphasi|underscor|highlights|\bcrucial|\bultimately\b|\bprofound|\bfundamental\b|\bdeeply\b", re.I)

problems = 0
batches = sys.argv[1:] or [str(i) for i in range(9)]
for n in batches:
    for person in json.loads((ROOT / "research" / "notes" / f"in-{n}.json").read_text(encoding="utf-8")):
        pid, bad = person["id"], []
        path = ROOT / "data" / "notes" / f"{pid}.json"
        if not path.exists():
            print(f"{pid}: missing file"); problems += 1; continue
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except ValueError as err:
            print(f"{pid}: not valid JSON: {err}"); problems += 1; continue
        why = doc.get("why", {})
        if set(why) != set(person["notes"]):
            bad.append(f"missing {sorted(set(person['notes']) - set(why))} extra {sorted(set(why) - set(person['notes']))}")
        for k, text in why.items():
            words = len(re.sub(r"\([^)]*\)", "", text).split())
            if not 6 <= words <= 34: bad.append(f"{k} has {words} words")
            if BAD.search(text): bad.append(f"{k} uses '{BAD.search(text).group(0)}'")
            if text.count("(") != text.count(")") or not re.search(r"[.!?]\"?$", text): bad.append(f"{k} punctuation")
            old = person["notes"].get(k, {}).get("note", "")
            if old.startswith("Inferred") and "our reading" not in text: bad.append(f"{k} is an inference: needs (our reading)")
        he = sum(bool(re.match(r"(He|She)\b", t)) for t in why.values())
        if he > max(2, 0.36 * len(why)): bad.append(f"{he} of {len(why)} notes begin with He/She")
        lines = doc.get("books", [])
        if len(lines) != len(person["books"]): bad.append("wrong number of book lines")
        for line, book in zip(lines, person["books"]):
            lo, hi = map(int, book["words"].split(" to ")); count = len(line.split())
            if not lo - 1 <= count <= hi + 2: bad.append(f"book line has {count} words, asked for {book['words']}: {line}")
            if BAD.search(line): bad.append(f"book line uses '{BAD.search(line).group(0)}'")
        if bad: print(f"{pid}: " + "; ".join(bad)); problems += 1
print("OK" if not problems else f"{problems} philosophers need work")
sys.exit(bool(problems))
