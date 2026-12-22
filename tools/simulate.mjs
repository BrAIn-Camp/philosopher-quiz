// Runs made-up quiz takers through the real engine.
//   node tools/simulate.mjs <part> [sittings]
// where <part> is a noise level (0.6, 1.0, 1.4) for test 1, or "crowd" for test 2.
// The parts are independent, so run them side by side.
// 1. "Disciples": answer as one philosopher would, with human noise. Do they get that philosopher?
// 2. "Ordinary people": a blend of several philosophers plus noise. Does anyone win too often?
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");
globalThis.window = globalThis;
for (const file of ["data.js", "engine.js"]) (0, eval)(fs.readFileSync(path.join(docs, file), "utf8"));
const { people, questions } = globalThis.QUIZ;
const engine = globalThis.createEngine(globalThis.QUIZ);

let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
const clamp = x => Math.max(-3, Math.min(3, Math.round(x)));

function sit(opinion) {
  const answers = [];
  while (!engine.isDone(answers)) {
    const q = engine.nextQuestion(answers, rnd);
    if (q === null) break;
    answers.push({ q, ...opinion(q) });
  }
  return { answers, ...engine.result(answers) };
}
const care = a => (Math.abs(a) >= 3 ? 3 : Math.abs(a) <= 1 ? (rnd() < 0.5 ? 1 : 2) : 2);
const pct = x => `${(100 * x).toFixed(1)}%`;

const part = process.argv[2] || "1.0";
if (part === "crowd") crowdTest(Number(process.argv[3] || 1500));
else discipleTest(Number(part), Number(process.argv[3] || 2));

function discipleTest(noise, runs) {
  let top1 = 0, top3 = 0, asked = 0, capped = 0, n = 0, fits = 0;
  const missed = {};
  people.forEach((p, i) => {
    for (let r = 0; r < runs; r++) {
      const res = sit(q => {
        const base = p.s[q] === null ? gauss() * 1.6 : p.s[q];
        const a = clamp(base + gauss() * noise);
        return { a, w: care(a) };
      });
      n++; asked += res.answers.length; fits += res.matchFit.percent;
      if (res.answers.length >= engine.MAX_ASKED) capped++;
      if (res.match === i) top1++; else {
        const key = `${p.n} -> ${people[res.match].n}`;
        missed[key] = (missed[key] || 0) + 1;
      }
      if (res.order.slice(0, 3).includes(i)) top3++;
    }
  });
  console.log(`disciples, noise ${noise}: exact ${pct(top1 / n)}, in top 3 ${pct(top3 / n)}, ` +
    `questions ${(asked / n).toFixed(1)}, hit cap ${pct(capped / n)}, mean fit ${(fits / n).toFixed(0)}`);
  console.log("  commonest mix-ups:",
    Object.entries(missed).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} (${v})`).join("; "));
}

function crowdTest(crowd) {
const wins = {}, losses = {};
let asked = 0, fitSum = 0, oppSum = 0;
const lengths = {};
for (let i = 0; i < crowd; i++) {
  const mix = Array.from({ length: 4 }, () => [people[Math.floor(rnd() * people.length)], 0.3 + rnd()]);
  const res = sit(q => {
    let num = 0, den = 0;
    for (const [p, w] of mix) if (p.s[q] !== null) { num += w * p.s[q]; den += w; }
    const a = clamp((den ? 1.5 * num / den : gauss() * 1.5) + gauss() * 0.9);
    return { a, w: 1 + Math.floor(rnd() * 3) };
  });
  asked += res.answers.length; fitSum += res.matchFit.percent; oppSum += res.oppositeFit.percent;
  const bucket = res.answers.length >= 40 ? "40" : `${Math.floor(res.answers.length / 5) * 5}+`;
  lengths[bucket] = (lengths[bucket] || 0) + 1;
  wins[people[res.match].n] = (wins[people[res.match].n] || 0) + 1;
  losses[people[res.opposite].n] = (losses[people[res.opposite].n] || 0) + 1;
}
const list = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${pct(v / crowd)}`).join(", ");
console.log(`\nordinary people: ${(asked / crowd).toFixed(1)} questions on average, ` +
  `match fit ${(fitSum / crowd).toFixed(0)}, opposite fit ${(oppSum / crowd).toFixed(0)}`);
console.log("  lengths:", lengths);
console.log(`  ${Object.keys(wins).length} of ${people.length} philosophers matched at least once; commonest: ${list(wins)}`);
console.log(`  ${Object.keys(losses).length} appeared as opposite; commonest: ${list(losses)}`);
}
