"""Write the research inputs: the statement list and the batch files for both passes.

Pass 1 groups philosophers of the same tradition together; pass 2 mixes traditions,
so the two passes are calibrated in different company.
"""
import json
import math
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
RESEARCH = ROOT / "research"
BATCH_SIZE = 5
PILOT_IDS = ["plato", "zhuangzi", "john-rawls"]


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


questions = json.loads((ROOT / "data" / "questions.json").read_text(encoding="utf-8"))["questions"]
people = json.loads((ROOT / "data" / "philosophers.json").read_text(encoding="utf-8"))["philosophers"]

# Statements only: the example names in data/questions.json are guesses and must not anchor the research.
dump(RESEARCH / "statements.json",
     [{"id": q["id"], "domain": q["domain"], "statement": q["statement"]} for q in questions])

count = math.ceil(len(people) / BATCH_SIZE)
groups = {
    1: [people[i * BATCH_SIZE:(i + 1) * BATCH_SIZE] for i in range(count)],
    2: [people[i::count] for i in range(count)],
}
names = []
for number, batches in groups.items():
    seen = [p["id"] for batch in batches for p in batch]
    assert sorted(seen) == sorted(p["id"] for p in people), f"pass {number} does not cover everyone once"
    for index, batch in enumerate(batches):
        name = f"p{number}-{index:02d}"
        names.append(name)
        dump(RESEARCH / "batches" / f"{name}.json",
             {"batch": name, "pass": number, "outputDir": f"research/pass{number}", "philosophers": batch})

pilot = [p for p in people if p["id"] in PILOT_IDS]
assert len(pilot) == len(PILOT_IDS)
for number, letter in ((1, "a"), (2, "b")):
    dump(RESEARCH / "batches" / f"pilot-{letter}.json",
         {"batch": f"pilot-{letter}", "pass": number, "outputDir": f"research/pilot/{letter}",
          "philosophers": pilot})

print(f"{len(questions)} statements, {len(people)} philosophers, {count} batches per pass")
print("batch sizes:", sorted({len(b) for bs in groups.values() for b in bs}))
print(json.dumps(names))
