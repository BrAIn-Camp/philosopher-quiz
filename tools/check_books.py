"""Check data/books/*.json and cross-check each ISBN against Open Library.

Usage: python tools/check_books.py [--offline]
Writes data/books.json (what the site uses). A book whose ASIN fails a check loses
the ASIN, so the site links to an Amazon search for it instead.
"""
import concurrent.futures
import json
import pathlib
import re
import sys
import unicodedata
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "research" / "isbn-cache.json"


def isbn_ok(code):
    if not re.fullmatch(r"\d{9}[\dX]", code):
        return False
    return sum((10 - i) * (10 if c == "X" else int(c)) for i, c in enumerate(code)) % 11 == 0


def words(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return {w for w in re.findall(r"[a-z]{3,}", text)
            if w not in {"the", "and", "with", "other", "selected", "translated", "writings", "edition", "very", "short", "introduction"}}


def lookup(codes):
    """Ask Open Library about up to 50 ISBNs at once. Unknown ones map to ''."""
    keys = ",".join(f"ISBN:{c}" for c in codes)
    url = f"https://openlibrary.org/api/books?bibkeys={keys}&format=json&jscmd=data"
    try:
        with urllib.request.urlopen(url, timeout=40) as reply:
            docs = json.load(reply)
    except Exception as err:
        print("Open Library request failed, will retry next run:", err)
        return {}
    out = {}
    for code in codes:
        doc = docs.get(f"ISBN:{code}")
        out[code] = "" if not doc else " ".join(
            [doc.get("title", ""), doc.get("subtitle", "")] + [a["name"] for a in doc.get("authors", [])])
    return out


def main():
    offline = "--offline" in sys.argv
    order = [p["id"] for p in json.loads((ROOT / "data" / "philosophers.json").read_text(encoding="utf-8"))["philosophers"]]
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    raw, problems = {}, []
    for pid in order:
        path = ROOT / "data" / "books" / f"{pid}.json"
        if path.exists():
            raw[pid] = json.loads(path.read_text(encoding="utf-8"))
    codes = {b["asin"] for books in raw.values() for b in books if b.get("asin") and isbn_ok(b["asin"])}
    if not offline:
        new = sorted(codes - cache.keys())
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            for found in pool.map(lookup, [new[i:i + 50] for i in range(0, len(new), 50)]):
                cache.update(found)
        CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")

    out, kept, confirmed = {}, 0, 0
    for pid, books in raw.items():
        out[pid] = []
        for b in books:
            asin, seen = (b.get("asin") or "").upper(), b.get("seen") or ""
            if asin:
                reason = None
                if not re.fullmatch(r"[A-Z0-9]{10}", asin):
                    reason = "malformed ASIN"
                elif asin.isdigit() and not isbn_ok(asin):
                    reason = "ISBN check digit is wrong"
                elif "amazon.com" not in seen or asin not in seen.upper():
                    reason = "ASIN not in the Amazon URL it was seen at"
                elif cache.get(asin) and not words(b["title"] + " " + b["author"]) & words(cache[asin]):
                    reason = f"Open Library says this is {cache[asin]!r}"
                if reason:
                    problems.append(f"{pid}: {b['title']} [{asin}]: {reason}")
                    asin = None
                else:
                    kept += 1
                    confirmed += bool(cache.get(asin))
            entry = {"title": b["title"], "author": b["author"], "why": b.get("why") or ""}
            if asin:
                entry["asin"] = asin
            out[pid].append(entry)
    (ROOT / "data" / "books.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    total = sum(map(len, out.values()))
    print(f"{len(out)} of {len(order)} philosophers, {total} books, {kept} with a product link ({confirmed} also confirmed by Open Library)")
    print("no books:", [p for p in order if not out.get(p)][:20] if len(out) == len(order) else "(still running)")
    for p in problems:
        print("dropped", p)


if __name__ == "__main__":
    main()
