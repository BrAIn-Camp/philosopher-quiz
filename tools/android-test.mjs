// Drives the test build of the Android app on a running emulator or phone and checks what a browser test can't:
// the back button, sharing, saving, links, rotation, working offline.
//   cd android && ./gradlew installDebug
//   node tools/android-test.mjs [serial] [folder for screenshots]
//   node tools/android-test.mjs <serial> <folder> store     raw screenshots for tools/store_images.py
// It clears the test app's data, and switches the device's connection off and on again.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const serial = process.argv[2] || "emulator-5554", shots = process.argv[3];
const adbExe = process.env.ADB || path.join(process.env.LOCALAPPDATA || "", "Android/Sdk/platform-tools/adb");
const APP = "io.github.braincamp.philosophicaltwin.debug", SITE = "https://brain-camp.github.io/philosophical-twin/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync(adbExe, ["-s", serial, ...a], { encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "pipe"] });
const sh = cmd => adb("shell", cmd);
const picture = name => { if (shots) fs.writeFileSync(path.join(shots, name + ".png"), execFileSync(adbExe, ["-s", serial, "exec-out", "screencap", "-p"], { maxBuffer: 1e8 })); };

let good = 0, bad = 0;
function check(what, ok, detail = "") { if (ok) good++; else bad++; console.log((ok ? "ok    " : "FAIL  ") + what + (ok || detail === "" ? "" : "   got: " + detail)); }
async function until(test, ms = 15000) { for (const end = Date.now() + ms; ;) { let v; try { v = await test(); } catch { v = false; } if (v || Date.now() > end) return v; await sleep(200); } }

