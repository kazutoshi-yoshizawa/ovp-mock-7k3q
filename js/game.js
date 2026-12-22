/* 試合：盤面の描画（Canvas）・なぞり操作・時間・点数・演出 */
(function () {
  "use strict";
  var L = window.Logic;
  // コマの見分け：オレンジ・白・グレー × 実線・二重・点線（黒・グレー・オレンジの世界観に合わせる）
  var SLOT_STYLES = [
    { color: "#ED6D00", kind: "solid", tagBg: "#ED6D00", tagFg: "#fff", tagLine: "#0B0B0C" },
    { color: "#EDEDEF", kind: "solid", tagBg: "#EDEDEF", tagFg: "#111113", tagLine: "#0B0B0C" },
    { color: "#8E8E96", kind: "solid", tagBg: "#6E6E76", tagFg: "#fff", tagLine: "#0B0B0C" },
    { color: "#ED6D00", kind: "double", tagBg: "#111113", tagFg: "#FF9A3C", tagLine: "#ED6D00" },
    { color: "#EDEDEF", kind: "dashed", tagBg: "#111113", tagFg: "#fff", tagLine: "#EDEDEF" }
  ];
  var SLOT_COLORS = SLOT_STYLES.map(function (x) { return x.color; });
  var HALF_MS = 30000;
  var CONFETTI = ["#ED6D00", "#FF9A3C", "#FFC870", "#ffffff", "#8E8E96", "#ED6D00"];

  var G = {
    SLOT_COLORS: SLOT_COLORS, SLOT_STYLES: SLOT_STYLES,
    canvas: null, g: null, dpr: 1, cell: 60, W: 0, H: 0,
    grid: null, lineup: [], rng: null, sprites: [], ballSprites: {},
    st: null, path: [], dragging: false, pointerId: null, lastPt: null, ballTap: null,
    fx: null, clock: 0, timeScale: 1, timers: [], running: false, raf: 0, lastFrame: 0,
    reduce: false, onHalfEnd: null, onClearCall: null, debug: null
  };

  function newState() {
    return {
      half: 1, time: HALF_MS, score: 0, combo: 0, lastClear: null,
      gauge: 0, fever: false, feverLeft: 0, phase: "idle", paused: false,
      resolving: false, timeUp: false, idle: 0, hint: null, hintFor: null,
      maxChain: 0, maxCascade: 0, fevers: 0, clears: 0, perMember: {}, expGain: {}, buzzer: false
    };
  }
  function newFx() { return { dying: [], particles: [], texts: [], ghosts: [], hoop: null, flyers: [], shake: 0, rings: [], shocks: [], waves: [] }; }

  /* ---------- 準備 ---------- */
  G.init = function () {
    G.canvas = document.getElementById("board");
    G.g = G.canvas.getContext("2d");
    G.st = newState(); G.fx = newFx();
    bindInput();
    if (window.ResizeObserver) {
      new ResizeObserver(function () { G.resize(); }).observe(document.getElementById("board-area"));
    }
    window.addEventListener("resize", function () { G.resize(); });
  };

  G.resize = function () {
    var area = document.getElementById("board-area"), scr = document.getElementById("scr-game");
    if (!area || !area.clientWidth || !scr.clientHeight) return;
    // 盤面に使える高さ＝画面の高さ − ほかの部品（盤面は帯とゲージにはさまれて中央に寄る）
    var cs = getComputedStyle(scr), used = 0;
    Array.prototype.forEach.call(scr.children, function (el) {
      if (el === area || el.classList.contains("arena") || el.classList.contains("debug-panel")) return;
      var st = getComputedStyle(el);
      if (st.position === "absolute") return;
      used += el.offsetHeight;   // 余白は auto で中央寄せなので数えない
    });
    used += 16;
    var w = area.clientWidth - 12;
    var h = scr.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - used - 8;
    var cell = Math.floor(Math.min(w / L.COLS, h / L.ROWS));
    cell = Math.max(30, Math.min(cell, 96));
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (cell === G.cell && dpr === G.dpr && G.canvas.width === cell * L.COLS * dpr) return;
    G.cell = cell; G.dpr = dpr;
    G.W = cell * L.COLS; G.H = cell * L.ROWS;
    G.canvas.width = G.W * dpr; G.canvas.height = G.H * dpr;
    G.canvas.style.width = G.W + "px"; G.canvas.style.height = G.H + "px";
    var wrap = document.getElementById("board-wrap");
    wrap.style.width = G.W + "px"; wrap.style.height = G.H + "px";
    area.style.height = (G.H + 8) + "px";
    buildSprites();
  };

  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  /** コマ画像：色つきのふち＋丸い顔＋札 */
  function makeSprite(m, slot) {
    var S = Math.round(G.cell * G.dpr), c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d"), cx = S / 2, cy = S / 2;
    var st = SLOT_STYLES[slot], R = S * 0.46;
    // 顔（写真はそのまま。暗くしない）
    Faces.draw(g, m, cx, cy, R * 0.9);
    // ふち（細め）
    g.strokeStyle = st.color;
    if (st.kind === "double") {
      g.lineWidth = S * 0.022;
      g.beginPath(); g.arc(cx, cy, R * 0.97, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(cx, cy, R * 0.86, 0, Math.PI * 2); g.stroke();
    } else {
      g.lineWidth = S * 0.045;
      if (st.kind === "dashed") g.setLineDash([S * 0.075, S * 0.045]);
      g.beginPath(); g.arc(cx, cy, R * 0.92, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
    }
    // 札
    var text = L.tagText(m), maxW = S * 0.94;
    var fs = Math.round(S * (m.type === "player" ? 0.24 : 0.2));
    g.font = "900 " + fs + "px " + Faces.FONT;
    while (g.measureText(text).width > maxW - S * 0.12 && fs > 8 * G.dpr) { fs--; g.font = "900 " + fs + "px " + Faces.FONT; }
    var tw = Math.min(maxW, g.measureText(text).width + S * 0.16), th = fs * 1.25;
    var tx = cx - tw / 2, ty = S - th - S * 0.005;
    roundRect(g, tx, ty, tw, th, th / 2);
    g.fillStyle = st.tagBg; g.fill();
    g.lineWidth = Math.max(1, S * 0.025); g.strokeStyle = st.tagLine; g.stroke();
    g.fillStyle = st.tagFg; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, cx, ty + th / 2 + fs * 0.05);
    return c;
  }
  /** DOM の丸い顔に、コマと同じふちを付ける */
  G.styleRing = function (el, slot) {
    var st = SLOT_STYLES[slot] || SLOT_STYLES[0];
    if (st.kind === "double") el.style.boxShadow = "0 0 0 2px " + st.color + ", 0 0 0 5px #0B0B0C, 0 0 0 7px " + st.color;
    else if (st.kind === "dashed") { el.style.boxShadow = "none"; el.style.outline = "3px dashed " + st.color; el.style.outlineOffset = "2px"; }
    else el.style.boxShadow = "0 0 0 3px " + st.color;
    return el;
  };
  function makeBallSprite(big) {
    var S = Math.round(G.cell * G.dpr), c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d"), cx = S / 2, cy = S / 2, R = S * (big ? 0.46 : 0.4);
    if (big) {
      var halo = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, S * 0.5);
      halo.addColorStop(0, "rgba(255,210,63,.9)"); halo.addColorStop(1, "rgba(255,210,63,0)");
      g.fillStyle = halo; g.fillRect(0, 0, S, S);
    }
    var grd = g.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.1, cx, cy, R);
    grd.addColorStop(0, "#FFB066"); grd.addColorStop(1, "#D9540A");
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#3a1a05"; g.lineWidth = S * 0.03;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.stroke();
    g.beginPath(); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    g.beginPath(); g.arc(cx - R * 1.25, cy, R * 0.95, -0.75, 0.75); g.stroke();
    g.beginPath(); g.arc(cx + R * 1.25, cy, R * 0.95, Math.PI - 0.75, Math.PI + 0.75); g.stroke();
    var label = big ? "ダンク" : "3P", fs = Math.round(S * (big ? 0.2 : 0.22));
    g.font = "900 " + fs + "px " + Faces.FONT; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = fs * 0.28; g.strokeStyle = "#000"; g.strokeText(label, cx, S * 0.86);
    g.fillStyle = "#FFD23F"; g.fillText(label, cx, S * 0.86);
    return c;
  }
  function buildSprites() {
    if (!G.lineup.length) return;
    G.sprites = G.lineup.map(function (m, i) { return makeSprite(m, i); });
    G.ballSprites = { small: makeBallSprite(false), big: makeBallSprite(true) };
  }

  /* ---------- 試合の開始・ハーフ ---------- */
  G.start = function (lineup, opts) {
    opts = opts || {};
    G.reduce = !!opts.reduce;
    G.lineup = lineup.slice();
    G.rng = L.rng(opts.seed);
    G.st = newState(); G.fx = newFx(); G.timers = []; G.path = []; G.dragging = false;
    G.resize(); buildSprites();
    G.grid = L.newBoard(G.rng, L.SLOTS);
    eachPiece(function (p, r) { p.dy = -(L.ROWS + 1 - r) * 0.6 - 1; p.vy = 0; p.pop = 1; });
    G.setFeverClass(false);
    G.updateHud(); G.updateGauge(); G.showCall(null);
    loop.start();
  };
  G.startHalf = function (half) {
    G.st.half = half; G.st.time = HALF_MS; G.st.timeUp = false; G.st.phase = "play";
    G.st.paused = false; G.st.idle = 0; G.st.buzzer = false; G.st.lastClear = null; G.st.combo = 0;
    G.lastCall = null; G.showCall(null);
    G.updateHud();
    bigText(half === 1 ? "ティップオフ！" : "後半スタート！", "start");
    Sound.play("whistle");
    loop.start();
  };
  /** ハーフタイムの交代：その色のコマの顔が入れかわる */
  G.applySubs = function (subs) {
    subs.forEach(function (s) { G.lineup[s.slot] = s.in; });
    buildSprites();
    eachPiece(function (p) { if (L.isFace(p) && subs.some(function (s) { return s.slot === p.s; })) p.pop = 0; });
  };
  G.stop = function () { loop.stop(); G.st.phase = "idle"; G.dragging = false; G.path = []; G.setFeverClass(false); };
  G.pause = function () {
    if (G.st.phase !== "play" || G.st.paused) return false;
    G.st.paused = true; cancelDrag(); return true;
  };
  G.resume = function () { G.st.paused = false; G.lastFrame = performance.now(); };
  G.isPlaying = function () { return G.st.phase === "play"; };

  function eachPiece(fn) {
    for (var r = 0; r < G.grid.length; r++) for (var c = 0; c < G.grid[0].length; c++) if (G.grid[r][c]) fn(G.grid[r][c], r, c);
  }

  /* ---------- 時間をはかる（演出の予約は一時停止で止まる） ---------- */
  function after(ms, fn) { G.timers.push({ at: G.clock + ms, fn: fn }); }
  function runTimers() {
    var due = G.timers.filter(function (t) { return t.at <= G.clock; });
    if (!due.length) return;
    G.timers = G.timers.filter(function (t) { return t.at > G.clock; });
    due.forEach(function (t) { t.fn(); });
  }

  var loop = {
    start: function () {
      if (G.running) return;
      G.running = true; G.lastFrame = performance.now();
      G.raf = requestAnimationFrame(frame);
    },
    stop: function () { G.running = false; cancelAnimationFrame(G.raf); }
  };
  function frame(now) {
    if (!G.running) return;
    if (G.perf) G.perf.push(now - G.lastFrame);   // 確かめ用：フレームの間隔
    var dt = Math.min(50, now - G.lastFrame); G.lastFrame = now;
    var w0 = G.perfWork ? performance.now() : 0;
    try {
      if (!G.st.paused) update(dt);
      draw(now);
      if (G.perfWork) G.perfWork.push(performance.now() - w0);   // 確かめ用：1 コマの処理時間
    } catch (e) {
      // 演出の描画で例外が出ても、試合（時計・なぞり）は止めない
      if (!G.errLogged) { G.errLogged = true; console.error(e); }
    }
    G.raf = requestAnimationFrame(frame);
  }

  function update(dt) {
    var st = G.st, fdt = dt * G.timeScale;
    G.clock += fdt;
    runTimers();
    // 時間
    if (st.phase === "play") {
      if (st.fever) {
        st.feverLeft -= dt;
        if (st.feverLeft <= 0) endFever();
        G.updateGauge();
      } else if (!st.timeUp) {
        st.time -= dt;
        if (st.time <= 0) { st.time = 0; st.timeUp = true; }
      }
      if (st.timeUp && !G.dragging && !st.resolving) endHalf();
      G.updateHud();
      // ヒント（3 秒さわらない）
      st.idle += dt;
      if (st.idle > 3000 && !G.dragging && !st.resolving && !st.timeUp) {
        if (!st.hint) st.hint = L.findHint(G.grid, 4);
      }
    }
    // コマの落下
    eachPiece(function (p) {
      if (p.dy < 0) {
        p.vy = (p.vy || 0) + fdt * 0.00009;
        p.dy += p.vy * fdt;
        if (p.dy >= 0) { p.dy = 0; p.vy = 0; }
      }
      if (p.pop < 1) p.pop = Math.min(1, (p.pop || 0) + fdt / 260);
    });
    var fx = G.fx;
    fx.dying = fx.dying.filter(function (d) { d.t += fdt; return d.t < 320; });
    fx.particles = fx.particles.filter(function (p) {
      p.t += fdt;
      if (p.spark) { p.vx *= 0.97; p.vy = p.vy * 0.97 + 0.0003 * fdt; } else p.vy += 0.0009 * fdt;
      p.x += p.vx * fdt; p.y += p.vy * fdt; p.rot += p.vr * fdt;
      return p.t < p.life;
    });
    fx.texts = fx.texts.filter(function (t) { t.t += fdt; return t.t < (t.life || 900); });
    fx.rings = fx.rings.filter(function (r) { r.t += fdt; return r.t < (r.life || 450); });
    fx.shocks = fx.shocks.filter(function (r) { r.t += fdt; return r.t < 650; });
    fx.waves = fx.waves.filter(function (w) { w.t += fdt; return w.t < 750; });
    fx.flyers = fx.flyers.filter(function (f) { f.t += fdt; return f.t < f.dur; });
    if (fx.hoop) { fx.hoop.t += fdt; if (fx.hoop.t > 1500) fx.hoop = null; }
    if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - fdt * 0.03);
  }

  /* ---------- 描画 ---------- */
  function cellCenter(r, c) { return { x: (c + 0.5) * G.cell, y: (r + 0.5) * G.cell }; }
  function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

  function draw(now) {
    var g = G.g, cell = G.cell, dpr = G.dpr;
    if (!g || !G.grid) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, G.W, G.H);
    if (G.fx.shake > 0 && !G.reduce) {
      var a = G.fx.shake;
      g.translate(Math.sin(now / 23) * a, Math.cos(now / 29) * a);
    }
    // マスの下地
    g.fillStyle = "rgba(255,255,255,.025)";
    for (var r = 0; r < L.ROWS; r++) for (var c = 0; c < L.COLS; c++) {
      if ((r + c) % 2 === 0) g.fillRect(c * cell, r * cell, cell, cell);
    }
    var sel = {};
    G.path.forEach(function (p) { sel[p.r + "," + p.c] = true; });
    var ghostSet = {};
    G.fx.ghosts.forEach(function (gh) { if (!gh.dead) ghostSet[gh.r + "," + gh.c] = gh; });

    // ヒント
    var hint = G.st.hint;
    if (hint && !G.dragging) {
      var pulse = 0.35 + 0.25 * Math.sin(now / 1000 * Math.PI * 2 * 0.8);
      hint.forEach(function (p) {
        var q = cellCenter(p.r, p.c);
        g.fillStyle = "rgba(237,109,0," + (pulse * 0.8) + ")";
        g.beginPath(); g.arc(q.x, q.y, cell * 0.5, 0, Math.PI * 2); g.fill();
      });
    }

    // コマ
    for (r = 0; r < L.ROWS; r++) for (c = 0; c < L.COLS; c++) {
      var p = G.grid[r][c];
      if (!p) continue;
      var q = cellCenter(r, c); q.y += (p.dy || 0) * cell;
      var s = p.pop < 1 ? Math.max(0.01, easeOutBack(p.pop)) : 1;
      var spr;
      if (L.isBall(p)) {
        spr = p.big ? G.ballSprites.big : G.ballSprites.small;
        if (!G.reduce) s *= 1 + 0.05 * Math.sin(now / 1000 * Math.PI * 2 * 0.7);
      } else spr = G.sprites[p.s];
      var isSel = sel[r + "," + c];
      if (isSel) s *= 1.1;
      if (G.dragging && !isSel && G.path.length && L.isFace(p)) {
        var first = G.grid[G.path[0].r][G.path[0].c];
        if (first && first.s !== p.s) g.globalAlpha = 0.45;
      }
      drawSprite(g, spr, q.x, q.y, cell * s);
      g.globalAlpha = 1;
    }
    // ボール待ちで残っているコマ
    G.fx.ghosts.forEach(function (gh) {
      if (gh.dead) return;
      var q = cellCenter(gh.r, gh.c);
      var spr = L.isBall(gh.cell) ? (gh.cell.big ? G.ballSprites.big : G.ballSprites.small) : G.sprites[gh.cell.s];
      drawSprite(g, spr, q.x, q.y, cell);
    });

    // なぞりの線
    if (G.path.length) {
      var col = SLOT_COLORS[G.grid[G.path[0].r][G.path[0].c] ? G.grid[G.path[0].r][G.path[0].c].s : 0];
      g.save();
      g.lineCap = "round"; g.lineJoin = "round";
      g.shadowColor = "#ED6D00"; g.shadowBlur = cell * 0.4;
      g.strokeStyle = "rgba(255,154,60,.95)"; g.lineWidth = cell * 0.2;
      g.beginPath();
      G.path.forEach(function (pp, i) { var qq = cellCenter(pp.r, pp.c); if (i) g.lineTo(qq.x, qq.y); else g.moveTo(qq.x, qq.y); });
      g.stroke();
      g.shadowBlur = 0; g.strokeStyle = "#fff"; g.lineWidth = cell * 0.07; g.stroke();
      G.path.forEach(function (pp, i) {
        var qq = cellCenter(pp.r, pp.c);
        g.strokeStyle = "#ED6D00"; g.lineWidth = cell * 0.07;
        g.beginPath(); g.arc(qq.x, qq.y, cell * 0.5, 0, Math.PI * 2); g.stroke();
        if (i === G.path.length - 1) {
          g.fillStyle = "#ED6D00"; g.beginPath(); g.arc(qq.x + cell * 0.32, qq.y - cell * 0.32, cell * 0.2, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#fff"; g.font = "900 " + Math.round(cell * 0.24) + "px " + Faces.FONT;
          g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText(String(G.path.length), qq.x + cell * 0.32, qq.y - cell * 0.31);
        }
      });
      g.restore();
    }

    // 消えるコマ
    G.fx.dying.forEach(function (d) {
      if (d.t < 0) { drawSprite(g, d.spr, d.x, d.y, cell * 1.06); return; }   // 順番待ち（すぐあとではじける）
      var t = d.t / 320;
      g.globalAlpha = 1 - t;
      drawSprite(g, d.spr, d.x, d.y, cell * (1 + t * 0.6));
      g.globalAlpha = 1;
    });
    // 輪
    G.fx.rings.forEach(function (rg) {
      var t = rg.t / (rg.life || 450);
      g.strokeStyle = rg.color ? "rgba(" + rg.color + "," + (1 - t) + ")" : "rgba(255,210,63," + (1 - t) + ")";
      g.lineWidth = cell * 0.12 * (1 - t);
      g.beginPath(); g.arc(rg.x, rg.y, cell * (0.4 + t * rg.size), 0, Math.PI * 2); g.stroke();
    });
    // オレンジの光の波（1 回だけ上から下へ走る。点滅ではない）
    G.fx.waves.forEach(function (w) {
      var k = w.t / 750, y = -G.H * 0.35 + G.H * 1.7 * k, band = G.H * 0.35;
      var a = 0.34 * Math.sin(Math.min(1, k) * Math.PI);
      var gr = g.createLinearGradient(0, y - band, 0, y + band);
      gr.addColorStop(0, "rgba(237,109,0,0)"); gr.addColorStop(0.5, "rgba(255,154,60," + a + ")"); gr.addColorStop(1, "rgba(237,109,0,0)");
      g.fillStyle = gr; g.fillRect(0, y - band, G.W, band * 2);
    });
    // ダンクの衝撃波
    G.fx.shocks.forEach(function (sk) {
      if (sk.t < 0) return;   // 遅れて出る波はまだ描かない
      var k = sk.t / 650, r = cell * 0.6 + G.W * 0.75 * (1 - Math.pow(1 - k, 2));
      g.strokeStyle = "rgba(255,154,60," + (0.85 * (1 - k)) + ")"; g.lineWidth = cell * 0.22 * (1 - k) + 1;
      g.beginPath(); g.ellipse(sk.x, sk.y, r, r * 0.55, 0, 0, Math.PI * 2); g.stroke();
    });
    // 紙ふぶき・光の粒（まとめて描く）
    var dprr = G.dpr, ox = 0, oy = 0;
    if (G.fx.shake > 0 && !G.reduce) { ox = Math.sin(now / 23) * G.fx.shake; oy = Math.cos(now / 29) * G.fx.shake; }
    for (var pi = 0; pi < G.fx.particles.length; pi++) {
      var pp0 = G.fx.particles[pi];
      g.globalAlpha = Math.max(0, Math.min(1, (pp0.life - pp0.t) / 300));
      g.fillStyle = pp0.color;
      if (pp0.spark) {
        g.setTransform(dprr, 0, 0, dprr, ox * dprr, oy * dprr);
        g.beginPath(); g.arc(pp0.x, pp0.y, pp0.w, 0, Math.PI * 2); g.fill();
      } else {
        var cs = Math.cos(pp0.rot), sn = Math.sin(pp0.rot);
        g.setTransform(dprr * cs, dprr * sn, -dprr * sn, dprr * cs, (pp0.x + ox) * dprr, (pp0.y + oy) * dprr);
        g.fillRect(-pp0.w / 2, -pp0.h / 2, pp0.w, pp0.h);
      }
    }
    g.setTransform(dprr, 0, 0, dprr, ox * dprr, oy * dprr);
    g.globalAlpha = 1;
    drawHoop(g, now);
    // 点数の数字
    G.fx.texts.forEach(function (t) {
      var k = t.t / (t.life || 900);
      g.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      if (t.grow && k < 0.15) { var gs = 0.5 + k / 0.15 * 0.5; g.font = "900 " + Math.round(t.size * gs) + "px " + Faces.FONT; }
      g.font = "900 " + Math.round(t.size) + "px " + Faces.FONT; g.textAlign = "center"; g.textBaseline = "middle";
      g.lineWidth = t.size * 0.22; g.strokeStyle = "#000"; g.strokeText(t.text, t.x, t.y - k * cell * 0.9);
      g.fillStyle = t.color || "#fff"; g.fillText(t.text, t.x, t.y - k * cell * 0.9);
      g.globalAlpha = 1;
    });
  }
  function drawSprite(g, spr, x, y, size) {
    if (!spr) return;
    g.drawImage(spr, x - size / 2, y - size / 2, size, size);
  }

  /** ゴール（ボールを使ったときだけ上に出る）。ネットがゆれる */
  function drawHoop(g, now) {
    var h = G.fx.hoop;
    if (!h) return;
    var cell = G.cell, cx = G.W / 2, top = cell * 0.25;
    if (h.big && h.hitAt != null && !G.reduce) {   // ダンク：ゴールごと揺れる
      var since = h.t - h.hitAt, amp = Math.max(0, 1 - since / 800) * cell * 0.12;
      top += Math.sin(since / 35) * amp;
      cx += Math.sin(since / 47) * amp * 0.5;
    }
    var appear = Math.min(1, h.t / 200), fade = h.t > 1200 ? 1 - (h.t - 1200) / 300 : 1;
    g.save(); g.globalAlpha = Math.max(0, Math.min(appear, fade));
    // ボード
    g.fillStyle = "rgba(240,240,242,.95)"; g.strokeStyle = "#111"; g.lineWidth = 3;
    roundRect(g, cx - cell * 1.1, top - cell * 0.2, cell * 2.2, cell * 1.0, 8); g.fill(); g.stroke();
    g.strokeStyle = "#ED6D00"; g.lineWidth = 3; g.strokeRect(cx - cell * 0.4, top + cell * 0.15, cell * 0.8, cell * 0.5);
    // ネット
    var rimY = top + cell * 0.8, rimW = cell * 0.75;
    var swing = h.hitAt != null ? Math.sin((h.t - h.hitAt) / 60) * Math.max(0, 1 - (h.t - h.hitAt) / 700) * cell * 0.15 : 0;
    if (G.reduce) swing = 0;
    g.strokeStyle = "#fff"; g.lineWidth = 2;
    for (var i = 0; i <= 6; i++) {
      var x0 = cx - rimW + (rimW * 2) * i / 6, x1 = cx - rimW * 0.55 + (rimW * 1.1) * i / 6 + swing;
      g.beginPath(); g.moveTo(x0, rimY); g.lineTo(x1, rimY + cell * 0.7); g.stroke();
    }
    for (var j = 1; j <= 2; j++) {
      var yy = rimY + cell * 0.23 * j, ww = rimW * (1 - 0.18 * j);
      g.beginPath(); g.moveTo(cx - ww + swing * j / 3, yy); g.lineTo(cx + ww + swing * j / 3, yy); g.stroke();
    }
    g.strokeStyle = "#ED6D00"; g.lineWidth = 5;
    g.beginPath(); g.ellipse(cx, rimY, rimW, cell * 0.12, 0, 0, Math.PI * 2); g.stroke();
    g.restore();
    // 飛んでいくボール
    G.fx.flyers.forEach(function (f) {
      var t = Math.min(1, f.t / f.dur), x = f.x0 + (cx - f.x0) * t;
      var y = f.y0 + (rimY - f.y0) * t - Math.sin(t * Math.PI) * cell * 1.8;
      drawSprite(g, f.spr, x, y, cell * (1 - t * 0.35));
    });
  }

  /* ---------- 演出の部品 ---------- */
  function confetti(x, y, n, power) {
    n = G.reduce ? Math.ceil(n / 4) : n;
    n = Math.min(n, L.FX_PARTICLE_BUDGET - G.fx.particles.length);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.12 + Math.random() * 0.35) * (power || 1);
      G.fx.particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.25 * (power || 1),
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.02,
        w: 4 + Math.random() * 6, h: 3 + Math.random() * 4,
        color: CONFETTI[i % CONFETTI.length], t: 0, life: 700 + Math.random() * 600
      });
    }
  }
  /** 光の粒（丸い・ふわっと広がる） */
  function sparks(x, y, n, power) {
    if (G.reduce) n = Math.ceil(n / 5);
    n = Math.min(n, L.FX_PARTICLE_BUDGET - G.fx.particles.length);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.08 + Math.random() * 0.22) * (power || 1);
      G.fx.particles.push({ spark: true, x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: 0, vr: 0,
        w: G.cell * (0.035 + Math.random() * 0.035), h: 0, color: i % 3 ? "#FFC870" : "#fff", t: 0, life: 450 + Math.random() * 350 });
    }
  }
  function floatText(text, x, y, size, color, opts) {
    size = size || G.cell * 0.4;
    var half = size * String(text).length * 0.32;
    x = Math.max(half + 4, Math.min(G.W - half - 4, x));
    y = Math.max(size, y);
    var t = { text: text, x: x, y: y, size: size, color: color, t: 0 };
    if (opts) { t.life = opts.life; t.grow = opts.grow; }
    G.fx.texts.push(t);
  }
  /**
   * 盤面の上に大きく出る文字（DOM・拡大とフェードのみで点滅なし）。同時に出るのは 1 つだけ。
   * opts.sub：下に添える小さな文字、opts.size：大きさ（px。盤面の幅に収まるよう自動で縮める）
   */
  var BT_SIZE = { t1: 40, t2: 48, t3: 54, t4: 54, dunk: 46, gold: 40, chain: 30, fever: 36, end: 40, start: 40, normal: 34 };
  function bigText(text, kind, opts) {
    opts = opts || {};
    var layer = document.getElementById("fx-layer");
    layer.querySelectorAll(".big-text").forEach(function (old) { old.remove(); });
    var el = document.createElement("div");
    el.className = "big-text bt-" + (kind || "normal");
    var main = document.createElement("span"); main.className = "bt-main"; main.textContent = text;
    el.appendChild(main);
    var base = opts.size || BT_SIZE[kind] || 34;
    if (G.W) {
      var wide = /^[\x20-\x7e]+$/.test(text) ? 0.66 : 1.02;   // 英字と日本語の 1 文字の幅
      var fit = (G.W * 0.94) / (String(text).length * wide);
      el.style.fontSize = Math.round(Math.min(base, fit)) + "px";
    }
    if (opts.sub) { var sb = document.createElement("small"); sb.className = "bt-sub"; sb.textContent = opts.sub; el.appendChild(sb); }
    layer.appendChild(el);
    G.btUntil = performance.now() + (opts.ms || 1500) * 0.75;
    setTimeout(function () { el.remove(); }, opts.ms || 1500);
  }
  /** 消した人の顔写真と名前のカットイン（盤面の操作は止めない） */
  function cutin(m, n, level) {
    if (G.reduce || !m) return;
    var layer = document.getElementById("fx-layer");
    layer.querySelectorAll(".cutin").forEach(function (old) { old.remove(); });
    var el = document.createElement("div");
    el.className = "cutin cutin-" + level;
    var av = G.styleRing(Faces.avatar(m, level >= 2 ? "128px" : "96px"), G.lineup.indexOf(m));
    av.classList.add("cutin-av");
    el.appendChild(av);
    var tx = document.createElement("div"); tx.className = "cutin-text";
    tx.innerHTML = "<div class='cutin-name'>" + G.nameHtml(m) + "</div><div class='cutin-n'>×" + n + "</div>";
    el.appendChild(tx);
    layer.appendChild(el);
    setTimeout(function () { el.remove(); }, 900);
  }
  G.bigText = bigText;
  function vibrate(pattern) {
    var ua = navigator.userActivation;
    if (ua && !ua.hasBeenActive) return;   // まだ画面にふれていないと呼べない
    if (G.vibrate && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* */ } }
  }
  function kill(cellObj, r, c) {
    var q = cellCenter(r, c);
    var spr = L.isBall(cellObj) ? (cellObj.big ? G.ballSprites.big : G.ballSprites.small) : G.sprites[cellObj.s];
    G.fx.dying.push({ spr: spr, x: q.x, y: q.y, t: 0 });
  }

  /* ---------- 入力 ---------- */
  function localPt(e) {
    var rect = G.canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (G.W / rect.width), y: (e.clientY - rect.top) * (G.H / rect.height) };
  }
  /** 点がどのマスか。strict のときはマスの中心近く（ななめに動かしても横のマスを拾わない） */
  function cellAt(pt, strict) {
    var c = Math.floor(pt.x / G.cell), r = Math.floor(pt.y / G.cell);
    if (r < 0 || c < 0 || r >= L.ROWS || c >= L.COLS) return null;
    if (strict) {
      var q = cellCenter(r, c), d = Math.hypot(pt.x - q.x, pt.y - q.y);
      if (d > G.cell * 0.44) return null;
    }
    return { r: r, c: c };
  }
  function canInput() { var st = G.st; return st.phase === "play" && !st.paused && !st.resolving && !st.timeUp; }

  function bindInput() {
    var cv = G.canvas;
    cv.addEventListener("pointerdown", function (e) {
      Sound.unlock();
      if (!canInput() || G.dragging) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 合成イベントなど */ }
      G.pointerId = e.pointerId;
      var pt = localPt(e), pos = cellAt(pt, false);
      G.st.idle = 0; G.st.hint = null;
      if (!pos) return;
      var cellObj = G.grid[pos.r][pos.c];
      if (L.isBall(cellObj)) { G.ballTap = pos; return; }
      var np = L.extendPath(G.grid, [], pos);
      if (np.length) {
        G.path = np; G.dragging = true; G.lastPt = pt;
        Sound.play("tick", 1); vibrate(5);
        G.showDrag();
      }
    });
    cv.addEventListener("pointermove", function (e) {
      if (!G.dragging || e.pointerId !== G.pointerId) return;
      e.preventDefault();
      var pt = localPt(e), from = G.lastPt || pt;
      var dist = Math.hypot(pt.x - from.x, pt.y - from.y), steps = Math.max(1, Math.ceil(dist / (G.cell / 5)));
      for (var i = 1; i <= steps; i++) {
        var sp = { x: from.x + (pt.x - from.x) * i / steps, y: from.y + (pt.y - from.y) * i / steps };
        var pos = cellAt(sp, true);
        if (!pos) continue;
        var before = G.path.length, np = L.extendPath(G.grid, G.path, pos);
        if (np !== G.path) {
          G.path = np;
          if (np.length > before) { Sound.play("tick", np.length); vibrate(4); }
          G.showDrag();
        }
      }
      G.lastPt = pt;
    });
    function up(e) {
      if (e.pointerId !== G.pointerId) return;
      G.pointerId = null;
      if (G.ballTap) {
        var pos = cellAt(localPt(e), false), bt = G.ballTap;
        G.ballTap = null;
        if (pos && pos.r === bt.r && pos.c === bt.c && canInput()) activateBall(bt);
        return;
      }
      if (!G.dragging) return;
      commit();
    }
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", function (e) { if (e.pointerId === G.pointerId) { G.pointerId = null; G.ballTap = null; cancelDrag(); } });
    cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }
  function cancelDrag() { G.dragging = false; G.path = []; G.ballTap = null; G.showCall(G.lastCall || null); }

  /* ---------- 消す ---------- */
  function commit() {
    var path = G.path, st = G.st;
    G.dragging = false;
    if (path.length < L.MIN_CHAIN) { G.path = []; G.showCall(G.lastCall || null); return; }
    var buzzer = st.timeUp;
    G.path = [];
    var res = L.clearChain(G.grid, path);
    if (!res) { G.showCall(G.lastCall || null); return; }
    st.resolving = true; st.hint = null; st.idle = 0;
    var now = G.clock;
    st.combo = L.nextCombo(st.combo, st.lastClear, now); st.lastClear = now;
    var pts = L.finalScore(L.chainPoints(res.n), { combo: st.combo, fever: st.fever, buzzer: buzzer });
    st.score += pts; st.clears++;
    st.maxChain = Math.max(st.maxChain, res.n);
    var m = G.lineup[res.slot];
    addMember(m, res.n);
    // 演出（つないだ数で段階を分ける）
    var tier = L.chainTier(res.n, G.reduce);
    G.lastTier = tier.tier;
    var big = res.n >= L.BALL_MIN;
    var order = {}; path.forEach(function (p, i) { order[p.r + "," + p.c] = i; });
    var gap = tier.popSeq ? Math.min(45, 320 / res.n) : 0;
    var per = Math.max(2, Math.floor(tier.particles / res.n));
    res.removed.forEach(function (it) {
      var i = order[it.r + "," + it.c] || 0, d = i * gap;
      var q = cellCenter(it.r, it.c);
      var spr = L.isBall(it.cell) ? (it.cell.big ? G.ballSprites.big : G.ballSprites.small) : G.sprites[it.cell.s];
      G.fx.dying.push({ spr: spr, x: q.x, y: q.y, t: -d });
      var boom = function () {
        confetti(q.x, q.y, per, 1 + tier.tier * 0.18);
        if (tier.tier >= 1) sparks(q.x, q.y, Math.ceil(per / 2), 1 + tier.tier * 0.2);
        if (tier.rings && G.fx.rings.length < 40) G.fx.rings.push({ x: q.x, y: q.y, t: 0, size: 0.9 + tier.tier * 0.25, color: "255,154,60", life: 420 });
      };
      if (d) after(d, boom); else boom();
    });
    var popEnd = gap * res.n;
    if (res.ball) {
      res.ball.cell.pop = 0; res.ball.cell.dy = 0;
      after(popEnd, function () { Sound.play("ballmade"); });
    }
    var lastP = path[path.length - 1], lq = cellCenter(lastP.r, lastP.c);
    var col = tier.tier >= 2 ? "#FF9A3C" : tier.tier === 1 ? "#FFC870" : "#fff";
    after(Math.min(popEnd, 200), function () {
      floatText("+" + pts.toLocaleString(), lq.x, lq.y, G.cell * 0.45 * tier.scoreScale, col, { life: 900 + tier.tier * 150, grow: tier.tier >= 2 });
    });
    if (tier.popSeq) Sound.play("popSeq", { n: res.n, gap: gap }); else Sound.play("clear", res.n);
    var stinger = [null, "nice", "great", "amazing", "unbelievable"][tier.tier];
    if (stinger) Sound.play(stinger, tier.cheer);
    vibrate(tier.tier >= 3 ? [40, 40, 60] : tier.tier >= 1 ? 30 : 15);
    if (!G.reduce) G.fx.shake = Math.max(tier.shake, Math.min(2, res.n * 0.4));
    G.showCall(m, res.n, true);
    showCombo();
    var sub = res.n >= L.BIG_BALL_MIN ? "ダンクボール出現！ タップで発動" : res.n >= L.BALL_MIN ? "ボール出現！ タップで発動" : null;
    if (tier.word) bigText(tier.word, "t" + tier.tier, { sub: sub, ms: 1100 + tier.tier * 100 });
    if (tier.cutin) after(Math.min(popEnd, 120), function () { cutin(m, res.n, tier.cutin); });
    if (tier.screenConfetti && window.FX) FX.rain(tier.screenConfetti, { spread: 600, life: 2600, fill: 0.55 });
    if (tier.wave) G.fx.waves.push({ t: 0 });
    if (tier.fireworks && window.FX) {
      var c0 = FX.centerOf(G.canvas);
      for (var f = 0; f < tier.fireworks; f++) {
        FX.firework(c0.x + (f % 2 ? 1 : -1) * G.W * (0.18 + 0.12 * f / tier.fireworks), c0.y - G.H * (0.15 + 0.1 * (f % 3)), 150 + f * 260);
      }
    }
    if (buzzer) buzzerBeater();
    addGauge(res.n);
    G.updateHud();
    after(buzzer ? 700 : Math.max(140, popEnd), settle);
  }

  function activateBall(pos) {
    var st = G.st, cellObj = G.grid[pos.r][pos.c];
    var res = L.explodeBall(G.grid, pos);
    if (!res) return;
    st.resolving = true; st.hint = null; st.idle = 0;
    var now = G.clock;
    st.combo = L.nextCombo(st.combo, st.lastClear, now); st.lastClear = now;
    var pts = L.finalScore(L.ballPoints(res), { combo: st.combo, fever: st.fever });
    st.score += pts;
    st.maxCascade = Math.max(st.maxCascade, res.cascade);
    // まだ消えていない見た目として残す
    G.fx.ghosts = [];
    res.waves.forEach(function (w, wi) {
      w.faces.forEach(function (f) { G.fx.ghosts.push({ cell: f.cell, r: f.r, c: f.c, wave: wi }); });
      // 巻きこまれたボールは自分の波で消えるまで見えている
      if (wi > 0) w.balls.forEach(function (b) { G.fx.ghosts.push({ cell: b.cell, r: b.r, c: b.c, wave: wi, isBall: true }); });
    });
    var bq = cellCenter(pos.r, pos.c);
    var spr = cellObj.big ? G.ballSprites.big : G.ballSprites.small;
    G.fx.hoop = { t: 0, hitAt: null, big: !!cellObj.big };
    G.fx.flyers.push({ spr: spr, x0: bq.x, y0: bq.y, t: 0, dur: 380 });
    bigText(cellObj.big ? "DUNK!" : "3 POINTER!", cellObj.big ? "dunk" : "gold", { size: cellObj.big ? 56 : 44 });
    Sound.play("swish"); vibrate([30, 40, 30]);
    var FLY = 380, GAP = 320;
    after(FLY, function () {
      if (G.fx.hoop) G.fx.hoop.hitAt = G.fx.hoop.t;
      var rimX = G.W / 2, rimY = G.cell * 1.05;
      if (cellObj.big) {
        Sound.play("dunk");
        if (!G.reduce) { G.fx.shocks.push({ x: rimX, y: rimY, t: 0 }); G.fx.shocks.push({ x: rimX, y: rimY, t: -120 }); G.fx.shake = 14; }
        sparks(rimX, rimY, 30, 1.6);
        if (window.FX && !G.reduce) { var c0 = FX.centerOf(G.canvas); FX.burst(c0.x, c0.y - G.H / 2 + rimY, 50, 1.1); }
      } else {
        Sound.play("boom");
        sparks(rimX, rimY, 16, 1.2);
      }
    });
    res.waves.forEach(function (w, wi) {
      after(FLY + wi * GAP, function () {
        // この波の中心から輪
        var cf = L.cascadeFx(wi, G.reduce);
        w.balls.forEach(function (b) {
          var q = cellCenter(b.r, b.c);
          G.fx.rings.push({ x: q.x, y: q.y, t: 0, size: b.big ? 3 : 1.4 });
          if (wi > 0) G.fx.rings.push({ x: q.x, y: q.y, t: 0, size: 2 + wi * 0.6, color: "255,154,60", life: 600 });
          confetti(q.x, q.y, cf.particles, 1.6 + wi * 0.15);
          sparks(q.x, q.y, 10 + wi * 6, 1.3 + wi * 0.15);
        });
        G.fx.ghosts.forEach(function (gh) {
          if (gh.wave === wi && !gh.dead) {
            gh.dead = true; kill(gh.cell, gh.r, gh.c);
            var q = cellCenter(gh.r, gh.c); confetti(q.x, q.y, 5, 1.1);
          }
        });
        if (wi > 0) { bigText(cf.text, "chain", { size: cf.size, sub: "得点 ×" + L.cascadeMult(wi), ms: 1000 }); Sound.play("cascade", cf.pitch); vibrate(25); }
        if (!G.reduce) G.fx.shake = Math.max(w.balls.some(function (b) { return b.big; }) ? 12 : 7, cf.shake);
        var sum = w.faces.length * L.BALL_FACE_POINT * L.cascadeMult(wi);
        var q0 = cellCenter(w.balls[0].r, w.balls[0].c);
        if (sum) floatText("+" + L.finalScore(sum, { combo: st.combo, fever: st.fever }), q0.x, q0.y, G.cell * 0.55, "#FFD23F");
      });
    });
    // 経験値と MVP
    var bySlot = {};
    res.waves.forEach(function (w) { w.faces.forEach(function (f) { bySlot[f.cell.s] = (bySlot[f.cell.s] || 0) + 1; }); });
    var bestSlot = null;
    Object.keys(bySlot).forEach(function (s) {
      addMember(G.lineup[s], bySlot[s]);
      if (bestSlot == null || bySlot[s] > bySlot[bestSlot]) bestSlot = s;
    });
    var total = Object.keys(bySlot).reduce(function (a, s) { return a + bySlot[s]; }, 0);
    if (bestSlot != null) G.showCall(G.lineup[bestSlot], total, true);
    showCombo();
    addGauge(total);
    G.updateHud();
    after(FLY + res.waves.length * GAP + 120, function () { G.fx.ghosts = []; settle(); });
  }

  function addMember(m, n) {
    var st = G.st;
    st.perMember[m.id] = (st.perMember[m.id] || 0) + n;
    st.expGain[m.id] = (st.expGain[m.id] || 0) + n;
  }

  /** 落として補充、手づまりならまぜ直し */
  function settle() {
    var moves = L.applyGravity(G.grid);
    moves.forEach(function (mv) { mv.cell.dy = (mv.cell.dy || 0) - (mv.to - mv.from); mv.cell.vy = 0; });
    var added = L.refill(G.grid, G.rng, L.SLOTS, 0.3);
    added.forEach(function (a) { a.cell.dy = -a.drop - 0.3; a.cell.vy = 0; a.cell.pop = 1; });
    if (L.ensureMove(G.grid, G.rng, L.SLOTS)) {
      eachPiece(function (p) { p.pop = 0; });
      // 掛け声が出ているあいだは待ってから（同時に出る文字は 1 つ）
      setTimeout(function () { bigText("シャッフル", "normal", { ms: 1000 }); }, Math.max(0, (G.btUntil || 0) - performance.now()));
      Sound.play("shuffle");
    }
    after(180, function () { G.st.resolving = false; });
  }

  function buzzerBeater() {
    G.st.buzzer = true;
    G.timeScale = G.reduce ? 1 : 0.35;
    bigText("ブザービーター！", "dunk");
    Sound.play("buzzer");
    setTimeout(function () { G.timeScale = 1; }, 1200);
    confetti(G.W / 2, G.H / 2, 60, 2);
  }

  function showCombo() {
    var el = document.getElementById("combo"), c = G.st.combo;
    if (c >= 2) {
      el.innerHTML = "<b>" + c + "</b> コンボ <small>×" + L.comboMult(c).toFixed(1) + "</small>";
      el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    } else el.classList.remove("show");
  }

  /* ---------- フィーバー ---------- */
  function addGauge(n) {
    var st = G.st;
    if (st.fever) return;
    st.gauge = Math.min(L.FEVER_MAX, st.gauge + n);
    if (st.gauge >= L.FEVER_MAX) startFever();
    G.updateGauge();
  }
  function startFever() {
    var st = G.st;
    st.fever = true; st.feverLeft = L.FEVER_TIME; st.fevers++;
    G.setFeverClass(true); Sound.play("fever");
    bigText("ブースト！ 得点2倍", "fever");
    if (window.FX && !G.reduce) FX.rain(60, { spread: 500, life: 2200, fill: 0.4 });
    vibrate([20, 30, 20, 30, 40]);
    confetti(G.W / 2, G.H * 0.4, 70, 2);
  }
  function endFever() {
    var st = G.st;
    st.fever = false; st.feverLeft = 0; st.gauge = 0;
    G.setFeverClass(false);
    G.updateGauge();
  }
  G.setFeverClass = function (on) { document.getElementById("scr-game").classList.toggle("fever", !!on); };
  G.updateGauge = function () {
    var st = G.st, fill = document.getElementById("gauge-fill"), label = document.getElementById("gauge-label");
    var ratio = st.fever ? st.feverLeft / L.FEVER_TIME : st.gauge / L.FEVER_MAX;
    fill.style.transform = "scaleX(" + Math.max(0, Math.min(1, ratio)) + ")";
    label.textContent = st.fever ? "ブースト中　得点2倍・時計ストップ" : "ブーストゲージ";
  };

  /* ---------- ハーフ終了 ---------- */
  function endHalf() {
    var st = G.st;
    if (st.phase !== "play") return;
    st.phase = "halfover";
    if (st.fever) endFever();
    cancelDrag();
    st.hint = null;
    if (!st.buzzer) { Sound.play(st.half === 1 ? "whistle" : "buzzer"); }
    bigText(st.half === 1 ? "ハーフタイム" : "試合終了", "end");
    setTimeout(function () { if (G.onHalfEnd) G.onHalfEnd(st.half); }, st.buzzer ? 1900 : 1500);
  }

  /* ---------- 表示 ---------- */
  var lastTimeShown = null;
  G.updateHud = function () {
    var st = G.st;
    document.getElementById("score").textContent = st.score.toLocaleString();
    document.getElementById("hud-half").textContent = st.half === 1 ? "前半" : "後半";
    var sec = Math.ceil(st.time / 1000);
    if (sec !== lastTimeShown) {
      lastTimeShown = sec;
      document.getElementById("time-num").textContent = sec;
      document.getElementById("hud-time").classList.toggle("last", sec <= 5 && sec > 0);
    }
    document.getElementById("timebar").style.transform = "scaleX(" + (st.time / HALF_MS) + ")";
    if (st.phase === "play") Sound.scene(st.fever ? "fever" : sec <= 10 ? "last10" : "game");   // BGM の場面（小節の頭で切り替わる）
  };

  /** 盤面の上の帯：なぞり中はつないだ顔と数、消したらネームコール */
  G.lastCall = null;
  G.showDrag = function () {
    if (!G.path.length) return;
    var p = G.path[0], cellObj = G.grid[p.r][p.c];
    if (!cellObj) return;
    G.showCall(G.lineup[cellObj.s], G.path.length, false);
  };
  G.showCall = function (m, n, called) {
    var band = document.getElementById("callband");
    if (!m) {
      band.className = "callband idle";
      band.innerHTML = "<div class='call-hint'>同じ顔をなぞって<br>3個以上つなげよう</div>";
      return;
    }
    if (called) G.lastCall = m;
    var slot = G.lineup.indexOf(m);
    var title = G.nameHtml(m);
    var sub = m.type === "player" ? "" : "<div class='call-role'>" + esc(m.role || "") + "</div>";
    band.className = "callband " + (called ? "called" : "drag");
    
    band.innerHTML = "";
    var av = G.styleRing(Faces.avatar(m, "var(--call-av)"), slot);
    av.classList.add("call-av");
    band.appendChild(av);
    var tx = document.createElement("div");
    tx.className = "call-text";
    var kana = m.kana && m.kana !== m.name ? m.kana : "";   // カタカナ名は読みと同じなので出さない
    var long = (m.name || "").length > 8 ? " long" : "";
    tx.innerHTML = sub + (kana ? "<div class='call-kana'>" + esc(kana) + "</div>" : "") + "<div class='call-name" + long + "'>" + title + "</div>";
    band.appendChild(tx);
    if (n) {
      var cnt = document.createElement("div");
      cnt.className = "call-count";
      cnt.innerHTML = (called ? "×" : "") + n + "<small>個</small>";
      band.appendChild(cnt);
    }
    if (called) { band.classList.remove("pop"); void band.offsetWidth; band.classList.add("pop"); }
  };
  /** 名前の表示：選手「#13 俊野 佳彦」、クルー「SEIRENES　YUI」、ほかは名前だけ */
  G.nameHtml = function (m) {
    if (m.type === "player") return "<span class='num'>#" + m.number + "</span> " + esc(m.name);
    if (m.type === "crew") return "<span class='team'>" + esc(window.CREW_TEAM_NAME || "") + "</span>　" + esc(m.name);
    return esc(m.name);
  };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; }); }
  G.esc = esc;

  /* ---------- 結果 ---------- */
  G.result = function () {
    var st = G.st;
    return { score: st.score, maxChain: st.maxChain, maxCascade: st.maxCascade, fevers: st.fevers, perMember: st.perMember, expGain: st.expGain };
  };
  G.addScore = function (n) { G.st.score += n; G.updateHud(); };

  /* ---------- デバッグ用の口（?debug=1） ---------- */
  G.debug = {
    /** 左の列 7 マスを同じ顔に、となりの列はちがう顔にする（上から下へなぞると 7 チェーン） */
    column: function (n) {
      n = n || 7;
      for (var r = 0; r < L.ROWS; r++) for (var c = 0; c < L.COLS; c++) {
        var cell = G.grid[r][c] = L.face(c === 0 && r < n ? 0 : 1 + ((r + c) % 4));
        cell.pop = 1; cell.dy = 0;
      }
      G.st.hint = null;
    },
    ball: function (big) { var b = L.ball(big); b.pop = 1; b.dy = 0; G.grid[3][2] = b; },
    /** n 個つながる同じ顔を蛇行させて置き、なぞる順のマスを返す（5・7・10・15 などの確かめ用） */
    snake: function (n, slot) {
      slot = slot || 0;
      var path = [];
      for (var r = 0; r < L.ROWS && path.length < n; r++) for (var k = 0; k < L.COLS && path.length < n; k++) {
        path.push({ r: r, c: r % 2 ? L.COLS - 1 - k : k });
      }
      var on = {}; path.forEach(function (p) { on[p.r + "," + p.c] = true; });
      var others = [0, 1, 2, 3, 4].filter(function (x) { return x !== slot; });
      for (var rr = 0; rr < L.ROWS; rr++) for (var cc = 0; cc < L.COLS; cc++) {
        var cell = G.grid[rr][cc] = L.face(on[rr + "," + cc] ? slot : others[Math.floor(G.rng() * others.length)]);
        cell.pop = 1; cell.dy = 0;
      }
      G.st.hint = null;
      return path;
    },
    /** ボール 3 つを横に並べる（左をタップすると 3 連鎖） */
    cascade: function () {
      [1, 2, 3].forEach(function (c) { var b = L.ball(false); b.pop = 1; b.dy = 0; G.grid[3][c] = b; });
      return { r: 3, c: 1 };
    },
    time: function (ms) { G.st.time = ms; },
    fever: function () { G.st.gauge = L.FEVER_MAX - 1; addGauge(1); },
    cellCenter: function (r, c) {
      var rect = G.canvas.getBoundingClientRect(), q = cellCenter(r, c);
      return { x: rect.left + q.x * rect.width / G.W, y: rect.top + q.y * rect.height / G.H };
    },
    state: function () { return { path: G.path.length, dragging: G.dragging, score: G.st.score, phase: G.st.phase, time: G.st.time, balls: L.hasBall(G.grid), maxChain: G.st.maxChain }; }
  };

  window.Game = G;
})();
