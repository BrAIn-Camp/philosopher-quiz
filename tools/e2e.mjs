// Plays the quiz in a real (headless) Edge or Chrome and checks that it works.
//   node tools/e2e.mjs flow [size]   full play-through with checks (sizes: phone, small, desktop)
//   node tools/e2e.mjs shots <folder>         screenshots of every screen
//   node tools/e2e.mjs share                  rebuild docs/share.png
//   node tools/e2e.mjs twins                  rebuild docs/twin/*.jpg, the picture for each shared result
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [mode = "flow", arg] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SIZES = { phone: [375, 780, 2, true], small: [320, 640, 2, true], desktop: [1280, 860, 1, false] };

// Serve docs/ under a sub-path, the way GitHub Pages serves a project site.
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
// It also stands in for the landing counter, so testing never changes the real figures.
const landed = { counts: {}, down: false };
const server = http.createServer((req, res) => {
  const [, hit, key] = /^\/count\/(hit|get)\/[^/]+\/(.+)$/.exec(req.url) || [];
  if (key) {
    if (landed.down) return;   // never answers
    if (hit === "hit") landed.counts[key] = (landed.counts[key] || 0) + 1;
    res.writeHead(key in landed.counts ? 200 : 404, { "content-type": "application/json" });
    return res.end(JSON.stringify(key in landed.counts ? { value: landed.counts[key] } : { error: "Key not found" }));
  }
  const name = decodeURIComponent(req.url.split("?")[0]).replace(/^\/quiz\//, "");
  const file = path.join(root, "docs", name || "index.html");
  if (!req.url.startsWith("/quiz/") || !file.startsWith(path.join(root, "docs")) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
  if (name === "config.js") return res.end(fs.readFileSync(file, "utf8").replace(/url: "[^"]*"/, `url: "http://${req.headers.host}/count"`).replace(/site: "[^"]*"/, `site: "${req.headers.host}"`));
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const site = process.env.SITE || `http://127.0.0.1:${server.address().port}/quiz/`; // SITE tests the published page

const exe = [process.env.BROWSER_EXE, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(f => f && fs.existsSync(f));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-e2e-"));
const browser = spawn(exe, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((ok, no) => {
  let text = "";
  browser.stderr.on("data", d => { text += d; const m = /ws:\/\/\S+/.exec(text); if (m) ok(m[0]); });
  setTimeout(() => no(new Error("browser did not start")), 20000).unref();
});

async function open(size) {
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener("open", r));
  let id = 0, session; const waiting = new Map(), errors = [];
  const send = (method, params = {}) => new Promise((ok, no) => {
    waiting.set(++id, m => m.error ? no(new Error(method + ": " + m.error.message)) : ok(m.result));
    ws.send(JSON.stringify({ id, method, params, sessionId: session }));
  });
  ws.addEventListener("message", e => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(JSON.stringify(m.params.args.map(a => a.value)));
    else if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && !m.params.response.url.includes("/count/")) errors.push(m.params.response.status + " " + m.params.response.url);
  });
  const { browserContextId } = await send("Target.createBrowserContext");
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  session = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Network"]) await send(d + ".enable");
  if (process.env.SITE) await send("Network.setBlockedURLs", { urls: ["*abacus.jasoncameron.dev*"] });
  const [width, height, deviceScaleFactor, mobile] = SIZES[size];
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile });
  const js = async code => {
    const r = await send("Runtime.evaluate", { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const goto = async url => { await send("Page.navigate", { url }); await sleep(250); for (let i = 0; i < 60 && !await js("return document.readyState==='complete' && !!window.QUIZ || location.protocol==='file:'"); i++) await sleep(100); await js("await document.fonts.ready"); await sleep(150); };
  const shot = async (file, full) => {
    const p = { format: "png", captureBeyondViewport: !!full };
    if (full) { const { cssContentSize: c } = await send("Page.getLayoutMetrics"); p.clip = { x: 0, y: 0, width, height: Math.min(c.height, 9000), scale: 1 / deviceScaleFactor * (mobile ? 1.6 : 1) }; }
    fs.writeFileSync(file, Buffer.from((await send("Page.captureScreenshot", p)).data, "base64"));
  };
  const key = async k => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, text: type === "keyDown" ? (k === "Enter" ? "\r" : k) : undefined, code: k === "Enter" ? "Enter" : "Digit" + k, windowsVirtualKeyCode: k === "Enter" ? 13 : k.charCodeAt(0) }); };
  return { js, goto, shot, key, errors, send, close: () => ws.close() };
}

// Answer as the philosopher with this id would, a little unevenly, until the results appear or the limit is reached.
const play = (id, limit = 60) => `
  const D = window.QUIZ, me = D.people.find(p => p.id === ${JSON.stringify(id)}), $ = s => document.querySelector(s);
  let n = 0;
  while (!$("#quiz").hidden && n < ${limit}) {
    const q = D.questions.findIndex(x => x.t === $("#statement").textContent);
    let v = me.s[q]; v = v === null ? [-1, 1, 2][n % 3] : Math.round(Math.max(-3, Math.min(3, v + (n % 4 ? 0 : -1))));
    $('input[value="' + v + '"]').click(); $('#care [value="' + (1 + n % 3) + '"]').click(); n++;
    await new Promise(r => setTimeout(r, 5));
  }
  for (let i = 0; i < 40 && $("#quiz").hidden && !$("#result h1"); i++) await new Promise(r => setTimeout(r, 50));
  return n;`;

let bad = 0;
const check = (name, ok, detail = "") => { if (!ok) bad++; console.log(`${ok ? "pass" : "FAIL"}  ${name}${ok || detail === "" ? "" : "  -> " + JSON.stringify(detail)}`); };

async function flow(size) {
  console.log("--", size);
  landed.counts = {}; landed.down = false;
  const t = await open(size), wide = "return document.documentElement.scrollWidth <= document.documentElement.clientWidth";
  await t.goto(site);
  if (!process.env.SITE) {
    const page = () => fs.readFileSync(path.join(root, "docs/index.html"), "utf8"), was = page();
    execFileSync("python", [path.join(root, "tools/stamp.py")]);
    check("the version tag is up to date", was === page(), "it was old; tools/stamp.py has now been run");
  }
  check("every file carries the version tag", await t.js(`const all = [...document.querySelectorAll("script[src], link[href='style.css'], link[href^='style.css?']")].map(e => (e.src || e.href).split("?v=")[1]); return all.length === 6 && !!all[0] && new Set(all).size === 1;`));
  check("cover shows a first question", await t.js(`return !!document.querySelector("#statement").textContent && document.body.classList.contains("cover")`));
  check("cover does not scroll sideways", await t.js(wide));
  check("every philosopher is listed on the cover", await t.js(`return QUIZ.people.every(p => document.querySelector("#names").textContent.includes(p.n))`));
  await t.js(`document.querySelector("#care [value='2']").click()`);
  check("asks for an answer before moving on", await t.js(`return document.querySelector("#prompt").textContent.length > 0 && document.body.classList.contains("cover")`));
  await t.key("6"); await t.key("Enter"); await sleep(80);
  check("keyboard: number then Enter answers", await t.js(`return document.querySelector("#count").textContent .startsWith("Question 2 of")`));
  await t.js(play("epictetus", 4));
  const before = await t.js(`return document.querySelector("#statement").textContent`);
  const clear = `const at = e => e.getBoundingClientRect(), words = [...document.querySelectorAll("#percent, #sides")].map(at).filter(r => r.width > 1 && r.height > 1);
    return [...document.querySelectorAll("#dots circle")].filter(d => getComputedStyle(d).opacity > 0.05).map(at).filter(d => words.some(w => d.bottom > w.top && d.top < w.bottom && d.right > w.left && d.left < w.right)).length;`;
  let over = 0; for (let i = 0; i < 12; i++) { over += await t.js(clear); await sleep(70); }
  check("dots falling away never cross the words", over === 0, over);
  await sleep(700);   // the bars glide into place after the cover
  const spots = await t.js(`const y = () => Math.round(document.querySelector("#scale").getBoundingClientRect().top + scrollY); const out = [y()];
    for (let i = 0; i < 5; i++) { document.querySelector('input[value="1"]').click(); document.querySelector("#care [value='1']").click(); await new Promise(r => setTimeout(r, 30)); out.push(y()); } return out;`);
  check("the dots keep clear of the words beside them", await t.js(clear) === 0 && await t.js(`return document.querySelectorAll("#dots circle").length === QUIZ.people.length`));
  check("answer buttons stay put between questions", new Set(spots).size === 1, spots);
  const tall = await t.js(`const s = document.querySelector("#statement"), kids = [...s.childNodes], room = s.getBoundingClientRect().height;
    const over = QUIZ.questions.filter(q => { s.textContent = q.t; return s.getBoundingClientRect().height > room + 1; }).map(q => q.id); s.replaceChildren(...kids); return over;`);
  check("all statements fit the space kept for them", !tall.length, tall);
  for (let i = 0; i < 5; i++) { await t.js("history.back()"); await sleep(60); }
  check("Back returns to the same question", before === await t.js(`return document.querySelector("#statement").textContent`));
  check("Back keeps the old answer selected", await t.js(`return document.querySelector("#scale input:checked")?.value === "1"`));
  await t.goto(site);
  check("refresh keeps your place", before === await t.js(`return document.querySelector("#statement").textContent`));
  await t.js(`document.querySelector("#skip").click()`);
  const kept = await t.js(`return JSON.parse(localStorage.getItem("philosopher-quiz-1")).asked.length`);
  check("changing an old answer keeps the later ones", kept >= 9, kept);
  await t.js(`document.querySelector("#ahead").click()`); await sleep(60);
  check("can jump back to where you left off", await t.js(`return document.querySelector("#ahead").hidden && document.querySelector("#scale input:checked") === null`));
  check("the new statement has focus", await t.js(`return document.activeElement.id === "ask"`));
  check("skipping moves on", before !== await t.js(`return document.querySelector("#statement").textContent`));
  await t.js(play("epictetus"));
  check("a Stoic-minded player gets a Stoic", /Epictetus|Marcus|Seneca|Zeno/.test(await t.js(`return document.querySelector("#result h1").textContent`)), await t.js(`return document.querySelector("#result h1")?.textContent`));
  const views = JSON.parse(fs.readFileSync(path.join(root, "data/readers.json"), "utf8")), all = Object.values(views).reduce((a, b) => a + b, 0);
  const rare = await t.js(`await new Promise(done => setTimeout(done, 100)); const r = document.querySelector(".rare"); return { id: QUIZ.people.find(p => p.n === document.querySelector("#result h1").textContent)?.id, said: r.querySelector(".lead").textContent, few: r.querySelectorAll(".field .one").length, dots: r.querySelectorAll(".field circle").length };`);
  const claim = parseFloat(rare.said.replace(/^Less than /, "")), share = 100 * views[rare.id] / all;
  check("a match count is only shown when it is striking", await t.js(`const dd = [...document.querySelectorAll(".front dl div")].map(d => d.textContent), n = s => /With you on(\\d+) of (\\d+)/.exec(s);
    const on = [...document.querySelectorAll(".front")].map(f => [...f.querySelectorAll("dl div")].map(d => n(d.textContent)).find(Boolean));
    return (!on[0] || on[0][1] / on[0][2] >= 0.9) && (!on[1] || on[1][1] / on[1][2] <= 0.2) && dd.filter(s => /^(With you on|Most alike on|Furthest apart on)./.test(s)).length === 2 && !/With you on/.test(document.querySelector(".near").textContent);`));
  check("the rarity figure is small and true", /^Less than [\d.]+% of quiz takers/.test(rare.said) && share < claim && claim <= 10 && rare.dots === 1000 && rare.few === Math.max(1, Math.round(claim * 10)), { ...rare, share });
  check("results do not scroll sideways", await t.js(wide));
  check("profile has a row for each scale and a line each for you and your twin", await t.js(`return document.querySelectorAll(".chart .marks").length === QUIZ.scales.length && document.querySelectorAll(".chart polyline").length === 2`));
  await t.js(`document.querySelector(".near button").click()`);
  check("a close philosopher can be laid over the profile", await t.js(`return document.querySelectorAll(".chart polyline").length === 3 && document.querySelector(".who").textContent.includes("(")`));
  await t.js(`document.querySelector(".near button").click()`);
  check("choosing the same one again takes it away", await t.js(`return document.querySelectorAll(".chart polyline").length === 2 && !document.querySelector(".near [aria-pressed=true]") && /any mark/.test(document.querySelector(".who").textContent)`));
  check("profile words and facts stay inside the page", await t.js(`const w = document.documentElement.clientWidth; return [...document.querySelectorAll(".chart text, .front dd, .near b, .near span")].every(e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= w + 1; })`));
  check("portraits load", await t.js(`const all = [...document.querySelectorAll("#result img")]; await Promise.all(all.map(i => i.decode().catch(() => 0))); return all.length >= 3 && all.every(i => i.naturalWidth > 0)`));
  check("no hedging on the page", !/our reading|judgment call|None of them took/i.test(await t.js(`return document.body.textContent`)));
  check("the card can be saved", await t.js(`return document.querySelector(".share canvas").toDataURL().length > 50000`));
  check("reasons, profile, opposite and share card are all there", await t.js(`return document.querySelectorAll(".points li").length >= 4 && !!document.querySelector(".profile .chart") && !!document.querySelector("#opposite h2") && document.querySelectorAll(".front dd").length === 6 && !!document.querySelector(".share canvas")`));
  const wideNames = await t.js(`const h = document.querySelector("#result h1"), cls = h.className, keep = [...h.childNodes], room = h.getBoundingClientRect().width, bad = [];
    for (const p of QUIZ.people) { const long = p.h.split(/[ -]/).some(w => w.length > 10); h.className = long ? "long" : "";
      for (const w of p.h.split(/[ -]/)) { const s = document.createElement("span"); s.style.whiteSpace = "nowrap"; s.textContent = w; h.replaceChildren(s); if (s.getBoundingClientRect().width > room + 1) bad.push(w); } }
    h.className = cls; h.replaceChildren(...keep); return bad;`);
  check("no philosopher's name has to break mid-word", !wideNames.length, wideNames);
  const links = await t.js(`return [...document.querySelectorAll(".books .buy")].map(a => a.href)`);
  check("each cover leads to the same book as its button", await t.js(`return [...document.querySelectorAll(".books li")].every(l => l.querySelector(".stand").href === l.querySelector(".buy").href)`));
  for (let i = 0; i < 100 && await t.js(`return !!document.querySelector("#curtain")`); i++) await sleep(100);   // the dots cover the page until they finish
  check("every book can be clicked", await t.js(`return [...document.querySelectorAll(".books .stand, .books .buy")].every(e => { e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })`));
  await t.js(`document.querySelector(".chart").scrollIntoView({ block: "center", behavior: "instant" })`); await sleep(2600);   // the lines are plucked into place
  const mark = await t.js(`const c = document.querySelector(".chart"); c.scrollIntoView({ block: "start", behavior: "instant" }); const b = c.getBoundingClientRect(), k = b.width / c.viewBox.baseVal.width, you = [...c.querySelectorAll(".lay")].flatMap(g => [...g.querySelectorAll("circle")].slice(0, 1)).map(d => Number(d.getAttribute("cx")));
    const m = [...c.querySelector(".marks").getAttribute("d").matchAll(/M([\\d.]+) ([\\d.]+)/g)].map(x => [Number(x[1]), Number(x[2]) + 7]).find(x => you.every(y => Math.abs(y - x[0]) > 30)); return { x: b.left + m[0] * k, y: b.top + m[1] * k };`);
  const mouse = (type, more = {}) => t.send("Input.dispatchMouseEvent", { type, ...mark, ...more }), lines = () => t.js(`return document.querySelectorAll(".chart polyline").length`);
  await mouse("mouseMoved"); await sleep(120);
  check("pointing at a mark changes nothing", await lines() === 2);
  const press = async () => { for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, { button: "left", clickCount: 1 }); await sleep(120); };
  await press(); const on = await lines(), who = await t.js(`return document.querySelector(".who").textContent`);
  check("clicking a mark adds that philosopher", on === 3 && who.includes("("), [on, who]);
  await press(); check("clicking it again removes them", await lines() === 2);
  check("books stay inside the page", await t.js(`const w = document.documentElement.clientWidth; return [...document.querySelectorAll(".books li > *, .books cite, .buy")].every(e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= w + 1; })`));
  check("four Amazon links", links.length === 4 && links.every(l => /^https:\/\/www\.amazon\.com\/(dp\/[A-Z0-9]{10}|s\?k=)/.test(l)), links);
  check("nothing overflows its line", await t.js(`return [...document.querySelectorAll(".line span")].every(s => { const a = s.getBoundingClientRect(), b = s.parentNode.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1; })`));
  const longTags = await t.js(`const s = document.querySelector(".line .them") || document.querySelector(".line span"), keep = s.textContent, room = s.parentNode.getBoundingClientRect().width;
    const over = QUIZ.people.filter(p => { s.textContent = p.f + ": strongly disagree"; return s.getBoundingClientRect().width > room + 1; }).map(p => p.f); s.textContent = keep; return over;`);
  check("every philosopher's label fits the comparison line", !longTags.length, longTags);
  const posts = await t.js(`return [...document.querySelectorAll(".share a.button")].map(a => { const u = new URL(a.href); return [a.textContent, u.host, u.searchParams.get("u") || u.searchParams.get("url"), u.searchParams.get("text") || "", a.target]; })`);
  check("each share button has its logo", await t.js(`const b = [...document.querySelectorAll(".post")]; return b.length === 3 && b.every(a => a.querySelector("svg path").getBBox().width > 20 && a.querySelector("svg").getBoundingClientRect().width > 15) && new Set(b.map(a => getComputedStyle(a).backgroundColor)).size === 3`));
  const twin = posts[0]?.[2], twinPage = twin && await (await fetch(twin)).text();
  check("share buttons for three sites, all with the link to this result", posts.map(p => p[0] + p[1]).join() === "Facebookwww.facebook.com,Twittertwitter.com,LinkedInwww.linkedin.com" && posts.every(p => p[2] === twin && p[4] === "_blank") && twin.startsWith(site + "twin/") && /^My philosophical twin is .+ Who’s yours\?$/.test(posts[1][3]), posts);
  check("the shared page is titled for this result", twinPage.includes(`og:title" content="${posts[1][3]}"`), twinPage);
  const shown = /og:image" content="([^"]+)"/.exec(twinPage)?.[1] || "", shot = await fetch(site + "twin/" + shown.split("/twin/")[1]);
  check("the shared page has a picture of its own", shown.endsWith(".jpg?" + shown.slice(-8)) && shown.includes("/twin/" + new URL(twin).pathname.split("/").pop().replace(".html", ".jpg")) && shot.ok && shot.headers.get("content-type") === "image/jpeg", shown);
  const name = await t.js(`return document.querySelector("#result h1").textContent`);
  await t.goto(site); await sleep(400);
  check("refresh keeps the result", name === await t.js(`return document.querySelector("#result h1")?.textContent`));
  await t.js(`[...document.querySelectorAll("button")].find(b => b.textContent === "Answer ten more").click()`); await sleep(80);
  const extra = await t.js(play("epictetus"));
  check("ten more questions, then a result", extra === 10 && await t.js(`return !!document.querySelector("#result h1")`), extra);
  await t.js(`[...document.querySelectorAll("button")].find(b => b.textContent === "Start again").click()`); await sleep(80);
  check("start again goes back to the cover", await t.js(`return document.body.classList.contains("cover") && !document.querySelector("#quiz").hidden`));
  await t.js(`history.back()`); await sleep(300);
  check("Back after Start again stays in the new quiz", await t.js(`return !document.querySelector("#quiz").hidden && document.querySelector("#count").textContent.startsWith("Question 1 ")`));
  await t.js(play("epictetus", 6));
  await t.js(`history.go(-4)`); await sleep(150);
  const at = () => t.js(`return document.querySelector("#quiz").hidden ? "elsewhere" : document.querySelector("#count").textContent.split(" ")[1]`);
  const was = await at();
  await t.js(`document.querySelector("#ahead").click()`); await sleep(100); await t.js(`document.querySelector("#back").click()`); await sleep(150);
  check("Back steps one question after jumping ahead", was === "3" && await at() === "6", [was, await at()]);
  await t.js(`document.querySelector("#ahead").click()`); await sleep(80);
  await t.send("Page.navigate", { url: site + "twin/epictetus.html?fbclid=x&o=friedrich-nietzsche" }); await sleep(900);
  for (let i = 0; i < 80 && !await t.js(`return !!document.querySelector("#result h1")`).catch(() => false); i++) await sleep(100);
  check("a shared page leads to the sender's match", await t.js(`return location.hash === "#epictetus/friedrich-nietzsche" && document.querySelector("#result h1")?.textContent === "Epictetus"`));
  await t.goto(site + "#epictetus/friedrich-nietzsche"); await t.js("location.reload()"); await sleep(300);
  for (let i = 0; i < 80 && !await t.js(`return !!document.querySelector("#result h1")`).catch(() => false); i++) await sleep(100);
  check("shared link shows the sender's match", await t.js(`return document.querySelector("#result h1")?.textContent`) === "Epictetus" && await t.js(wide));
  await t.js(`[...document.querySelectorAll("button")].find(b => b.textContent === "Carry on with your quiz" || b.textContent === "Find your own twin").click()`); await sleep(80);
  check("shared page leads into the quiz", await t.js(`return !document.querySelector("#quiz").hidden`));
  await t.js(`document.querySelector("#back").click()`); await sleep(200);
  check("Back works after coming from a shared link", await at() === "6", await at());
  const ready = async () => { for (let i = 0; i < 80 && !await t.js(`return !document.querySelector("#result").hidden && !!document.querySelector("#result h1")`); i++) await sleep(100); };
  await t.js(play("epictetus")); await ready();
  const again = `[...document.querySelectorAll("button")].find(b => b.textContent === "Answer ten more").click()`;
  for (let i = 0; i < 3; i++) { await ready(); await t.js(again); await sleep(80); await t.js("history.back()"); await sleep(250); if (await t.js(`return document.querySelector("#result").hidden`)) { await t.js(`document.querySelector("#ahead").click()`); await sleep(150); await t.js("history.back()"); await sleep(150); await t.goto(site); break; } }
  const asked = await t.js(`return JSON.parse(localStorage.getItem("philosopher-quiz-1")).asked.map(x => x.q)`);
  check("no statement is ever asked twice", new Set(asked).size === asked.length, asked);
  if (!process.env.SITE) {
    const calm = value => t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
    await calm("reduce");   // or the figure would be read while it is still falling
    const { all, ...each } = landed.counts;
    check("one person is counted once, however often they come back", all === 1 && Object.values(each).join() === "1", landed.counts);
    await t.goto(site); await ready();
    const read = async () => { await t.goto(site); await t.js("location.reload()"); await sleep(400); await ready(); return t.js(`return document.querySelector(".rare .lead").textContent`); };
    const id = await t.js(`return QUIZ.people.find(p => p.n === document.querySelector("#result h1").textContent)?.id`);
    landed.counts = { all: 199, [id]: 1 }; const early = await read();
    landed.counts = { all: 500, [id]: 30 }; const later = await read();
    landed.counts = { all: 50000, [id]: 40 }; const settled = await read();
    landed.down = true; const from = Date.now(), away = await read(), took = Date.now() - from; landed.down = false;
    await calm("no-preference");
    check("few landings yet: the figure is what is expected", /^Less than [\d.]+% of quiz takers are expected to land on /.test(early), early);
    check("enough landings: the figure is about quiz takers, and true", /^Less than 7% of quiz takers land on /.test(later), later);
    check("many landings outweigh the head start", /^Less than 0\.1% of quiz takers/.test(settled), settled);
    check("counter away: the result still arrives", /^Less than 0\.3% of quiz takers are expected/.test(away) && took < 6000, [away, took]);
  }
  await t.js(`localStorage.clear(); location.hash = ""`); await t.goto(site + "?y");
  await t.js(`for (let i = 0; i < 116; i++) document.querySelector("#skip").click()`); await sleep(150);
  check("skipping everything gives no match", /Too few/.test(await t.js(`return document.querySelector("#result h1")?.textContent`)));
  await t.js(`localStorage.clear()`);
  await t.goto(site + "?x#nobody/at-all"); check("broken shared link falls back to the quiz", await t.js(`return !document.querySelector("#quiz").hidden`));
  await motion(t);
  check("no script errors or missing files", !t.errors.length, t.errors);
  t.close();
}

async function motion(t) {
  const still = on => t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "no-preference" }] });
  const text = `return document.body.textContent`;
  check("the size of the pool is never given as a number", !new RegExp("\\b" + await t.js("return QUIZ.people.length") + "\\b").test(await t.js(text) + await t.js(`return [...document.querySelectorAll("meta")].map(m => m.content).join()`)));
  await t.js(`localStorage.clear()`); await t.goto(site + "?m");
  await t.js(play("epictetus", 1)); await sleep(800);
  const first = await t.js(`return document.querySelector("#left").textContent`);
  await t.js(play("epictetus", 6)); await sleep(1600);
  const later = await t.js(`return document.querySelector("#left").textContent`);
  check("the share who still fit goes down as you answer", parseInt(first) > parseInt(later) || /Under|one/.test(later), [first, later]);
  check("nothing from the last question is left behind", await t.js(`return !document.querySelector(".ghost, #leaf, #under") && !document.querySelector("#statement .ink span:not(.whole)")`));
  check("choosing scribbles in the right boxes", await t.js(`const n = () => [...document.querySelectorAll("#scale i")].map(i => i.querySelectorAll("svg:not(.off)").length).join(""), out = [];
    for (const v of [3, 1, -2, 0]) { document.querySelector('input[value="' + v + '"]').click(); await new Promise(r => setTimeout(r, 250)); out.push(n()); } return out.join() === "0000111,0000100,0110000,0001000"`));
  await t.js(`document.querySelector("#skip").click()`); await sleep(300);
  await t.js(`document.querySelector("#care button").click()`);
  check("asks for an answer first, whichever button", await t.js(`return document.querySelector("#prompt").textContent.length > 0`));
  // Answer to the end by hand, so the narrowing-down plays.
  await t.js(play("epictetus").replace(/for \(let i = 0; i < 40[^;]*;[^;]*;[^)]*\)[^;]*;/, ""));
  check("the field narrows before the result", await t.js(`return !!document.querySelector("#curtain")`));
  check("its count sits below the dots", await t.js(`const box = document.querySelector("#curtain"), cell = Math.min(box.clientWidth * 0.88, 560) / 25; return document.querySelector("#curtain b").offsetTop >= box.clientHeight * 0.42 + cell * Math.ceil(QUIZ.people.length / 25) / 2;`));
  for (let i = 0; i < 60 && await t.js(`return !!document.querySelector("#curtain")`); i++) await sleep(100);
  check("and then gets out of the way", await t.js(`return !document.querySelector("#curtain") && !!document.querySelector("#result h1")`));
  await t.js(`for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, document.documentElement.scrollHeight);`);
  await sleep(2600);
  check("everything has appeared by the time you reach it", await t.js(`return document.querySelectorAll("#result .hold").length === 0 && document.getAnimations().filter(a => a.playState === "running").length === 0`),
    await t.js(`return [[...document.querySelectorAll("#result .hold")].map(n => n.className), document.getAnimations().filter(a => a.playState === "running").length]`));
  check("both portraits end up as the real print", await t.js(`return !document.querySelector(".front .dots") && [...document.querySelectorAll(".front img")].every(i => getComputedStyle(i).opacity === "1")`));
  await t.js(`history.back()`); await sleep(200);
  await t.js(play("epictetus").replace(/for \(let i = 0; i < 40[^;]*;[^;]*;[^)]*\)[^;]*;/, "")); await t.js(`history.back()`); await sleep(400);
  check("Back during the narrowing returns to the question", await t.js(`return !document.querySelector("#curtain") && !document.querySelector("#quiz").hidden`));
  await still(true); await t.js(`localStorage.clear()`); await t.goto(site + "?r");
  await t.js(play("epictetus")); await sleep(300);
  check("with reduced motion, nothing moves and nothing is hidden", await t.js(`return !!document.querySelector("#result h1") && !document.querySelector("#result .hold, #curtain, .ghost, .dots, #leaf") && document.getAnimations().length === 0`));
  await still(false);
}

