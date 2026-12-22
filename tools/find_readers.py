"""How often each philosopher is looked up: views of their English Wikipedia article over the last sixty days.

Writes data/readers.json. Run it again whenever you like, then rebuild the site's data.
"""
import json
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
AGENT = {"User-Agent": "static-site-image-fetcher/1.0"}


def ask(**params):
    url = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
    for _ in range(6):
        time.sleep(2)   # Wikimedia asks automated visitors to go slowly
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40))
        except urllib.error.HTTPError as err:
            if err.code != 429:
                raise
            time.sleep(min(120, int(err.headers.get("Retry-After") or 20) + 2))
    raise SystemExit("Wikimedia is still asking us to wait; try again later")


sources = json.loads((ROOT / "data" / "portraits" / "sources.json").read_text(encoding="utf-8"))
titles, views = sorted({s["title"] for s in sources.values()}), {}
for start in range(0, len(titles), 50):
    more = {}
    while more is not None:   # the figures for one group can come in several parts
        reply = ask(action="query", prop="pageviews", pvipdays=60, titles="|".join(titles[start:start + 50]), format="json", formatversion=2, **more)
        for page in reply["query"]["pages"]:
            if page.get("pageviews"):
                views[page["title"]] = sum(v or 0 for v in page["pageviews"].values())
        more = reply.get("continue")
missing = [t for t in titles if not views.get(t)]
assert not missing, f"no figures for {missing}"
out = {pid: views[s["title"]] for pid, s in sorted(sources.items())}
(ROOT / "data" / "readers.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8", newline="\n")
print(len(out), "philosophers")
