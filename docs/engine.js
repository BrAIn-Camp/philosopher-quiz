/* Matching engine. No DOM access, so tools/simulate.mjs can run it in Node.
 *
 * Every philosopher is a point in a space with one axis per statement (-3..3).
 * Each answer is scored as evidence: how much likelier is this answer from
 * someone who thinks like philosopher P than from the pool in general? Summing
 * the log of that ratio gives each philosopher a running score. A philosopher
 * with no known position on a statement neither gains nor loses, so narrow
 * thinkers cannot win on silence.
 */
(function (root) {
  "use strict";

  var ANSWERS = [-3, -2, -1, 0, 1, 2, 3];
  var WEIGHT = { 1: 0.5, 2: 1, 3: 1.7 };   // how firmly the person holds the answer
  var SIGMA = { 1: 1.75, 2: 1.4, 3: 1.2 }; // spread by confidence in the philosopher's position
  var STRAY = 0.07;    // share of answers that say nothing about anyone (slips, misreadings)
  var CAUTION = 0.8;   // statements overlap, so count each one as a little less than independent
  var OPPOSED = 0.5;   // how far to correct for philosophers who disagree with nearly everyone
  var MIN_ASKED = 15;
  var MAX_ASKED = 40;
  var MIN_SHARED = 11; // never settle early on someone you've barely been compared with
  var SURE = 0.7;

  function cellProbs(mean, sigma) {
    var p = [], sum = 0, i;
    for (i = 0; i < 7; i++) {
      var z = (ANSWERS[i] - mean) / sigma;
      p.push(Math.exp(-0.5 * z * z));
      sum += p[i];
    }
    for (i = 0; i < 7; i++) p[i] = (1 - STRAY) * p[i] / sum + STRAY / 7;
    return p;
  }

  function createEngine(data) {
    var Q = data.questions, P = data.people;
    var nq = Q.length, np = P.length;
    var probs = [];      // probs[q][p] -> 7 probabilities, or null when no position
    var pool = [];       // pool[q] -> 7 probabilities for the pool as a whole
    var cache = {};
    var contrast = Q.map(function (x) { return /, not |\bnot\b.*\bbut\b/.test(x.t); });

    for (var q = 0; q < nq; q++) {
      var row = [], mix = [0, 0, 0, 0, 0, 0, 0], known = 0;
      for (var p = 0; p < np; p++) {
        var s = P[p].s[q];
        if (s === null) { row.push(null); continue; }
        var key = s + "/" + P[p].c[q];
        var cell = cache[key] || (cache[key] = cellProbs(s, SIGMA[P[p].c[q]]));
        row.push(cell);
        known++;
        for (var k = 0; k < 7; k++) mix[k] += cell[k];
      }
      // Two uniform pseudo-philosophers keep lopsided statements from being over-read.
      for (k = 0; k < 7; k++) mix[k] = (mix[k] + 2 / 7) / (known + 2);
      probs.push(row);
      pool.push(mix);
    }

    // answers: [{q: index, a: -3..3, w: 1..3}]; entries with a === null are skips.
    function given(answers) {
      return answers.filter(function (x) { return x.a !== null; });
    }

    function evidence(answers) {
      var score = new Array(np).fill(0);
      given(answers).forEach(function (x) {
        var k = x.a + 3, base = Math.log(pool[x.q][k]), w = WEIGHT[x.w];
        for (var p = 0; p < np; p++) {
          var cell = probs[x.q][p];
          if (cell) score[p] += w * (Math.log(cell[k]) - base);
        }
      });
      return score;
    }

    function posterior(answers) {
      var score = evidence(answers), top = Math.max.apply(null, score), sum = 0;
      var out = score.map(function (s) { var e = Math.exp(CAUTION * (s - top)); sum += e; return e; });
      return out.map(function (e) { return e / sum; });
    }

    // Expected information about "which philosopher" from asking statement q.
    function gain(q, post) {
      var mix = [0, 0, 0, 0, 0, 0, 0], within = 0, k, p;
      for (p = 0; p < np; p++) {
        if (post[p] < 1e-5) continue;
        var cell = probs[q][p] || pool[q];
        for (k = 0; k < 7; k++) {
          mix[k] += post[p] * cell[k];
          within -= post[p] * cell[k] * Math.log(cell[k]);
        }
      }
      var total = 0;
      for (k = 0; k < 7; k++) if (mix[k] > 0) total -= mix[k] * Math.log(mix[k]);
      return total - within;
    }

    function nextQuestion(answers, random) {
      random = random || Math.random;
      var seen = {}, perArea = {};
      answers.forEach(function (x) {
        seen[x.q] = true;
        perArea[Q[x.q].d] = (perArea[Q[x.q].d] || 0) + 1;
      });
      if (!answers.length) {
        var open = data.openers;
        return open[Math.floor(random() * open.length)];
      }
      var post = posterior(answers);
      var before = answers[answers.length - 1].q, last = Q[before].d;
      var ranked = [];
      for (var q = 0; q < nq; q++) {
        if (seen[q]) continue;
        var g = gain(q, post);
        g /= 1 + 0.3 * (perArea[Q[q].d] || 0);   // spread across areas of life
        if (Q[q].d === last) g *= 0.6;           // and avoid two in a row on one theme
        if (contrast[q] && contrast[before]) g *= 0.6; // nor two "this, not that" statements
        ranked.push([g, q]);
      }
      if (!ranked.length) return null;
      ranked.sort(function (a, b) { return b[0] - a[0]; });
      // Pick among near-equals so that a second sitting is not a replay of the first.
      var close = ranked.filter(function (r) { return r[0] >= 0.9 * ranked[0][0]; }).slice(0, 4);
      return close[Math.floor(random() * close.length)][1];
    }

    function isDone(answers, target) {
      var n = given(answers).length;
      if (target) return n >= target || answers.length >= nq;
      if (answers.length >= nq || n >= MAX_ASKED) return true;
      if (n < MIN_ASKED) return false;
      var post = posterior(answers), top = Math.max.apply(null, post);
      return top >= SURE && fit(answers, post.indexOf(top)).shared >= MIN_SHARED;
    }

    // Philosophers who still fit: within a factor of 20 of the leader.
    function inRunning(answers) {
      var post = posterior(answers), top = Math.max.apply(null, post);
      return post.map(function (x) { return x >= top / 20; });
    }

    // 100 = same answer on every statement both have a view on; 0 = opposite ends every time.
    function fit(answers, p) {
      var num = 0, den = 0, shared = 0;
      given(answers).forEach(function (x) {
        var s = P[p].s[x.q];
        if (s === null) return;
        var w = WEIGHT[x.w];
        num += w * (1 - Math.abs(x.a - s) / 6);
        den += w;
        shared++;
      });
      return { percent: den ? Math.round(100 * num / den) : 0, shared: shared };
    }

    // The most opposed philosopher: lowest fit, pulled toward the average when the
    // shared ground is small and measured against how that philosopher fits people in general,
    // so that the few with extreme views on everything are not everyone's opposite.
    function furthest(answers) {
      var list = given(answers), best = 0, low = Infinity;
      for (var p = 0; p < np; p++) {
        var num = 0, den = 0, shared = 0;
        for (var i = 0; i < list.length; i++) {
          var x = list[i], s = P[p].s[x.q];
          if (s === null) continue;
          shared++;
          var usual = 0;
          for (var k = 0; k < 7; k++) usual += pool[x.q][k] * Math.abs(ANSWERS[k] - s);
          num += WEIGHT[x.w] * ((OPPOSED * usual) - Math.abs(x.a - s));
          den += WEIGHT[x.w];
        }
        if (shared < list.length / 2) continue;
        var value = num / (den + 5);
        if (value < low) { low = value; best = p; }
      }
      return best;
    }

    function compare(answers, p) {
      var rows = given(answers).filter(function (x) { return P[p].s[x.q] !== null; }).map(function (x) {
        var s = P[p].s[x.q], w = WEIGHT[x.w], gap = Math.abs(x.a - s), c = P[p].c[x.q];
        // Statements the philosopher has a clear, well-sourced view on come first: those have a note.
        var sure = c * c * (c >= 2 && Math.abs(s) >= 2 ? 3 : 1);
        var sameSide = x.a * s > 0;
        return {
          q: x.q, you: x.a, them: s, gap: gap,
          agree: sameSide && gap <= 2 ? w * Math.min(Math.abs(x.a), Math.abs(s)) * (3 - gap) * sure : 0,
          clash: x.a * s < 0 && gap >= 2 ? w * gap * sure : 0
        };
      });
      function best(key) {
        return rows.filter(function (r) { return r[key] > 0; })
          .sort(function (a, b) { return b[key] - a[key]; });
      }
      return { agree: best("agree"), clash: best("clash") };
    }

    // How well each philosopher fits the whole outlook: the answers given, plus an estimate for every statement
    // that wasn't asked. An estimate counts for less, and its likely error counts against the fit.
    function outlook(answers) {
      var e = estimate(answers), noise = data.model.noise;
      return P.map(function (p) {
        var num = 0.7 * 12, den = 12;   // thinkers with few known views are pulled toward an ordinary fit
        for (var q = 0; q < nq; q++) {
          var s = p.s[q];
          if (s === null) continue;
          var gap = Math.abs(e.value[q] - s), w = 1;
          if (!e.said[q]) { gap = Math.sqrt(gap * gap + 0.64 * noise[q]); w = 0.5; }
          num += w * (1 - gap / 6);
          den += w;
        }
        return num / den;
      });
    }

    function standard(list) {
      var mean = list.reduce(function (a, b) { return a + b; }, 0) / list.length;
      var spread = Math.sqrt(list.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / list.length) || 1;
      return list.map(function (x) { return (x - mean) / spread; });
    }

    // The final ranking weighs two things equally: whose views best explain the answers, and who fits the whole outlook.
    function ranking(answers) {
      var score = evidence(answers), top = Math.max.apply(null, score);
      var a = standard(score.map(function (x) { return Math.max(x, top - 30); })), b = standard(outlook(answers));
      return a.map(function (x, i) { return x + b[i]; });
    }

    // The share of philosophers known to take the other side on at least one of these answers.
    function against(rows) {
      return P.filter(function (p) { return rows.some(function (x) { return p.s[x.q] !== null && p.s[x.q] * x.a < 0; }); }).length / np;
    }

    // Three things the person and philosopher p agree on, from three areas, that the fewest others would let pass.
    function rarest(answers, p) {
      var list = given(answers).filter(function (x) { return Math.abs(x.a) >= 1 && P[p].s[x.q] !== null && P[p].s[x.q] * x.a >= 1; });
      var foes = list.map(function (x) { return P.map(function (o) { return o.s[x.q] !== null && o.s[x.q] * x.a < 0; }); });
      var best = null, most = 0;
      for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) for (var k = j + 1; k < list.length; k++) {
        var a = Q[list[i].q].d, b = Q[list[j].q].d, c = Q[list[k].q].d, n = 0;
        if (a === b || b === c || a === c) continue;
        for (var o = 0; o < np; o++) if (foes[i][o] || foes[j][o] || foes[k][o]) n++;
        if (n > most) { most = n; best = [list[i], list[j], list[k]]; }
      }
      return best && { rows: best, share: most / np };
    }

    function result(answers) {
      var score = ranking(answers), post = posterior(answers);
      var order = score.map(function (s, i) { return i; })
        .sort(function (a, b) { return score[b] - score[a]; });
      var match = order[0], opposite = furthest(answers);
      return {
        order: order, match: match, opposite: opposite, sure: post[match], lead: score[match] - score[order[1]],
        matchFit: fit(answers, match), oppositeFit: fit(answers, opposite)
      };
    }

    // The person's view on every statement. Those they haven't seen are filled in from the ones they have,
    // using how answers go together across the whole pool.
    function estimate(answers) {
      var L = data.model.load, mean = data.model.mean, noise = data.model.noise, n = L[0].length, i, j, k;
      var A = [], said = {};
      for (i = 0; i < n; i++) { A.push(new Array(n + 1).fill(0)); A[i][i] = 1; }
      given(answers).forEach(function (x) {
        said[x.q] = true;
        for (i = 0; i < n; i++) {
          var l = L[x.q][i] / noise[x.q];
          for (j = 0; j < n; j++) A[i][j] += l * L[x.q][j];
          A[i][n] += l * (x.a - mean[x.q]);
        }
      });
      for (k = 0; k < n; k++) for (i = 0; i < n; i++) {   // solve A z = b; A is positive definite, so no pivoting
        if (i === k) continue;
        var f = A[i][k] / A[k][k];
        for (j = k; j <= n; j++) A[i][j] -= f * A[k][j];
      }
      var z = A.map(function (row, r) { return row[n] / row[r]; });
      var value = L.map(function (row, q) {
        return Math.max(-3, Math.min(3, row.reduce(function (sum, l, r) { return sum + l * z[r]; }, mean[q])));
      });
      given(answers).forEach(function (x) { value[x.q] = x.a; });
      return { value: value, said: said };
    }

    // Where the person sits on each of the scales, 0 to 1 across the range of the philosophers.
    function profile(answers) {
      var value = estimate(answers).value;
      return data.scales.map(function (s) {
        var v = s.items.reduce(function (sum, it) { return sum + it[1] * value[it[0]]; }, 0) / s.items.length;
        return Math.max(0, Math.min(1, (v - s.lo) / (s.hi - s.lo)));
      });
    }

    return {
      nextQuestion: nextQuestion, isDone: isDone, inRunning: inRunning, posterior: posterior,
      result: result, compare: compare, fit: fit, against: against, rarest: rarest, profile: profile, given: given,
      MIN_ASKED: MIN_ASKED, MAX_ASKED: MAX_ASKED
    };
  }

  root.createEngine = createEngine;
})(typeof globalThis !== "undefined" ? globalThis : this);
