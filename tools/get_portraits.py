"""Download a small copy of each picture listed in data/portraits/sources.json into data/portraits/raw/. Skips what is there."""
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "portraits" / "raw"
RAW.mkdir(exist_ok=True)
sources = json.loads((ROOT / "data" / "portraits" / "sources.json").read_text(encoding="utf-8"))
only = sys.argv[1:]
for pid, s in sources.items():
    target = RAW / f"{pid}.img"
    if not s.get("thumb") or (target.exists() and pid not in only) or (only and pid not in only):
        continue
    for _ in range(6):
        time.sleep(0.4)
        try:
            target.write_bytes(urllib.request.urlopen(urllib.request.Request(s["thumb"], headers={"User-Agent": "static-site-image-fetcher/1.0"}), timeout=60).read())
            break
        except urllib.error.HTTPError as err:
            if err.code != 429:
                print(pid, err.code, s["thumb"])
                break
            time.sleep(min(120, int(err.headers.get("Retry-After") or 20) + 2))
print(len(list(RAW.glob("*.img"))), "pictures")
