"""Find which recommended editions have a cover on Open Library. Writes data/covers.json: {isbn: cover id}.

Usage: python tools/find_covers.py         look again only for the ones marked wrong, or for new books
       python tools/find_covers.py --all   start over (about three minutes)
Open Library asks sites to show covers straight from covers.openlibrary.org rather than copy them, so only the
number of each cover is kept. When an edition has none, the same book from the same publisher in another binding is used. Look at them before publishing: some are title pages or bare
bindings. Cover numbers under "wrong" in data/cover-fixes.json are never used, and {isbn: number} under "use" wins.
An edition with 0 has no usable cover, and the site draws a plain one. Run tools/build_data.py afterwards.
"""
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
books = json.loads((ROOT / "data" / "books.json").read_text(encoding="utf-8"))
fixes_path = ROOT / "data" / "cover-fixes.json"
fixes = json.loads(fixes_path.read_text(encoding="utf-8")) if fixes_path.exists() else {"wrong": [], "use": {}}
wrong = set(fixes["wrong"])
codes = sorted({b["asin"] for pair in books.values() for b in pair if re.fullmatch(r"\d{9}[\dX]", b.get("asin") or "")})


def ask(path):
    time.sleep(0.35)
    try:
        return json.loads(urllib.request.urlopen(urllib.request.Request("https://openlibrary.org" + path, headers={"User-Agent": "static-site-image-fetcher/1.0"}), timeout=60).read())
    except urllib.error.HTTPError as err:
        if err.code == 429:
            time.sleep(min(60, int(err.headers.get("Retry-After") or 20)))
        return {}
    except (OSError, ValueError):
        return {}


def words(text):
    return {w for w in re.findall(r"[a-z]{4,}", text.lower()) if w not in {"press", "university", "books", "publishers", "publishing", "company", "classics", "with", "from"}}


def sister(code, title):
    """A cover from the same publisher's other binding of the same book."""
    edition = ask(f"/isbn/{code}.json")
    works = edition.get("works") or []
    house = words(" ".join(edition.get("publishers") or []))
    if not works or not house:
        return None
    best = None
    for other in ask(works[0]["key"] + "/editions.json?limit=200").get("entries", []):
        covers = [c for c in other.get("covers") or [] if c and c > 0 and c not in wrong]
        if not covers or not house & words(" ".join(other.get("publishers") or [])):
            continue
        if (other.get("languages") or [{"key": "/languages/eng"}])[0]["key"] != "/languages/eng":
            continue
        years = [int((re.findall(r"\d{4}", e.get("publish_date", "")) or [0])[-1]) for e in (edition, other)]
        gap = abs(years[0] - years[1]) if all(years) else 50
        if gap <= 6 and len(words(title) & words(other.get("title", "") + " " + other.get("subtitle", ""))) >= min(1, len(words(title))) and (best is None or gap < best[0]):
            best = (gap, covers[0])
    return best and best[1]


kept = ROOT / "data" / "covers.json"
found = {} if "--all" in sys.argv or not kept.exists() else {c: n for c, n in json.loads(kept.read_text(encoding="utf-8")).items() if c in codes and n not in wrong}
titles = {b["asin"]: b["title"] for pair in books.values() for b in pair if b.get("asin")}
todo = [c for c in codes if c not in found]
for i in range(0, len(todo), 60):
    keys = ",".join("ISBN:" + c for c in todo[i:i + 60])
    for key, b in ask(f"/api/books?bibkeys={keys}&format=json&jscmd=data").items():
        number = re.search(r"/id/(\d+)-", (b.get("cover") or {}).get("medium", ""))
        if number and int(number[1]) not in wrong:
            found[key[5:]] = int(number[1])
for code in todo:
    if code not in found:
        found[code] = sister(code, titles[code]) or 0
found.update(fixes["use"])
kept.write_text(json.dumps(dict(sorted(found.items())), indent=1) + "\n", encoding="utf-8")
print(sum(1 for n in found.values() if n), "covers for", len(codes), "editions")
