"""Combine agreed answers with reconciled ones into data/positions/<id>.json.

Usage: python tools/merge_positions.py [--strict]
Reads research/compared/{agreed,disputes} and research/reconciled/<id>.json.
With --strict, exits 1 if any philosopher or answer is missing.
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
COMPARED, SETTLED = ROOT / "research" / "compared", ROOT / "research" / "reconciled"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    ids = [s["id"] for s in load(ROOT / "research" / "statements.json")]
    people = [p["id"] for p in load(ROOT / "data" / "philosophers.json")["philosophers"]]
    out = ROOT / "data" / "positions"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):
        old.unlink()
    problems, written, settled = [], 0, 0
    for pid in people:
        path = COMPARED / "agreed" / f"{pid}.json"
        if not path.exists():
            problems.append(f"{pid}: not compared yet")
            continue
        doc = load(path)
        answers = doc["answers"]
        fixes = load(SETTLED / f"{pid}.json") if (SETTLED / f"{pid}.json").exists() else {}
        for sid, a in fixes.items():
            score, conf = a.get("score"), a.get("confidence")
            good = (score is None and conf == 0) or (
                isinstance(score, int) and -3 <= score <= 3 and conf in (1, 2, 3))
            if sid not in ids or sid in answers or not good or not a.get("basis"):
                problems.append(f"{pid} {sid}: bad reconciled answer {a}")
                continue
            answers[sid] = {"score": score, "confidence": conf, "basis": a["basis"]}
            settled += 1
        missing = [i for i in ids if i not in answers]
        if missing:
            problems.append(f"{pid}: unsettled {', '.join(missing)}")
            continue
        (out / f"{pid}.json").write_text(json.dumps(
            {"id": pid, "profile": doc["profile"], "answers": {i: answers[i] for i in ids}},
            ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        written += 1
    print(f"wrote {written} of {len(people)} philosophers; {settled} reconciled answers used")
    for p in problems[:40]:
        print(" -", p)
    return 1 if problems and "--strict" in sys.argv else 0


if __name__ == "__main__":
    sys.exit(main())
