/* Movement. Everything here is decoration laid over a page that has already changed: nothing waits for an
 * animation, a quick second tap always lands, and with "reduce motion" switched on none of it runs. */
(function (root) {
  "use strict";

  var OUT = "cubic-bezier(.2, .8, .2, 1)", SPRING = "cubic-bezier(.3, 1.5, .5, 1)";
  var calm = root.matchMedia("(prefers-reduced-motion: reduce)");
  function ok() { return !calm.matches && !document.hidden && !!Element.prototype.animate; }

  function run(node, frames, ms, wait, ease) {
    if (!node || !ok()) return null;
    return node.animate(frames, { duration: ms, delay: wait || 0, easing: ease || OUT, fill: "backwards" });
  }
  function rise(node, wait, far) { return run(node, [{ opacity: 0, transform: "translateY(" + (far || 18) + "px)" }, { opacity: 1, transform: "none" }], 560, wait); }
  function fade(node, wait, ms) { return run(node, [{ opacity: 0 }, { opacity: 1 }], ms || 300, wait); }
  function shake(node) { run(node, [0, -7, 6, -4, 2, 0].map(function (x) { return { transform: "translateX(" + x + "px)" }; }), 340, 0, "ease-out"); }
  function press(node, colour) { run(node, [{ backgroundColor: colour, color: "#fff", transform: "scale(.96)" }, { transform: "scale(1)" }], 420); }

  // Lets a copy of what was there leave while the new content, already in place, arrives.
  function ghost(node, frames, ms) {
    if (!ok() || !node.offsetWidth) return function () {};
    var at = node.getBoundingClientRect(), copy = node.cloneNode(true);
    // Its ids go, and the styles tied to them, so the look is written onto the copy.
    [node].concat(Array.from(node.querySelectorAll("*"))).forEach(function (from, i) {
      var to = i ? copy.querySelectorAll("*")[i - 1] : copy, look = getComputedStyle(from);
      to.removeAttribute("id");
      ["display", "alignItems", "font", "letterSpacing", "color", "margin", "padding", "maxWidth", "textWrap"].forEach(function (k) { to.style[k] = look[k]; });
    });
    copy.className = "ghost";
    copy.setAttribute("aria-hidden", "true");
    ["top", "left", "width", "height"].forEach(function (k) { copy.style[k] = at[k] + "px"; });
    copy.style.margin = 0;
    return function () {
      document.body.append(copy);
      copy.animate(frames, { duration: ms, easing: "ease-in", fill: "forwards" });
      setTimeout(function () { copy.remove(); }, ms);
    };
  }

  // Moves things from where they were to where the page has just put them.
  function flip(nodes, stretch) {
    if (!ok()) return function () {};
    var was = nodes.map(function (n) { return n.getBoundingClientRect(); });
    return function () {
      nodes.forEach(function (n, i) {
        var now = n.getBoundingClientRect(), old = was[i];
        if (!old.width || !now.width) { rise(n); return; }
        var size = n === stretch ? " scale(" + old.width / now.width + "," + old.height / now.height + ")" : "";
        run(n, [{ transformOrigin: "0 0", transform: "translate(" + (old.left - now.left) + "px," + (old.top - now.top) + "px)" + size }, { transformOrigin: "0 0", transform: "none" }], 620);
      });
    };
  }

  // Runs step(0..1) over ms, and always ends on step(1), even if the tab is put away halfway.
  function tween(ms, step) {
    if (!ok()) { step(1); return function () {}; }
    var start = performance.now(), live = true;
    function frame(now) {
      if (!live) return;
      var t = Math.min(1, Math.max(0, (now - start) / ms));
      if (t === 1) { live = false; step(1); return; }
      step(1 - Math.pow(1 - t, 3));
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    setTimeout(function () { if (live) { live = false; step(1); } }, ms + 120);
    return function () { live = false; };
  }

  /* ---------- things that arrive as they are scrolled to ---------- */

  var watcher = null;
  function release(node) {
    if (!node.classList.contains("hold")) return;
    node.classList.remove("hold");
    (node.arrive || rise)(node, node.arriveAfter || 0);
  }
  function hold(node, arrive, wait) {
    if (!node || !ok() || !root.IntersectionObserver) return;
    node.arrive = arrive; node.arriveAfter = wait;
    node.classList.add("hold");
  }
  function watch(within) {
    if (!root.IntersectionObserver) return;
    if (!watcher) watcher = new IntersectionObserver(function (seen) {
      seen.forEach(function (s) { if (s.isIntersecting) { watcher.unobserve(s.target); release(s.target); } });
      // A fast flick can jump right over things: whatever is already above the window is simply there.
      document.querySelectorAll(".hold").forEach(function (n) { if (n.getBoundingClientRect().bottom < 0) n.classList.remove("hold"); });
    }, { rootMargin: "0px 0px -7% 0px" });
    within.querySelectorAll(".hold").forEach(function (n) { watcher.observe(n); });
  }

  function band(node) {   // one of the two full-width portraits
    node.querySelectorAll("h1, h2").forEach(function (h) {
      run(h, [{ opacity: 0, transform: "translateY(.3em)", clipPath: "inset(-10% 100% -20% -2%)" }, { opacity: 1, transform: "none", clipPath: "inset(-10% -2% -20% -2%)" }], 900, 120);
    });
    node.querySelectorAll(".lead").forEach(function (p, i) { rise(p, i * 160); });
    node.querySelectorAll("dl div").forEach(function (d, i) { rise(d, 420 + i * 90); });
    run(node.querySelector("figure img"), [{ clipPath: "inset(100% 0 0 0)", transform: "scale(1.08)" }, { clipPath: "inset(0 0 0 0)", transform: "none" }], 1000, 160);
    fade(node.querySelector("figcaption"), 900);
  }
  function wipe(node) {
    run(node, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], 800);
    band(node);
  }
  function point(li, wait) {   // a statement, with the two markers sliding out to their places
    rise(li, wait);
    li.querySelectorAll(".line i, .line b").forEach(function (dot, i) {
      run(dot, [{ left: "50%", opacity: 0 }, { opacity: 1, offset: 0.25 }, { left: dot.style.left, opacity: 1 }], 800, wait + 180 + i * 90, SPRING);
    });
    li.querySelectorAll(".line span").forEach(function (s) { fade(s, wait + 620); });
  }
  function draw(line, wait) {   // one person's line, drawn down through the scales
    var dots = line.querySelectorAll("circle"), ms = 1300;
    run(line.querySelector("polyline"), [{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], ms, wait, "linear");
    dots.forEach(function (d, i) { fade(d, wait + ms * i / dots.length, 180); });
  }
  function chart(pic) {
    pic.querySelectorAll(".marks").forEach(function (m, i) { run(m, [{ opacity: 0 }, { opacity: 0.6 }], 500, i * 35); });
    pic.querySelectorAll("text").forEach(function (t, i) { fade(t, i * 18); });
    pic.querySelectorAll(".lay").forEach(function (g, i) { draw(g, 350 + i * 260); });
  }
  function card(canvas) {
    run(canvas, [{ opacity: 0, transform: "translateY(40px) rotate(-5deg)" }, { opacity: 1, transform: "none" }], 900, 0, SPRING);
  }

  // Sets a finished results page ready to arrive. Returns the function that starts it.
  function stage(page) {
    var first = page.querySelector(".front");
    if (first) hold(first, band);
    page.querySelectorAll(".front.red").forEach(function (n) { hold(n, wipe); });
    page.querySelectorAll(".points li").forEach(function (n) { hold(n, point); });
    page.querySelectorAll(".chart").forEach(function (n) { hold(n, chart); });
    page.querySelectorAll(".near button").forEach(function (n, i) { hold(n, rise, i * 70); });
    page.querySelectorAll(".share canvas").forEach(function (n) { hold(n, card); });
    page.querySelectorAll(".split h2, .books li, .split p:not(li p), .profile > h2, .profile > h3, .profile > .lead, .key, .finder, .share > div, .after > *, .row.wide, h1.small, .small ~ *")
      .forEach(function (n) { if (!n.closest(".hold")) hold(n, rise); });
    return function () { watch(page); };
  }

  /* ---------- the field narrowing to one ---------- */

  // Between the last answer and the result the whole quiz plays back: everyone starts in, they drop out in the
  // order the answers ruled them out (stay: how many answers each one lasted), and the last dot opens out into
  // the blue band the result is printed on. A tap or a key skips it.
  var curtain = null;
  function narrow(stay, last, shade) {
    clear();
    if (!ok()) return;
    var box = document.createElement("div"), dots = document.createElement("div"), said = document.createElement("b");
    box.id = "curtain"; box.setAttribute("aria-hidden", "true");
    stay.forEach(function (n, i) { var d = document.createElement("i"); d.className = i === last ? "on last" : "on"; dots.append(d); });
    box.append(dots, said); document.body.append(box);
    var here = curtain = { box: box, thin: false, then: null };
    fade(box, 0, 220);
    var going = stay.map(function (n, i) { return i; }).filter(function (i) { return i !== last; })
      .sort(function (a, b) { return stay[a] - stay[b] || (a * 97) % 229 - (b * 97) % 229; });
    var gone = 0, total = going.length;
    said.textContent = shade(total + 1);
    here.stop = tween(1700, function (t) {
      while (gone < Math.round(t * total)) dots.children[going[gone++]].className = "";
      said.textContent = t === 1 ? "One left." : shade(total + 1 - gone);
      if (t === 1) setTimeout(function () { here.thin = true; box.classList.add("one"); lift(here); }, 380);
    });
    function skip() { here.thin = true; here.quick = true; lift(here); }
    box.addEventListener("pointerdown", skip);
    here.key = function () { skip(); };
    document.addEventListener("keydown", here.key);
    here.end = setTimeout(function () { here.thin = true; here.then = here.then || function () {}; lift(here); }, 8000);
  }
  function lift(here) {   // once the dots are down to one and the result is ready underneath
    if (here !== curtain || !here.thin || !here.then) return;
    var then = here.then, dot = here.box.querySelector(".last").getBoundingClientRect();
    if (here.quick || !ok()) { clear(); then(); return; }
    here.then = null;
    var ink = document.createElement("span"), size = dot.width;
    var reach = 2.2 * Math.hypot(root.innerWidth, root.innerHeight) / size;
    ink.style.cssText = "left:" + dot.left + "px;top:" + dot.top + "px;width:" + size + "px;height:" + size + "px";
    here.box.append(ink);
    ink.animate([{ transform: "scale(1)", backgroundColor: "#1b468f" }, { transform: "scale(" + reach + ")", backgroundColor: "#bfd8ea" }], { duration: 560, easing: "cubic-bezier(.6, 0, .3, 1)", fill: "forwards" });
    setTimeout(function () {
      if (here !== curtain) return;
      var box = here.box; curtain = null; tidy(here);
      box.classList.add("open"); run(box, [{ opacity: 1 }, { opacity: 0 }], 260); setTimeout(function () { box.remove(); }, 250);
      then();
    }, 540);
  }
  function tidy(here) { document.removeEventListener("keydown", here.key); clearTimeout(here.end); if (here.stop) here.stop(); }
  function open(then) {
    if (!curtain) { then(); return; }
    curtain.then = then; lift(curtain);
  }
  function clear() { if (curtain) { tidy(curtain); curtain.box.remove(); curtain = null; } }

  root.MOTION = { ok: ok, run: run, rise: rise, fade: fade, shake: shake, press: press, ghost: ghost, flip: flip, tween: tween,
    hold: hold, watch: watch, stage: stage, draw: draw, narrow: narrow, open: open, clear: clear, SPRING: SPRING };
})(window);
