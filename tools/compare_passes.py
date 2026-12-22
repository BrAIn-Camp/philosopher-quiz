"""Compare two independent passes and split the answers into agreed and disputed.

Usage: python tools/compare_passes.py <dirA> <dirB> <outDir>

Agreed answers are merged (mean score, lower confidence). Disputed answers go to
<outDir>/disputes/<id>.json for a reconciler to settle. Rules:
  - both null                                   -> agreed: no position
  - one null, other scored with confidence 1    -> agreed: no position
  - one null, other scored with confidence 2-3  -> disputed
  - scores differ by 0 or 1                     -> agreed
  - scores differ by 2 on the same side of 0    -> agreed (for example 1 and 3)
  - scores differ by 2 across or touching 0     -> disputed (for example -1 and 1, 0 and 2)
  - scores differ by 3 or more                  -> disputed
"""
import collections
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def resolve(arg):
    path = pathlib.Path(arg)
    return path if path.is_absolute() else ROOT / path


def judge(a, b):
    """Return ('agreed', merged) or ('disputed', None)."""
    sa, sb = a["score"], b["score"]
    if sa is None and sb is None:
        return "agreed", {"score": None, "confidence": 0, "basis": a["basis"]}
    if sa is None or sb is None:
        scored = b if sa is None else a
        if scored["confidence"] >= 2:
            return "disputed", None
        return "agreed", {"score": None, "confidence": 0, "basis": (a if sa is None else b)["basis"]}
    diff = abs(sa - sb)
    if diff >= 3 or (diff == 2 and sa * sb <= 0):
        return "disputed", None
    best = a if a["confidence"] >= b["confidence"] else b
    return "agreed", {"score": (sa + sb) / 2, "confidence": min(a["confidence"], b["confidence"]),
                      "basis": best["basis"]}


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    dir_a, dir_b, out = (resolve(a) for a in argv)
    statements = {s["id"]: s["statement"] for s in load(ROOT / "research" / "statements.json")}
    ids_a = {p.stem for p in dir_a.glob("*.json")}
    ids_b = {p.stem for p in dir_b.glob("*.json")}
    for label, only in (("first", ids_a - ids_b), ("second", ids_b - ids_a)):
        if only:
            print(f"only in the {label} pass ({len(only)}): {', '.join(sorted(only))}")

    (out / "agreed").mkdir(parents=True, exist_ok=True)
    (out / "disputes").mkdir(parents=True, exist_ok=True)
    for stale in list((out / "agreed").glob("*.json")) + list((out / "disputes").glob("*.json")):
        stale.unlink()

    diffs = collections.Counter()
    kinds = collections.Counter()
    by_statement = collections.Counter()
    by_person = {}
    for pid in sorted(ids_a & ids_b):
        a, b = load(dir_a / f"{pid}.json"), load(dir_b / f"{pid}.json")
        agreed, disputes = {}, []
        for sid in statements:
            x, y = a["answers"][sid], b["answers"][sid]
            verdict, merged = judge(x, y)
            if x["score"] is None and y["score"] is None:
                kinds["both no position"] += 1
            elif x["score"] is None or y["score"] is None:
                kinds["one no position"] += 1
            else:
                diffs[abs(x["score"] - y["score"])] += 1
            if verdict == "agreed":
                agreed[sid] = merged
            else:
                by_statement[sid] += 1
                disputes.append({"statement": sid, "text": statements[sid], "first": x, "second": y})
        by_person[pid] = len(disputes)
        profile = a.get("profile") or b.get("profile")
        (out / "agreed" / f"{pid}.json").write_text(
            json.dumps({"id": pid, "profile": profile, "answers": agreed}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8")
        if disputes:
            (out / "disputes" / f"{pid}.json").write_text(
                json.dumps({"id": pid, "name": (profile or {}).get("displayName", pid), "disputes": disputes},
                           ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    people = len(by_person)
    total = people * len(statements)
    disputed = sum(by_person.values())
    print(f"{people} philosophers, {total} answers compared")
    both = sum(diffs.values())
    if both:
        print(f"both scored: {both}")
        for d in sorted(diffs):
            print(f"  differ by {d}: {diffs[d]} ({diffs[d] / both:.0%})")
    for kind, n in kinds.items():
        print(f"{kind}: {n}")
    if total:
        print(f"disputed: {disputed} ({disputed / total:.1%})")
    worst = sorted(by_person.items(), key=lambda kv: -kv[1])[:10]
    print("most disputed philosophers:", ", ".join(f"{k} ({v})" for k, v in worst))
    print("most disputed statements:", ", ".join(f"{k} ({v})" for k, v in by_statement.most_common(12)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
