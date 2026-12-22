// Lists how many people have landed on each philosopher, commonest first. Takes about two minutes,
// because the counting service allows 30 requests every 10 seconds.
//   node tools/landings.mjs
import fs from "node:fs";
const window = {};
new Function("window", fs.readFileSync(new URL("../docs/config.js", import.meta.url), "utf8"))(window);
new Function("window", fs.readFileSync(new URL("../docs/data.js", import.meta.url), "utf8"))(window);
const { url, space } = window.CONFIG.counter;
async function read(key) {
  for (;;) {
    const r = await fetch(`${url}/get/${space}/${key}`);
    if (r.status === 404) return 0;
    if (r.ok) return (await r.json()).value;
    if (r.status !== 429) throw new Error(`the counter answered ${r.status}`);
    await new Promise(done => setTimeout(done, 1000 * (Number(r.headers.get("retry-after")) || 10)));
  }
}
const all = await read("all"), rows = [];
console.log(`${all} people have finished the quiz.`);
if (all) for (const p of window.QUIZ.people) {
  const n = await read(p.id);
  if (n) rows.push([n, p.n]);
  await new Promise(done => setTimeout(done, 350));
}
for (const [n, name] of rows.sort((a, b) => b[0] - a[0])) console.log(String(n).padStart(6), (100 * n / all).toFixed(1).padStart(5) + "%", name);
