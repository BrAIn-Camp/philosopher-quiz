"""Draws the pictures for the Google Play listing into android/store/.

First take raw screenshots from the app on a running emulator:
  node tools/android-test.mjs <serial> <folder> store
then:
  python tools/store_images.py <folder>

Google's rules: icon 512x512, feature graphic 1024x500 without transparency, screenshots 9:16.
Only public-domain portraits and our own drawn book covers belong here.
"""
import concurrent.futures
import pathlib
import shutil
import subprocess
import sys
import tempfile

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "android" / "store"
EDGE = next(p for p in ("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
                        "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") if pathlib.Path(p).exists())

PHONE = [("cover", "Who sees the world your way?", "blue"), ("question", "Say how far you agree", "blue"),
         ("twin", "Meet your philosophical twin", "ink"), ("rare", "See how rare your match is", "blue"),
         ("chart", "Your whole outlook, on one page", "blue"), ("opposite", "Face the one you’d argue with", "red"),
         ("books", "Know what to read next", "blue"), ("share", "See who your friends get", "ink")]
TABLET = ["cover", "question", "twin", "rare", "books"]
COLOURS = {"blue": ("#bfd8ea", "#1b468f"), "ink": ("#1b468f", "#fff"), "red": ("#a61c35", "#fff")}

HEAD = f"""<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="{(ROOT / 'docs/style.css').as_uri()}">
<style>html{{scrollbar-gutter:auto}}body{{margin:0;overflow:hidden;font-family:Besley}}h1{{margin:0;font-weight:800;letter-spacing:-.02em;line-height:1.04}}</style>"""


def framed(shot, words, look):
    ground, letters = COLOURS[look]
    return HEAD + f"""<body style="background:{ground};width:1080px;height:1920px">
<h1 style="color:{letters};font-size:82px;height:300px;padding:0 60px;display:flex;align-items:center;justify-content:center;text-align:center;text-wrap:balance">{words}</h1>
<img src="{shot.as_uri()}" style="display:block;width:900px;margin:0 auto;border:8px solid #16202e;border-bottom:0">"""


ICON = """<!DOCTYPE html><body style="margin:0;overflow:hidden"><svg width="512" height="512" viewBox="0 0 32 32" style="display:block"><path fill="#bfd8ea" d="M0 0h32v32H0z"/>
<g transform="translate(16 16) scale(.84) translate(-16.75 -16)"><path fill="none" stroke="#1b468f" stroke-width="3" d="M4.5 7.5h8v17h-8z"/><path fill="#1b468f" d="M18 6h11v20H18z"/></g></svg>"""

FEATURE = HEAD + """<body style="background:#bfd8ea;width:1024px;height:500px;color:#16202e">
<style>div{position:absolute;left:64px;right:64px;bottom:40px;height:206px;display:grid;grid-template-columns:repeat(6,1fr);gap:12px}
b{box-sizing:border-box;border:6px solid #1b468f;color:#1b468f;font-size:50px;font-weight:800;display:grid;place-items:center}img{width:100%;height:206px;object-fit:cover;mix-blend-mode:multiply;display:block}</style>
<h1 style="position:absolute;left:62px;top:36px;font-size:84px;white-space:nowrap">Who’s your<br>philosophical twin?</h1><div><b>You</b></div>
<script>window.PERSON=function(id,n){var i=new Image();i.src=n.face.src;document.querySelector("div").append(i)}</script>""" + "".join(
    f'<script src="{(ROOT / "docs/people" / (p + ".js")).as_uri()}"></script>' for p in ("friedrich-nietzsche", "mary-wollstonecraft", "socrates", "frederick-douglass", "simone-weil"))


def draw(job):
    name, html, size = job
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as work:
        work = pathlib.Path(work)
        (work / "page.html").write_text(html, encoding="utf-8")
        subprocess.run([EDGE, "--headless=new", f"--user-data-dir={work / 'profile'}", "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1",
                        "--allow-file-access-from-files", "--virtual-time-budget=4000", f"--window-size={size[0]},{size[1]}",
                        f"--screenshot={work / 'out.png'}", (work / "page.html").as_uri()], check=True, capture_output=True, timeout=60)
        picture = Image.open(work / "out.png").convert("RGB")
        assert picture.size == size, (name, picture.size)
        picture.save(OUT / name, optimize=True)


if __name__ == "__main__":
    raw = pathlib.Path(sys.argv[1]).resolve()
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [("icon-512.png", ICON, (512, 512)), ("feature-1024x500.png", FEATURE, (1024, 500))]
    jobs += [(f"phone-{i}-{name}.png", framed(raw / f"phone-{name}.png", words, look), (1080, 1920)) for i, (name, words, look) in enumerate(PHONE, 1)]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(draw, jobs))
    for kind in ("tablet7", "tablet10"):
        for i, name in enumerate(TABLET, 1):
            Image.open(raw / f"{kind}-{name}.png").convert("RGB").save(OUT / f"{kind}-{i}-{name}.png", optimize=True)
    print(len(list(OUT.glob("*.png"))), "pictures in", OUT.relative_to(ROOT))