async function shots(dir) {
  fs.mkdirSync(dir, { recursive: true });
  await Promise.all([["desktop", "epictetus"], ["phone", "simone-de-beauvoir"], ["small", "ludwig-wittgenstein-late"], ["desktop", "the-buddha-siddhartha-gautama"], ["phone", "john-stuart-mill"]].map(async ([size, who], i) => {
    const t = await open(size), f = n => path.join(dir, `${i + 1}-${size}-${n}.png`);
    await t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });   // full-page pictures need everything in place
    await t.goto(site); await t.shot(f("1-cover")); if (i < 2) await t.shot(f("1-cover-full"), true);
    await t.js(play(who, 7)); await t.js(`document.querySelector('input[value="2"]').click()`); await sleep(400); await t.shot(f("2-question"));
    await t.js(play(who)); await sleep(700); await t.shot(f("3-result")); await t.shot(f("3-result-full"), true);
    fs.writeFileSync(f("5-result-text").replace(".png", ".txt"), await t.js(`return document.querySelector("#result").innerText`));
    const card = await t.js(`return document.querySelector(".share canvas").toDataURL("image/png")`);
    fs.writeFileSync(f("4-share-card"), Buffer.from(card.split(",")[1], "base64"));
    if (t.errors.length) { bad++; console.log("errors", t.errors); }
    t.close();
  }));
  console.log(fs.readdirSync(dir).length, "screenshots in", dir);
}

