"""Look up a freely licensed portrait for each philosopher (Wikipedia's lead image and Wikidata's, both on Wikimedia Commons).

Writes data/portraits/sources.json: file name, author, licence and page for each. Downloads nothing but text.
"""
import html
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
AGENT = {"User-Agent": "static-site-image-fetcher/1.0"}
TITLES = {   # where the plain name leads to someone else or to a list
    "ludwig-wittgenstein-early": "Ludwig Wittgenstein", "ludwig-wittgenstein-late": "Ludwig Wittgenstein",
    "seneca": "Seneca the Younger", "zhuangzi": "Zhuang Zhou", "xunzi": "Xunzi (philosopher)", "the-buddha-siddhartha-gautama": "The Buddha",
    "shankara": "Adi Shankara", "avicenna-ibn-sina": "Avicenna", "averroes-ibn-rushd": "Averroes", "anne-conway": "Anne Conway (philosopher)",
    "charles-taylor": "Charles Taylor (philosopher)", "david-lewis": "David Lewis (philosopher)", "nezahualcoyotl": "Nezahualcoyotl (tlatoani)",
    "john-mbiti": "John Mbiti", "paulin-hountondji": "Paulin Hountondji", "zera-yacob": "Zera Yacob (philosopher)", "kautilya": "Chanakya",
}


FILES = {   # better than the article's lead picture
    "teilhard-de-chardin": "TeilhardP 1955.jpg",
    "laozi": "Lao Tzu - Project Gutenberg eText 15250.jpg", "han-feizi": "Statue Of Han Fei.png",
    "rudolf-carnap": "Rudolf Carnap in 1929.jpeg", "diogenes-of-sinope": "Jean-Léon Gérôme - Diogenes - Walters 37131.jpg",
}


def api(host, **params):
    params.update(format="json", formatversion=2)
    url = f"https://{host}/w/api.php?" + urllib.parse.urlencode(params)
    for _ in range(6):
        time.sleep(1.5)   # Wikimedia asks automated visitors to go slowly
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40))
        except urllib.error.HTTPError as err:
            if err.code != 429:
                raise
            time.sleep(min(120, int(err.headers.get("Retry-After") or 20) + 2))
    raise SystemExit("Wikimedia is still asking us to wait; try again later")


def chunks(items, n):
    return [items[i:i + n] for i in range(0, len(items), n)]


def plain(text):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


only = sys.argv[1:]   # ids to look up again; everyone when empty
people = json.loads((ROOT / "data" / "philosophers.json").read_text(encoding="utf-8"))["philosophers"]
names = {}
for p in people:
    if only and p["id"] not in only:
        continue
    path = ROOT / "data" / "positions" / f"{p['id']}.json"
    full = json.loads(path.read_text(encoding="utf-8"))["profile"]["displayName"] if path.exists() else p["name"]
    names[p["id"]] = TITLES.get(p["id"]) or p.get("wikipedia") or full

found = {}
for group in chunks(sorted(set(names.values())), 50):
    q = api("en.wikipedia.org", action="query", prop="pageimages|pageprops|description", piprop="name", pilicense="free",
            pilimit=50, ppprop="wikibase_item|disambiguation", redirects=1, titles="|".join(group))["query"]
    moved = {x["from"]: x["to"] for k in ("normalized", "redirects") for x in q.get(k, [])}
    pages = {x["title"]: x for x in q["pages"]}
    for name in group:
        t = name
        while t in moved:
            t = moved[t]
        page = pages.get(t, {})
        props = page.get("pageprops", {})
        found[name] = {"title": t, "about": page.get("description", ""), "missing": page.get("missing", False) or "disambiguation" in props,
                       "file": page.get("pageimage"), "item": props.get("wikibase_item")}

items = [f["item"] for f in found.values() if f["item"]]
claims = {}
for group in chunks(items, 50):
    for k, e in api("www.wikidata.org", action="wbgetentities", props="claims", ids="|".join(group))["entities"].items():
        claims[k] = [c["mainsnak"]["datavalue"]["value"] for c in e.get("claims", {}).get("P18", []) if "datavalue" in c["mainsnak"]]
for f in found.values():
    f["others"] = [x for x in claims.get(f["item"], []) if x.replace(" ", "_") != f["file"]]
    if not f["file"] and f["others"]:
        f["file"] = f["others"].pop(0)

for pid, file in FILES.items():
    if pid in names:
        found[names[pid]]["file"] = file

files = sorted({f["file"].replace("_", " ") for f in found.values() if f["file"]})
info = {}
for host in ("commons.wikimedia.org", "en.wikipedia.org"):   # a few that are free only in the United States sit on Wikipedia itself
    for group in chunks([f for f in files if f not in info], 40):
        for page in api(host, action="query", prop="imageinfo", iiprop="url|size|extmetadata", iiurlwidth=960,
                        iiextmetadatafilter="Artist|LicenseShortName|LicenseUrl|NonFree", titles="|".join("File:" + x for x in group))["query"]["pages"]:
            if "imageinfo" not in page:
                continue
            i = page["imageinfo"][0]
            m = {k: plain(v["value"]) for k, v in i.get("extmetadata", {}).items()}
            if not m.get("NonFree"):
                info[page["title"][5:]] = {"thumb": i.get("thumburl") or i["url"], "page": i["descriptionurl"], "w": i["width"], "h": i["height"],
                                           "author": m.get("Artist", "")[:160], "licence": m.get("LicenseShortName", ""), "licenceUrl": m.get("LicenseUrl", "")}

target = ROOT / "data" / "portraits" / "sources.json"
out = json.loads(target.read_text(encoding="utf-8")) if only else {}
for pid, name in names.items():
    f = found[name]
    out[pid] = {**f, "name": name, **(info.get((f["file"] or "").replace("_", " "), {}))}
target.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
