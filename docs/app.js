(function () {
  "use strict";

  var data = window.QUIZ, config = window.CONFIG, engine = window.createEngine(data), motion = window.MOTION;
  var people = data.people, questions = data.questions;
  var STORE = "philosopher-quiz-1";
  var VERSION = (/\?v=\w+/.exec((document.currentScript || {}).src) || [""])[0];   // from tools/stamp.py, passed on to the people files
  var WORDS = { "-3": "Strongly disagree", "-2": "Disagree", "-1": "Lean disagree", "0": "Torn", "1": "Lean agree", "2": "Agree", "3": "Strongly agree" };
  var RED = "#a61c35", BLUE = "#1b468f", INK = "#16202e", COVER = "#bfd8ea";
  var $ = function (id) { return document.getElementById(id); };
  var phone = window.TwinApp;   // only inside the Android app: what a page can't do there by itself. See android/

  // asked: every statement shown so far, in order. pos: the one on screen.
  var state = { asked: [], pos: 0, target: 0, done: false, run: Date.now() };
  // run: which sitting this is, so history entries from an earlier one aren't mistaken for it.
  var turn = 0;   // goes up whenever the screen changes, so a slow load can't replace a newer screen
  var indexOf = {};
  people.forEach(function (p, i) { indexOf[p.id] = i; });

  /* ---------- small helpers ---------- */

  function el(tag, props, kids) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") node.textContent = props[k];
      else if (k === "class") node.className = props[k];
      else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), props[k]);
      else node.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (kid) { if (kid) node.append(kid); });
    return node;
  }
  function svg(tag, props, text) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(props || {}).forEach(function (k) { node.setAttribute(k, props[k]); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // Keeps "self-made" and the like on one line.
  function whole(text) {
    return text.split(/(\S+-\S+)/).map(function (part, i) { return i % 2 ? el("span", { class: "whole", text: part }) : part; });
  }
  function names(list) {
    if (list.length < 2) return list.join("");
    return list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private mode: play on without saving */ }
  }
  function restore() {
    try {
      var old = JSON.parse(localStorage.getItem(STORE));
      if (old && old.asked && old.asked.every(function (x) { return x.q >= 0 && x.q < questions.length; })) state = old;
    } catch (e) { /* nothing saved, or unreadable: start fresh */ }
  }
  function answered() { return state.asked.filter(function (x) { return x.a !== undefined; }); }
  function short(p) { return p.f || p.n; }
  function capital(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
  // A philosopher rated between two answers is shown at the nearer, stronger one, in words and on the line.
  function snap(score) {
    var size = Math.abs(score), step = size >= 2.5 ? 3 : size >= 1.5 ? 2 : size > 0 ? 1 : 0;
    return score < 0 ? -step : step;
  }
  function wording(score) { return WORDS[snap(score)]; }

  /* ---------- question screen ---------- */

  [-3, -2, -1, 0, 1, 2, 3].forEach(function (v) {
    var input = el("input", { type: "radio", name: "a", value: v, "aria-label": WORDS[v] });
    var side = v < 0 ? "no" : v > 0 ? "yes" : "mid";
    $("scale").append(el("label", { class: side + " s" + Math.abs(v) }, [input, el("i")]));
    input.addEventListener("change", function () { choose(v, true); showCare(); });
  });
  function showCare() {
    var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("care").scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }

  function choose(v, byHand) {
    if (phone && byHand) phone.tick();
    var was = $("chosen").textContent;
    $("scale").querySelectorAll("label").forEach(function (label, i) {
      var here = i - 3, input = label.firstChild;
      input.checked = here === v;
      label.classList.toggle("on", v !== null && (here === v || (v * here > 0 && Math.abs(here) < Math.abs(v))));
      motion.scribble(input.nextSibling, label.classList.contains("on"), byHand ? Math.max(0, Math.abs(here) - 1) * 110 : 0);   // the pen works outward from the middle
    });
    var chosen = $("chosen"), across = v === null ? 50 : (v + 3) / 6 * 100;
    chosen.textContent = v === null ? "" : WORDS[v];
    chosen.style.cssText = (was && v !== null ? "" : "transition:none;") + "left:" + across + "%;transform:translateX(-" + across + "%);color:" + (v < 0 ? RED : v > 0 ? BLUE : INK);
    $("ends").firstChild.classList.toggle("gone", v !== null && v <= 0);
    $("ends").children[1].classList.toggle("gone", v !== null && v >= 0);
    if (byHand) {
      if (!was) motion.fade(chosen);
      if ($("care").classList.contains("wait")) $("care").querySelectorAll("button").forEach(function (b, i) {
        motion.run(b, [{ transform: "none" }, { transform: "translateY(-5px)" }, { transform: "none" }], 360, i * 60);
      });
    }
    $("budge").textContent = v === 0 ? "Could someone tip you one way?" : "Could someone talk you out of that?";
    $("care").classList.toggle("wait", v === null);
    $("go").textContent = state.pos ? "" : v === null ? " Choose a box first." : " Pick one to go on.";
    $("prompt").textContent = "";
  }
  function current() {
    var on = $("scale").querySelector("input:checked");
    return on ? Number(on.value) : null;
  }

  function refuse() {
    $("prompt").textContent = "First, say how far you agree.";
    motion.shake($("scale")); motion.fade($("prompt"));
  }

  function submit(a, w) {
    var x = state.asked[state.pos];
    x.a = a; x.w = w;   // later answers stay: they are still true
    advance();
  }

  function advance() {
    var before = answered();
    if (state.pos + 1 >= state.asked.length) {
      if (engine.isDone(before, state.target)) { finish(true); return; }
      var q = engine.nextQuestion(before);
      if (q === null) { finish(true); return; }
      state.asked.push({ q: q });
    }
    state.pos++;
    state.done = false;
    save();
    history.pushState({ pos: state.pos, run: state.run }, "", location.pathname);
    showQuestion(true);
  }

  var shown = null;   // the question last on screen, to tell which way to move
  function showQuestion(moved) {
    var x = state.asked[state.pos], first = state.asked.length === 1 && state.pos === 0;
    var wasCover = document.body.classList.contains("cover"), live = moved && !$("quiz").hidden, way = shown !== null && state.pos < shown ? -1 : 1;
    var just = shown !== null && state.pos === shown + 1 && state.asked[shown] ? state.asked[shown].a || 0 : 0;
    var cover = live && wasCover && !first ? motion.leaf() : null, leave = live && !cover ? motion.ghost($("statement"), just) : null;
    shown = state.pos;
    motion.clear();
    document.body.classList.toggle("cover", first);
    turn++;
    $("intro").hidden = !first;
    $("quiz").hidden = false;
    $("result").hidden = true;
    $("foot").hidden = true;
    if (first) fit([$("intro").firstElementChild]);
    if (phone) phone.first(state.pos === 0);
    $("statement").replaceChildren(el("span", {}, [el("span", { class: "ink" }, whole(questions[x.q].t))]));
    var number = countLine();
    $("count").textContent = number;
    $("number").textContent = number + ". ";
    choose(x.a === undefined ? null : x.a);
    $("care").querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(x.a != null && Number(b.value) === x.w)); });
    $("back").style.visibility = state.pos ? "visible" : "hidden";
    $("ahead").hidden = state.pos >= state.asked.length - 1;
    var skipped = state.asked.slice(Math.max(0, state.pos - 5), state.pos);
    if (skipped.length === 5 && skipped.every(function (y) { return y.a === null; })) $("prompt").textContent = "Even a slight lean one way helps.";
    document.title = "Who’s your philosophical twin?";
    if (!first) drawField(moved);
    if (moved) {
      window.scrollTo(0, 0);
      $("ask").focus({ preventScroll: true });   // so the new statement is read out, and Tab goes to its answers
      if (leave) leave();
      if (first) motion.swing(motion.leaf(), true);   // the book closes on the way back to the cover
      else {
        motion.swing(cover);
        if (way < 0 && x.a) motion.stroke($("statement").querySelector(".ink"), x.a, true, 520);   // going back takes the pen line off again
        else motion.soak($("statement"), cover ? 330 : just ? 250 : 60, 24);
        if (cover) { motion.rise($("field"), 420); motion.fade($("top"), 300); }
      }
      if (!live && !first) ["scale", "ends", "care", "nav", "field"].forEach(function (id, i) { motion.rise($(id), 60 + i * 50); });
    }
  }

  // The cover: title first, then the bars growing up out of their baseline.
  function opening() {
    motion.soak($("intro").firstElementChild, 0, 130);
    motion.soak($("intro").lastElementChild, 480, 14);
    motion.soak($("statement"), 900, 30);
    $("scale").querySelectorAll("i").forEach(function (bar, i) {
      motion.run(bar, [{ transform: "scaleY(0)" }, { transform: "none" }], 800, 700 + Math.abs(i - 3) * 90, motion.SPRING);
    });
    motion.fade($("ends"), 1150); motion.rise($("care"), 1100); motion.fade($("nav"), 1300);
  }

  // Skipped statements don't count toward either limit.
  function countLine() {
    var n = engine.given(state.asked.slice(0, state.pos).filter(function (x) { return x.a !== undefined; })).length + 1;
    if (state.target) return "Question " + n + " of " + Math.max(n, state.target);
    return "Question " + n + (n <= engine.MIN_ASKED ? " of at least " + engine.MIN_ASKED : " of " + engine.MAX_ASKED + " at most");
  }

  // How many still fit, as a share of everyone.
  function share(n) { var p = 100 * n / people.length; return p < 1 ? "Under 1%" : Math.round(p) + "%"; }
  function size(list) { return list.filter(Boolean).length; }

  // For each philosopher, the last answer after which they still fit.
  function lasted(answers) {
    var stay = people.map(function () { return 0; });
    answers.forEach(function (x, n) { engine.inRunning(answers.slice(0, n + 1)).forEach(function (on, i) { if (on) stay[i] = n + 1; }); });
    return stay;
  }

  var counted = null, stopCount = null;
  function drawField(moved) {
    var past = state.asked.slice(0, state.pos).filter(function (x) { return x.a !== undefined; });
    var alive = engine.inRunning(past), left = size(alive), before = past.length ? size(engine.inRunning(past.slice(0, -1))) : left;
    var box = $("dots");
    if (!box.firstChild) {
      var pic = svg("svg", { viewBox: "0 0 300 " + 20 * Math.ceil(people.length / 25) });
      people.forEach(function (p, i) { pic.append(svg("circle", { cx: 6 + (i % 25) * 12, cy: 10 + Math.floor(i / 25) * 20, r: 4, style: "transition-delay:" + (i * 97) % 229 * 1.3 + "ms" })); });
      box.append(pic);
    }
    var out = [];
    box.querySelectorAll("circle").forEach(function (c, i) {
      if (moved && !alive[i] && c.getAttribute("r") === "5") out.push(c);
      c.setAttribute("r", alive[i] ? 5 : 1.8);
      c.setAttribute("fill", alive[i] ? INK : "#9fb0c0");
    });
    motion.drop(out);
    var from = counted === null ? left : counted;
    counted = left;
    function say(n) { $("percent").textContent = share(n); $("left").textContent = n === 1 ? "Down to one" : share(n) + " still fit"; }
    if (stopCount) stopCount();
    if (moved && from !== left) stopCount = motion.tween(600, function (t) { say(Math.round(from + (left - from) * t)); });
    else say(left);
    $("bar").style.transform = "scaleX(" + Math.max(0.004, left / people.length) + ")";
    $("running").lastElementChild.textContent = left === 1 ? "Down to one philosopher. A few more answers will make sure."
      : "of philosophers still fit your answers." + (left > before + 1 ? " That last one let a few back in." : "");
    $("sides").textContent = sidesOf(past[past.length - 1]);
    if (moved) motion.fade($("sides"), 250, 500);
  }

  // Who the last answer put you beside. Shown only afterwards, so it can’t sway the answer.
  function sidesOf(x) {
    if (!x || x.a === null || !x.a) return "";
    var withYou = [], against = [];
    // Strongest views first, then an order that depends on the statement, so the same names don't keep turning up.
    function rank(i) { return (Math.abs(people[i].s[x.q]) === 3 ? 0 : 1000) + (i * 37 + x.q * 101) % 997; }
    data.famous.slice().sort(function (a, b) { return rank(a) - rank(b); }).forEach(function (i) {
      var s = people[i].s[x.q];
      if (s === null || Math.abs(s) < 2) return;
      (s * x.a > 0 ? withYou : against).push(short(people[i]));
    });
    withYou = withYou.slice(0, 2); against = against.slice(0, 2);
    if (withYou.length && against.length) return "Your last answer put you with " + names(withYou) + ", against " + names(against) + ".";
    if (withYou.length) return "Your last answer put you with " + names(withYou) + ".";
    if (against.length) return names(against) + " would argue with your last answer.";
    return "";
  }

  $("quiz").addEventListener("submit", function (e) {
    e.preventDefault();
    var a = current();
    if (a === null) { refuse(); return; }
    if (e.submitter) motion.press(e.submitter, Number(e.submitter.value), a < 0 ? RED : a > 0 ? BLUE : INK, $("agree"));
    submit(a, Number((e.submitter && e.submitter.value) || 2));
  });
  $("skip").addEventListener("click", function () { submit(null, 2); });
  $("back").addEventListener("click", function () { history.back(); });
  $("ahead").addEventListener("click", function () { carryOn(); });
  // Go to the last question, leaving one history entry per question on the way so Back still steps through them.
  function carryOn(afresh) {
    var last = state.asked.length - 1, open = state.asked[last].a === undefined;
    var from = afresh ? 1 : state.done ? (open ? last : last + 1) : state.pos + 1;
    if (afresh) history.replaceState({ pos: 0, run: state.run }, "", location.pathname);
    for (var i = from; i <= last; i++) history.pushState({ pos: i, run: state.run }, "", location.pathname);
    state.pos = last;
    if (!open) { advance(); return; }
    state.done = false;
    save();
    showQuestion(true);
  }
  document.addEventListener("keydown", function (e) {
    if ($("quiz").hidden || e.ctrlKey || e.metaKey || e.altKey || e.key < "1" || e.key > "7" || e.key.length > 1) return;
    choose(Number(e.key) - 4, true);
    showCare();
    $("care").querySelector("[value='2']").focus();
  });
  // Enter on the scale would otherwise press the first button, "Likely".
  $("scale").addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (current() === null) refuse();
    else $("care").querySelector("[value='2']").focus();
  });
  window.addEventListener("popstate", function (e) {
    if (readShared()) return;
    var at = e.state || {};
    if (at.run !== state.run) {   // left over from before "Start again"
      history.replaceState(state.done ? { done: true, run: state.run } : { pos: state.pos, run: state.run }, "", location.pathname);
      if (state.done) finish(false); else showQuestion(true);
      return;
    }
    if (at.done) { finish(false); return; }
    state.pos = Math.min(at.pos || 0, state.asked.length - 1);
    state.done = false;
    save();
    showQuestion(true);
  });

  /* ---------- profile ---------- */

  var redraw = null;
  window.addEventListener("resize", function () {
    var old = document.querySelector(".profile .chart");
    if (old && redraw && Math.abs(redraw.room - old.parentNode.clientWidth) > 20) old.replaceWith(redraw.draw());
  });

  // One strip per scale, a fine mark on it for every philosopher, and a line down through all of them for each person compared.
  // On a result, the opposite is left off: its line would cross all the others. It can still be picked from the list.
  function drawProfile(you, match, opposite, near) {
    var scales = data.scales, extra = null, place = null;
    var note = el("p", { class: "who", "aria-live": "polite" });
    function hint() { return "Pick a name, or " + (window.matchMedia("(hover: hover)").matches ? "click" : "tap") + " any mark, to lay that philosopher over the top."; }

    function draw() {
      var box = document.querySelector(".profile") || $("result"), room = box.clientWidth, narrow = room < 660;
      redraw = { room: room, draw: draw };
      var side = narrow ? 8 : 200, row = narrow ? 50 : 40, top = narrow ? 24 : 18, w = narrow ? room : 1048, h = top + row * scales.length + (narrow ? 0 : -4);
      var pic = svg("svg", { "class": "chart", viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": spoken() });
      function x(v) { return side + v * (w - 2 * side); }
      function y(i) { return top + i * row + (narrow ? 12 : 0); }
      var words = svg("g", {});   // drawn last, over the lines
      scales.forEach(function (s, i) {
        var marks = people.map(function (p) { return "M" + x(p.x[i]).toFixed(1) + " " + (y(i) - 7) + "v14"; }).join("");
        pic.append(svg("path", { d: marks, "class": "marks" }));
        words.append(svg("text", narrow ? { x: 2, y: y(i) - 15 } : { x: side - 18, y: y(i) + 5, "text-anchor": "end" }, s.l));
        words.append(svg("text", narrow ? { x: w - 2, y: y(i) - 15, "text-anchor": "end" } : { x: w - side + 18, y: y(i) + 5 }, s.r));
      });
      function lay(values, colour, cls) {
        var g = svg("g", { "class": "lay " + (cls || "") });
        g.append(svg("polyline", { points: values.map(function (v, i) { return x(v).toFixed(1) + "," + y(i); }).join(" "), fill: "none", stroke: colour, pathLength: 1, "stroke-width": cls === "you" ? 3.5 : 2.5, "stroke-opacity": 0.4, "stroke-linejoin": "round" }));
        values.forEach(function (v, i) {
          g.append(svg("circle", { cx: x(v), cy: y(i), r: cls === "you" ? 6 : 5.5, fill: cls === "you" ? "#fff" : colour, stroke: colour, "stroke-width": cls === "you" ? 3.5 : 0 }));
        });
        return g;
      }
      if (!you) pic.append(lay(people[opposite].x, RED));
      pic.append(lay(people[match].x, BLUE));
      var over = svg("g", {});
      pic.append(over);
      if (you) pic.append(lay(you, INK, "you"));
      pic.append(words);
      var at = null, stop = null;   // where the overlaid line is now, so the next name pulls it from there
      place = function (move) {
        if (stop) stop();
        if (extra === null) { over.replaceChildren(); at = null; return; }
        var to = people[extra].x.map(x), line = lay(people[extra].x, "#8a5a00");
        over.replaceChildren(line);
        if (!move || !motion.ok()) { at = to; return; }
        if (!at) motion.fade(line, 0, 200);
        stop = motion.pluck(line, at || to.map(function () { return w / 2; }), to, 0, function (now) { at = now; });
      };
      place();
      function nearest(e) {
        var b = pic.getBoundingClientRect(), px = (e.clientX - b.left) * w / b.width, py = (e.clientY - b.top) * h / b.height;
        var i = Math.max(0, Math.min(scales.length - 1, Math.round((py - y(0)) / row))), best = -1, d = 14;
        people.forEach(function (p, k) { var gap = Math.abs(x(p.x[i]) - px); if (gap < d) { d = gap; best = k; } });
        if (best >= 0) show(best);
      }
      pic.addEventListener("click", nearest);
      return pic;
    }
    function spoken() {
      if (!you) return "How " + people[match].n + " and " + people[opposite].n + " compare on " + scales.length + " scales.";
      return "Where you stand on " + scales.length + " scales. " + scales.map(function (s, i) {
        return s.l + " to " + s.r + ": you " + Math.round(you[i] * 100) + ", " + short(people[match]) + " " + Math.round(people[match].x[i] * 100);
      }).join(". ") + ".";
    }
    function clear() {
      extra = null;
      place(true);
      note.textContent = hint(); note.classList.remove("over");
      find.value = "";
      if (row) row.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
    }
    function show(i) {
      if (i === extra) { clear(); return; }   // choosing the same one again takes it away
      extra = i === match || (!you && i === opposite) ? null : i;
      place(true);
      motion.fade(note);
      note.textContent = people[i].n + " (" + people[i].y + "): " + people[i].k + ".";
      note.classList.toggle("over", extra !== null);
      find.value = i;
      if (row) row.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(Number(b.value) === i)); });
    }

    var find = el("select", { id: "find", onchange: function () { if (this.value) show(Number(this.value)); else clear(); } }, [el("option", { value: "", text: "Choose a name" })]);
    people.map(function (p, i) { return [p.n, i]; }).sort(function (a, b) { return a[0].localeCompare(b[0]); })
      .forEach(function (n) { find.append(el("option", { value: n[1], text: n[0] })); });
    var row = near && near.length ? el("div", { class: "near" }, near.map(function (n) {
      var p = people[n.i];
      return el("button", { type: "button", value: n.i, "aria-pressed": "false", onclick: function () { show(n.i); } }, [
        el("i", {}, [p.pic ? el("img", { src: "portraits/" + p.id + ".jpg", alt: "", width: 80, height: 100 }) : p.h.charAt(0)]),
        el("span", {}, [el("b", { text: capital(short(p)) }), n.on < 0 ? "" : "Like you on " + topic(n.on).replace(/^(?!God)./, function (c) { return c.toLowerCase(); })])
      ]);
    })) : null;
    note.textContent = hint();
    return el("section", { class: "profile" }, [
      el("h2", { text: you ? "Your whole outlook, side by side" : "The two of them, side by side" }),
      el("p", { class: "lead", text: "The match weighs " + questions.length + " statements, each a dimension of its own. Here they’re gathered into " + scales.length + " of philosophy’s longest arguments. Every fine mark is a philosopher." }),
      el("p", { class: "key" }, [you ? el("span", { class: "k-you", text: "You" }) : null, el("span", { class: "k-match", text: capital(short(people[match])) }), you ? null : el("span", { class: "k-opposite", text: capital(short(people[opposite])) })]),
      draw(),
      el("div", { class: "finder" }, [el("label", { "for": "find", text: "Compare with" }), find, note]),
      row ? el("h3", { text: "Also close to you" }) : null, row
    ]);
  }

  /* ---------- result ---------- */

  // Counts this person's landing, once per browser, and fetches how many people have landed here and in all.
  // Gives null if the counter is slow or away; the result never waits long for it.
  function landings(id, fresh, then) {
    var c = config.counter, got = {}, left = 2, over = false, first = false, lost = 0;
    function done() { if (!over) then(left ? null : { here: got[id], all: got.all }); over = true; }
    if (!c || !window.fetch || location.host !== c.site) return done();
    try { first = fresh && !localStorage.getItem(STORE + "-counted"); if (first) localStorage.setItem(STORE + "-counted", "1"); } catch (e) { first = false; }
    [id, "all"].forEach(function (key) {
      fetch(c.url + (first ? "/hit/" : "/get/") + c.space + "/" + key, { credentials: "omit", referrerPolicy: "no-referrer", keepalive: true })
        .catch(function (e) {   // no connection: if neither message left, the next finish counts instead
          if (first && ++lost === 2) try { localStorage.removeItem(STORE + "-counted"); } catch (x) { /* nothing was marked */ }
          throw e;
        })
        .then(function (r) { if (!r.ok && r.status !== 404) throw r; return r.status === 404 ? { value: 0 } : r.json(); })   // 404: nobody yet
        .then(function (v) { if (!(v.value >= 0)) throw v; got[key] = v.value; if (!--left) done(); }).catch(done);
    });
    setTimeout(done, 1500);
  }
  // Everyone starts with a share of a thousand landings, in proportion to how often they are looked up, and real ones
  // are added to those. That gives the share expected to land here. Once enough people have taken the quiz the figure
  // is about them, and never below their true share.
  var HEAD_START = 1000, ENOUGH = 200;
  function rarity(note, count) {
    var here = count ? count.here : 0, all = count ? count.all : 0;
    var share = (HEAD_START * note.share + 100 * here) / (HEAD_START + all);
    if (all >= ENOUGH) share = Math.max(share, 100 * here / all);
    note.land = "of quiz takers " + (all >= ENOUGH ? "" : "are expected to ") + "land on ";
    note.rare = [0.01, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 50, 100].filter(function (step) { return share < step; })[0];
  }

  function loadNotes(ids, then, also) {
    var got = {}, left = ids.length + (also ? 1 : 0), mine = ++turn, over = false;
    function done() { if (!over && mine === turn) then(got); over = true; }
    document.body.classList.remove("cover");
    $("intro").hidden = true; $("quiz").hidden = true;
    window.PERSON = function (id, note) { got[id] = note; };
    ids.forEach(function (id) {
      var s = el("script", { src: "people/" + id + ".js" + VERSION });
      s.onload = s.onerror = function () { s.remove(); if (!--left) done(); };
      document.head.append(s);
    });
    if (also) also(function () { if (!--left) done(); });
    setTimeout(function () { if (!over && mine === turn) openPage(document.title).append(el("p", { class: "lead wait", role: "status", text: state.done && !location.hash ? "Working out your match…" : "Opening the match…" })); }, 400);
    setTimeout(done, 6000);   // show the match without the notes if they never arrive
  }

  var tag = phone ? config.amazonTagInApp : config.amazonTag;
  function amazon(book) {
    if (book.asin) return config.amazonHost + "/dp/" + book.asin + (tag ? "?tag=" + encodeURIComponent(tag) : "");
    return config.amazonHost + "/s?k=" + encodeURIComponent(book.title + " " + book.author) + "&i=stripbooks" + (tag ? "&tag=" + encodeURIComponent(tag) : "");
  }
  // The book itself, standing a little open. The plain cover is always there; the real one goes over it once it loads.
  function volume(b) {
    var title = b.title.split(":")[0], by = b.author.split(/,| and |;/)[0].replace(/^(Edited|Translated)( and translated)? by /, "");
    function long(text) { return "--long:" + Math.max.apply(null, text.split(/[\s-]+/).map(function (w) { return w.length; })); }
    var face = el("span", { class: "face" }, [
      el("span", { class: "drawn" }, [el("b", { text: title, style: long(title) }), el("small", { text: by, style: long(by) })])
    ]), book = el("span", { class: "volume" }, [face]);
    if (b.cover) {
      var at = "https://covers.openlibrary.org/b/id/" + b.cover, img = new Image();
      img.alt = ""; img.referrerPolicy = "no-referrer";
      img.onload = function () {
        if (img.naturalWidth < 40) return;
        book.style.aspectRatio = Math.max(0.58, Math.min(0.8, img.naturalWidth / img.naturalHeight));
        face.append(img); motion.fade(img, 0, 500);
      };
      img.srcset = at + "-M.jpg, " + at + "-L.jpg 2x";
    }
    return book;
  }
  function bookList(note) {
    if (!note || !note.books || !note.books.length) return null;
    return el("ul", { class: "books" }, note.books.map(function (b) {
      var to = { href: amazon(b), rel: "sponsored noopener", target: "_blank" };
      return el("li", {}, [
        el("a", { href: to.href, rel: to.rel, target: to.target, class: "stand", tabindex: "-1", "aria-hidden": "true" }, [volume(b)]),
        el("div", {}, [
          el("cite", { text: b.title }), el("p", { text: b.author }), b.why ? el("p", { class: "why", text: b.why }) : null,
          el("a", { href: to.href, rel: to.rel, target: to.target, class: "button buy", text: "Find it on Amazon", "aria-label": "Find " + b.title + " on Amazon" })
        ])
      ]);
    }));
  }

  function lineUp(row, p) {
    // Shifting a label left by the same share of its own width keeps it inside the line.
    function at(v) { return (v + 3) / 6 * 100; }
    function tag(v, text, cls) { return el("span", { class: cls, style: "left:" + at(v) + "%;transform:translateX(-" + at(v) + "%)", text: text + ": " + wording(v).toLowerCase() }); }
    row = { you: row.you, them: snap(row.them) };
    var who = capital(short(p).replace(/^(early|late) /, "")), same = wording(row.you) === wording(row.them);
    return el("div", { class: "line" + (same ? " same" : "") }, [
      el("i", { style: "left:" + at(row.you) + "%" }), el("b", { style: "left:" + at(row.them) + "%" }),
      same ? el("span", { class: "you", style: "left:" + at(row.you) + "%;transform:translateX(-" + at(row.you) + "%)", text: "You both " + wording(row.you).toLowerCase() }) : tag(row.you, "You", "you"),
      same ? null : tag(row.them, who, "them")
    ]);
  }
  function points(rows, p, note, red) {
    return el("ul", { class: "points" + (red ? " red" : "") }, rows.map(function (r) {
      var q = questions[r.q];
      return el("li", {}, [
        el("h3", {}, whole(q.t)),
        lineUp(r, p),
        note && note.why[q.id] ? el("p", { class: "why", text: note.why[q.id] }) : null
      ]);
    }));
  }
  // Prefer points from different themes so the list isn't four versions of one idea.
  function varied(rows, n) {
    var out = [], used = {};
    rows.forEach(function (r) { var d = questions[r.q].d; if (out.length < n && !used[d]) { used[d] = 1; out.push(r); } });
    rows.forEach(function (r) { if (out.length < n && out.indexOf(r) < 0) out.push(r); });
    return out;
  }

  function readShared() {
    var m = /^#([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(location.hash);
    if (!m || !(m[1] in indexOf) || !(m[2] in indexOf)) return false;
    showShared(indexOf[m[1]], indexOf[m[2]]);
    return true;
  }

  function finish(push) {
    state.done = true;
    $("quiz").hidden = true;   // at once, so a quick extra tap can't answer again while the notes load
    save();
    if (push) history.pushState({ done: true, run: state.run }, "", location.pathname);
    shown = null;
    var answers = answered();
    if (engine.given(answers).length < 5) {
      turn++;
      openPage("Who’s your philosophical twin?").append(
        el("h1", { class: "small", text: "Too few answers to go on", tabindex: "-1" }),
        el("p", { class: "lead", text: "You skipped nearly everything, so any name we gave you would be a guess. Try again and answer when you lean even slightly one way." }),
        el("div", { class: "row" }, [el("button", { type: "button", text: "Start again", onclick: restart })]));
      $("result").querySelector("h1").focus({ preventScroll: true });
      motion.stage($("result"))();
      return;
    }
    var r = engine.result(answers);
    if (push) motion.narrow(lasted(answers), r.match, share);
    var id = people[r.match].id, count = null;
    loadNotes([id, people[r.opposite].id], function (notes) {
      if (notes[id]) rarity(notes[id], count);
      showResult(answers, r, notes);
    }, function (ready) { landings(id, push, function (c) { count = c; ready(); }); });
  }

  function openPage(title) {
    document.body.classList.remove("cover");
    $("intro").hidden = true; $("quiz").hidden = true;
    $("foot").hidden = false;
    if (phone) phone.first(false);
    document.title = title;
    var page = $("result");
    page.hidden = false; page.replaceChildren();
    window.scrollTo(0, 0);
    return page;
  }

  // Headings are as wide as the screen allows, so with the phone's text size turned up a long word could run off the side.
  function fit(headings) {
    headings.forEach(function (h) {
      for (var size = parseFloat(getComputedStyle(h).fontSize), n = 0; n < 30 && h.scrollWidth > h.clientWidth + 1; n++) h.style.fontSize = size * Math.pow(0.95, n + 1) / zoom() + "px";
    });
  }
  // How much the phone enlarges text on top of what the page asks for.
  function zoom() {
    var probe = el("span", { style: "position:absolute;visibility:hidden;font-size:100px" });
    document.body.append(probe);
    var size = parseFloat(getComputedStyle(probe).fontSize) / 100;
    probe.remove();
    return size || 1;
  }

  // The front of the book: who it is, with the facts written in on ruled lines.
  function front(lead, tag, p, note, extra, fields, red) {
    var name = el(tag, tag === "h1" ? { tabindex: "-1" } : {}, [p.h, p.u ? el("small", { text: p.u }) : null]);
    if (p.h.split(/[ -]/).some(function (w) { return w.length > 10; })) name.className = "long";
    var face = note && note.face;
    return el("header", { class: "front" + (red ? " red" : "") + (face ? " pictured" : ""), id: red ? "opposite" : "match" }, [
      el("p", { class: "lead", text: lead }), name,
      face ? el("figure", {}, [el("div", {}, [el("img", { src: face.src, alt: "Portrait of " + p.n, width: 480, height: 600 })]), face.credit ? el("figcaption", { text: face.credit }) : null]) : null,
      el("div", { class: "about" }, [note ? el("p", { class: "lead", text: note.blurb }) : el("div", { class: "missing" }, [
        el("p", { text: "The description and book list didn’t load. The match is still right." }),
        el("button", { type: "button", text: "Try again", onclick: function () { location.reload(); } })])].concat(extra.map(function (t) { return el("p", { class: "lead", text: t }); }))),
      el("dl", {}, [/^born /i.test(p.y) ? ["Born", p.y.slice(5)] : ["Lived", p.y], ["Known for", p.k]].concat(fields).map(function (f) {
        return el("div", {}, [el("dt", { text: f[0] }), el("dd", { text: f[1] })]);
      }))
    ]);
  }
  // A subject, worded to follow "alike on".
  function topic(d) { return { "Reality": "What’s real", "Doing philosophy": "What philosophy is for" }[data.domains[d]] || data.domains[d]; }
  // What the two have in common, for the line of facts under the name. The count is given only when it is striking:
  // nearly everything for the match, next to nothing for the opposite. Otherwise it's the subject that stands out most.
  function common(answers, i, apart) {
    var n = engine.sides(answers, i), d = engine.subject(answers, i, apart), part = n.of ? n.same / n.of : 0;
    if (n.of >= 10 && (apart ? part <= 0.2 : part >= 0.9)) return [["With you on", n.same + " of " + n.of + " statements"]];
    return d < 0 ? [] : [[apart ? "Furthest apart on" : "Most alike on", topic(d)]];
  }
  // The next four by plain agreement, among philosophers with a view on most of what was asked.
  function closest(answers, r, count) {
    return people.map(function (p, i) { return { i: i, fit: engine.fit(answers, i) }; })
      .filter(function (n) { return n.i !== r.match && n.i !== r.opposite && n.fit.shared >= count * 0.8; })
      .sort(function (a, b) { return b.fit.percent - a.fit.percent || r.order.indexOf(a.i) - r.order.indexOf(b.i); }).slice(0, 4)
      .map(function (n) { return { i: n.i, on: engine.subject(answers, n.i) }; });
  }
  function reading(title, note) {
    var list = bookList(note);
    return list ? el("section", { class: "reading" }, [el("h2", { text: title }), list]) : null;
  }

  function surname(p) { return capital(short(p).replace(/^(early|late) /, "")); }
  // How few people land on this philosopher. The dots are a thousand quiz takers.
  function rareBlock(match, note) {
    if (!note || !note.rare) return null;
    var who = surname(people[match]), ours = Math.max(1, Math.round(note.rare * 10)), lit = {};
    for (var k = 0; k < ours; k++) lit[(match * 37 + 412 + k * 619) % 1000] = 1;
    var field = svg("svg", { viewBox: "0 0 400 252", "class": "field", "aria-hidden": "true" });
    for (var i = 0; i < 1000; i++) field.append(svg("circle", { cx: 5 + (i % 40) * 10, cy: 6 + Math.floor(i / 40) * 10, r: lit[i] ? 5 : 3, "class": lit[i] ? "one" : "" }));
    return el("section", { class: "rare" }, [
      el("div", {}, [
        el("h2", { text: "You’re in rare company" }),
        el("p", { class: "lead" }, [el("span", { class: "less", text: "Less than " }), el("b", { class: "big", text: note.rare + "%" }), " " + note.land + who + "."])
      ]),
      field
    ]);
  }

  function showResult(answers, r, notes) {
    var m = people[r.match], o = people[r.opposite], mNote = notes[m.id], oNote = notes[o.id];
    var page = openPage("My philosophical twin is " + m.say);
    var same = engine.compare(answers, r.match), other = engine.compare(answers, r.opposite);
    // What you both say yes to is easier to take in than what you both reject, so that comes first.
    var yes = same.agree.filter(function (x) { return x.you > 0; }), no = same.agree.filter(function (x) { return x.you < 0; });
    var agree = varied(yes, 4).concat(varied(no, 4)).slice(0, 4), differ = varied(same.clash, 1), clash = varied(other.clash, 3);
    var count = engine.given(answers).length, extra = [];
    if (r.lead < 0.08) extra.push("It was close. " + capital(people[r.order[1]].say) + " came a near second, and more questions would help tell them apart.");

    page.append(front("Your philosophical twin is", "h1", m, mNote, extra, common(answers, r.match)));
    page.append(rareBlock(r.match, mNote) || "");
    page.append(el("div", { class: "split" }, [
      el("section", {}, [
        agree.length ? el("h2", { text: "Where you agree" }) : null, points(agree, m, mNote),
        differ.length ? el("h2", { class: "next", text: "Where you part ways" }) : null, differ.length ? points(differ, m, mNote) : null
      ]),
      reading("Read " + short(m).replace(/^(early|late) /, ""), mNote)
    ]));
    page.append(drawProfile(engine.profile(answers), r.match, r.opposite, closest(answers, r, count)));
    page.append(front("And the one you’d argue with most is", "h2", o, oNote, [], common(answers, r.opposite, true), true));
    page.append(el("div", { class: "split" }, [
      el("section", {}, clash.length ? [el("h2", { text: "What you’d argue about" }), points(clash, o, oNote, true)]
        : [el("h2", { text: "No head-on clashes" }), el("p", { text: "You just have very little in common." })]),
      reading("Hear the other side", oNote)
    ]));
    page.append(shareBlock(m, o, yes, mNote));

    var left = questions.length - state.asked.filter(function (x) { return x.a !== undefined; }).length, more = Math.min(10, left);
    page.append(el("div", { class: "after" }, [
      el("h2", { text: more ? "Not convinced?" : "That was every question we have" }),
      more ? el("p", { class: "lead", text: "Answer a few more and see whether " + m.say + " is still your twin." }) : null,
      el("div", { class: "row" }, [
        more ? el("button", { type: "button", text: more === 10 ? "Answer ten more" : "Answer the last " + more, onclick: function () { state.target = count + more; carryOn(); } }) : null,
        el("button", { type: "button", class: "plain", text: "Start again", onclick: restart })
      ])
    ]));
    fit(page.querySelectorAll(".front h1, .front h2, .big"));
    page.querySelector("h1").focus({ preventScroll: true });
    motion.open(motion.stage(page));
  }

  function showShared(i, j) {
    var m = people[i], o = people[j];
    loadNotes([m.id, o.id], function (notes) {
      var page = openPage("Someone you know has a philosophical twin: " + m.say), begun = answered().length > 0;
      page.append(
        front("Whoever sent you this is the philosophical twin of", "h1", m, notes[m.id], [], [["Would argue most with", capital(o.say)]]),
        el("div", { class: "row wide" }, begun ? [
          el("button", { type: "button", text: state.done ? "Go back to your result" : "Carry on with your quiz", onclick: function () { if (state.done) finish(true); else carryOn(true); } }),
          el("button", { type: "button", text: "Start again", onclick: restart })
        ] : [el("button", { type: "button", text: "Find your own twin", onclick: restart })]),
        drawProfile(null, i, j),
        el("div", { class: "split" }, [reading("Read " + short(m).replace(/^(early|late) /, ""), notes[m.id]), reading("Read " + short(o).replace(/^(early|late) /, ""), notes[o.id])]));
      fit(page.querySelectorAll(".front h1"));
      page.querySelector("h1").focus({ preventScroll: true });
      motion.stage(page)();
    });
  }

  function restart() {
    state = { asked: [{ q: engine.nextQuestion([]) }], pos: 0, target: 0, done: false, run: Date.now() };
    counted = null;
    save();
    history.pushState({ pos: 0, run: state.run }, "", location.pathname);
    showQuestion(true);
  }

  /* ---------- share ---------- */

  var LOGOS = {   // from Simple Icons
    Facebook: "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z",
    Twitter: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z",
    LinkedIn: "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"
  };
  function shareBlock(m, o, yes, note) {
    // Each philosopher has a page of their own, because social sites ignore anything after a #. It leads on to showShared.
    var link = location.href.split(/[?#]/)[0].replace(/[^\/]*$/, "") + "twin/" + m.id + ".html?o=" + o.id;
    var words = "My philosophical twin is " + m.say + ". Who’s yours?";
    function post(name, address) {
      var logo = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
      logo.append(svg("path", { d: LOGOS[name] }));
      return el("a", { class: "button post " + name.toLowerCase(), href: address + encodeURIComponent(link), target: "_blank", rel: "noopener" }, [logo, name]);
    }
    var canvas = el("canvas", { width: 1080, height: 1350, role: "img", "aria-label": "Picture of your result: your philosophical twin is " + m.say });
    motion.lean(canvas);
    var said = el("p", { "aria-live": "polite" });
    function mine(x) { return { q: x.q, a: x.you }; }
    var strong = yes.filter(function (x) { return x.you === 3 && snap(x.them) === 3; }), firm = yes.filter(function (x) { return x.you > 1 && snap(x.them) > 1; });
    var shared = { head: "We strongly agree:", rows: varied(strong, 3).map(mine) };
    if (strong.length < 2) shared = { head: "We agree:", rows: varied(firm.length ? firm : yes, 3).map(mine) };
    var face = null;
    function paint() { drawCard(canvas, m, shared, face, note); }
    if (note && note.face) { var img = new Image(); img.onload = function () { face = img; paint(); }; img.src = note.face.src; }
    paint();
    if (document.fonts) Promise.all([document.fonts.load("800 90px Besley"), document.fonts.load("600 40px Besley"), document.fonts.load("400 34px 'Libre Franklin'")])
      .then(paint);

    // The button itself says it worked, then goes back to what it was.
    function done(button, text) {
      var was = button.dataset.was || button.textContent;
      button.dataset.was = was;
      button.style.minWidth = button.offsetWidth + "px";
      button.replaceChildren(svg("svg", { viewBox: "0 0 16 16", "class": "tick", "aria-hidden": "true" }), text);
      button.firstChild.append(svg("path", { d: "M2 9l4 4 8-10", pathLength: 1 }));
      motion.run(button.firstChild.firstChild, [{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], 380, 60);
      clearTimeout(button.back);
      button.back = setTimeout(function () { button.textContent = was; motion.fade(button.firstChild.parentNode, 0, 200); }, 1800);
    }
    function savePicture() {
      var button = this;
      motion.run(canvas, [{ transform: "none" }, { transform: "scale(.97)" }, { transform: "none" }], 420);
      canvas.toBlob(function (blob) {
        var file = "my-philosophical-twin-" + m.id + ".png";
        if (phone) {
          var reader = new FileReader();
          reader.onload = function () {
            var kept = phone.savePicture(file, reader.result.split(",")[1]);
            said.className = "";
            said.textContent = kept ? "It’s with your photos, in Pictures." : "Your phone wouldn’t save the picture. It may be out of space.";
            motion.fade(said);
            if (kept) done(button, "Saved");
          };
          reader.readAsDataURL(blob);
          return;
        }
        var a = el("a", { href: URL.createObjectURL(blob), download: file });
        a.click();
        done(button, "Saved");
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      });
    }
    function copy() {
      var button = this;
      said.className = "";
      if (phone) { phone.copy(link); said.textContent = ""; done(button, "Copied"); return; }
      if (!navigator.clipboard) { said.textContent = link; return; }
      navigator.clipboard.writeText(link).then(function () { said.className = "unseen"; said.textContent = "Link copied."; done(button, "Copied"); }, function () { said.textContent = link; });
    }
    var send = phone ? function () { phone.share(words, link); }
      : navigator.share ? function () { navigator.share({ title: document.title, text: words, url: link }).catch(function () {}); } : null;
    return el("section", { class: "share" }, [canvas, el("div", {}, [
      el("h2", { text: "See who your friends get" }),
      el("div", { class: "row" }, [
        send ? el("button", { type: "button", class: "main", text: "Share", onclick: send }) : null,
        el("button", { type: "button", class: send ? "" : "main", text: "Copy link", onclick: copy }),
        el("button", { type: "button", text: "Save picture", onclick: savePicture })
      ]),
      el("p", { class: "on", text: "Share on" }),
      el("div", { class: "row posts" }, [
        post("Facebook", "https://www.facebook.com/sharer/sharer.php?u="),
        post("Twitter", "https://twitter.com/intent/tweet?text=" + encodeURIComponent(words) + "&url="),
        post("LinkedIn", "https://www.linkedin.com/sharing/share-offsite/?url=")
      ]), said
    ])]);
  }

  function drawCard(canvas, m, shared, face, note) {
    var c = canvas.getContext("2d"), W = 1080, H = 1350, pad = 72, wide = W - 2 * pad;
    var display = "px Besley, Georgia, serif", plain = "px 'Libre Franklin', sans-serif";
    function wrap(text, font, width) {
      c.font = font;
      var lines = [], line = "";
      text.split(" ").forEach(function (word) {
        var next = line ? line + " " + word : word;
        if (c.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
      });
      lines.push(line);
      return lines;
    }
    // The same number of lines, but with no word left alone on the last one.
    function balanced(text, font, width) {
      var lines = wrap(text, font, width), n = lines.length;
      for (var w = width - 20; n > 1 && w > width / 2; w -= 20) {
        var next = wrap(text, font, w);
        if (next.length > n || next.some(function (l) { return c.measureText(l).width > w; })) break;
        lines = next;
      }
      return lines;
    }
    function write(text, font, x, at, colour) { c.font = font; c.fillStyle = colour || INK; c.fillText(text, x, at); }
    c.fillStyle = COVER; c.fillRect(0, 0, W, H);
    c.textBaseline = "alphabetic";

    // The name, as large as it will go on one line or two.
    write("My philosophical twin is", "600 50" + display, pad, 118);
    var name = m.id.indexOf("ludwig") && m.say.slice(0, 4) === "the " ? m.say : m.h, parts = name.split(" "), size = 196, lines;
    c.font = "800 100" + display;
    var fixed = name.length <= 11 ? [name] : parts.length === 2 ? parts : parts.length === 3 ? balanced(name, "800 100" + display, Math.max(c.measureText(parts[0] + " " + parts[1]).width, c.measureText(parts[1] + " " + parts[2]).width) + 1) : null;
    do { size -= 4; lines = fixed || wrap(name, "800 " + size + display, wide); c.font = "800 " + size + display; }
    while (size > 56 && (size * lines.length > 290 || lines.some(function (l) { return c.measureText(l).width > wide; })));
    var y = 136 + size * 0.86;
    lines.forEach(function (l) { write(l, "800 " + size + display, pad, y, BLUE); y += size; });
    y -= size * 0.7;
    if (m.u) { write(m.u, "600 42" + display, pad, y + 42, BLUE); y += 72; }

    var top = y + 26, foot = H - (face && note.face.credit ? 226 : 196), left = pad, room = wide;
    if (face) {
      var fh = Math.min(foot - top, 690), fw = Math.round(fh * 0.8);
      top += Math.round((foot - top - fh) * 0.45);
      c.save();
      c.globalCompositeOperation = "multiply";
      c.drawImage(face, pad, top, fw, fh);
      c.restore();
      if (note.face.credit) write(note.face.credit, "400 20" + plain, pad, top + fh + 28);
      left = pad + fw + 48; room = W - pad - left;
    }
    // What you share, in the largest type that fits beside the portrait.
    if (shared.rows.length) {
      var tall = (face ? fh : foot - top) - 66, t = face ? 46 : 60, blocks;
      function lay() { return shared.rows.map(function (r) { return wrap(questions[r.q].t, "600 " + t + display, room); }); }
      function height() { return blocks.reduce(function (sum, b) { return sum + b.length * t * 1.2; }, 0) + (blocks.length - 1) * t * 0.85; }
      do { t -= 1; blocks = lay(); } while (t > 27 && (height() > tall || blocks.some(function (b) { return b.some(function (l) { return c.measureText(l).width > room; }); })));
      while (blocks.length > 1 && height() > tall) blocks.pop();
      write(shared.head, "600 34" + plain, left, top + 26, BLUE);
      var at = top + 66 + t * 0.86;
      blocks.forEach(function (b, i) {
        if (i) { c.fillStyle = BLUE; c.fillRect(left, at - t * 1.32, room, 2); }
        b.forEach(function (l) { write(l, "600 " + t + display, left, at); at += t * 1.2; });
        at += t * 0.85;
      });
    }

    if (note && note.rare) {
      var line = "Less than " + note.rare + "% " + note.land + surname(m) + ".", px = 33;
      do c.font = "600 " + --px + plain; while (px > 22 && c.measureText(line).width > wide);
      write(line, "600 " + px + plain, pad, H - 134, BLUE);
    }

    var site = /^http/.test(location.protocol) && !/^(localhost|127\.)/.test(location.host) ? location.host + location.pathname.replace(/(index\.html)?$/, "").replace(/\/$/, "") : "";
    write("Who’s your philosophical twin?", "600 36" + display, pad, site ? H - 78 : H - 56);
    if (site) write(site, "400 30" + plain, pad, H - 36);
  }

  /* ---------- start ---------- */

  data.traditions.forEach(function (t, ti) {
    var here = people.filter(function (p) { return p.t === ti; });
    if (here.length) $("names").append(el("section", {}, [el("h3", { text: t }), el("p", {}, here.reduce(function (list, p, i) { return list.concat(i ? ", " : "", el("span", { "data-id": p.pic ? p.id : "", text: p.n })); }, []))]));
  });
  $("foot").append(el("p", {}, ["Portraits from Wikimedia Commons (", el("a", { href: "portraits.html", text: "credits" }), "). Book covers from ", el("a", { href: "https://openlibrary.org", rel: "noopener", text: "Open Library" }), ".", config.counter ? " We count how many people land on each philosopher, and nothing about who they are." : "", " ", el("a", { href: "privacy.html", text: "Privacy" }), "."]), config.madeBy || config.contact ? el("p", { text: (config.madeBy ? "Made by " + config.madeBy + ". " : "") + (config.contact ? "Spotted a mistake? Write to " + config.contact + "." : "") }) : "",
    tag ? el("p", { text: "As an Amazon Associate we earn from qualifying purchases." }) : "");

  // The app colours the strips behind the clock and the navigation bar to match whatever the page shows beside them.
  if (phone) {
    document.documentElement.classList.add("app");
    var due = false, colourAt = function (y) {
      for (var node = document.elementFromPoint(1, y); node; node = node.parentElement) {
        var c = getComputedStyle(node).backgroundColor.match(/[\d.]+/g) || [];
        if (c.length === 3) return "#" + c.map(function (n) { return ("0" + Number(n).toString(16)).slice(-2); }).join("");
      }
      return "#ffffff";
    };
    var bars = function () {
      if (due) return;
      due = true;
      requestAnimationFrame(function () { due = false; phone.bars(colourAt(1), colourAt(window.innerHeight - 2)); });
    };
    window.addEventListener("scroll", bars, { passive: true });
    window.addEventListener("resize", bars);
    new MutationObserver(bars).observe(document.body, { attributes: true, childList: true });
    new MutationObserver(bars).observe($("result"), { attributes: true, childList: true });
    bars();
  }

  restore();
  if (!state.run) state.run = Date.now();
  if (!readShared()) {
    if (!state.asked.length) state.asked = [{ q: engine.nextQuestion([]) }];
    if (state.done) { history.replaceState({ done: true, run: state.run }, "", location.pathname); finish(false); }
    else {
      // Rebuild one history entry per question so the browser's Back button works after a refresh.
      if (!history.state || history.state.run !== state.run) {
        history.replaceState({ pos: 0, run: state.run }, "", location.pathname);
        for (var i = 1; i <= state.pos; i++) history.pushState({ pos: i, run: state.run }, "", location.pathname);
        save();
      }
      showQuestion(false);
      if (document.body.classList.contains("cover")) opening(); else motion.rise($("quiz"));
    }
  }
  $("names").querySelectorAll("section").forEach(function (s) { motion.hold(s, motion.rise); });
  motion.watch($("names"));
  motion.peek($("names"), function (name) { return name.dataset.id && "portraits/" + name.dataset.id + ".jpg"; });
  motion.keys($("scale"));
})();
