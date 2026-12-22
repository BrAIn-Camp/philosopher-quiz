"""Crop the downloaded portraits and write what the site needs.

In:  data/portraits/raw/<id>.img (tools/get_portraits.py), data/portraits/sources.json, data/portraits/crops.json
Out: data/portraits/faces.json (480x600, for the results page and share card), docs/portraits/<id>.jpg (small), docs/portraits.html (credits)

Every picture is first cut to the largest 4:5 shape at its top middle. crops.json: {id: [x, y, height]} then gives the middle
of the face and the height of a tighter crop, as shares of that first cut; {id: null} leaves a picture out.
Usage: python tools/make_portraits.py [sheets <folder>]
"""
import base64
import html
import io
import json
import pathlib
import re
import sys

from PIL import Image, ImageDraw, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOME = ROOT / "data" / "portraits"
FREE = ("Public domain", "PDM-owner", "CC0", "No restrictions", "PD-US")


def load(path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def crop(pid, spec):
    im = Image.open(HOME / "raw" / f"{pid}.img")
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        back = Image.new("RGBA", im.size, "white")
        im = Image.alpha_composite(back, im)
    im = im.convert("L")
    w, h = im.size
    tall = min(h, w * 1.25)
    wide = tall * 0.8
    left, top = (w - wide) / 2, 0
    if spec:   # tighter, measured within that first crop
        x, y = left + spec[0] * wide, spec[1] * tall
        tall *= spec[2]
        wide = tall * 0.8
        left, top = x - wide / 2, y - tall * 0.42
    left, top = max(0, min(w - wide, left)), max(0, min(h - tall, top))
    im = im.crop((round(left), round(top), round(left + wide), round(top + tall)))
    im = ImageOps.autocontrast(im, cutoff=(1, 1))
    return im.resize((480, 600), Image.LANCZOS)


def jpeg(im, quality):
    out = io.BytesIO()
    im.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue()


def maker(s):
    text = re.sub(r"https?://\S*/(?:User:|Users/)?(\w+)", r"\1", s["author"])
    text = re.sub(r"^(photographer|copyright holder|user) ?: ?|^The original uploader was |^\S+\.jpe?g : ?", "", text, flags=re.I)
    text = re.split(r" \(| at (?:en\.|English )[Ww]ikipedia| , |, (?:photographer|represented|retouched)| from ", text)[0].strip(" .")
    return "" if re.match(r"unknown|unbekannt|anonym|self-created|auto-|own work", text, re.I) else text[:60]


def main():
    sources, crops = load(HOME / "sources.json"), load(HOME / "crops.json", {})
    names = {p["id"]: p for p in load(ROOT / "data" / "philosophers.json")["philosophers"]}
    ready = [pid for pid in names if (HOME / "raw" / f"{pid}.img").exists() and crops.get(pid, 0) is not None]
    done = {}
    for pid in ready:
        try:
            done[pid] = crop(pid, crops.get(pid))
        except OSError as err:
            print("cannot read", pid, err)
    if sys.argv[1:2] == ["sheets"]:
        folder, per = pathlib.Path(sys.argv[2]), 40
        folder.mkdir(parents=True, exist_ok=True)
        ids = list(done)
        for n in range(0, len(ids), per):
            sheet = Image.new("L", (10 * 190, 4 * 262), 255)
            pen = ImageDraw.Draw(sheet)
            for i, pid in enumerate(ids[n:n + per]):
                at = (i % 10 * 190 + 3, i // 10 * 262)
                sheet.paste(done[pid].resize((184, 230)), at)
                pen.text((at[0], at[1] + 234), pid[:30], fill=0)
            sheet.save(folder / f"sheet-{n // per}.png")
        return
    small = ROOT / "docs" / "portraits"
    small.mkdir(exist_ok=True)
    for old in small.glob("*.jpg"):
        old.unlink()
    faces, rows = {}, []
    for pid, im in done.items():
        s = sources[pid]
        (small / f"{pid}.jpg").write_bytes(jpeg(im.resize((160, 200), Image.LANCZOS), 80))
        faces[pid] = {"src": "data:image/jpeg;base64," + base64.b64encode(jpeg(im, 78)).decode()}
        by, free = maker(s), s["licence"] in FREE
        if not free:
            faces[pid]["credit"] = f"Picture: {by or 'Wikimedia Commons'}, {s['licence']}"
        licence = html.escape("Public domain" if s["licence"] == "PDM-owner" else s["licence"])
        if s.get("licenceUrl") and not free:
            licence = f'<a href="{html.escape(s["licenceUrl"])}">{licence}</a>'
        title = html.escape(s["file"].replace("_", " ").rsplit(".", 1)[0])
        rows.append((s["name"], f'<li><b>{html.escape(s["name"])}</b><br><a href="{html.escape(s["page"])}">{title}</a>{", " + html.escape(by) if by else ""}. {licence}.</li>'))
    (HOME / "faces.json").write_text(json.dumps(faces), encoding="utf-8")
    seen = dict(rows)
    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Portrait credits</title>
<link rel="icon" href="favicon.svg">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Besley:wght@400;600;800&family=Libre+Franklin:wght@400;600&display=swap">
<link rel="stylesheet" href="style.css">
</head>
<body>
<main class="credits">
<h1 class="small">Portrait credits</h1>
<p class="lead">From Wikimedia Commons and Wikipedia, cropped and printed in one color. Pictures under a Creative Commons license stay under that license here. <a href="./">Back to the quiz</a></p>
<ul>
{chr(10).join(seen[k] for k in sorted(seen))}
</ul>
</main>
</body>
</html>
"""
    (ROOT / "docs" / "portraits.html").write_text(page, encoding="utf-8")
    print(len(faces), "portraits,", round(sum(f.stat().st_size for f in small.glob("*.jpg")) / 1024), "KB small,", round((HOME / "faces.json").stat().st_size / 1048576, 1), "MB large")


if __name__ == "__main__":
    main()
