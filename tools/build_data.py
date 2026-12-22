"""Build the site's data files from data/.

Reads   data/questions.json, data/philosophers.json, data/positions/<id>.json, data/descriptions.txt,
        data/corrections.json, data/notes/<id>.json, data/books.json
Writes  docs/data.js            everything the quiz needs up front
        docs/people/<id>.js     one philosopher's notes, loaded only on the results screen

Usage: python tools/build_data.py
"""
import hashlib
import html
import json
import pathlib
import re

import numpy as np

from stamp import stamp

ROOT = pathlib.Path(__file__).resolve().parent.parent
OPENERS = ["H01", "L07", "M03", "E01", "C01"]

# Names most readers will know, roughly in order; used for map labels and side notes.
FAMOUS = """plato aristotle confucius immanuel-kant friedrich-nietzsche karl-marx socrates laozi
the-buddha-siddhartha-gautama rene-descartes david-hume jean-paul-sartre marcus-aurelius thomas-aquinas
thomas-hobbes john-locke jean-jacques-rousseau simone-de-beauvoir mohandas-gandhi albert-camus epicurus
john-stuart-mill baruch-spinoza hannah-arendt augustine soren-kierkegaard niccolo-machiavelli mencius
arthur-schopenhauer rumi michel-foucault bertrand-russell ayn-rand avicenna-ibn-sina mary-wollstonecraft
john-rawls frantz-fanon zhuangzi adam-smith peter-singer voltaire bell-hooks nagarjuna w-e-b-du-bois
leo-tolstoy ralph-waldo-emerson simone-weil g-w-f-hegel charles-darwin albert-einstein sigmund-freud
martin-luther-king-jr martin-luther carl-jung c-s-lewis george-orwell benjamin-franklin malcolm-x""".split()

# What to call someone after the first mention, where "last word of the name" would be wrong.
SHORT = {
    "the-buddha-siddhartha-gautama": "the Buddha", "diogenes-of-sinope": "Diogenes", "anselm": "Anselm", "zeno-of-citium": "Zeno",
    "avicenna-ibn-sina": "Avicenna", "averroes-ibn-rushd": "Averroes", "rene-descartes": "Descartes",
    "ludwig-wittgenstein-early": "early Wittgenstein", "ludwig-wittgenstein-late": "late Wittgenstein",
    "baron-d-holbach": "d'Holbach", "simone-de-beauvoir": "Beauvoir", "alexis-de-tocqueville": "Tocqueville",
    "michel-de-montaigne": "Montaigne", "sor-juana-ines-de-la-cruz": "Sor Juana",
    "vine-deloria-jr": "Deloria", "w-e-b-du-bois": "Du Bois", "jose-ortega-y-gasset": "Ortega",
    "william-of-ockham": "Ockham", "miguel-de-unamuno": "Unamuno", "g-w-f-hegel": "Hegel",
    "duns-scotus": "Scotus", "meister-eckhart": "Eckhart", "sri-aurobindo": "Aurobindo",
    "nishida-kitaro": "Nishida", "watsuji-tetsuro": "Watsuji", "byung-chul-han": "Han",
    "martin-luther-king-jr": "King", "teilhard-de-chardin": "Teilhard", "julian-of-norwich": "Julian",
}
# These are normally called by their full name.
KEEP_WHOLE = """marcus-aurelius sextus-empiricus yang-zhu han-feizi wang-chong zhu-xi wang-yangming
ajita-kesakambali al-farabi al-ghazali ibn-tufayl ibn-arabi ibn-khaldun mulla-sadra abu-bakr-al-razi
zera-yacob adam-smith bell-hooks thich-nhat-hanh malcolm-x""".split()
# Besley lacks dotted consonants and draws some long vowels badly, so names and titles use the
# plain spelling most English books use.
PLAIN = str.maketrans("ḥṣṅṇṛṭḍḤṢṬḌāīūēōĀĪŪŌ", "hsnnrtdHSTDaiueoAIUO", "ʿʾʻʼ")
# The long arguments shown on the results page: left pole, right pole, and the statements that speak to each
# (a minus means agreeing puts you nearer the left). Chosen so the statements in a scale rise and fall together.
SCALES = [
    ("No God", "God", "G01 G03 G04 G05 G06 -G08 -G09"),
    ("Only matter", "More than matter", "-R01 R02 R05 R07 M01 M06 -M05"),
    ("Many separate things", "Everything is one", "R04 M11 R10 M02 G02 R03"),
    ("Experience", "Pure reason", "-K01 K02 R05 R09 G03 -K06"),
    ("Doubt", "Certainty", "-K03 K05 -K08 K07 E01 -K11"),
    ("Fate", "Free will", "-R08 M03 M07"),
    ("Head", "Heart", "K09 E06 G10 C04 S06 E11 -M08 -L10"),
    ("People need restraint", "People are good", "H01 -H02 -H07 H06 -P10"),
    ("Born that way", "Raised that way", "H03 H08 -H09 -H10 M07 -K02"),
    ("We make morality", "Morality is fixed", "E01 K05 G05 -E02 -E14 E04 -L07"),
    ("Look after yourself", "Look after everyone", "E07 E11 E08 P12 -E10 -E09"),
    ("Enjoy the world", "Let go of it", "L14 L12 L03 L06 L05 -L01 G10"),
    ("Order", "Freedom", "-P01 -P11 -P08 P02 P15 -H07 L13"),
    ("Tradition", "Revolution", "P09 S01 P06 P14 P17 -P08 -H09"),
    ("Keep what you earn", "Share it out", "P03 P04 P06 -P05 -P13"),
    ("Things get worse", "Things get better", "C01 C02 C06 C07 K07 -C03 -H06"),
]
FACTORS = 10   # predicts a new person's unasked answers best (2 is far worse, 14 no better)


