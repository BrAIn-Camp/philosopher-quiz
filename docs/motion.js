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
  function turns(list) { return list.map(function (d) { return { transform: "rotate(" + d + "deg)" }; }); }
  // Each of the three buttons behaves like its answer: one hangs loose, one teeters, one comes down like a stamp.
  function press(node, firm, colour, page) {
    run(node, [{ backgroundColor: colour, color: "#fff" }, { backgroundColor: colour, color: "#fff", offset: 0.3 }, {}], 520);
    if (firm === 1) run(node, turns([0, 9, -6, 4, -2, 0]).map(function (f) { f.transformOrigin = "12% 0"; return f; }), 780, 0, "ease-in-out");
    if (firm === 2) run(node, turns([0, -5, 5, -3, 2, 0]), 640, 0, "ease-in-out");
    if (firm === 3) { run(node, [{ transform: "scale(1.22)" }, { transform: "scale(.95)", offset: 0.4 }, { transform: "none" }], 300, 0, "ease-in"); run(page, [{ transform: "none" }, { transform: "translateY(4px)" }, { transform: "translateY(-1px)" }, { transform: "none" }], 240, 110, "ease-out"); }
  }

  // Text that soaks in word by word, like ink. The words go back to plain text afterwards.
  function soak(node, wait, step) {
    if (!node || !ok()) return;
    var walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), texts = [], n = 0;
    while (walk.nextNode()) texts.push(walk.currentNode);
    texts.forEach(function (t) {
      var hold = document.createElement("span");
      t.data.split(/(\s+)/).forEach(function (word) {
        if (!word.trim()) { hold.append(word); return; }
        var w = document.createElement("span"); w.textContent = word; hold.append(w);
        run(w, [{ opacity: 0, filter: "blur(9px)" }, { opacity: 0.75, filter: "blur(2px)", offset: 0.45 }, { opacity: 1, filter: "blur(0)" }], 560, wait + n++ * step, "ease-out");
      });
      t.replaceWith(hold);
      setTimeout(function () { if (hold.isConnected) hold.replaceWith(t); }, wait + n * step + 600);
    });
  }

  // A pen line through or under a statement; it runs on from one line of text to the next.
  function stroke(ink, a, back, ms) {
    if (!ink || !a) return null;
    var thick = 1 + Math.abs(a) * 1.6, colour = a < 0 ? "#a61c35" : "#1b468f";
    ink.style.backgroundImage = "linear-gradient(" + colour + "," + colour + ")";
    ink.style.backgroundRepeat = "no-repeat"; ink.style.backgroundPosition = "0 " + (a < 0 ? "58%" : "96%");
    var from = { backgroundSize: "0% " + thick + "px" }, to = { backgroundSize: "100% " + thick + "px" };
    var go = ink.animate(back ? [to, from] : [from, to], { duration: ms, easing: "cubic-bezier(.5, 0, .3, 1)", fill: "both" });
    if (back) setTimeout(function () { go.cancel(); ink.style.background = ""; }, ms);
    return go;
  }

  // Lets a copy of the old statement be marked and lifted off while the new one, already in place, arrives.
  function ghost(node, a) {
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
      var drawn = a ? 230 : 0;
      stroke(copy.querySelector(".ink"), a, false, drawn);
      copy.animate([{ opacity: 1, transform: "none", filter: "blur(0)" }, { opacity: 0, transform: a < 0 ? "translateY(26px) rotate(1.2deg)" : "translateY(-26px)", filter: "blur(5px)" }], { duration: 210, delay: drawn, easing: "ease-in", fill: "both" });
      setTimeout(function () { copy.remove(); }, drawn + 210);
    };
  }

  /* ---------- the cover of the book ---------- */

  // A copy of the cover as it stands. It keeps its ids so its styles hold; it comes after the real page, which is found first.
  function leaf() {
    if (!ok()) return null;
    var page = document.createElement("div"), copy = document.querySelector("main").cloneNode(true);
    page.id = "leaf"; page.className = "cover"; page.inert = true;
    page.setAttribute("aria-hidden", "true");
    page.style.width = document.documentElement.clientWidth + "px";
    copy.style.transform = "translateY(" + -root.scrollY + "px)";
    copy.querySelectorAll("svg.off").forEach(function (old) { old.remove(); });   // ink already on its way out
    page.append(copy);
    return page;
  }
  function swing(page, shut) {
    if (!page) return;
    var open = { transform: "perspective(2400px) rotateY(-104deg)" }, flat = { transform: "perspective(2400px) rotateY(0deg)" }, ms = shut ? 720 : 900;
    var under = document.createElement("div"); under.id = "under"; under.className = shut ? "shut" : "";
    document.body.append(under, page);
    page.animate(shut ? [open, flat] : [flat, open], { duration: ms, easing: "cubic-bezier(.45, .05, .25, 1)", fill: "both" });
    under.animate(shut ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 0.35 }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "both" });
    setTimeout(function () { page.remove(); under.remove(); }, ms);
  }

  // Runs step(0..1) evenly over ms, and always ends on step(1), even if the tab is put away halfway.
  function clock(ms, step) {
    if (!ok()) { step(1); return function () {}; }
    var start = performance.now(), live = true;
    function frame(now) {
      if (!live) return;
      var t = Math.min(1, Math.max(0, (now - start) / ms));
      if (t === 1) live = false;
      step(t);
      if (live) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    setTimeout(function () { if (live) { live = false; step(1); } }, ms + 150);
    return function () { live = false; };
  }
  function tween(ms, step) { return clock(ms, function (t) { step(1 - Math.pow(1 - t, 3)); }); }

  /* ---------- pen strokes in the answer boxes ---------- */

  // Fills a box the way you would on paper: one pen line, back and forth.
  function scribble(box, on, wait) {
    var old = box.querySelector("svg");
    if (!on) {
      if (!old) return;
      if (!ok()) { old.remove(); return; }
      old.setAttribute("class", "off"); run(old, [{ opacity: 1 }, { opacity: 0 }], 200);
      setTimeout(function () { old.remove(); }, 190);
      return;
    }
    if (old && old.getAttribute("class") !== "off") return;
    if (old) old.remove();
    var w = box.clientWidth, h = box.clientHeight, ns = "http://www.w3.org/2000/svg";
    var gap = Math.max(4.2, Math.min(6.4, w / 9)), lean = Math.min(h * 0.45, 30), left = box.parentNode.classList.contains("no"), d = "", up = false;
    for (var x = -lean - gap; x < w + gap; x += gap * 0.52) {   // slanted strokes, never quite the same length, running away from the middle
      var at = (up ? x + lean : x) + (Math.random() - 0.5) * gap * 0.5, y = up ? Math.random() * 3.5 - 1 : h - Math.random() * 3.5 + 1;
      d += (d ? "L" : "M") + (left ? w - at : at).toFixed(1) + " " + y.toFixed(1);
      up = !up;
    }
    var pic = document.createElementNS(ns, "svg"), line = document.createElementNS(ns, "path");
    pic.setAttribute("viewBox", "0 0 " + w + " " + h); pic.setAttribute("aria-hidden", "true");
    line.setAttribute("d", d); line.setAttribute("pathLength", 1); line.style.strokeWidth = gap * 0.8;
    pic.append(line); box.append(pic);
    run(line, [{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], 300 + w * 1.6, wait || 0, "cubic-bezier(.35, 0, .4, 1)");
  }

  // The boxes lift under the pointer like keys, the nearest one most.
  function keys(scale) {
    var boxes = Array.from(scale.querySelectorAll("i"));
    function set(at) { boxes.forEach(function (b, i) { b.style.setProperty("--up", at === null ? 0 : Math.max(0, 1 - Math.abs(i + 0.5 - at) / 2.2).toFixed(3)); }); }
    scale.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") return;
      var r = scale.getBoundingClientRect();
      scale.classList.add("awake"); set((e.clientX - r.left) / r.width * boxes.length);
    });
    scale.addEventListener("pointerleave", function () { set(null); });
    scale.addEventListener("change", function () { scale.classList.add("awake"); });
  }

  // Those just ruled out drop off the field, and are gone before they reach the words under it.
  function drop(dots) {
    dots.forEach(function (c, i) {
      var room = c.ownerSVGElement.viewBox.baseVal.height - c.getAttribute("cy") - 4, far = Math.min(90 + (i * 53) % 70, room), side = (i * 37) % 41 - 20;
      run(c, [{ transform: "none", fill: "#16202e", r: "5px", opacity: 1 }, { transform: "translate(" + side * 0.3 + "px,-9px)", fill: "#16202e", r: "5px", opacity: 1, offset: 0.2, easing: "cubic-bezier(.5, 0, 1, .6)" },
        { transform: "translate(" + side + "px," + far + "px)", fill: "#16202e", r: "4px", opacity: 0, offset: 0.85 }, { transform: "none", r: "0px", opacity: 0, offset: 0.86 }, { transform: "none", opacity: 1 }], 900, (i * 97) % 229 * 1.6, "linear");
    });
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

  /* ---------- portraits made of dots ---------- */

  // Reads the picture as a halftone, sends its dots out from one point to their places, then lets the real
  // print come up through them. from: that point in the window. light: white dots for the bright parts, on red.
  function halftone(img, front, from, light) {
    var at = img.getBoundingClientRect(), base = front.getBoundingClientRect(), dense = Math.min(2, root.devicePixelRatio || 1);
    var cols = Math.max(38, Math.min(66, Math.round(at.width / 4.6))), rows = Math.round(cols * at.height / at.width), cell = at.width / cols;
    var small = document.createElement("canvas"); small.width = cols; small.height = rows;
    var pen = small.getContext("2d"); pen.drawImage(img, 0, 0, cols, rows);
    var tone = pen.getImageData(0, 0, cols, rows).data, dots = [];
    var ox = (from ? from.x : at.left + at.width / 2) - base.left, oy = (from ? from.y : at.top + at.height / 2) - base.top;
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var v = tone[(r * cols + c) * 4] / 255, size = Math.sqrt(light ? v : 1 - v) * cell * 0.62;
      if (size < cell * 0.12) continue;
      var x = at.left - base.left + (c + 0.5 + (r % 2 ? 0.25 : -0.25)) * cell, y = at.top - base.top + (r + 0.5) * cell;
      var far = Math.hypot(x - ox, y - oy) || 1, luck = Math.random();
      dots.push([x, y, size, luck * 0.32 + 0.1 * r / rows, (luck - 0.5) * Math.min(260, far * 0.9 + 60), (x - ox) / far, (y - oy) / far]);
    }
    var sheet = document.createElement("canvas"), g = sheet.getContext("2d"), w = front.clientWidth, h = front.clientHeight;
    sheet.className = "dots"; sheet.width = w * dense; sheet.height = h * dense; sheet.setAttribute("aria-hidden", "true");
    front.append(sheet);
    g.fillStyle = light ? "#fff" : "#16202e";
    clock(1500, function (t) {
      g.setTransform(dense, 0, 0, dense, 0, 0); g.clearRect(0, 0, w, h); g.beginPath();
      for (var i = 0; i < dots.length; i++) {
        var d = dots[i], u = Math.min(1, Math.max(0, (t - d[3]) / 0.58));
        if (!u) continue;
        var e = 1 - Math.pow(1 - u, 4), curl = Math.sin(Math.PI * e) * d[4];
        var px = ox + (d[0] - ox) * e - d[6] * curl, py = oy + (d[1] - oy) * e + d[5] * curl, s = d[2] * (0.45 + 0.55 * e);
        g.moveTo(px + s, py); g.arc(px, py, s, 0, 6.2832);
      }
      g.fill();
    });
    sheet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 650, delay: 1500, fill: "forwards" });
    setTimeout(function () { sheet.remove(); }, 2160);
  }

  function band(node) {   // one of the two full-width portraits
    var img = node.querySelector("figure img"), red = node.classList.contains("red");
    node.querySelectorAll("h1, h2").forEach(function (h) {
      run(h, [{ opacity: 0, filter: "blur(10px)", clipPath: "inset(-10% 100% -20% -2%)" }, { opacity: 1, filter: "blur(0)", clipPath: "inset(-10% -2% -20% -2%)" }], 1100, 150, "cubic-bezier(.4, 0, .2, 1)");
    });
    node.querySelectorAll(".lead").forEach(function (p, i) { if (i) soak(p, 500, 16); else rise(p); });
    node.querySelectorAll("dl div").forEach(function (d, i) { rise(d, 900 + i * 110); });
    fade(node.querySelector("figcaption"), 1700);
    if (!img || !ok()) return;
    run(img, [{ opacity: 0 }, { opacity: 1 }], 800, 1350, "ease-in-out");
    img.decode().then(function () { if (img.isConnected) halftone(img, node, node.from, red); }).catch(function () {});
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
    // Landing on the same spot sends out a ring.
    run(li.querySelector(".line.same i"), [{ boxShadow: "0 0 0 0 rgba(27,70,143,.55)" }, { boxShadow: "0 0 0 22px rgba(27,70,143,0)" }], 700, wait + 760, "ease-out");
  }
  function dwindle(node) {   // a full crowd in blue thins out as the number falls, until only the few are left
    rise(node);
    var big = node.querySelector(".big"), last = big.textContent, end = parseFloat(last), places = (last.split(".")[1] || "%").length - 1;
    var crowd = Array.from(node.querySelectorAll(".field circle:not(.one)")), gone = 0;
    if (!ok()) return;
    crowd.sort(function () { return Math.random() - 0.5; }).forEach(function (d) { d.classList.add("here"); });
    clock(2200, function (t) {
      var part = 1 - Math.pow(1 - t, 2), now = 100 * Math.pow(end / 100, part);
      big.textContent = t === 1 ? last : now.toFixed(now >= 10 ? 0 : now >= 1 ? Math.min(1, places) : places) + "%";
      var left = t === 1 ? 0 : crowd.length * now / 100;
      while (gone < crowd.length - left) crowd[gone++].classList.remove("here");
    });
    node.querySelectorAll(".one").forEach(function (d, i) { run(d, [{ transform: "scale(1)" }, { transform: "scale(2.6)" }, { transform: "scale(1)" }], 800, 1900 + i * 25, SPRING); });
  }
  function shelve(li, wait) {   // a book swings round from its spine to face you
    fade(li, wait, 300);
    run(li.querySelector(".volume"), [{ transform: "rotateY(-88deg) translateX(-30px)" }, { transform: "rotateY(-16deg)" }], 1100, wait, "cubic-bezier(.2, 1.2, .4, 1)");
    rise(li.lastElementChild, wait + 220);
  }
  // One person's line on the chart is a string: it is pulled out to its places from the top down, and rings before it settles.
  function pluck(line, from, to, wait, each) {
    var poly = line.querySelector("polyline"), dots = line.querySelectorAll("circle"), n = to.length, ms = 1900, lag = 32;
    var ys = Array.from(dots).map(function (d) { return d.getAttribute("cy"); });
    function set(xs) {
      poly.setAttribute("points", xs.map(function (x, i) { return x.toFixed(1) + "," + ys[i]; }).join(" "));
      xs.forEach(function (x, i) { dots[i].setAttribute("cx", x); });
      if (each) each(xs);
    }
    set(from);
    var stop = null, wake = setTimeout(function () {
      stop = clock(ms, function (t) {
        set(to.map(function (x, i) {
          if (t === 1) return x;
          var s = Math.max(0, (t * ms - i * lag) / 1000);
          return x + (from[i] - x) * Math.exp(-5.2 * s) * Math.cos(15 * s);
        }));
      });
    }, wait || 0);
    return function () { clearTimeout(wake); if (stop) stop(); };
  }
  function chart(pic) {
    pic.querySelectorAll(".marks").forEach(function (m, i) { run(m, [{ opacity: 0, transform: "scaleX(0)", transformOrigin: "50% 0" }, { opacity: 0.6, transform: "none", transformOrigin: "50% 0" }], 800, i * 40); });
    pic.querySelectorAll("text").forEach(function (t, i) { fade(t, i * 22); });
    pic.querySelectorAll(".lay").forEach(function (g, i) {
      var to = Array.from(g.querySelectorAll("circle")).map(function (d) { return Number(d.getAttribute("cx")); }), mid = pic.viewBox.baseVal.width / 2;
      fade(g, 350 + i * 330, 260);
      pluck(g, to.map(function () { return mid; }), to, 420 + i * 330);
    });
  }
  function card(canvas) {   // dealt onto the page, and it leans toward the pointer afterwards
    run(canvas, [{ opacity: 0, transform: "translate(-90px, 120px) rotate(-19deg)" }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: "none" }], 1000, 0, "cubic-bezier(.2, 1.25, .4, 1)");
  }
  function lean(node) {
    node.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse" || !ok()) return;
      var r = node.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      node.style.transform = "perspective(900px) rotateY(" + x * 16 + "deg) rotateX(" + y * -12 + "deg) scale(1.02)";
      node.style.boxShadow = -x * 26 + "px " + (14 - y * 20) + "px 34px rgba(22,32,46,.22)";
    });
    node.addEventListener("pointerleave", function () { node.style.transform = node.style.boxShadow = ""; });
  }

  // On the cover, a name you point at (or tap) shows its face.
  function peek(list, source) {
    var img = document.createElement("img"), x = 0, y = 0, tx = 0, ty = 0, live = false, timer;
    img.id = "peek"; img.alt = ""; img.setAttribute("aria-hidden", "true"); document.body.append(img);
    function follow() { if (!live) return; x += (tx - x) * 0.18; y += (ty - y) * 0.18; img.style.translate = x + "px " + y + "px"; img.style.rotate = Math.max(-9, Math.min(9, (tx - x) * 0.12)) + "deg"; requestAnimationFrame(follow); }
    function place(e) { tx = Math.min(root.innerWidth - 150, Math.max(8, e.clientX + 22)); ty = Math.max(8, Math.min(root.innerHeight - 190, e.clientY - 190)); }
    function hide() { live = false; img.className = ""; }
    function show(e) {
      var src = e.target.closest && e.target.closest("span") && source(e.target.closest("span"));
      if (!src || !ok()) { hide(); return; }
      clearTimeout(timer); place(e);
      if (img.getAttribute("src") !== src) img.src = src;
      if (!live) { x = tx; y = ty + 24; live = true; follow(); }
      img.className = "on";
      if (e.pointerType !== "mouse") timer = setTimeout(hide, 1700);
    }
    list.addEventListener("pointerover", function (e) { if (e.pointerType === "mouse") show(e); });
    list.addEventListener("pointermove", place);
    list.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });
    list.addEventListener("click", show);
    root.addEventListener("scroll", hide, { passive: true });
  }

  // Sets a finished results page ready to arrive. Returns the function that starts it.
  function stage(page) {
    var first = page.querySelector(".front");
    if (first) hold(first, band);
    page.querySelectorAll(".front.red").forEach(function (n) { hold(n, wipe); });
    page.querySelectorAll(".rare").forEach(function (n) { hold(n, dwindle); });
    page.querySelectorAll(".points li").forEach(function (n) { hold(n, point); });
    page.querySelectorAll(".books li").forEach(function (n, i) { hold(n, shelve, i % 2 * 160); });
    page.querySelectorAll(".chart").forEach(function (n) { hold(n, chart); });
    page.querySelectorAll(".near button").forEach(function (n, i) { hold(n, rise, i * 70); });
    page.querySelectorAll(".share canvas").forEach(function (n) { hold(n, card); });
    page.querySelectorAll(".split h2, .split p:not(li p), .profile > h2, .profile > h3, .profile > .lead, .key, .finder, .share > div, .after > *, .row.wide, h1.small, .small ~ *")
      .forEach(function (n) { if (!n.closest(".hold")) hold(n, rise); });
    return function (from) { if (first) first.from = from; watch(page); };
  }

  /* ---------- the field narrowing to one ---------- */

  // Between the last answer and the result the whole quiz plays back: everyone starts in, they drop away in the
  // order the answers ruled them out (stay: how many answers each one lasted), and the last dot floods the page
  // with the blue the result is printed on. A tap or a key skips it.
  var curtain = null;
  function narrow(stay, last, shade) {
    clear();
    if (!ok()) return;
    var box = document.createElement("div"), sheet = document.createElement("canvas"), said = document.createElement("b");
    box.id = "curtain"; box.setAttribute("aria-hidden", "true");
    box.append(sheet, said); document.body.append(box);
    var W = box.clientWidth, H = box.clientHeight, dense = Math.min(2, root.devicePixelRatio || 1), g = sheet.getContext("2d");
    sheet.width = W * dense; sheet.height = H * dense; g.scale(dense, dense);
    var cell = Math.min(W * 0.88, 560) / 25, rows = Math.ceil(stay.length / 25), left = (W - cell * 25) / 2, top = H * 0.42 - cell * rows / 2;
    said.style.top = top + cell * rows + 30 + "px";
    var here = curtain = { box: box, thin: false, then: null, at: { x: W / 2, y: H * 0.42, r: cell * 0.36 } };
    var dots = stay.map(function (n, i) { return { x: left + (i % 25 + 0.5) * cell, y: top + (Math.floor(i / 25) + 0.5) * cell, r: cell * 0.36, vx: 0, vy: 0, off: false }; });
    var going = stay.map(function (n, i) { return i; }).filter(function (i) { return i !== last; })
      .sort(function (a, b) { return stay[a] - stay[b] || (a * 97) % 229 - (b * 97) % 229; });
    var gone = 0, total = going.length, before = performance.now(), home = null;
    fade(box, 0, 220);
    said.textContent = shade(total + 1);
    (function frame(now) {
      if (here !== curtain) return;
      var dt = Math.min(0.034, Math.max(0, (now || before) - before) / 1000); before = now || before;
      g.clearRect(0, 0, W, H); g.fillStyle = "#16202e"; g.beginPath();
      dots.forEach(function (d, i) {
        if (i === last) return;
        if (d.off) { d.vy += 2300 * dt; d.x += d.vx * dt; d.y += d.vy * dt; if (d.y > H + 20) return; }
        g.moveTo(d.x + d.r, d.y); g.arc(d.x, d.y, d.r, 0, 6.2832);
      });
      g.fill();
      var one = dots[last];   // the one that stays drifts to the middle and swells
      if (home) { var u = Math.min(1, (before - home.t) / 520), e = 1 - Math.pow(1 - u, 3);
        one.x = home.x + (here.at.x - home.x) * e; one.y = home.y + (here.at.y - home.y) * e; one.r = cell * 0.36 * (1 + 1.4 * e); here.at.r = one.r; g.fillStyle = "#1b468f"; }
      g.beginPath(); g.arc(one.x, one.y, one.r, 0, 6.2832); g.fill();
      requestAnimationFrame(frame);
    })();
    here.stop = clock(1900, function (t) {
      var part = 1 - Math.pow(1 - t, 2.4);
      while (gone < Math.round(part * total)) { var d = dots[going[gone++]]; d.off = true; d.vx = (Math.random() - 0.5) * 260; d.vy = -120 - Math.random() * 260; }
      said.textContent = t === 1 ? "One left." : shade(total + 1 - gone);
      if (t === 1) { home = { x: dots[last].x, y: dots[last].y, t: performance.now() }; setTimeout(function () { here.thin = true; lift(here); }, 640); }
    });
    function skip() { here.thin = true; here.quick = true; lift(here); }
    box.addEventListener("pointerdown", skip);
    here.key = function () { skip(); };
    document.addEventListener("keydown", here.key);
    here.end = setTimeout(function () { here.thin = true; here.then = here.then || function () {}; lift(here); }, 8000);
  }
  function lift(here) {   // once there is one left and the result is ready underneath
    if (here !== curtain || !here.thin || !here.then) return;
    var then = here.then, at = here.at;
    if (here.quick || !ok()) { clear(); then(at); return; }
    here.then = null;
    var ink = document.createElement("span"), reach = 1.1 * Math.hypot(root.innerWidth, root.innerHeight) / at.r;
    ink.style.cssText = "left:" + (at.x - at.r) + "px;top:" + (at.y - at.r) + "px;width:" + 2 * at.r + "px;height:" + 2 * at.r + "px";
    here.box.append(ink);
    ink.animate([{ transform: "scale(1)", backgroundColor: "#1b468f" }, { transform: "scale(.7)", backgroundColor: "#1b468f", offset: 0.22 }, { transform: "scale(" + reach + ")", backgroundColor: "#bfd8ea" }], { duration: 640, easing: "cubic-bezier(.6, 0, .3, 1)", fill: "forwards" });
    setTimeout(function () {
      if (here !== curtain) return;
      var box = here.box; curtain = null; tidy(here);
      box.classList.add("open"); run(box, [{ opacity: 1 }, { opacity: 0 }], 260); setTimeout(function () { box.remove(); }, 250);
      then(at);
    }, 620);
  }
  function tidy(here) { document.removeEventListener("keydown", here.key); clearTimeout(here.end); if (here.stop) here.stop(); }
  function open(then) {
    if (!curtain) { then(); return; }
    curtain.then = then; lift(curtain);
  }
  function clear() { if (curtain) { tidy(curtain); curtain.box.remove(); curtain = null; } }

  root.MOTION = { run: run, rise: rise, fade: fade, shake: shake, press: press, soak: soak, stroke: stroke, ghost: ghost, leaf: leaf, swing: swing,
    tween: tween, scribble: scribble, keys: keys, drop: drop, hold: hold, watch: watch, stage: stage, pluck: pluck, lean: lean, peek: peek,
    narrow: narrow, open: open, clear: clear, ok: ok, SPRING: SPRING };
})(window);