let ws, id = 0; const waiting = new Map(), errors = [], asked = [];
async function connect() {
  const last = ws; ws = null; waiting.clear(); last?.close();
  // The page can go away while we connect, if the app is just starting it again.
  for (let tries = 5; ; await sleep(700)) try { return await connectOnce(); } catch (e) { if (!--tries) throw e; }
}
async function connectOnce() {
  const page = await until(async () => {
    const pid = sh("pidof " + APP).trim();
    if (!pid) return false;
    const port = adb("forward", "tcp:0", "localabstract:webview_devtools_remote_" + pid).trim();
    return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(p => p.type === "page" && p.url.startsWith("https"));
  }, 40000);
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener("open", ok); ws.addEventListener("error", no); });
  const mine = ws;
  ws.addEventListener("close", () => { if (mine === ws) waiting.forEach(w => w({ error: { message: "the page went away" } })); });
  ws.addEventListener("message", e => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") {
      const what = m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text;
      if (!/Transition was skipped/.test(what)) errors.push(what);   // the browser's own note that a page changed without its fade
    }
    else if (m.method === "Network.requestWillBeSent") asked.push(m.params.request.url);
  });
  await send("Runtime.enable"); await send("Network.enable");
}
const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, m => m.error ? no(new Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
const js = async code => {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
// As the home screen does it; Android treats Back differently for an app started any other way.
const start = (extra = "-a android.intent.action.MAIN -c android.intent.category.LAUNCHER") => sh(`am start -W -n ${APP}/io.github.braincamp.philosophicaltwin.MainActivity ${extra}`);
const front = () => (/mCurrentFocus=.*?\{?\S+ \S+ ([^\s}]+)/.exec(sh("dumpsys window | grep mCurrentFocus")) || [])[1] || "";
const ours = () => front().startsWith(APP);
const back = async () => { sh("input keyevent 4"); await sleep(900); };
const count = () => js(`return document.getElementById("quiz").hidden ? "" : document.getElementById("count").textContent`);
const button = text => js(`const b = [...document.querySelectorAll("#result button, #result a.button")].find(b => b.textContent === ${JSON.stringify(text)}); b.scrollIntoView({ block: "center" }); await new Promise(r => setTimeout(r, 700)); b.click()`);

// A real finger press on something in the page, through the phone rather than the page.
async function tap(selector) {
  const at = await js(`const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "nearest" }); await new Promise(r => setTimeout(r, 500)); const b = e.getBoundingClientRect(); return [(b.left + b.width / 2) * devicePixelRatio, (b.top + b.height / 2) * devicePixelRatio]`);
  const box = /android\.webkit\.WebView\{\S+ \S+ \S+ (\d+),(\d+)-/.exec(sh("dumpsys activity top"));
  sh(`input tap ${Math.round(at[0] + Number(box[1]))} ${Math.round(at[1] + Number(box[2]))}`);
  await sleep(500);
}
// Answers as one philosopher would, until the result is up.
const play = (who, vary = 0) => js(`
  const p = QUIZ.people.find(p => p.id === ${JSON.stringify(who)}), $ = id => document.getElementById(id);
  for (let n = 0; n < 60 && !$("quiz").hidden; n++) {
    const q = QUIZ.questions.findIndex(q => q.t === $("statement").textContent), s = p.s[q];
    if (s === null) $("skip").click();
    else { document.querySelectorAll("#scale input")[Math.round(s) + 3 - (${vary} && n % ${vary} === 0 ? Math.sign(s) * 2 : 0)].click(); document.querySelector("#care button[value='" + (Math.abs(s) > 2 ? 3 : 2) + "']").click(); }
    await new Promise(r => setTimeout(r, 60));
  }`);
// Offline, so that the books wear the plain covers drawn for them; publishers' covers don't belong in an advertisement.
async function storeShots() {
  sh("cmd connectivity airplane-mode enable");
  sh("settings put global sysui_demo_allowed 1");
  const demo = more => sh("am broadcast -a com.android.systemui.demo -e command " + more);
  const see = async (find, name, block = "start") => {
    await js(`const e = document.querySelector(${JSON.stringify(find)}); scrollTo(0, e.getBoundingClientRect().top + scrollY - ${block === "start" ? 24 : 0})`);
    await sleep(3500); picture(name);
  };
  for (const [kind, size, density] of [["phone", "1080x1920", 400], ["tablet7", "1080x1920", 280], ["tablet10", "1440x2560", 280]]) {
    sh("wm size " + size); sh("wm density " + density); sh("pm clear " + APP); await sleep(1500);
    start(); await connect(); await until(() => js(`return document.querySelector("#scale input")`));
    demo("enter"); demo("clock -e hhmm 0900"); demo("battery -e level 100 -e plugged false"); demo("network -e airplane hide -e wifi show -e level 4 -e fully true"); demo("notifications -e visible false");
    await sleep(3500); picture(kind + "-cover");
    await js(`for (const a of [5, 1, 6, 4]) { document.querySelectorAll("#scale input")[a].click(); document.querySelector("#care button").click(); await new Promise(r => setTimeout(r, 900)); } document.querySelectorAll("#scale input")[5].click()`);
    await sleep(1500); picture(kind + "-question");
    await play("mary-wollstonecraft", 5);
    console.log(kind, await result(), "/", await js(`return document.querySelector("#opposite h2").textContent`));
    await sleep(5000); picture(kind + "-twin");
    await see(".rare", kind + "-rare"); await see(".points", kind + "-agree"); await see(".reading", kind + "-books"); await see(".profile", kind + "-chart"); await see("#opposite", kind + "-opposite", "top"); await see(".share", kind + "-share");
    demo("exit");
  }
  sh("wm size reset"); sh("wm density reset"); sh("cmd connectivity airplane-mode disable");
}
const result = () => until(() => js(`const h = document.querySelector("#result h1"); return h && !document.getElementById("curtain") && h.textContent`), 20000);

adb("shell", "settings put global window_animation_scale 1");
sh("cmd connectivity airplane-mode disable");
sh("pm clear " + APP);
sh("rm -rf '/sdcard/Pictures/Philosophical Twin'");
if (process.argv[4] === "store") { await storeShots(); process.exit(0); }
start(); await connect();

/* ---------- the cover, real taps, the back button ---------- */
await until(() => js(`return document.querySelector("#scale input")`));
await sleep(3500); picture("cover");
check("opens at the site's own address", await js("return location.href") === SITE, await js("return location.href"));
check("the page knows it is in the app", await js("return document.documentElement.classList.contains('app')"));
check("its own lettering is loaded", await js(`await document.fonts.ready; return [...document.fonts].filter(f => f.status === "loaded").map(f => f.family.replace(/"/g, "")).sort().join()`).then(f => /Besley/.test(f) && /Libre Franklin/.test(f)));
check("nothing is wider than the screen", await js("return document.documentElement.scrollWidth <= innerWidth"));
await tap("#scale label:nth-child(6)");
check("a finger can choose an answer", await js("return document.getElementById('chosen').textContent") === "Agree", await js("return document.getElementById('chosen').textContent"));
await tap("#care button[value='2']"); await sleep(1500);
check("and go on to question 2", /^Question 2/.test(await count()), await count());
await tap("#scale label:nth-child(2)"); await tap("#care button[value='1']"); await sleep(900); picture("question");
check("then 3", /^Question 3/.test(await count()), await count());
await back(); check("Back goes to question 2", /^Question 2/.test(await count()) && ours(), await count());
await back(); check("and then to question 1", /^Question 1/.test(await count()) && ours(), await count());
await back(); check("and then leaves the app", !ours(), front());
start(); await connect(); await until(() => js("return document.readyState === 'complete' && !!QUIZ")); await sleep(600);
check("reopening shows question 1 again", /^Question 1/.test(await count()) && ours(), await count());

/* ---------- a whole quiz ---------- */
await js(`document.getElementById("ahead").click()`); await sleep(1200);
check("the earlier answers were kept", /^Question 3/.test(await count()), await count());
await play("immanuel-kant");
const name = await result(); await sleep(2500); picture("result");
check("the quiz ends with a result", !!name, name);
check("with a portrait and a description", await js(`return document.querySelector("#match figure img").naturalWidth > 100 && document.querySelector("#match .about p").textContent.length > 40`));
check("and how rare it is", await js(`return !!document.querySelector(".rare .big")`));
check("book links carry no Amazon tag, and there is no Amazon notice", await js(`return !![...document.querySelectorAll("a.buy")].length && ![...document.querySelectorAll("a.buy")].some(a => /tag=/.test(a.href)) && !/Associate/.test(document.getElementById("foot").textContent) || !!CONFIG.amazonTagInApp`));
check("book covers load", await until(() => js(`return document.querySelectorAll(".face img").length`)), "none");
check("the counter answers the app", await js(`const c = CONFIG.counter; const r = await fetch(c.url + "/get/" + c.space + "/all", { credentials: "omit" }); return r.ok && (await r.json()).value >= 0`));
check("the chart is there", await js(`return document.querySelectorAll(".profile .chart .lay").length === 2`));
await js(`document.querySelector(".profile").scrollIntoView()`); await sleep(900); picture("chart");
await js(`document.getElementById("opposite").scrollIntoView()`); await sleep(2500); picture("opposite");
await js(`document.querySelector(".books").scrollIntoView()`); await sleep(2500); picture("books");

/* ---------- what the phone does for the page ---------- */
await button("Save picture");
check("Save picture says so", await until(() => js(`return /in Pictures/.test(document.querySelector(".share").textContent)`)));
await sleep(400); picture("share");
const saved = sh("ls '/sdcard/Pictures/Philosophical Twin'").trim();
check("and the picture is on the phone", /^my-philosophical-twin-.*\.png$/.test(saved), saved);
if (saved) {
  const png = execFileSync(adbExe, ["-s", serial, "exec-out", `cat '/sdcard/Pictures/Philosophical Twin/${saved.split("\n")[0]}'`], { maxBuffer: 1e8 });
  if (shots) fs.writeFileSync(path.join(shots, "card.png"), png);
  check("whole, at 1080 by 1350", png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1350 && png.subarray(-8, -4).toString() === "IEND");
}
await button("Copy link"); await sleep(400);
check("Copy link says so", await js(`return [...document.querySelectorAll(".share button")].some(b => b.textContent === "Copied")`));
await button("Share"); await until(() => !ours(), 8000); await sleep(1500); picture("sheet");
check("Share opens the phone's share sheet", /resolver|chooser|sharesheet/i.test(front()), front());
await back(); await until(ours, 5000);
check("and Back returns to the result", ours() && await js("return !document.getElementById('result').hidden"), front());
const links = await js(`return [...document.querySelectorAll(".posts a")].map(a => a.href)`);
check("share buttons carry the public link", links.length === 3 && links.every(l => l.includes(encodeURIComponent(SITE + "twin/"))), links.join(" "));
for (const [what, find, want] of [["Twitter", ".post.twitter", /twitter|x\.com|chrome/i], ["an Amazon link", "a.buy", /amazon|chrome/i]]) {
  await js(`const a = document.querySelector("${find}"); a.scrollIntoView({ block: "center" }); a.click()`);
  await until(() => !ours(), 8000); await sleep(600);
  check(what + " opens outside the app", want.test(front()), front());
  start(); await until(ours);
  check("and the result is still there", await js("return !document.getElementById('result').hidden && location.href") === SITE);
}

/* ---------- moving around ---------- */
for (const page of ["privacy.html", "portraits.html"]) {
  await js(`document.querySelector('#foot a[href="${page}"]').click()`);
  check(page + " opens in the app", await until(() => js(`return location.pathname.endsWith("${page}") && document.readyState === "complete"`)) && ours());
  await sleep(700); if (page === "privacy.html") picture("privacy");
  await back(); check("and Back returns to the result", !!await result() && await js("return location.href") === SITE);
}
await js("window.sameOne = 1; scrollTo(0, 0)");
sh("settings put system accelerometer_rotation 0; settings put system user_rotation 1"); await sleep(2500); picture("sideways");
check("turning the phone keeps the page", await js("return window.sameOne === 1 && innerWidth > innerHeight"));
check("and nothing sticks out sideways", await js("return document.documentElement.scrollWidth <= innerWidth"));
sh("settings put system user_rotation 0"); await sleep(1500);

await back(); await sleep(600);
check("Back from the result returns to the last question", await js("return !document.getElementById('quiz').hidden") && ours());
await js(`document.getElementById("ahead").hidden || document.getElementById("ahead").click()`);
sh("am force-stop " + APP); start(); await connect();
check("closing the app loses nothing", await until(() => js("return JSON.parse(localStorage['philosopher-quiz-1']).asked.length > 14")));

send("Page.crash").catch(() => {}); await sleep(3000);
await connect();
check("it recovers if the system stops the page", await until(() => js("return document.body && !!window.QUIZ && JSON.parse(localStorage['philosopher-quiz-1']).asked.length > 14")) && ours(), front());

/* ---------- a friend's link ---------- */
const LINK = SITE + "twin/simone-weil.html?o=ayn-rand";
start("-a android.intent.action.VIEW -d '" + LINK + "'");
check("a friend's link shows their twin", /Weil/.test(await until(() => js(`const h = document.querySelector("#result h1"); return location.hash.includes("weil") && h && h.textContent`)) || ""), await js("return location.href"));
await sleep(1200); picture("friend");
sh("am force-stop " + APP); start("-a android.intent.action.VIEW -d '" + LINK + "'"); await connect();
check("also when the app was closed", /Weil/.test(await until(() => js(`const h = document.querySelector("#result h1"); return location.hash.includes("weil") && h && h.textContent`)) || ""));
await back(); check("and Back leaves", !ours(), front());

/* ---------- no connection ---------- */
sh("cmd connectivity airplane-mode enable"); sh("pm clear " + APP); await sleep(2000);
start(); await connect(); asked.length = 0;
await until(() => js(`return document.querySelector("#scale input")`)); await sleep(1500);
await js(`document.querySelectorAll("#scale input")[4].click(); document.querySelector("#care button").click()`); await sleep(900);
await play("simone-de-beauvoir");
check("offline: the quiz finishes", !!await result()); await sleep(1500); picture("offline");
check("offline: portrait, description and books are there", await js(`return document.querySelector("#match figure img").naturalWidth > 100 && !document.querySelector(".missing") && document.querySelectorAll(".books li").length > 1 && document.querySelectorAll(".drawn").length > 1`));
check("offline: its own lettering is used", await js(`return document.fonts.check("800 40px Besley")`));
check("offline: this finish isn't marked as counted", await until(() => js("return !localStorage['philosopher-quiz-1-counted']")));
sh("cmd connectivity airplane-mode disable");

const outside = [...new Set(asked.filter(u => u.startsWith("http")).map(u => new URL(u).host))].filter(h => !["brain-camp.github.io", "abacus.jasoncameron.dev", "covers.openlibrary.org"].includes(h) && !/archive\.org$/.test(h));
check("the page contacts nobody unexpected", !outside.length, outside.join());
check("no script errors", !errors.length, errors.join(" | "));
adb("forward", "--remove-all"); sh("settings put system accelerometer_rotation 1");
console.log(`\n${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
