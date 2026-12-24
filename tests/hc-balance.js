// node tests/hc-balance.js [試合数] [割合,追うときの割合] [段階の個数3つ] [1手のms,...] で走る（例：300 0.05,0.08 6,12,18 2500,3000。省いた分は本番の数値）、HC の作戦のバランス確認（logic.js だけを使う）
// 1 手の所要時間を一定として 48 秒ぶん（前半 24 秒＋後半 24 秒）遊ばせる。ブースト中は本番と同じく試合時間が進まない。クイズの得点は含めない。
"use strict";
var L = require("../js/logic.js");
var A = process.argv.slice(2), GAMES = +A[0] || 300;
function nums(s) { return s ? s.split(",").map(Number) : null; }
if (A[1]) { L.HC_RATE = nums(A[1])[0]; L.HC_RATE_CHASE = nums(A[1])[1]; }          // 調整案を試すとき（この実行の中だけ）
if (A[2]) nums(A[2]).forEach(function (n, i) { L.HC_STEPS[i].at = n; });
var MS = nums(A[3]) || [2000, 2500, 3000];

/** いちばん長い道（探す手数に上限あり）。prefer：HC 1 個を何個ぶんに数えるか、cap：1 列の長さの上限 */
function bestPath(g, prefer, cap) {
  var best = null, bestV = -1;
  for (var r = 0; r < g.length; r++) for (var c = 0; c < g[0].length; c++) {
    if (!L.isFace(g[r][c])) continue;
    var budget = 700;
    (function walk(path, hc) {
      var v = path.length + hc * prefer;
      if (path.length >= L.MIN_CHAIN && v > bestV) { bestV = v; best = path.slice(); }
      if (path.length >= cap) return;
      var p = path[path.length - 1];
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
        if (budget <= 0 || (!dr && !dc)) continue;
        var q = { r: p.r + dr, c: p.c + dc };
        if (path.length > 1 && q.r === path[path.length - 2].r && q.c === path[path.length - 2].c) continue;   // 戻る動きは除く
        var np = L.extendPath(g, path, q);
        if (np.length > path.length) { budget--; walk(np, hc + (L.isHC(g[q.r][q.c]) ? 1 : 0)); }
      }
    })([{ r: r, c: c }], L.isHC(g[r][c]) ? 1 : 0);
  }
  return best;
}

function play(rng, o) {
  function rate() { return o.hc ? L.hcRate(half, L.compareBest(score, o.best || 0, null, t)) : 0; }
  var score = 0, hc = 0, combo = 0, last = null, gauge = 0, clock = 0, t = 0, feverLeft = 0, half = 1, reach = [null, null, null];
  var g = L.newBoard(rng, L.SLOTS, null, null, rate());
  while (t < 2 * L.HALF_MS) {
    // 1 手ぶんの時間（ブースト中は試合時間が止まる）
    clock += o.ms;
    var stop = Math.min(feverLeft, o.ms); feverLeft -= stop; t += o.ms - stop;
    if (half === 1 && t >= L.HALF_MS) { half = 2; last = null; }
    var ball = null;
    g.forEach(function (row, r) { row.forEach(function (c, k) { if (L.isBall(c) && (!ball || c.big)) ball = { r: r, c: k }; }); });
    combo = L.nextCombo(combo, last, clock); last = clock;
    var n = 0, k = 0, base;
    if (ball) {
      var ex = L.explodeBall(g, ball); base = L.ballPoints(ex);
      ex.waves.forEach(function (w) { w.faces.forEach(function (f) { n++; if (L.isHC(f.cell)) k++; }); });
    } else {
      var res = L.clearChain(g, bestPath(g, o.prefer, o.cap || 99), rng); base = L.chainPoints(res.n); n = res.n; k = res.hc;
    }
    var mv = L.scoreMove(hc, k, base, { combo: combo, fever: feverLeft > 0, buzzer: !ball && t >= 2 * L.HALF_MS });
    score += mv.points; hc = mv.hc;
    if (mv.up) for (var i = 0; i < mv.up.level; i++) if (reach[i] === null) reach[i] = t;
    if (feverLeft <= 0) { gauge += n; if (gauge >= L.FEVER_MAX) { gauge = 0; feverLeft = L.FEVER_TIME; } }
    L.applyGravity(g); L.refill(g, rng, L.SLOTS, 0.3, rate()); L.ensureMove(g, rng, L.SLOTS);
  }
  return { score: score, hc: hc, level: L.hcStep(hc).level, reach: reach };
}

function run(o) {
  var all = []; for (var i = 0; i < GAMES; i++) all.push(play(L.rng(1000 + i), o));
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : NaN; }
  var dist = [0, 0, 0, 0]; all.forEach(function (a) { dist[a.level]++; });
  return { score: avg(all.map(function (a) { return a.score; })), hc: avg(all.map(function (a) { return a.hc; })),
    dist: dist.map(function (d) { return Math.round(d / GAMES * 100) + "%"; }).join(" / "),
    reach: [0, 1, 2].map(function (i) { var x = avg(all.filter(function (a) { return a.reach[i] !== null; }).map(function (a) { return a.reach[i] / 1000; })); return isNaN(x) ? "−" : x.toFixed(0) + "秒"; }).join(" / ") };
}
var PLAYERS = [["長い列を優先", { prefer: 0 }], ["HC を含む列を優先", { prefer: 3 }], ["ふつうの人の目安（1 列 5 個まで）", { prefer: 0, cap: 5 }], ["同・HC を意識して集める", { prefer: 3, cap: 5 }]];
console.log("各 " + GAMES + " 試合。割合は最終倍率 ×1 / ×1.2 / ×1.5 / ×2.0、時刻は ×1.2 / ×1.5 / ×2.0 に届いた試合の平均");
MS.forEach(function (ms) {
  console.log("\n1 手 " + ms / 1000 + " 秒");
  PLAYERS.forEach(function (p) {
    var o = { ms: ms, prefer: p[1].prefer, cap: p[1].cap };
    var off = run(o); o.hc = true; var on = run(o); o.best = on.score * 1.15; var chase = run(o);   // 平均の 1.15 倍を自己ベストとする
    console.log("  " + p[0] + "\n    HC なし           平均 " + Math.round(off.score).toLocaleString());
    [["HC あり           ", on], ["HC あり・ベスト追い", chase]].forEach(function (x) {
      console.log("    " + x[0] + " 平均 " + Math.round(x[1].score).toLocaleString() + "（" + ((x[1].score / off.score - 1) * 100).toFixed(0) + "%増）HC " + x[1].hc.toFixed(1) + " 個  割合 " + x[1].dist + "  時刻 " + x[1].reach);
    });
  });
});