# The bracketed part of a name is set small under it. "said" is how the name goes in a sentence.
UNDER = {"ludwig-wittgenstein-early": "in his early work", "ludwig-wittgenstein-late": "in his later work"}
SAID = {
    "the-buddha-siddhartha-gautama": "the Buddha", "ludwig-wittgenstein-early": "the early Wittgenstein",
    "ludwig-wittgenstein-late": "the later Wittgenstein",
}
# The site is written in American English; the research notes mix both.
KEEP_ISE = re.compile(r"(?:adv|ar|desp|exerc|disgu|enterpr|expert|compr|comprom|prom|prem|pra|ra|ra|prec|imprec|parad|rev|superv|surpr|treat|w|likew|otherw|stepw|mala|cris|no|po|cru|bru|appra|prom|conc|dev|dem|merchand|telev|improv|chast|franch|gu|r|helo|marqu|cha|t)$", re.I)
OUR = "armour behaviour colour endeavour favour flavour honour humour labour neighbour rigour rumour saviour savour splendour valour vigour harbour odour vapour fervour candour clamour".split()
OTHER = {"centre": "center", "centred": "centered", "theatre": "theater", "defence": "defense", "offence": "offense",
         "judgement": "judgment", "judgements": "judgments", "sceptic": "skeptic", "sceptics": "skeptics",
         "sceptical": "skeptical", "scepticism": "skepticism", "practise": "practice", "practised": "practiced",
         "practises": "practices", "practising": "practicing", "modelled": "modeled", "labelled": "labeled",
         "travelling": "traveling", "levelling": "leveling", "quarrelling": "quarreling", "duelling": "dueling",
         "counselled": "counseled", "counselling": "counseling", "gruelling": "grueling", "cancelling": "canceling",
         "tranquillised": "tranquilized", "analyse": "analyze", "analysed": "analyzed", "analyses": "analyses",
         "skilful": "skillful", "fulfil": "fulfill", "fulfils": "fulfills", "grey": "gray", "towards": "toward",
         "programme": "program", "programmes": "programs", "moulded": "molded", "mould": "mold", "sombre": "somber",
         "wilful": "willful", "needn't": "needn't"}


def american(text):
    def word(m):
        w = m.group(0)
        low = w.lower()
        new = OTHER.get(low)
        if new is None:
            new = low
            for base in OUR:
                if base in new:
                    new = new.replace(base, base[:-2] + "r")
            hit = re.fullmatch(r"(\w+?)is(e|ed|es|er|ers|ing|ation|ations|ational)", new)
            if hit and len(hit.group(1)) > 2 and not KEEP_ISE.search(hit.group(1)):
                new = hit.group(1) + "iz" + hit.group(2)
        if new == low:
            return w
        return new[0].upper() + new[1:] if w[0].isupper() else new
    return re.sub(r"[A-Za-z']+", word, text)


