"""Check philosopher position files against the rubric's format.

Usage: python tools/validate_positions.py <file.json> [<file.json> ...]
Prints OK or the problems for each file; exits 1 if any file has problems.
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATEMENT_IDS = [s["id"] for s in json.loads(
    (ROOT / "research" / "statements.json").read_text(encoding="utf-8"))]
KNOWN_IDS = {p["id"] for p in json.loads(
    (ROOT / "data" / "philosophers.json").read_text(encoding="utf-8"))["philosophers"]}


def words(text):
    return len(text.split())


def check(path):
    problems = []
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        return [f"cannot read as UTF-8 JSON: {err}"]
    if not isinstance(doc, dict):
        return ["top level must be an object"]

    if doc.get("id") != path.stem:
        problems.append(f"id {doc.get('id')!r} does not match file name {path.stem!r}")
    if doc.get("id") not in KNOWN_IDS:
        problems.append(f"id {doc.get('id')!r} is not in data/philosophers.json")
    if doc.get("pass") not in (1, 2):
        problems.append("pass must be 1 or 2")

    profile = doc.get("profile")
    if doc.get("pass") == 1:
        if not isinstance(profile, dict):
            problems.append("profile is required when pass is 1")
        else:
            for key in ("displayName", "dates", "blurb"):
                if not isinstance(profile.get(key), str) or not profile[key].strip():
                    problems.append(f"profile.{key} must be a non-empty string")
            if isinstance(profile.get("blurb"), str) and words(profile["blurb"]) > 45:
                problems.append("profile.blurb is over 45 words")
            work = profile.get("primaryWork")
            if not (isinstance(work, dict) and isinstance(work.get("title"), str) and work["title"].strip()):
                problems.append("profile.primaryWork needs a title")
            intro = profile.get("introBook")
            if intro is not None and not (
                    isinstance(intro, dict)
                    and all(isinstance(intro.get(k), str) and intro[k].strip() for k in ("title", "author"))):
                problems.append("profile.introBook must be null or have title and author")
    elif doc.get("pass") == 2 and profile is not None:
        problems.append("profile must be left out when pass is 2")

    answers = doc.get("answers")
    if not isinstance(answers, dict):
        return problems + ["answers must be an object"]
    missing = [i for i in STATEMENT_IDS if i not in answers]
    extra = [i for i in answers if i not in STATEMENT_IDS]
    if missing:
        problems.append(f"missing answers: {', '.join(missing)}")
    if extra:
        problems.append(f"unknown statement ids: {', '.join(extra)}")
    for sid in STATEMENT_IDS:
        a = answers.get(sid)
        if a is None:
            continue
        if not isinstance(a, dict):
            problems.append(f"{sid}: must be an object")
            continue
        score, conf, basis = a.get("score"), a.get("confidence"), a.get("basis")
        if score is None:
            if conf != 0:
                problems.append(f"{sid}: a null score needs confidence 0")
        elif isinstance(score, bool) or not isinstance(score, int) or not -3 <= score <= 3:
            problems.append(f"{sid}: score must be an integer from -3 to 3, or null")
        elif conf not in (1, 2, 3):
            problems.append(f"{sid}: confidence must be 1, 2 or 3 when there is a score")
        if not isinstance(basis, str) or not basis.strip():
            problems.append(f"{sid}: basis is missing")
        elif words(basis) > 30:
            problems.append(f"{sid}: basis is {words(basis)} words; keep it to 25")
    return problems


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    failed = False
    for arg in argv:
        path = pathlib.Path(arg)
        if not path.is_absolute():
            path = ROOT / path
        problems = check(path)
        if problems:
            failed = True
            print(f"{arg}: {len(problems)} problem(s)")
            for p in problems[:40]:
                print(f"  - {p}")
        else:
            print(f"{arg}: OK")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