try {
  if (mode === "flow") for (const s of arg ? [arg] : ["phone", "desktop"]) await flow(s);
  else if (mode === "shots") await shots(arg);
  else if (mode === "share") {
    SIZES.card = [1200, 630, 1, false];
    const t = await open("card");
    await t.goto("file:///" + path.join(root, "tools", "share-image.html").replace(/\\/g, "/")); await sleep(600);
    await t.shot(path.join(root, "docs", "share.png")); t.close(); console.log("wrote docs/share.png");
  }
  else if (mode === "twins") {
    SIZES.card = [1200, 630, 1, false];
    const ids = fs.readdirSync(path.join(root, "docs", "people")).map(f => f.replace(".js", "")), made = [];
    for (const f of fs.readdirSync(path.join(root, "docs", "twin"))) if (f.endsWith(".jpg") && !ids.includes(f.slice(0, -4))) fs.unlinkSync(path.join(root, "docs", "twin", f));
    await Promise.all([1, 2, 3, 4].map(async () => {
      const t = await open("card");
      await t.goto("file:///" + path.join(root, "tools", "twin-image.html").replace(/\\/g, "/")); await sleep(600);
      for (let id; id = ids.pop();) {
        made.push(await t.js(`return show(${JSON.stringify(id)})`));
        const { data } = await t.send("Page.captureScreenshot", { format: "jpeg", quality: 82 });
        fs.writeFileSync(path.join(root, "docs", "twin", id + ".jpg"), Buffer.from(data, "base64"));
      }
      t.close();
    }));
    const wrong = made.filter(m => m.over || !m.size || !m.font || m.top < 30 || (m.gap !== null && m.gap < 8) || (m.creditLeft !== null && m.creditLeft < 520));
    if (wrong.length) { bad++; console.log("check these", wrong); }
    if (arg) fs.writeFileSync(arg, JSON.stringify(made));
    console.log("wrote", made.length, "pictures to docs/twin; now run python tools/build_data.py");
  }
} catch (err) { bad++; console.error(err); }
finally {
  browser.kill(); server.close(); await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser may still hold a file */ }
}
process.exit(bad ? 1 : 0);