TWIN_PAGE = """<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="robots" content="noindex">
<meta property="og:title" content="{title}">
<meta property="og:description" content="Somewhere in 2,500 years of thinkers is one who sees the world the way you do. Find out who.">
<meta property="og:type" content="website">
<meta property="og:image" content="{picture}">
<meta property="og:image:alt" content="{title}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script>
var other = /[?&]o=([a-z0-9-]+)/.exec(location.search);
location.replace((location.protocol === "file:" ? "../index.html" : "../") + (other ? "#{id}/" + other[1] : ""));
</script>
<p><a href="../">{title}</a></p>
"""


def curly(text):
    text = re.sub(r"(^|[\s(\[\u201c])'", "\\1\u2018", text)
    text = re.sub(r'(^|[\s(\[\u2018])"', "\\1\u201c", text)
    return text.replace("'", "\u2019").replace('"', "\u201d")


def tidy_dates(text):
    """Keep the dates themselves; drop any scholarly aside after a semicolon."""
    return text.split(";")[0].split(" (trad")[0].strip()


def short_name(pid, name):
    if pid in SHORT:
        return SHORT[pid]
    if pid in KEEP_WHOLE:
        return name
    return name.split(" (")[0].split()[-1]


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def number(x):
    return int(x) if float(x).is_integer() else x


def fit_model(matrix, k=FACTORS, rounds=80):
    """Factor analysis by EM, which copes with missing positions. It says how answers go together."""
    known = ~np.isnan(matrix)
    mean = np.nansum(matrix, axis=0) / (known.sum(axis=0) + 1)
    x = np.where(known, matrix - mean, 0.0)
    here = known.astype(float)
    load_ = np.random.default_rng(7).normal(size=(matrix.shape[1], k)) * 0.5
    noise = np.ones(matrix.shape[1])
    for _ in range(rounds):
        cov = np.linalg.inv(np.eye(k) + np.einsum("ij,ja,jb,j->iab", here, load_, load_, 1 / noise, optimize=True))
        zs = np.einsum("iab,ib->ia", cov, (x / noise) @ load_)
        s = np.einsum("ij,iab->jab", here, cov + zs[:, :, None] * zs[:, None, :], optimize=True)
        load_ = np.linalg.solve(s + 4 * np.eye(k), (x.T @ zs)[:, :, None])[:, :, 0]
        left = (x - zs @ load_.T) ** 2 + np.einsum("ja,iab,jb->ij", load_, cov, load_, optimize=True)
        noise = ((left * here).sum(axis=0) + 3) / (known.sum(axis=0) + 3)
    return load_, mean, noise, mean + zs @ load_.T


