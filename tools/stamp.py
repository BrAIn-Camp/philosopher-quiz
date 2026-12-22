"""Tags the site's scripts and styles in docs/index.html with a version, so browsers never mix old files with new.

Run it after changing anything in docs/ (build_data.py does it for you):  python tools/stamp.py
"""
import hashlib
import pathlib
import re

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"
FILES = ["style.css", "config.js", "data.js", "engine.js", "motion.js", "app.js"]


def stamp():
    seen = hashlib.sha256()
    for path in [DOCS / f for f in FILES] + sorted((DOCS / "people").glob("*.js")):
        seen.update(path.read_bytes().replace(b"\r\n", b"\n"))
    tag, page = seen.hexdigest()[:10], DOCS / "index.html"
    text = page.read_bytes().decode("utf-8")
    for f in FILES:
        text, n = re.subn(rf'(src|href)="{re.escape(f)}(\?v=\w+)?"', rf'\1="{f}?v={tag}"', text)
        assert n == 1, f
    if text.encode("utf-8") != page.read_bytes():
        page.write_bytes(text.encode("utf-8"))
    return tag


if __name__ == "__main__":
    print("version", stamp())
