"""List the pairs of philosophers whose answers are most alike, to see whether the quiz can tell them apart.

Usage: python tools/check_neighbours.py
"""
import json
import pathlib

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
data = json.loads((ROOT / "docs" / "data.js").read_text(encoding="utf-8")[len("window.QUIZ="):-2])
people = data["people"]
m = np.array([[np.nan if s is None else s for s in p["s"]] for p in people], dtype=float)
pairs = []
for i in range(len(people)):
    both = ~np.isnan(m) & ~np.isnan(m[i])
    gap = np.where(both, np.abs(np.nan_to_num(m) - np.nan_to_num(m[i])), 0)
    for j in range(i):
        n = both[j].sum()
        if n >= 20:
            pairs.append((gap[j].sum() / n, int((gap[j] >= 2).sum()), int(n), people[i]["n"], people[j]["n"]))
pairs.sort()
print("mean gap | statements 2+ apart | shared | pair")
for gap, apart, n, a, b in pairs[:18]:
    print(f"{gap:.2f} | {apart:3d} | {n:3d} | {a} / {b}")
nulls = np.isnan(m).sum(axis=1)
order = np.argsort(-nulls)
print("most 'no position' answers:", ", ".join(f"{people[i]['n']} {nulls[i]}" for i in order[:14]))