def main():
    known = {p["id"] for p in load(ROOT / "data" / "philosophers.json")["philosophers"]}
    unknown = [i for i in [*FAMOUS, *SHORT, *KEEP_WHOLE] if i not in known]
    assert not unknown, f"ids not in the pool: {unknown}"
    bank = load(ROOT / "data" / "questions.json")
    listing = load(ROOT / "data" / "philosophers.json")
    books_path = ROOT / "data" / "books.json"
    books = load(books_path) if books_path.exists() else {}
    covers = load(ROOT / "data" / "covers.json")
    questions = bank["questions"]
    fixes = load(ROOT / "data" / "corrections.json")
    lines = (ROOT / "data" / "descriptions.txt").read_text(encoding="utf-8").splitlines()
    blurbs = dict(line.split(": ", 1) for line in lines if line.strip())
    ids = [q["id"] for q in questions]
    domains = [d["name"] for d in bank["domains"]]

    faces_path = ROOT / "data" / "portraits" / "faces.json"   # from tools/make_portraits.py
    faces = load(faces_path) if faces_path.exists() else {}

    readers = load(ROOT / "data" / "readers.json")   # from tools/find_readers.py
    article = {i: s["title"] for i, s in load(ROOT / "data" / "portraits" / "sources.json").items()}
    lookups = sum({article.get(i, i): n for i, n in readers.items()}.values())   # two entries can share an article

    people, notes = [], {}
    for entry in listing["philosophers"]:
        path = ROOT / "data" / "positions" / f"{entry['id']}.json"
        if not path.exists():
            continue
        doc = load(path)
        pid = entry["id"]
        for sid, change in fixes["answers"].get(pid, {}).items():
            doc["answers"][sid].update(change)
        answers = [doc["answers"][i] for i in ids]
        profile = doc["profile"]
        name = curly(fixes["names"].get(pid, profile["displayName"]).translate(PLAIN))
        big, _, small = name.partition(" (")
        people.append({
            "id": entry["id"],
            "n": name,
            "f": curly(short_name(pid, name)),
            "h": big,
            "u": UNDER.get(pid, small.rstrip(")")),
            "say": SAID.get(pid, big),
            "y": tidy_dates(profile["dates"]),
            "k": curly(american(entry["knownFor"])),
            "t": listing["traditions"].index(entry["tradition"]),
            "s": [None if a["score"] is None else number(a["score"]) for a in answers],
            "c": [a["confidence"] for a in answers],
        })
        extra = ROOT / "data" / "notes" / f"{pid}.json"   # hand-written sentences for the notes most often shown
        better = load(extra) if extra.exists() else {"why": {}, "books": []}
        lines_for = better["books"] or [b["why"] for b in books.get(pid, [])]
        notes[entry["id"]] = {
            "blurb": curly(blurbs[pid]),
            "books": [{**b, "title": curly(b["title"].translate(PLAIN)), "author": curly(b["author"]), "why": curly(american(line)), **({"cover": covers[b["asin"]]} if covers.get(b.get("asin")) else {})}
                      for b, line in zip(books.get(pid, []), lines_for)],
            "why": {i: curly(american(re.sub(r" ?\([^()]*our reading[^()]*\)", "", text))) for i, text in better["why"].items()},
        }

        # This philosopher's share of all the lookups, in percent. The rarity figure starts from it.
        notes[pid]["share"] = float(f"{100 * readers[pid] / lookups:.3g}")

        if pid in faces:
            people[-1]["pic"] = 1
            notes[pid]["face"] = faces[pid]

    matrix = np.array([[np.nan if s is None else s for s in p["s"]] for p in people], dtype=float)
    load_, mean, noise, guess = fit_model(matrix)
    full = np.where(np.isnan(matrix), guess, matrix)
    scales = []
    for left, right, spec in SCALES:
        items = [[ids.index(i.lstrip("-")), -1 if i[0] == "-" else 1] for i in spec.split()]
        raw = sum(sign * full[:, i] for i, sign in items) / len(items)
        lo, hi = float(raw.min()), float(raw.max())
        scales.append({"l": left, "r": right, "items": items, "lo": round(lo, 3), "hi": round(hi, 3)})
        for person, v in zip(people, (raw - lo) / (hi - lo)):
            person.setdefault("x", []).append(round(float(v), 3))

    data = {
        "domains": domains,
        "traditions": listing["traditions"],
        "questions": [{"id": q["id"], "d": domains.index(q["domain"]), "t": curly(q["statement"])} for q in questions],
        "openers": [ids.index(i) for i in OPENERS],
        "famous": [i for pid in FAMOUS for i, p in enumerate(people) if p["id"] == pid],
        "people": people,
        "scales": scales,
        "model": {
            "load": [[round(float(v), 3) for v in row] for row in load_],
            "mean": [round(float(v), 3) for v in mean],
            "noise": [round(float(v), 3) for v in noise],
        },
    }
    docs = ROOT / "docs"
    (docs / "people").mkdir(parents=True, exist_ok=True)
    for old in (docs / "people").glob("*.js"):
        old.unlink()
    (docs / "data.js").write_text(f"window.QUIZ={compact(data)};\n", encoding="utf-8")
    for pid, note in notes.items():
        (docs / "people" / f"{pid}.js").write_text(
            f"window.PERSON({compact(pid)},{compact(note)});\n", encoding="utf-8")

    # A page for each philosopher, for shared results. Social sites read its title and picture; people go straight on.
    home = re.search(r'og:url" content="([^"]+)"', (docs / "index.html").read_text(encoding="utf-8")).group(1)
    (docs / "twin").mkdir(exist_ok=True)
    for old in (docs / "twin").glob("*.html"):
        old.unlink()
    for person in people:
        title = html.escape(f"My philosophical twin is {person['say']}. Who’s yours?")
        shot = docs / "twin" / f"{person['id']}.jpg"   # from "node tools/e2e.mjs twins"; the tag makes sites fetch a changed one
        picture = f"{home}twin/{shot.name}?{hashlib.sha256(shot.read_bytes()).hexdigest()[:8]}" if shot.exists() else f"{home}share.png?twin"
        (docs / "twin" / f"{person['id']}.html").write_text(TWIN_PAGE.format(title=title, picture=picture, id=person["id"]), encoding="utf-8")

    stamp()
    size = (docs / "data.js").stat().st_size / 1024
    print(f"{len(people)} philosophers, {len(questions)} statements, data.js {size:.0f} KB")


if __name__ == "__main__":
    main()
