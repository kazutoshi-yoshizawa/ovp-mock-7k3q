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
  // 盤面中央のカウントダウンの濃さ（0〜1。大きいほど濃い）。alpha：全体、shade：数字の形の暗い影、glow：赤いにじみ
  var COUNTDOWN = { alpha: 0.55, shade: 0.12, glow: 0.3 };
  // 金色はヘッドコーチ（HC の作戦）専用
  var GOLD = { base: "#F2B92C", light: "#FFF0B3", dark: "#A8730A", parts: ["#FFD65A", "#F2B92C", "#FFF0B3"] };
  SLOT_STYLES[L.HC_SLOT] = { color: GOLD.base, kind: "gold", tagBg: "#17130A", tagFg: "#FFD65A", tagLine: GOLD.base };
  var SLOT_COLORS = SLOT_STYLES.map(function (x) { return x.color; });
  var HALF_MS = L.HALF_MS;
  var CONFETTI = ["#ED6D00", "#FF9A3C", "#FFC870", "#ffffff", "#8E8E96", "#ED6D00"];

  var G = {
    SLOT_COLORS: SLOT_COLORS, SLOT_STYLES: SLOT_STYLES,
    canvas: null, g: null, dpr: 1, cell: 60, W: 0, H: 0,
    grid: null, lineup: [], rng: null, sprites: [], ballSprites: {},
    st: null, path: [], dragging: false, pointerId: null, lastPt: null, ballTap: null,
    fx: null, clock: 0, timeScale: 1, timers: [], lineCue: 0, lineEmit: 0, running: false, raf: 0, lastFrame: 0,
    reduce: false, onHalfEnd: null, onClearCall: null, debug: null
  };

  function newState() {
    return {
      half: 1, time: HALF_MS, score: 0, combo: 0, lastClear: null,
      gauge: 0, fever: false, feverLeft: 0, phase: "idle", paused: false,
      resolving: false, timeUp: false, idle: 0, hint: null, hintFor: null,
      maxChain: 0, maxCascade: 0, fevers: 0, clears: 0, perMember: {}, expGain: {}, buzzer: false,
      timeline: [], cue: { stage: 0, plus: 0 }, cueHold: 0,
      hc: 0, hcHinted: false   // hc：この試合で消した HC の累計
      // timeline：1 秒ごとの得点、cue：自己ベストの合図をどこまで出したか
    };
  }
  function newFx() { return { dying: [], particles: [], texts: [], ghosts: [], hoop: null, flyers: [], shake: 0, rings: [], shocks: [], waves: [], fuse: null }; }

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
    wrap.style.setProperty("--cell", cell + "px");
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
    if (st.kind === "gold") {
      g.lineWidth = S * 0.075; g.strokeStyle = "#0B0B0C"; g.beginPath(); g.arc(cx, cy, R * 0.9, 0, Math.PI * 2); g.stroke();
      var gg = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      gg.addColorStop(0, GOLD.light); gg.addColorStop(0.35, GOLD.base); gg.addColorStop(0.65, GOLD.dark); gg.addColorStop(1, "#FFD65A");
      g.lineWidth = S * 0.075; g.strokeStyle = gg; g.beginPath(); g.arc(cx, cy, R * 0.95, 0, Math.PI * 2); g.stroke();
    } else if (st.kind === "double") {
      g.lineWidth = S * 0.022;
      g.beginPath(); g.arc(cx, cy, R * 0.97, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(cx, cy, R * 0.86, 0, Math.PI * 2); g.stroke();
    } else {
      g.lineWidth = S * 0.045;
      if (st.kind === "dashed") g.setLineDash([S * 0.075, S * 0.045]);
      g.beginPath(); g.arc(cx, cy, R * 0.92, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
    }
    drawTag(g, m, slot, S);
    return c;
  }
  /** コマの札（背番号・役職） */
  function drawTag(g, m, slot, S) {
    var st = SLOT_STYLES[slot], cx = S / 2;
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
  }
  /** HC の金の枠の上をゆっくり回る光（回して重ねる絵）と、その上にのせ直す札 */
  function makeHcShine(m) {
    var S = Math.round(G.cell * G.dpr), a = document.createElement("canvas"), b = document.createElement("canvas");
    a.width = a.height = b.width = b.height = S;
    var g = a.getContext("2d"), n = 24, span = 1.5;
    g.lineWidth = S * 0.06; g.strokeStyle = "#FFFBEA";
    for (var i = 0; i < n; i++) {          // 両端がすっと消える弧
      g.globalAlpha = 0.95 * Math.pow(Math.sin((i + 0.5) / n * Math.PI), 2);
      g.beginPath(); g.arc(S / 2, S / 2, S * 0.46 * 0.95, span * i / n, span * (i + 1) / n + 0.005); g.stroke();
    }
    drawTag(b.getContext("2d"), m, L.HC_SLOT, S);
    return { shine: a, tag: b };
  }
  var SHINE_MS = 4200;   // 1 周
  function drawHcShine(g, x, y, size, now) {
    if (!G.hcArt) return;
    g.save(); g.translate(x, y); g.rotate(G.reduce ? -2.4 : now / SHINE_MS * Math.PI * 2);
    g.drawImage(G.hcArt.shine, -size / 2, -size / 2, size, size); g.restore();
    g.drawImage(G.hcArt.tag, x - size / 2, y - size / 2, size, size);
  }
  /** DOM の丸い顔に、コマと同じふちを付ける */
  G.styleRing = function (el, slot) {
    var st = SLOT_STYLES[slot] || SLOT_STYLES[0];
    if (st.kind === "gold") el.classList.add("ring-gold");
    else if (st.kind === "double") el.style.boxShadow = "0 0 0 2px " + st.color + ", 0 0 0 5px #0B0B0C, 0 0 0 7px " + st.color;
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
    G.hcArt = G.lineup[L.HC_SLOT] ? makeHcShine(G.lineup[L.HC_SLOT]) : null;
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
    G.best = { score: opts.best || 0, timeline: opts.bestTimeline || null };
    G.grid = L.newBoard(G.rng, L.SLOTS, null, null, hcRate());
    eachPiece(function (p, r) { p.dy = -(L.ROWS + 1 - r) * 0.6 - 1; p.vy = 0; p.pop = 1; });
    G.setFeverClass(false);
    resetRace(); resetHc();
    G.updateHud(); G.updateGauge(); G.showCall(null);
    loop.start();
  };
  G.startHalf = function (half) {
    G.st.half = half; G.st.time = HALF_MS; G.st.timeUp = false; G.st.phase = "play";
    G.st.paused = false; G.st.idle = 0; G.st.buzzer = false; G.st.lastClear = null; G.st.combo = 0;
    G.lastCall = null; G.showCall(null);
    G.st.cueHold = G.clock + 1200;   // 「後半スタート！」が出ているあいだは、自己ベストの合図を待たせる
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
  G.stop = function () { loop.stop(); G.st.phase = "idle"; G.dragging = false; G.path = []; G.setFeverClass(false); updateCountdown(); };
  G.pause = function () {
    if (G.st.phase !== "play" || G.st.paused) return false;
    G.st.paused = true; cancelDrag(); updateCountdown(); return true;
  };
  G.resume = function () { G.st.paused = false; G.lastFrame = performance.now(); updateCountdown(); };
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
      var stopped = st.fever;                    // ブースト中は時計が止まる
      if (st.fever) {
        st.feverLeft -= dt;
        if (st.feverLeft <= 0) endFever();
        G.updateGauge();
      }
      if (!st.timeUp) {
        st.time = L.stepTime(st.time, dt, stopped);
        L.recordTimeline(st.timeline, L.elapsed(st.half, st.time), st.score);
        if (st.time <= 0) st.timeUp = true;
      }
      checkBestCue(); checkHc();
      if (st.timeUp && !G.dragging && !st.resolving) endHalf();
      G.updateHud(dt);
      // ヒント（3 秒さわらない）
      st.idle += dt;
      if (st.idle > 3000 && !G.dragging && !st.resolving && !st.timeUp) {
        if (!st.hint) st.hint = L.findHint(G.grid, 4);
      }
    }
    else if (st.phase === "halfover") updateRace(dt);   // 最後の一手ぶんまで動かしきる
    // コマの落下
    eachPiece(function (p) {
      if (p.dy < 0) {
        p.vy = (p.vy || 0) + fdt * 0.00009;
        p.dy += p.vy * fdt;
        if (p.dy >= 0) { p.dy = 0; p.vy = 0; }
      }
      if (p.pop < 1) p.pop = Math.min(1, (p.pop || 0) + fdt / 260);   // マイナスから始めると、その分だけ遅れて出る
      if (p.aura) { p.aura.t += fdt; if (p.aura.t > AURA_MS) p.aura = null; }
    });
    if (G.dragging && G.path.length) emitLine(fdt);
    var fx = G.fx;
    fx.dying = fx.dying.filter(function (d) { d.t += fdt; return d.t < (d.life || 320); });
    if (fx.fuse) { fx.fuse.t += fdt; if (fx.fuse.t >= fx.fuse.gap * (fx.fuse.pts.length - 1)) fx.fuse = null; }
    fx.particles = fx.particles.filter(function (p) {
      p.t += fdt;
      if (p.line) { /* ラインの粒・火の粉・きらめきは重力なし */ }
      else if (p.spark) { p.vx *= 0.97; p.vy = p.vy * 0.97 + 0.0003 * fdt; } else p.vy += 0.0009 * fdt;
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
    var pslot = G.dragging && G.path.length ? L.pathSlot(G.grid, G.path) : null;   // なぞっている列の顔（HC だけのうちは null）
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
      if (pslot !== null && !isSel && L.isFace(p) && p.s !== pslot && !L.isHC(p)) g.globalAlpha = 0.45;
      if (p.aura) drawAura(g, p.aura, q, now);
      drawSprite(g, spr, q.x, q.y, cell * s);
      if (L.isHC(p)) drawHcShine(g, q.x, q.y, cell * s, now);
      g.globalAlpha = 1;
    }
    // ボール待ちで残っているコマ
    G.fx.ghosts.forEach(function (gh) {
      if (gh.dead) return;
      var q = cellCenter(gh.r, gh.c);
      var spr = L.isBall(gh.cell) ? (gh.cell.big ? G.ballSprites.big : G.ballSprites.small) : G.sprites[gh.cell.s];
      drawSprite(g, spr, q.x, q.y, cell);
    });

    // なぞりの線（コマの上に描く）
    if (G.path.length) drawLine(g, now, G.path.map(function (p) { return cellCenter(p.r, p.c); }), L.lineTier(G.path.length));

    // 消えるコマ
    G.fx.dying.forEach(function (d) { if (d.t < 0) drawSprite(g, d.spr, d.x, d.y, cell * 1.06); });   // 順番待ち（すぐあとで消える）
    if (G.fx.fuse) drawFuse(g, now);
    G.fx.dying.forEach(function (d) {
      if (d.t < 0) return;
      var t = d.t / (d.life || 320);
      if (d.kind === "flame" || d.kind === "rainbow") { drawBurn(g, d, t, now); return; }
      g.globalAlpha = 1 - t;
      drawSprite(g, d.spr, d.x, d.y, cell * (1 + t * 0.6));
      g.globalAlpha = 1;
    });
    // 輪
    G.fx.rings.forEach(function (rg) {
      var t = rg.t / (rg.life || 450);
      if (t < 0) return;   // 遅れて広がる輪
      if (rg.hue != null) {   // 虹の輪：span が 0 なら 1 色、360 なら円に沿って虹色
        g.globalAlpha = 0.9 * (1 - t);
        hueRing(g, rg.x, rg.y, cell * (0.4 + (1 - Math.pow(1 - t, 2)) * rg.size), cell * (rg.w || 0.1) * (1 - t * 0.6), rg.hue, rg.span || 0);
        g.globalAlpha = 1;
        return;
      }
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
      } else if (pp0.star) {   // きらめき（4 つの角の星。大きくなって小さくなるのを 1 回だけ）
        var sr = pp0.w * Math.sin(Math.min(1, pp0.t / pp0.life) * Math.PI), si = sr * 0.22, sa = pp0.rot;
        g.setTransform(dprr, 0, 0, dprr, ox * dprr, oy * dprr);
        g.beginPath();
        for (var sk0 = 0; sk0 < 8; sk0++) {
          var sq = sk0 % 2 ? si : sr, ang = sa + sk0 * Math.PI / 4;
          g.lineTo(pp0.x + Math.cos(ang) * sq, pp0.y + Math.sin(ang) * sq);
        }
        g.closePath(); g.fill();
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
      if (t.gold) { g.lineJoin = "round"; g.lineWidth = t.size * 0.34; g.strokeStyle = GOLD.base; g.strokeText(t.text, t.x, t.y - k * cell * 0.9); }   // HC の倍率がかかった得点は金のふち
      g.lineWidth = t.size * 0.22; g.strokeStyle = "#000"; g.strokeText(t.text, t.x, t.y - k * cell * 0.9);
      g.fillStyle = t.kind ? textFill(g, t, t.y - k * cell * 0.9) : t.color || "#fff"; g.fillText(t.text, t.x, t.y - k * cell * 0.9);
      g.globalAlpha = 1;
    });
  }
  /* ---------- なぞりのライン（段階は L.lineTier） ----------
   * 0 グレー／1 オレンジ／2 太いオレンジ＋光／3 炎／4 レインボー。
   * 明るさは速く上下させず、形・位置・色相のなめらかな動きだけで見せる。shadowBlur は使わず、
   * 光は「太くて薄い線」を重ねて作る。G.reduce（動きを減らす）では phase を止め、粒とふくらみを出さない。
   */
  var LINE = [   // w：線の太さ、ring：コマの輪の太さ（どちらもマスに対する割合）
    { w: 0.11, ring: 0.055, color: "#8E8E96", badge: "#6E6E76" },
    { w: 0.2, ring: 0.07, color: "#ED6D00", badge: "#ED6D00" },
    { w: 0.29, ring: 0.085, color: "#FF7A0A", badge: "#ED6D00" },
    { w: 0.27, ring: 0.09, color: "#FF6A00", badge: "#D93A00" },
    { w: 0.34, ring: 0.1, color: null, badge: null }
  ];
  var CUE_MS = 280, HUE_PER_CELL = 62, HUE_MS = 2800;   // 虹は 2.8 秒で 1 周（ゆっくり流れる）
  /** 虹の色：色相ごとの明るさの差を半分にならしておく（黄緑は暗め・青は明るめ）。色が流れても明るさが大きく上下しない */
  function luma(h, l) {
    var a = 0.95 * Math.min(l, 1 - l);
    function f(n) { var k = (n + h / 30) % 12, v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.pow(v, 2.2); }
    return 0.2126 * f(0) + 0.7152 * f(8) + 0.0722 * f(4);
  }
  var RAINBOW = [];
  for (var hi = 0; hi < 72; hi++) {
    var want = (luma(hi * 5, 0.56) + 0.34) / 2, lo = 0.2, up = 0.9;
    for (var it = 0; it < 12; it++) { var mid = (lo + up) / 2; if (luma(hi * 5, mid) < want) lo = mid; else up = mid; }
    RAINBOW.push("hsl(" + hi * 5 + ",95%," + (lo * 100).toFixed(1) + "%)");
  }
  var RAINBOW_FEW = RAINBOW.filter(function (c, i) { return i % 8 === 0; });   // 紙ふぶき・花火用の 9 色
  function hueColor(h) { return RAINBOW[Math.floor((((h % 360) + 360) % 360) / 5) % 72]; }

  var glowC = null;
  function glowCanvas() {
    var k = 0.2, gw = Math.ceil(G.W * k), gh = Math.ceil(G.H * k);
    if (!glowC) { var c = document.createElement("canvas"); glowC = { c: c, g: c.getContext("2d") }; }
    if (glowC.c.width !== gw || glowC.c.height !== gh) { glowC.c.width = gw; glowC.c.height = gh; }
    glowC.g.setTransform(1, 0, 0, 1, 0, 0); glowC.g.clearRect(0, 0, gw, gh);
    glowC.g.setTransform(gw / G.W, 0, 0, gh / G.H, 0, 0);
    return glowC;
  }
  function strokeLine(g, w, style) { g.lineWidth = w; g.strokeStyle = style; g.stroke(); }

  /** pts：通る点、fuse：消えるときの「導火線」（残りのラインだけを描く。輪と数字は出さない）。d0 は始点までの長さ */
  function drawLine(g, now, pts, tier, fuse) {
    var cell = G.cell, n = pts.length, S = LINE[tier], i;
    var t = G.reduce ? 0 : now, hot = L.hcStep(G.st.hc).level > 0, core = hot ? "#FFD23A" : "#fff";   // HC の倍率がかかっている間は、ラインの芯が金色
    var dist = [fuse ? fuse.d0 : 0];   // 始点からの長さ（マス単位）
    for (i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / cell);
    function hueAt(d) { return d * HUE_PER_CELL - t / HUE_MS * 360; }
    // 段階が上がった合図：一度だけふくらんで戻る
    var cue = G.lineCue && !G.reduce && !fuse ? Math.min(1, (now - G.lineCue) / CUE_MS) : 1;
    var w = cell * S.w * (1 + 0.5 * Math.sin(Math.max(0, cue) * Math.PI));

    g.save();
    g.lineCap = "round"; g.lineJoin = "round";
    function trace() {
      g.beginPath();
      pts.forEach(function (q, k) { if (k) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
    }
    if (n > 1) {
      trace();
      if (tier === 0) {
        strokeLine(g, w + cell * 0.05, "rgba(11,11,12,.55)");
        strokeLine(g, w, S.color);
      } else if (tier === 1) {
        strokeLine(g, w + cell * 0.05, "rgba(11,11,12,.5)");
        strokeLine(g, w, "#FF8A24");
        strokeLine(g, cell * (hot ? 0.09 : 0.07), core);
      } else if (tier === 2) {
        strokeLine(g, w + cell * 0.42, "rgba(255,138,36,.13)");
        strokeLine(g, w + cell * 0.26, "rgba(255,138,36,.2)");
        strokeLine(g, w + cell * 0.12, "rgba(255,138,36,.34)");
        strokeLine(g, w, S.color);
        strokeLine(g, cell * (hot ? 0.12 : 0.1), core);
      } else if (tier === 3) {
        strokeLine(g, w + cell * 0.36, "rgba(255,70,0,.1)");
        strokeLine(g, w + cell * 0.18, "rgba(255,70,0,.18)");
        if (!G.reduce) drawFlames(g, pts, w, now);
        trace();
        strokeLine(g, w, "#E8330A");
        strokeLine(g, w * 0.7, "#FF7A00");
        strokeLine(g, w * 0.42, "#FFC22E");
        strokeLine(g, w * 0.17, hot ? "#FFE98A" : "#FFF3C4");
      } else {
        // 虹：となりのコマまでの区間ごとに色をつなぐ（端の色が同じなので継ぎ目は見えない）
        var rainbow = function (gg, ww) {
          gg.lineCap = "round"; gg.lineWidth = ww;
          for (var a = 1; a < n; a++) {
            var gr = gg.createLinearGradient(pts[a - 1].x, pts[a - 1].y, pts[a].x, pts[a].y);
            for (var k = 0; k <= 4; k++) gr.addColorStop(k / 4, hueColor(hueAt(dist[a - 1] + (dist[a] - dist[a - 1]) * k / 4)));
            gg.strokeStyle = gr;
            gg.beginPath(); gg.moveTo(pts[a - 1].x, pts[a - 1].y); gg.lineTo(pts[a].x, pts[a].y); gg.stroke();
          }
        };
        // 光の広がり：小さな裏の画面に太く描いて、薄く引きのばす（ぼけるので、ぼかしの処理がいらない）
        [[0.42, 0.2], [0.18, 0.34]].forEach(function (gl) {
          var gc = glowCanvas(); rainbow(gc.g, w + cell * gl[0]);
          g.globalAlpha = gl[1]; g.drawImage(gc.c, 0, 0, G.W, G.H);
        });
        g.globalAlpha = 1;
        rainbow(g, w);
        trace(); strokeLine(g, cell * (hot ? 0.11 : 0.08), hot ? "#FFDF6B" : "rgba(255,255,255,.85)");
      }
    }
    if (fuse) { g.restore(); return; }
    // コマの輪
    g.lineWidth = cell * S.ring;
    pts.forEach(function (q, k) {
      if (tier === 3) {
        var rg = g.createLinearGradient(0, q.y - cell * 0.5, 0, q.y + cell * 0.5);
        rg.addColorStop(0, "#FFC22E"); rg.addColorStop(0.5, "#FF7A00"); rg.addColorStop(1, "#E8330A");
        g.strokeStyle = rg;
      } else g.strokeStyle = tier === 4 ? hueColor(hueAt(dist[k])) : S.color;
      if (G.path[k] && L.isHC(L.at(G.grid, G.path[k]))) g.strokeStyle = GOLD.base;
      g.beginPath(); g.arc(q.x, q.y, cell * 0.5, 0, Math.PI * 2); g.stroke();
    });
    // つないだ数
    var last = pts[n - 1], bx = last.x + cell * 0.32, by = last.y - cell * 0.32;
    g.fillStyle = tier === 4 ? hueColor(hueAt(dist[n - 1])) : S.badge;
    g.beginPath(); g.arc(bx, by, cell * 0.2, 0, Math.PI * 2); g.fill();
    g.font = "900 " + Math.round(cell * 0.24) + "px " + Faces.FONT;
    g.textAlign = "center"; g.textBaseline = "middle";
    if (tier === 4) { g.lineWidth = cell * 0.05; g.strokeStyle = "rgba(11,11,12,.8)"; g.strokeText(String(n), bx, by + cell * 0.01); }
    g.fillStyle = "#fff"; g.fillText(String(n), bx, by + cell * 0.01);
    g.restore();
  }
  /** 炎：ラインに沿って並べた炎の舌（上向き）と、ふくらみのちがう丸をひとつの形にして塗る（塗りは色ごとに 1 回） */
  function drawFlames(g, pts, w, now) {
    var cell = G.cell, s = now / 1000, samples = [];
    for (var i = 1; i < pts.length; i++) for (var k = 0; k < 4; k++) {
      var f = k / 4;
      samples.push({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f });
    }
    samples.push(pts[pts.length - 1]);
    [["rgba(232,51,10,.62)", 1], ["rgba(255,122,0,.72)", 0.72], ["rgba(255,194,46,.8)", 0.42]].forEach(function (lay) {
      var z = lay[1];
      g.beginPath();
      samples.forEach(function (q, j) {
        var a = Math.sin(s * 6.1 + j * 1.9), b = Math.sin(s * 8.7 + j * 3.1 + 1), sway = Math.sin(s * 4.3 + j * 0.8);
        var r = w * 0.5 * z * (1.2 + 0.22 * a), h = cell * z * (0.36 + 0.09 * a + 0.07 * b);
        var tx = q.x + sway * cell * 0.08, ty = q.y - h;
        g.moveTo(q.x - r, q.y);
        g.quadraticCurveTo(q.x - r * 0.9, q.y - h * 0.5, tx, ty);
        g.quadraticCurveTo(q.x + r * 0.9, q.y - h * 0.45, q.x + r, q.y);
        g.arc(q.x, q.y, r, 0, Math.PI);
        g.closePath();
      });
      g.fillStyle = lay[0]; g.fill();
    });
  }
  /* ---------- コマが消える演出（段階は L.clearFx → L.lineTier。ラインと同じ世界観） ---------- */
  var AURA_MS = 900;
  /** 導火線：なぞった順に、残りのラインが先頭から短くなっていく */
  function drawFuse(g, now) {
    var f = G.fx.fuse, at = f.t / f.gap, i = Math.floor(at), k = at - i, a = f.pts[i], b = f.pts[i + 1];
    if (!b) return;
    var head = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    drawLine(g, now, [head].concat(f.pts.slice(i + 1)), f.tier, { d0: f.dist[i] + (f.dist[i + 1] - f.dist[i]) * k });
    g.fillStyle = f.tier === 3 ? "#FFE9A8" : "#fff";
    g.beginPath(); g.arc(head.x, head.y, G.cell * 0.17, 0, Math.PI * 2); g.fill();
  }
  /** 立ちのぼる炎の柱：h は高さ、w は幅、seed はコマごとのゆらぎのずれ */
  function drawPillar(g, x, y, w, h, seed, now, alpha) {
    var s = now / 1000;
    [["#E8330A", 1, 0.8], ["#FF7A00", 0.72, 0.85], ["#FFC22E", 0.44, 0.9]].forEach(function (lay) {
      var z = lay[1];
      g.globalAlpha = alpha * lay[2]; g.fillStyle = lay[0];
      g.beginPath();
      [[-0.36, 0.46], [-0.18, 0.78], [0.02, 1], [0.2, 0.7], [0.36, 0.5]].forEach(function (tg, j) {
        var bx = x + tg[0] * w * z, r = w * 0.17 * z, hh = h * z * tg[1] * (1 + 0.12 * Math.sin(s * 7 + seed + j * 2.1));
        var tx = bx + Math.sin(s * 5 + seed * 1.7 + j) * w * 0.13;
        g.moveTo(bx - r, y);
        g.bezierCurveTo(bx - r * 1.2, y - hh * 0.45, tx - r * 0.2, y - hh * 0.6, tx, y - hh);
        g.bezierCurveTo(tx + r * 0.3, y - hh * 0.6, bx + r * 1.2, y - hh * 0.4, bx + r, y);
        g.arc(bx, y, r, 0, Math.PI);
        g.closePath();
      });
      g.fill();
    });
    g.globalAlpha = 1;
  }
  /** 虹の輪：hue から始めて span 度ぶんを円に沿って並べる（0 なら 1 色） */
  function hueRing(g, x, y, r, w, hue, span) {
    g.lineWidth = w; g.lineCap = "butt";
    if (span && g.createConicGradient) {   // 円に沿ったグラデーション（継ぎ目なし）
      var cg = g.createConicGradient(0, x, y);
      for (var k = 0; k <= 12; k++) cg.addColorStop(k / 12, hueColor(hue + span * k / 12));
      g.strokeStyle = cg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      return;
    }
    var n = span ? 24 : 1;                 // 古い Safari：24 色に区切って描く
    for (var i = 0; i < n; i++) {
      g.strokeStyle = hueColor(hue + span * i / n);
      g.beginPath(); g.arc(x, y, r, i / n * Math.PI * 2, (i + 1) / n * Math.PI * 2 + (span ? 0.02 : 0)); g.stroke();
    }
  }
  /** 1 コマが燃え上がる（flame）／虹の光になる（rainbow）。t は 0〜1 */
  function drawBurn(g, d, t, now) {
    var cell = G.cell, fire = d.kind === "flame", color = fire ? "#FF6A00" : hueColor(d.hue);
    var gone = G.reduce ? 1 - t : Math.max(0, 1 - t / 0.55);            // 顔は前半で消える
    if (gone > 0) {
      var sz = G.reduce ? 1 : fire ? 1 - t * 0.25 : 1 + t * 0.35;
      g.globalAlpha = gone; drawSprite(g, d.spr, d.x, d.y, cell * sz);
      g.globalAlpha = gone * (G.reduce ? 0.55 : Math.min(0.8, 0.25 + t * 1.4)); g.fillStyle = color;
      g.beginPath(); g.arc(d.x, d.y, cell * 0.46 * sz, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
    if (G.reduce) return;
    if (fire) {
      var rise = 1 - Math.pow(1 - Math.min(1, t / 0.5), 2), out = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
      drawPillar(g, d.x, d.y + cell * (0.34 - 0.3 * t), cell * (0.95 - 0.4 * t), cell * (0.4 + 1.15 * rise), d.x * 0.13 + d.y * 0.07, now, out);
    } else {
      // 光の玉：中心の色がふくらみながら薄れる
      var r = cell * (0.3 + 0.55 * t), gr = g.createRadialGradient(d.x, d.y, 0, d.x, d.y, r);
      gr.addColorStop(0, color); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.globalAlpha = 0.75 * (1 - t); g.fillStyle = gr;
      g.beginPath(); g.arc(d.x, d.y, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
  /** できたボールの後ろ：炎の中から／虹の光の中から出てくる */
  function drawAura(g, a, q, now) {
    if (a.t < 0) return;
    var cell = G.cell, k = a.t / AURA_MS, al = Math.min(1, (1 - k) * 1.6);
    if (a.kind === "flame") {
      if (G.reduce) { g.globalAlpha = al * 0.7; g.strokeStyle = "#FF6A00"; g.lineWidth = cell * 0.08; g.beginPath(); g.arc(q.x, q.y, cell * 0.47, 0, Math.PI * 2); g.stroke(); }
      else drawPillar(g, q.x, q.y + cell * 0.32, cell * 1.15, cell * (1.25 - 0.35 * k), 3, now, al);
    } else {
      var h = a.hue + (G.reduce ? 0 : k * 160), grow = G.reduce ? 0 : 0.12 * k;
      g.globalAlpha = al * 0.35; hueRing(g, q.x, q.y, cell * (0.52 + grow), cell * 0.26, h, 360);
      g.globalAlpha = al * 0.95; hueRing(g, q.x, q.y, cell * (0.47 + grow), cell * 0.08, h, 360);
    }
    g.globalAlpha = 1;
  }
  /** 得点の数字の色味（炎：上から黄→赤、虹：左から右へ虹色。色は動かさない） */
  function textFill(g, t, y) {
    var gr, i;
    if (t.kind === "flame") {
      gr = g.createLinearGradient(0, y - t.size * 0.42, 0, y + t.size * 0.42);
      gr.addColorStop(0, "#FFE27A"); gr.addColorStop(0.5, "#FF8A1A"); gr.addColorStop(1, "#E8330A");
    } else {
      var half = t.size * String(t.text).length * 0.3;
      gr = g.createLinearGradient(t.x - half, 0, t.x + half, 0);
      for (i = 0; i <= 6; i++) gr.addColorStop(i / 6, hueColor(i * 50));
    }
    return gr;
  }
  /** 1 コマ分の粒。数は L.clearFx の per（上限つき） */
  function clearParticles(q, cf, hue) {
    var c = G.cell, P = G.fx.particles, n = Math.min(cf.per, L.FX_PARTICLE_BUDGET - P.length);
    for (var i = 0; i < n; i++) {
      var an = Math.random() * Math.PI * 2, x = q.x + (Math.random() - 0.5) * c * 0.6;
      if (cf.kind === "flame") {
        if (i % 4 === 3) {   // 燃えかす：黒っぽい小さなかけらが落ちる
          P.push({ x: x, y: q.y + c * 0.1, vx: (Math.random() - 0.5) * 0.08, vy: -0.03, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.02,
            w: c * (0.05 + Math.random() * 0.05), h: c * 0.05, color: i % 8 === 3 ? "#5A4038" : "#8A4A2A", t: 0, life: 550 + Math.random() * 300 });
        } else {             // 火の粉：上へ
          P.push({ line: true, spark: true, x: x, y: q.y - Math.random() * c * 0.3, vx: (Math.random() - 0.5) * 0.07, vy: -c * (0.002 + Math.random() * 0.0035), rot: 0, vr: 0,
            w: c * (0.025 + Math.random() * 0.035), h: 0, color: ["#FFC22E", "#FF7A00", "#FF4A12"][i % 3], t: 0, life: 500 + Math.random() * 400 });
        }
      } else {
        var star = i % 4 === 3, sp = c * (0.0012 + Math.random() * 0.0028) * (star ? 0.6 : 1);
        P.push({ line: true, star: star, spark: !star, x: q.x, y: q.y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, rot: Math.random() * 1.5, vr: 0.0012,
          w: c * (star ? 0.13 + Math.random() * 0.1 : 0.03 + Math.random() * 0.04), h: 0, color: star && i % 8 === 3 ? "#fff" : hueColor(hue + (Math.random() - 0.5) * 50),
          t: 0, life: (star ? 700 : 480) + Math.random() * 300 });
      }
    }
  }
  /** なぞり中の粒：炎は火の粉（上にのぼる）、レインボーはきらめき。粒全体の上限の中で、ラインの分は 40 個まで */
  var LINE_PARTICLES = 40;
  function emitLine(dt) {
    var tier = L.lineTier(G.path.length);
    if (G.reduce || tier < 3) { G.lineEmit = 0; return; }
    G.lineEmit = Math.min(4, (G.lineEmit || 0) + dt * (tier === 3 ? 0.045 : 0.05));
    var live = 0;
    G.fx.particles.forEach(function (p) { if (p.line) live++; });
    while (G.lineEmit >= 1) {
      G.lineEmit--;
      if (live >= LINE_PARTICLES || G.fx.particles.length >= L.FX_PARTICLE_BUDGET) continue;
      live++;
      var i = 1 + Math.floor(Math.random() * (G.path.length - 1)), f = Math.random();
      var a = cellCenter(G.path[i - 1].r, G.path[i - 1].c), b = cellCenter(G.path[i].r, G.path[i].c);
      var x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, c = G.cell;
      if (tier === 3) {
        G.fx.particles.push({ line: true, spark: true, x: x + (Math.random() - 0.5) * c * 0.3, y: y, vx: (Math.random() - 0.5) * 0.03, vy: -c * (0.0012 + Math.random() * 0.0012),
          rot: 0, vr: 0, w: c * (0.025 + Math.random() * 0.03), h: 0, color: ["#FFC22E", "#FF7A00", "#FF4A12"][Math.floor(Math.random() * 3)], t: 0, life: 550 + Math.random() * 350 });
      } else {
        var an = Math.random() * Math.PI * 2, d = c * (0.1 + Math.random() * 0.4);
        G.fx.particles.push({ line: true, star: true, x: x + Math.cos(an) * d, y: y + Math.sin(an) * d, vx: Math.cos(an) * 0.012, vy: Math.sin(an) * 0.012 - 0.01,
          rot: Math.random() * 1.5, vr: 0.0012, w: c * (0.09 + Math.random() * 0.08), h: 0, color: Math.random() < 0.4 ? "#fff" : hueColor(Math.random() * 360), t: 0, life: 700 + Math.random() * 400 });
      }
    }
  }
  /** つなぎの数が変わったあと：段階が上がっていたら合図を出す（1 回の動きで何段か上がっても合図は 1 つ） */
  function lineCue(before) {
    var tier = L.lineTier(G.path.length);
    if (tier <= L.lineTier(before)) return;
    G.lineCue = performance.now();
    Sound.play("lineup", tier);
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
    if (opts) { t.life = opts.life; t.grow = opts.grow; t.kind = opts.kind; t.gold = opts.gold; }
    G.fx.texts.push(t);
  }
  /**
   * 盤面の上に大きく出る文字（DOM・拡大とフェードのみで点滅なし）。同時に出るのは 1 つだけ。
   * opts.sub：下に添える小さな文字、opts.size：大きさ（px。盤面の幅に収まるよう自動で縮める）
   */
  var BT_SIZE = { t1: 40, t2: 48, t3: 54, t4: 54, dunk: 46, gold: 40, chain: 30, fever: 36, end: 64, start: 40, normal: 34, record: 58, hc: 46 };
  function bigText(text, kind, opts) {
    opts = opts || {};
    // NEW RECORD! が出ているあいだは、ほかの掛け声を出さない（同時に出る文字は 1 つ。ハーフの終わりなどは優先）
    if (performance.now() < (G.recordUntil || 0) && kind !== "end" && kind !== "start" && !opts.force) return;
    if (performance.now() < (G.hcUntil || 0) && kind !== "end" && kind !== "start" && !opts.force) return;   // HC の作戦のカットインも同じ
    if (kind === "end" || kind === "start" || opts.force) clearHcCutin();
    var layer = document.getElementById("fx-layer");
    layer.querySelectorAll(".big-text").forEach(function (old) { old.remove(); });
    var el = document.createElement("div");
    el.className = "big-text bt-" + (kind || "normal") + (opts.look ? " bt-" + opts.look : "");   // look：flame / rainbow（文字の色味）
    var main = document.createElement("span"); main.className = "bt-main"; main.textContent = text; main.setAttribute("data-text", text);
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
    if (G.reduce || !m || performance.now() < (G.hcUntil || 0)) return;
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
        G.path = np; G.dragging = true; G.lastPt = pt; G.lineCue = 0; G.lineEmit = 0;
        Sound.play("tick", 1); vibrate(5);
        passHc(pos);
        G.showDrag();
      }
    });
    cv.addEventListener("pointermove", function (e) {
      if (!G.dragging || e.pointerId !== G.pointerId) return;
      e.preventDefault();
      var pt = localPt(e), from = G.lastPt || pt;
      var len0 = G.path.length;
      var dist = Math.hypot(pt.x - from.x, pt.y - from.y), steps = Math.max(1, Math.ceil(dist / (G.cell / 5)));
      for (var i = 1; i <= steps; i++) {
        var sp = { x: from.x + (pt.x - from.x) * i / steps, y: from.y + (pt.y - from.y) * i / steps };
        var pos = cellAt(sp, true);
        if (!pos) continue;
        var before = G.path.length, np = L.extendPath(G.grid, G.path, pos);
        if (np !== G.path) {
          G.path = np;
          if (np.length > before) { Sound.play("tick", np.length); vibrate(4); passHc(pos); }
          G.showDrag();
        }
      }
      G.lastPt = pt;
      lineCue(len0);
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
    var hot = L.hcStep(st.hc).level > 0;            // この得点に HC の倍率がかかっているか
    var mv = L.scoreMove(st.hc, res.hc, L.chainPoints(res.n), { combo: st.combo, fever: st.fever, buzzer: buzzer }), pts = mv.points;
    gainHc(mv);
    st.score += pts; st.clears++;
    st.maxChain = Math.max(st.maxChain, res.n);
    var m = G.lineup[res.slot];
    if (res.hc && res.slot !== L.HC_SLOT) { addMember(m, res.n - res.hc); addMember(G.lineup[L.HC_SLOT], res.hc); }
    else addMember(m, res.n);
    // 演出（つないだ数で段階を分ける）
    var tier = L.chainTier(res.n, G.reduce);     // 掛け声・ゆれなど
    var cf = L.clearFx(res.n, G.reduce);          // コマの消え方（ラインと同じ段階）
    var look = cf.kind === "flame" || cf.kind === "rainbow" ? cf.kind : null;
    var cpts = path.map(function (p) { return cellCenter(p.r, p.c); }), cd = [0];
    for (var ci = 1; ci < cpts.length; ci++) cd.push(cd[ci - 1] + Math.hypot(cpts[ci].x - cpts[ci - 1].x, cpts[ci].y - cpts[ci - 1].y) / G.cell);
    var hue0 = -performance.now() / HUE_MS * 360;  // 離した瞬間のラインの色を、そのままコマに引きつぐ
    function pieceHue(i) { return hue0 + cd[i] * HUE_PER_CELL; }
    G.lastTier = tier.tier;
    var big = res.n >= L.BALL_MIN;
    var order = {}; path.forEach(function (p, i) { order[p.r + "," + p.c] = i; });
    var gap = tier.popSeq ? Math.min(45, 320 / res.n) : 0;
    res.removed.forEach(function (it) {
      var i = order[it.r + "," + it.c] || 0, d = i * gap;
      var q = cellCenter(it.r, it.c);
      var spr = L.isBall(it.cell) ? (it.cell.big ? G.ballSprites.big : G.ballSprites.small) : G.sprites[it.cell.s];
      G.fx.dying.push({ spr: spr, x: q.x, y: q.y, t: -d, kind: L.isHC(it.cell) ? "gold" : cf.kind, life: cf.life, hue: pieceHue(i) });
      var boom = function () {
        if (L.isHC(it.cell)) { goldBurst(q); return; }
        if (look) {
          clearParticles(q, cf, pieceHue(i));
          if (look === "rainbow" && !G.reduce) G.fx.rings.push({ x: q.x, y: q.y, t: 0, size: 0.75, hue: pieceHue(i), life: 420 });
          return;
        }
        var ring = cf.kind === "ring", sp = ring ? Math.floor(cf.per / 3) : 0;   // 5〜6 個は紙ふぶきに光の粒もまぜる
        confetti(q.x, q.y, cf.per - sp, 1 + tier.tier * 0.18);
        if (sp) sparks(q.x, q.y, sp, 1 + tier.tier * 0.2);
        if (ring && !G.reduce) G.fx.rings.push({ x: q.x, y: q.y, t: 0, size: 0.8, color: "255,154,60", life: 460 });   // 5〜6 個：光の輪
      };
      if (d) after(d, boom); else boom();
    });
    var popEnd = gap * res.n;
    if (res.ball) {
      // 最後のコマが消えるところ（炎・虹の光の中）から出てくる
      res.ball.cell.pop = -Math.max(0, popEnd - gap) / 260; res.ball.cell.dy = 0;
      if (look) res.ball.cell.aura = { kind: look, t: -Math.max(0, popEnd - gap), hue: pieceHue(path.length - 1) };
      after(popEnd, function () { Sound.play("ballmade"); });
    }
    if (look && gap && !G.reduce) G.fx.fuse = { pts: cpts, dist: cd, gap: gap, t: 0, tier: cf.tier };
    var lastP = path[path.length - 1], lq = cellCenter(lastP.r, lastP.c);
    for (var bi = 0; bi < cf.big; bi++) {   // 最後のコマから大きく広がる輪
      G.fx.rings.push(look === "rainbow" ? { x: lq.x, y: lq.y, t: -popEnd - bi * 130, size: 2.6 + bi * 0.7, hue: pieceHue(path.length - 1) + bi * 60, span: 360, w: 0.16, life: 650 }
        : { x: lq.x, y: lq.y, t: 0, size: 2.2, color: "255,154,60", life: 560 });
    }
    var col = tier.tier >= 2 ? "#FF9A3C" : tier.tier === 1 ? "#FFC870" : "#fff";
    after(Math.min(popEnd, 200), function () {
      var ty = tier.cutin ? Math.min(lq.y, G.H * 0.2) : lq.y;   // カットインの帯に隠れない高さへ
      floatText("+" + pts.toLocaleString(), lq.x, ty, G.cell * 0.45 * tier.scoreScale, col, { life: 900 + tier.tier * 150, grow: tier.tier >= 2, kind: look, gold: hot });
    });
    if (look) Sound.play(look === "flame" ? "flameSeq" : "sparkleSeq", { n: res.n, gap: gap }); else Sound.play("clear", res.n);
    var stinger = [null, "nice", "great", "amazing", "unbelievable"][tier.tier];
    if (stinger) Sound.play(stinger, tier.cheer);
    vibrate(tier.tier >= 3 ? [40, 40, 60] : tier.tier >= 1 ? 30 : 15);
    if (!G.reduce) G.fx.shake = Math.max(tier.shake, Math.min(2, res.n * 0.4));
    G.showCall(m, res.n, true, res.hc);
    showCombo();
    var sub = res.n >= L.BIG_BALL_MIN ? "ダンクボール出現！ タップで発動" : res.n >= L.BALL_MIN ? "ボール出現！ タップで発動" : null;
    if (tier.word) bigText(tier.word, "t" + tier.tier, { sub: sub, ms: 1100 + tier.tier * 100, look: look });
    if (tier.cutin) after(Math.min(popEnd, 120), function () { cutin(m, res.n, tier.cutin); });
    if (tier.screenConfetti && window.FX) FX.rain(tier.screenConfetti, { spread: 600, life: 2600, fill: 0.55, colors: look === "rainbow" ? RAINBOW_FEW : null });
    if (tier.wave) G.fx.waves.push({ t: 0 });
    if (tier.fireworks && window.FX) {
      var c0 = FX.centerOf(G.canvas);
      for (var f = 0; f < tier.fireworks; f++) {
        FX.firework(c0.x + (f % 2 ? 1 : -1) * G.W * (0.18 + 0.12 * f / tier.fireworks), c0.y - G.H * (0.15 + 0.1 * (f % 3)), 150 + f * 260, look === "rainbow" ? RAINBOW_FEW : null);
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
    var gained = 0, step = L.hcStep(st.hc);
    res.waves.forEach(function (w) { w.faces.forEach(function (f) { if (L.isHC(f.cell)) gained++; }); });
    var mv = L.scoreMove(st.hc, gained, L.ballPoints(res), { combo: st.combo, fever: st.fever }), pts = mv.points;
    gainHc(mv);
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
            var q = cellCenter(gh.r, gh.c);
            if (L.isHC(gh.cell)) goldBurst(q); else confetti(q.x, q.y, 5, 1.1);
          }
        });
        if (wi > 0) { bigText(cf.text, "chain", { size: cf.size, sub: "得点 ×" + L.cascadeMult(wi), ms: 1000 }); Sound.play("cascade", cf.pitch); vibrate(25); }
        if (!G.reduce) G.fx.shake = Math.max(w.balls.some(function (b) { return b.big; }) ? 12 : 7, cf.shake);
        var sum = w.faces.length * L.BALL_FACE_POINT * L.cascadeMult(wi);
        var q0 = cellCenter(w.balls[0].r, w.balls[0].c);
        if (sum) floatText("+" + L.finalScore(sum, { combo: st.combo, fever: st.fever, hc: step.mult }), q0.x, q0.y, G.cell * 0.55, "#FFD23F", { gold: step.level > 0 });
      });
    });
    // 経験値と MVP
    var bySlot = {};
    res.waves.forEach(function (w) { w.faces.forEach(function (f) { bySlot[f.cell.s] = (bySlot[f.cell.s] || 0) + 1; }); });
    var bestSlot = null;
    Object.keys(bySlot).forEach(function (s) {
      addMember(G.lineup[s], bySlot[s]);
      if (bestSlot == null || +bestSlot === L.HC_SLOT || (+s !== L.HC_SLOT && bySlot[s] > bySlot[bestSlot])) bestSlot = s;   // 名前を呼ぶのは HC 以外を先に
    });
    var total = Object.keys(bySlot).reduce(function (a, s) { return a + bySlot[s]; }, 0);
    if (bestSlot != null) G.showCall(G.lineup[bestSlot], total, true, gained);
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
    var added = L.refill(G.grid, G.rng, L.SLOTS, 0.3, hcRate());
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
    bigText("ブザービーター！", "dunk", { force: true });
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
  /** ブースト中の得点倍率の文字。HC の倍率がかかっていれば合計（札と同じ数字） */
  function feverMultText() { var h = L.hcStep(G.st.hc); return h.level ? " ×" + L.boostMult(h.mult, true).toFixed(1) : "2倍"; }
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
    bigText("ブースト！ 得点" + feverMultText(), "fever");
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
    label.textContent = st.fever ? "ブースト中　得点" + feverMultText() + "・時計ストップ" : "ブーストゲージ";
  };

  /* ---------- ハーフ終了 ---------- */
  function endHalf() {
    var st = G.st;
    if (st.phase !== "play") return;
    st.phase = "halfover";
    L.closeTimeline(st.timeline, st.half, st.score);
    updateCountdown();
    if (st.fever) endFever();
    cancelDrag();
    st.hint = null;
    if (!st.buzzer) { Sound.play(st.half === 1 ? "whistle" : "buzzer"); }
    bigText(st.half === 1 ? "ハーフタイム" : "タイムアップ", "end", { sub: st.half === 1 ? "前半終了" : "試合終了" });
    setTimeout(function () { if (G.onHalfEnd) G.onHalfEnd(st.half); }, st.buzzer ? 1900 : 1500);
  }

  /* ---------- 自己ベストとの競走（SCORE の下のゲージ） ----------
   * 左端 0・右端＝自己ベスト。オレンジ＝今の得点、グレーの印＝「自己ベストのときの今ごろ」。
   * 判定と位置は logic.js（compareBest・raceBar・nextBestCue）。ここは表示だけ。DOM は値が変わったときだけ書く。
   */
  var race = null, RE = null;
  function resetRace() {
    if (!RE) {
      RE = {};
      ["race", "race-left", "race-right", "race-fill", "race-over", "race-best", "race-tip", "race-pace", "race-cue", "hud-score"].forEach(function (id) { RE[id] = document.getElementById(id); });
    }
    race = { fill: 0, best: 1, pace: 0, diff: 0, over: 0, toBest: G.best.score, textAt: 0, left: null, right: null, cls: null, tf: {}, burstAt: 0, recorded: false };
    G.recordUntil = 0;
    clearTimeout(cueTimer); RE["race-cue"].className = "race-cue";
    RE["hud-score"].classList.remove("close", "new");
  }
  function setTf(id, v) { if (race.tf[id] !== v) { race.tf[id] = v; RE[id].style.transform = v; } }
  function pct(v) { return (v * 100).toFixed(2) + "%"; }
  function signed(n) { return (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n).toLocaleString(); }
  function updateRace(dt) {
    if (!race) return;
    var st = G.st, best = G.best.score, now = performance.now();
    var cmp = L.compareBest(st.score, best, G.best.timeline, L.elapsed(st.half, st.time));
    var burst = race.burstAt && now - race.burstAt < 380;           // 更新した瞬間：いったん満タンにしてから「更新中」の形へ
    var to = burst ? { fill: 1, best: 1, pace: cmp.pace / best } : L.raceBar(cmp, best);
    var k = !dt || G.reduce ? 1 : 1 - Math.exp(-dt / 110), kp = !dt || G.reduce ? 1 : 1 - Math.exp(-dt / 160);
    race.fill += (to.fill - race.fill) * k; race.best += (to.best - race.best) * k; race.pace += (to.pace - race.pace) * k;
    race.diff += (cmp.diff - race.diff) * kp; race.over += (cmp.over - race.over) * kp; race.toBest += (cmp.toBest - race.toBest) * kp;
    var over = cmp.mode === "over" && !burst;
    var cls = "race " + (over ? "over" : cmp.mode === "over" ? "chase" : cmp.mode) + (cmp.mode === "none" ? "" : cmp.diff > 0 ? " lead" : " behind") +
      (cmp.mode === "chase" && cmp.ratio >= 0.8 ? " near" : "") + (burst ? " burst" : "") +
      (race.pace < 0.14 ? " pl" : race.pace > 0.86 ? " pr" : "");
    if (cls !== race.cls) { race.cls = cls; RE.race.className = cls; }
    if (cmp.mode === "none") {
      if (race.left !== "none") { race.left = "none"; RE["race-left"].textContent = "最初の記録を作ろう"; RE["race-right"].textContent = ""; }
      return;
    }
    setTf("race-fill", "scaleX(" + Math.min(race.fill, race.best).toFixed(4) + ")");
    setTf("race-over", "translateX(" + pct(race.best) + ") scaleX(" + Math.max(0, race.fill - race.best).toFixed(4) + ")");
    setTf("race-best", "translateX(" + pct(race.best) + ")");
    setTf("race-tip", "translateX(" + pct(Math.min(1, race.fill)) + ")");
    setTf("race-pace", "translateX(" + pct(race.pace) + ")");
    if (dt && now - race.textAt < 70) return;                        // 数字は 1 秒に 14 回まで
    race.textAt = now;
    function near(v, target) { return Math.abs(v - target) < 10 ? target : Math.round(v / 10) * 10; }
    var left = cmp.mode === "over" ? "自己ベスト <b>+" + Math.max(10, near(race.over, cmp.over)).toLocaleString() + "</b> 更新中"
      : "自己ベスト " + best.toLocaleString() + (cmp.toBest ? "　あと <b>" + near(race.toBest, cmp.toBest).toLocaleString() + "</b>" : "　<b>並んだ！</b>");
    var d = near(race.diff, cmp.diff), right = (d > 0 ? "▲ " : d < 0 ? "▼ " : "") + "ペース <b>" + signed(d) + "</b>";
    if (left !== race.left) { race.left = left; RE["race-left"].innerHTML = left; }
    if (right !== race.right) { race.right = right; RE["race-right"].innerHTML = right; }
  }
  /** ゲージの文字の行に重ねる短い合図（盤面には出さない） */
  var cueTimer = 0;
  function raceCue(text, kind, ms) {
    var el = RE["race-cue"];
    el.textContent = text; el.className = "race-cue"; void el.offsetWidth; el.className = "race-cue show " + (kind || ""); el.style.animationDuration = (ms || 1500) + "ms";
    clearTimeout(cueTimer); cueTimer = setTimeout(function () { el.className = "race-cue"; }, ms || 1500);
  }
  function checkBestCue() {
    var st = G.st;
    if (G.clock < st.cueHold) return;
    var cue = L.nextBestCue(st.cue, st.score, G.best.score);
    if (!cue) return;
    if (cue.id === "record") return recordMoment();
    if (cue.id === "half") raceCue("折り返し！");
    if (cue.id === "near") raceCue("自己ベストまであと " + cue.toBest.toLocaleString());
    if (cue.id === "close") { raceCue("あと少し！", "strong"); RE["hud-score"].classList.add("close"); }
    if (cue.id === "plus") raceCue("+" + cue.n.toLocaleString(), "gold");
    Sound.play(cue.id === "plus" ? "bestplus" : "bestcue", st.cue.stage);
  }
  /* ---------- HC の作戦（COACH'S CALL） ----------
   * 消した HC の累計で、それ以降の得点に倍率（判定は logic.js の hcStep・scoreMove）。
   * 大きな文字の優先：カウントダウン ＞ NEW RECORD! ＞ HC の作戦 ＞ ほかの掛け声
   */
  var hcShown = null, hcPending = null, hcBumpTimer = 0;
  function hcCmp() { return L.compareBest(G.st.score, G.best.score, G.best.timeline, L.elapsed(G.st.half, G.st.time)); }
  function hcRate() { return !G.lineup[L.HC_SLOT] ? 0 : G.hcRateForce || L.hcRate(G.st.half, hcCmp()); }
  function hcEl() { return document.getElementById("hc-badge"); }
  function resetHc() {
    hcShown = null; hcPending = null; G.hcUntil = 0; clearHcCutin();
    var hc = G.lineup[L.HC_SLOT], el = hcEl();
    el.hidden = !hc;
    if (!hc) return;
    var f = document.getElementById("hc-face"); f.innerHTML = ""; f.appendChild(Faces.avatar(hc, "20px"));
  }
  /** SCORE の横の札（変わったときだけ書く）。ブースト中は合計の倍率 */
  function updateHcBadge() {
    var st = G.st, s = L.hcStep(st.hc), key = st.hc + "|" + st.fever;
    if (key === hcShown) return;
    hcShown = key;
    var dots = "";
    for (var i = 0; i < 4; i++) dots += "<i" + (i < s.filled ? " class='on'" : "") + "></i>";
    hcEl().classList.toggle("active", s.level > 0);
    document.getElementById("hc-mult").textContent = "×" + L.boostMult(s.mult, st.fever).toFixed(1);
    document.getElementById("hc-dots").innerHTML = s.next ? dots : "MAX";
  }
  function gainHc(mv) {
    if (mv.hc === G.st.hc) return;
    G.st.hc = mv.hc;
    if (mv.up) hcPending = mv.up;
    clearTimeout(hcBumpTimer);
    hcBumpTimer = setTimeout(function () { var el = hcEl(); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }, 520);
  }
  function goldSparks(q, n, power) {
    if (G.reduce) n = Math.ceil(n / 5);
    n = Math.min(n, L.FX_PARTICLE_BUDGET - G.fx.particles.length);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.06 + Math.random() * 0.2) * power;
      G.fx.particles.push({ spark: true, x: q.x, y: q.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: 0, vr: 0,
        w: G.cell * (0.025 + Math.random() * 0.035), h: 0, color: GOLD.parts[i % 3], t: 0, life: 380 + Math.random() * 320 });
    }
  }
  /** なぞっている途中で HC のコマを通った */
  function passHc(pos) {
    if (!L.isHC(G.grid[pos.r][pos.c])) return;
    goldSparks(cellCenter(pos.r, pos.c), 9, 0.9); Sound.play("hcpick");
  }
  /** HC のコマが消える：金の粒ではじけて、SCORE の横の札へ飛ぶ */
  function goldBurst(q) {
    goldSparks(q, 14, 1.4);
    if (G.reduce || !window.FX) return;
    G.fx.rings.push({ x: q.x, y: q.y, t: 0, size: 0.8, color: "242,185,44", life: 460 });
    var c = FX.centerOf(G.canvas);
    FX.fly({ x: c.x - G.W / 2 + q.x, y: c.y - G.H / 2 + q.y }, FX.centerOf(hcEl()), 5, GOLD.parts);
  }
  function clearHcCutin() {
    G.hcUntil = 0;
    document.querySelectorAll("#fx-layer .cutin-hc, #fx-layer .bt-hc").forEach(function (el) { el.remove(); });
  }
  /** 毎コマ：段階が上がった合図（NEW RECORD! が出ていれば終わるまで待つ）と、追い上げの吹き出し（1 試合に 1 回） */
  function checkHc() {
    var st = G.st, now = performance.now();
    if (hcPending && G.clock >= st.cueHold && now >= (G.recordUntil || 0)) { var up = hcPending; hcPending = null; hcMoment(up); }
    if (!st.hcHinted && !st.timeUp && st.half === 2 && G.clock >= st.cueHold && G.lineup[L.HC_SLOT] &&
      L.hcRate(st.half, hcCmp()) > L.HC_RATE && !RE["race-cue"].classList.contains("show")) {
      st.hcHinted = true;
      raceCue("HC がタイムアウト！ チャンス", "hc", 2200); Sound.play("timeout");
    }
  }
  function hcMoment(up) {
    Sound.play("hccall", up.level); vibrate(up.level === 3 ? [40, 40, 40, 40, 90] : [30, 40, 50]);
    var multText = "得点 ×" + up.mult.toFixed(1), ms = 1500 + up.level * 200;
    if (G.st.timeUp) { raceCue(up.call + " " + multText, "hc"); return; }        // 最後の一手（ブザービーター）の文字はそのまま
    if (G.reduce) bigText(up.call, "hc", { sub: multText, ms: ms });
    else {
      var layer = document.getElementById("fx-layer"), hc = G.lineup[L.HC_SLOT];
      layer.querySelectorAll(".big-text, .cutin").forEach(function (old) { old.remove(); });
      var el = document.createElement("div"); el.className = "cutin cutin-hc lv" + up.level; el.style.animationDuration = ms + "ms";
      var av = G.styleRing(Faces.avatar(hc, up.level === 3 ? "116px" : "100px"), L.HC_SLOT); av.classList.add("cutin-av");
      el.appendChild(av);
      el.insertAdjacentHTML("beforeend", "<div class='cutin-text'><small>HC の作戦</small><div class='hc-call'>" + esc(up.call) + "</div><div class='hc-x'>" + multText + "</div></div>");
      layer.appendChild(el);
      setTimeout(function () { el.remove(); }, ms);
      if (window.FX) FX.rain([0, 60, 90, 150][up.level], { spread: 500, life: 2300, fill: 0.4, colors: GOLD.parts });
      if (up.level === 3) for (var i = 0; i < 4; i++) G.fx.rings.push({ x: G.W / 2, y: G.H / 2, t: -i * 170, size: 5.5, color: "255,214,90", life: 1000 });   // 盤面に広がる金の輪
    }
    G.hcUntil = performance.now() + ms * 0.75; G.btUntil = G.hcUntil;
  }

  /** 試合中に自己ベストを超えた瞬間（操作は止めない） */
  function recordMoment() {
    race.burstAt = performance.now();
    clearTimeout(cueTimer); RE["race-cue"].className = "race-cue";
    clearHcCutin();
    RE["hud-score"].classList.remove("close"); RE["hud-score"].classList.add("new");
    Sound.play("newrecord"); vibrate([40, 40, 40, 40, 90]);
    if (G.st.timeUp) raceCue("NEW RECORD!", "gold");                 // 最後の一手（ブザービーター）の文字はそのまま。大きな文字は結果画面で
    else {
      bigText("NEW RECORD!", "record", { sub: "自己ベスト更新！", ms: 1900, force: true });
      G.recordUntil = G.btUntil;
    }
    if (window.FX && !G.reduce) {
      var c = FX.centerOf(RE["race-fill"].parentNode), w = RE["race-fill"].parentNode.offsetWidth;
      for (var i = 0; i < 6; i++) FX.burst(c.x + w * (i / 5 - 0.5), c.y, 9, 0.55);   // バーが割れてはじける
      FX.rain(110, { spread: 700, life: 2600, fill: 0.4 });
    }
  }

  /* ---------- 残り 5 秒からのカウントダウン ---------- */
  var cdShown = 0;
  function updateCountdown() {
    var st = G.st, el = document.getElementById("countdown");
    var n = st.phase === "play" && !st.timeUp ? L.countdown(st.time) : 0, vis = n > 0 && !st.paused;
    if (el.hidden === vis) el.hidden = !vis;
    el.classList.toggle("wait", !!st.fever);                          // ブースト中は止まっているので薄くする
    document.getElementById("fx-layer").classList.toggle("cd-on", vis && !st.fever);   // 掛け声を上に小さく
    if (n === cdShown || st.paused) return;
    cdShown = n;
    document.getElementById("hud-time").className = "hud-time" + (n ? " cd" + n : "");   // パネルが 1 秒ごとに少しふくらむ
    if (!n) return;
    var cv = document.createElement("canvas");                          // 作り直すと、出てくる動きが 1 回だけ流れる
    LED.draw(cv, n, { pitch: G.cell * 3.7 / 16, thick: 2, len: 5, color: "red", rim: COUNTDOWN.shade, glow: COUNTDOWN.glow, glowR: 1.5, pad: 1.6 });
    el.style.setProperty("--cd-alpha", COUNTDOWN.alpha);
    el.innerHTML = ""; el.appendChild(cv);
    Sound.play("countdown", n);
  }

  /* ---------- 表示 ---------- */
  var lastTimeShown = null;
  G.updateHud = function (dt) {
    var st = G.st;
    document.getElementById("score").textContent = st.score.toLocaleString();
    document.getElementById("hud-score").classList.toggle("wide", st.score >= 100000);
    document.getElementById("hud-half").textContent = st.half === 1 ? "前半" : "後半";
    var sec = Math.ceil(st.time / 1000);
    var key = sec + "@" + window.devicePixelRatio;
    if (key !== lastTimeShown) {                                          // LED は数字が変わったときだけ描く
      lastTimeShown = key;
      LED.draw(document.getElementById("time-led"), (sec < 10 ? " " : "") + sec, { pitch: 2.67, thick: 2, len: 4, color: sec <= L.COUNT_FROM ? "red" : "amber", off: true });
      document.getElementById("hud-time").setAttribute("aria-label", "残り" + sec + "秒");
    }
    updateCountdown();
    updateHcBadge();
    updateRace(dt);
    document.getElementById("timebar").style.transform = "scaleX(" + (st.time / HALF_MS) + ")";
    if (st.phase === "play") Sound.scene(st.fever ? "fever" : sec <= 10 ? "last10" : "game");   // BGM の場面（小節の頭で切り替わる）
  };

  /** 盤面の上の帯：なぞり中はつないだ顔と数、消したらネームコール */
  G.lastCall = null;
  G.showDrag = function () {
    if (!G.path.length) return;
    var p = G.path[0], cellObj = G.grid[p.r][p.c];
    if (!cellObj) return;
    var ps = L.pathSlot(G.grid, G.path);
    G.showCall(G.lineup[ps === null ? L.HC_SLOT : ps], G.path.length, false, L.pathHC(G.grid, G.path));
  };
  /** なぞり中の進み具合：「HC +1（あと 2 個で ×1.2）」 */
  function hcProgress(k) {
    var now = L.hcStep(G.st.hc), to = L.hcStep(G.st.hc + k);
    return "HC +" + k + "（" + (to.level > now.level ? "消すと ×" + to.mult.toFixed(1) + "！" : to.next ? "あと " + to.need + " 個で ×" + to.next.toFixed(1) : "×" + to.mult.toFixed(1) + " MAX") + "）";
  }
  /** hc：列（ボールなら消えた中）に入っている HC の数 */
  G.showCall = function (m, n, called, hc) {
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
    band.className = "callband " + (called ? "called" : "drag line-t" + L.lineTier(n));   // なぞり中はラインと同じ段階の色
    band.innerHTML = "";
    var av = G.styleRing(Faces.avatar(m, "var(--call-av)"), slot);
    av.classList.add("call-av");
    band.appendChild(av);
    var tx = document.createElement("div");
    tx.className = "call-text";
    var kana = m.kana && m.kana !== m.name ? m.kana : "";   // カタカナ名は読みと同じなので出さない
    var long = (m.name || "").length > 8 ? " long" : "";
    if (hc && !called) { sub = "<div class='call-hc'>" + hcProgress(hc) + "</div>"; kana = ""; }
    if (hc && called && !L.isCoach(m)) title += " <span class='plus-hc'>＋ HC</span>";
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
    return { score: st.score, maxChain: st.maxChain, maxCascade: st.maxCascade, fevers: st.fevers, perMember: st.perMember, expGain: st.expGain, timeline: st.timeline.slice(), hc: st.hc };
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
    /** HC を置く（場所の一覧。省くと 2 段目に 3 つ）・累計を指定する・出る割合を変える（0 で元どおり） */
    hc: function (cells) { (cells || [[2, 1], [2, 2], [2, 3]]).forEach(function (p) { var h = L.face(L.HC_SLOT); h.pop = 1; h.dy = 0; G.grid[p[0]][p[1]] = h; }); G.st.hint = null; },
    hcCount: function (n) { G.st.hc = n; },
    hcRate: function (r) { G.hcRateForce = r || 0; },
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
