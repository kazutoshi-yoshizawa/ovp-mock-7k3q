/* 盤面とルールのロジック（DOM に頼らない）。ブラウザでは window.Logic、node では module.exports。 */
(function (root) {
  "use strict";
  var L = {};

  L.ROWS = 7;
  L.COLS = 6;
  L.SLOTS = 5;               // 1 試合に出る人数＝コマの種類
  L.BALL_MIN = 7;            // これ以上つなぐとボール
  L.BIG_BALL_MIN = 10;       // これ以上で大きなボール（ダンク）
  L.MIN_CHAIN = 3;
  L.BALL_FACE_POINT = 80;    // ボールで消えた顔 1 つの点（仕様に数値が無いのでこちらで決定）
  L.COMBO_WINDOW = 2000;     // ms
  L.FEVER_MAX = 30;          // フィーバーゲージ満タン＝消した数
  L.FEVER_TIME = 8000;       // ms
  L.LEVEL_EXP = [0, 20, 60, 150, 300]; // レベル 1〜5 に必要な経験値

  /* ---------- HC の作戦（ヘッドコーチ＝どの顔ともつながる特別なコマ） ---------- */
  L.HC_ID = "s1";
  L.HC_SLOT = L.SLOTS;       // 盤面では 6 人目（slot 5）
  L.HC_RATE = 0.08;          // 落ちてくるコマ（最初の盤面も）のうち HC の割合
  L.HC_RATE_CHASE = 0.13;    // 後半で、自己ベストのペースを追っているとき
  L.HC_STEPS = [             // その試合で消した HC の累計 → それ以降の得点の倍率
    { at: 4, mult: 1.2, call: "COACH'S CALL!" },
    { at: 8, mult: 1.5, call: "GAME PLAN!" },
    { at: 12, mult: 2, call: "MASTER PLAN!" }
  ];
  L.QUIZ_BONUS = 1000;       // ハーフタイムクイズの正解（HC の倍率は掛けない）

  /* ---------- 乱数 ---------- */
  L.rng = function (seed) {
    var s = (seed === undefined ? (Date.now() ^ (Math.random() * 1e9)) : seed) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  function ri(rng, n) { return Math.floor(rng() * n); }
  L.shuffleArray = function (arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = ri(rng, i + 1); var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };

  /* ---------- コマ ---------- */
  L.face = function (slot) { return { t: "f", s: slot }; };
  L.ball = function (big) { return { t: "b", big: !!big }; };
  L.isFace = function (c) { return !!c && c.t === "f"; };
  L.isHC = function (c) { return L.isFace(c) && c.s === L.HC_SLOT; };
  L.isBall = function (c) { return !!c && c.t === "b"; };

  L.emptyGrid = function (rows, cols) {
    var g = [];
    for (var r = 0; r < rows; r++) { g.push(new Array(cols).fill(null)); }
    return g;
  };
  L.at = function (g, p) {
    if (p.r < 0 || p.c < 0 || p.r >= g.length || p.c >= g[0].length) return null;
    return g[p.r][p.c];
  };

  /** たて・よこ・ななめのとなり */
  L.isAdj = function (a, b) {
    var dr = Math.abs(a.r - b.r), dc = Math.abs(a.c - b.c);
    return (dr > 0 || dc > 0) && dr <= 1 && dc <= 1;
  };
  function samePos(a, b) { return a.r === b.r && a.c === b.c; }
  function inPath(path, p) {
    for (var i = 0; i < path.length; i++) if (samePos(path[i], p)) return true;
    return false;
  }

  /** 列の顔＝列の中の HC 以外の最初のコマ。まだ HC だけ（または空）なら null */
  L.pathSlot = function (g, path) {
    for (var i = 0; i < path.length; i++) { var c = L.at(g, path[i]); if (L.isFace(c) && !L.isHC(c)) return c.s; }
    return null;
  };
  L.pathHC = function (g, path) { return path.filter(function (p) { return L.isHC(L.at(g, p)); }).length; };

  /**
   * なぞりの更新。新しい path を返す（変化がなければ同じ配列）。
   * - 1 つ前のマスに戻ると最後を取り消す
   * - となり・列の顔と同じか HC・まだ通っていないマスなら伸ばす
   */
  L.extendPath = function (g, path, p) {
    var cell = L.at(g, p);
    if (path.length === 0) {
      return L.isFace(cell) ? [{ r: p.r, c: p.c }] : path;
    }
    var last = path[path.length - 1];
    if (samePos(last, p)) return path;
    if (path.length >= 2 && samePos(path[path.length - 2], p)) {
      return path.slice(0, path.length - 1);
    }
    if (inPath(path, p)) return path;
    if (!L.isAdj(last, p)) return path;
    if (!L.isFace(cell)) return path;
    var slot = L.pathSlot(g, path);
    if (!L.isHC(cell) && slot !== null && cell.s !== slot) return path;
    return path.concat([{ r: p.r, c: p.c }]);
  };

  L.pathValid = function (g, path) {
    if (path.length < L.MIN_CHAIN) return false;
    var slot = L.pathSlot(g, path);
    for (var i = 0; i < path.length; i++) {
      var c = L.at(g, path[i]);
      if (!L.isFace(c) || (!L.isHC(c) && c.s !== slot)) return false;
      if (i > 0 && !L.isAdj(path[i - 1], path[i])) return false;
      for (var j = 0; j < i; j++) if (samePos(path[j], path[i])) return false;
    }
    return true;
  };

  /* ---------- つなげる場所さがし ---------- */
  function neighbors(g, p) {
    var out = [];
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var q = { r: p.r + dr, c: p.c + dc };
      if (q.r >= 0 && q.c >= 0 && q.r < g.length && q.c < g[0].length) out.push(q);
    }
    return out;
  }

  /** 同じ顔（と、どの顔にもなれる HC）で 8 方向につながったかたまり（大きい順）。HC は、となりの顔ごとのかたまりに重ねて入る */
  L.components = function (g) {
    var rows = g.length, cols = g[0].length;
    var seen = {}, comps = [];   // seen：顔（slot）ごと
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var cell = g[r][c];
      if (!L.isFace(cell)) continue;
      var sn = seen[cell.s] || (seen[cell.s] = L.emptyGrid(rows, cols));
      if (sn[r][c]) continue;
      var comp = [], stack = [{ r: r, c: c }]; sn[r][c] = true;
      while (stack.length) {
        var p = stack.pop(); comp.push(p);
        neighbors(g, p).forEach(function (q) {
          var qc = g[q.r][q.c];
          if (!sn[q.r][q.c] && L.isFace(qc) && (qc.s === cell.s || L.isHC(qc))) { sn[q.r][q.c] = true; stack.push(q); }
        });
      }
      comps.push({ slot: cell.s, cells: comp });
    }
    comps.sort(function (a, b) { return b.cells.length - a.cells.length; });
    return comps;
  };

  /** 3 つ以上つながったかたまりがあるか（3 点のつながりは必ず一筆でなぞれる） */
  L.hasChainMove = function (g) {
    var comps = L.components(g);
    return comps.length > 0 && comps[0].cells.length >= L.MIN_CHAIN;
  };
  L.hasBall = function (g) {
    for (var r = 0; r < g.length; r++) for (var c = 0; c < g[0].length; c++) if (L.isBall(g[r][c])) return true;
    return false;
  };
  /** 「手づまり」＝なぞってつなげる場所がない（ボールがあっても顔のつながりが無ければまぜ直す） */
  L.isStuck = function (g) { return !L.hasChainMove(g); };

  /** ヒント用：なぞれる道を 1 本返す（できるだけ長く、最大 maxLen）。なければ null。 */
  L.findHint = function (g, maxLen) {
    maxLen = maxLen || 5;
    var comps = L.components(g);
    for (var k = 0; k < comps.length; k++) {
      var comp = comps[k];
      if (comp.cells.length < L.MIN_CHAIN) break;
      var target = Math.min(maxLen, comp.cells.length);
      var best = null, steps = 0;
      for (var i = 0; i < comp.cells.length && steps < 4000; i++) {
        var stack = [[comp.cells[i]]];
        while (stack.length && steps < 4000) {
          steps++;
          var path = stack.pop();
          if (!best || path.length > best.length) best = path;
          if (best.length >= target) return best;
          var last = path[path.length - 1];
          neighbors(g, last).forEach(function (q) {
            var qc = g[q.r][q.c];
            if (L.isFace(qc) && (qc.s === comp.slot || L.isHC(qc)) && !inPath(path, q)) stack.push(path.concat([q]));
          });
        }
      }
      if (best && best.length >= L.MIN_CHAIN) return best;
    }
    return null;
  };

  /* ---------- 盤面づくり・まぜ直し ---------- */
  /** 新しい盤面。必ず 3 つ以上つながる場所がある。hcRate：HC の割合（省くと出ない） */
  L.newBoard = function (rng, nSlots, rows, cols, hcRate) {
    rows = rows || L.ROWS; cols = cols || L.COLS; nSlots = nSlots || L.SLOTS;
    var g = L.emptyGrid(rows, cols);
    L.refill(g, rng, nSlots, 0.3, hcRate);
    L.ensureMove(g, rng, nSlots);
    return g;
  };

  /** つなげる場所が無ければまぜ直す。返り値：まぜ直したら true */
  L.ensureMove = function (g, rng, nSlots) {
    if (L.hasChainMove(g)) return false;
    L.shuffle(g, rng, nSlots);
    return true;
  };

  /** 顔の位置をまぜる（ボールはそのまま）。必ずつなげる場所ができる */
  L.shuffle = function (g, rng) {
    var rows = g.length, cols = g[0].length, pos = [], faces = [];
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      if (L.isFace(g[r][c])) { pos.push({ r: r, c: c }); faces.push(g[r][c]); }
    }
    for (var tries = 0; tries < 30; tries++) {
      L.shuffleArray(faces, rng);
      for (var i = 0; i < pos.length; i++) g[pos[i].r][pos[i].c] = faces[i];
      if (L.hasChainMove(g)) return g;
    }
    // どうしても無いとき：いちばん下の段の左 3 マスを同じ顔にそろえる
    var R = rows - 1;
    for (var k = 0; k < 3; k++) {
      if (L.isHC(g[R][k])) continue;
      if (L.isFace(g[R][k])) g[R][k].s = 0; else g[R][k] = L.face(0);
    }
    return g;
  };

  /* ---------- 消す ---------- */
  /**
   * なぞった道を消す。7 個以上なら最後のマスにボールを置く。
   * 返り値 { n, slot, hc, removed:[{r,c,cell}], ball:{r,c,cell}|null }。無効な道なら null。
   * slot は列の顔（HC だけの列は HC_SLOT）、hc は消した HC の数。n は HC も含む。
   */
  L.clearChain = function (g, path) {
    if (!L.pathValid(g, path)) return null;
    var slot = L.pathSlot(g, path), hc = L.pathHC(g, path), removed = [];
    if (slot === null) slot = L.HC_SLOT;
    path.forEach(function (p) { removed.push({ r: p.r, c: p.c, cell: g[p.r][p.c] }); g[p.r][p.c] = null; });
    var ball = null, n = path.length;
    if (n >= L.BALL_MIN) {
      var last = path[n - 1];
      var b = L.ball(n >= L.BIG_BALL_MIN);
      g[last.r][last.c] = b;
      ball = { r: last.r, c: last.c, cell: b };
    }
    return { n: n, slot: slot, hc: hc, removed: removed, ball: ball };
  };

  /** ボールが消す範囲：ふつう＝まわり 3×3、大きい＝十字（その行と列ぜんぶ） */
  L.ballArea = function (g, p, big) {
    var rows = g.length, cols = g[0].length, out = [];
    if (big) {
      for (var c = 0; c < cols; c++) if (c !== p.c) out.push({ r: p.r, c: c });
      for (var r = 0; r < rows; r++) if (r !== p.r) out.push({ r: r, c: p.c });
    } else {
      neighbors(g, p).forEach(function (q) { out.push(q); });
    }
    return out;
  };

  /**
   * ボールを使う。巻きこまれたボールは次の波で発動（＝連鎖）。
   * 返り値 { waves:[{ balls:[{r,c,big}], faces:[{r,c,cell}] }], cascade: 波の数 }
   */
  L.explodeBall = function (g, p) {
    var start = L.at(g, p);
    if (!L.isBall(start)) return null;
    var waves = [], current = [{ r: p.r, c: p.c, big: start.big, cell: start }];
    g[p.r][p.c] = null;
    while (current.length) {
      var wave = { balls: current, faces: [] }, next = [];
      current.forEach(function (b) {
        L.ballArea(g, b, b.big).forEach(function (q) {
          var cell = g[q.r][q.c];
          if (!cell) return;
          g[q.r][q.c] = null;
          if (L.isBall(cell)) next.push({ r: q.r, c: q.c, big: cell.big, cell: cell });
          else wave.faces.push({ r: q.r, c: q.c, cell: cell });
        });
      });
      waves.push(wave);
      current = next;
    }
    return { waves: waves, cascade: waves.length };
  };

  /* ---------- 落とす・補充 ---------- */
  /** 下へつめる。返り値 [{cell, c, from, to}] */
  L.applyGravity = function (g) {
    var rows = g.length, cols = g[0].length, moves = [];
    for (var c = 0; c < cols; c++) {
      var write = rows - 1;
      for (var r = rows - 1; r >= 0; r--) {
        var cell = g[r][c];
        if (!cell) continue;
        if (r !== write) { g[write][c] = cell; g[r][c] = null; moves.push({ cell: cell, c: c, from: r, to: write }); }
        write--;
      }
    }
    return moves;
  };

  /**
   * 空きを上から補充。hcRate の確率で HC、残りは friendly の確率で真下の顔と同じにして、つながりやすくする。
   * 返り値 [{r,c,cell,drop}]（drop＝何マス上から落ちてくるか）
   */
  L.refill = function (g, rng, nSlots, friendly, hcRate) {
    var rows = g.length, cols = g[0].length, added = [];
    friendly = friendly || 0;
    for (var c = 0; c < cols; c++) {
      var empties = 0;
      for (var r = 0; r < rows; r++) if (!g[r][c]) empties++;
      for (var r2 = rows - 1; r2 >= 0; r2--) {
        if (g[r2][c]) continue;
        var below = r2 + 1 < rows ? g[r2 + 1][c] : null;
        var slot;
        if (hcRate && rng() < hcRate) slot = L.HC_SLOT;
        else slot = (L.isFace(below) && !L.isHC(below) && rng() < friendly) ? below.s : ri(rng, nSlots);
        var cell = L.face(slot);
        g[r2][c] = cell;
        added.push({ r: r2, c: c, cell: cell, drop: empties });
      }
    }
    return added;
  };

  /* ---------- 点数 ---------- */
  /** 1 コマの点：3 個＝100、以降 1 個ごとに＋50 */
  L.piecePoint = function (n) { return 100 + 50 * Math.max(0, n - 3); };
  L.chainPoints = function (n) { return n < L.MIN_CHAIN ? 0 : n * L.piecePoint(n); };
  /** 連鎖の倍率：1 波目 ×1、2 波目 ×1.5、3 波目 ×2 … */
  L.cascadeMult = function (waveIndex) { return 1 + 0.5 * waveIndex; };
  /** コンボ倍率：1 コンボ目 ×1 から 0.1 ずつ、最大 ×2 */
  L.comboMult = function (combo) { return Math.min(2, 1 + 0.1 * Math.max(0, combo - 1)); };
  L.ballPoints = function (result) {
    var sum = 0;
    result.waves.forEach(function (w, i) { sum += w.faces.length * L.BALL_FACE_POINT * L.cascadeMult(i); });
    return sum;
  };
  /**
   * 消した HC の累計 n から、いまの段階。level 0〜3、mult：倍率、filled／need：次の段階までの 4 個のうち、たまった数・あと何個（MAX なら need 0）、next：次の倍率
   */
  L.hcStep = function (n) {
    var level = 0;
    L.HC_STEPS.forEach(function (s, i) { if (n >= s.at) level = i + 1; });
    var cur = L.HC_STEPS[level - 1], nx = L.HC_STEPS[level];
    return { level: level, mult: cur ? cur.mult : 1, call: cur ? cur.call : null, next: nx ? nx.mult : null, need: nx ? nx.at - n : 0, filled: nx ? n - (cur ? cur.at : 0) : 0 };
  };
  /** HC の倍率とブースト（＋1.0）は、掛け合わせずに足す */
  L.boostMult = function (hcMult, fever) { return hcMult + (fever ? 1 : 0); };
  /** 後半で自己ベストのペースを追っているときだけ、HC が出やすい。cmp は compareBest の結果 */
  L.hcRate = function (half, cmp) { return half === 2 && cmp && cmp.mode !== "none" && cmp.diff < 0 ? L.HC_RATE_CHASE : L.HC_RATE; };
  /**
   * 1 回の消し（列・ボール）の得点と、HC の累計。倍率は消す前の累計で決まる（＝段階が上がった倍率は次の得点から）。
   * 返り値 { points, hc：新しい累計, up：段階が上がったら hcStep の結果 }
   */
  L.scoreMove = function (hcBefore, hcGained, base, opts) {
    var before = L.hcStep(hcBefore), after = L.hcStep(hcBefore + hcGained), o = {};
    Object.keys(opts || {}).forEach(function (k) { o[k] = opts[k]; });
    o.hc = before.mult;
    return { points: L.finalScore(base, o), hc: hcBefore + hcGained, up: after.level > before.level ? after : null };
  };
  /** 最終的な点（10 点単位）。opts.hc：HC の倍率（省くと 1） */
  L.finalScore = function (base, opts) {
    opts = opts || {};
    var m = L.comboMult(opts.combo || 1) * L.boostMult(opts.hc || 1, opts.fever) * (opts.buzzer ? 1.5 : 1);
    return Math.round(base * m / 10) * 10;
  };
  /** コンボ数の更新（前の消しから 2 秒以内なら +1） */
  L.nextCombo = function (prevCombo, lastTime, now) {
    if (lastTime != null && now - lastTime <= L.COMBO_WINDOW) return prevCombo + 1;
    return 1;
  };

  /* ---------- カード ---------- */
  L.levelFromExp = function (exp) {
    var lv = 1;
    for (var i = 0; i < L.LEVEL_EXP.length; i++) if (exp >= L.LEVEL_EXP[i]) lv = i + 1;
    return lv;
  };
  L.nextLevelExp = function (exp) {
    for (var i = 0; i < L.LEVEL_EXP.length; i++) if (exp < L.LEVEL_EXP[i]) return L.LEVEL_EXP[i];
    return null;
  };

  /* ---------- 出る人 ---------- */
  function leastFirst(list, counts, rng) {
    return list.map(function (m) { return { m: m, k: (counts[m.id] || 0) + rng() * 0.9 }; })
      .sort(function (a, b) { return a.k - b.k; })
      .map(function (x) { return x.m; });
  }
  /** ゲームに出す人だけ（inGame が false の人はどこにも出さない） */
  L.gameMembers = function (members) { return members.filter(function (m) { return m.inGame !== false; }); };
  L.isCrew = function (m) { return m.type === "crew"; };

  L.isCoach = function (m) { return !!m && m.id === L.HC_ID; };
  /** いちばん消した人（ヘッドコーチは除く）。だれも消していなければ null */
  L.pickMvp = function (played, perMember) {
    var best = null, n = 0;
    played.forEach(function (m) { var k = perMember[m.id] || 0; if (!L.isCoach(m) && k > n) { best = m; n = k; } });
    return best ? { m: best, n: n } : null;
  };

  /** 選手 4 人＋「バルト・クルー」から 1 人（まだあまり出ていない人を優先）＋ヘッドコーチ（必ず最後＝HC_SLOT） */
  L.pickLineup = function (members, counts, rng) {
    members = L.gameMembers(members);
    var players = members.filter(function (m) { return m.type === "player"; });
    var others = members.filter(function (m) { return m.type !== "player" && !L.isCoach(m); });
    var lineup = leastFirst(players, counts, rng).slice(0, 4).concat(leastFirst(others, counts, rng).slice(0, 1));
    return L.shuffleArray(lineup, rng).concat(members.filter(L.isCoach).slice(0, 1));
  };
  /** ハーフタイムで 2 人交代。同じ区分（選手↔選手、バルト・クルー↔バルト・クルー。クルーは盤面に 1 人まで）から。ヘッドコーチは入れかわらない */
  L.pickSubs = function (lineup, members, counts, rng) {
    members = L.gameMembers(members);
    var idx = L.shuffleArray(lineup.map(function (_, i) { return i; }).filter(function (i) { return !L.isCoach(lineup[i]); }), rng).slice(0, 2);
    var used = {}; lineup.forEach(function (m) { used[m.id] = true; });
    var subs = [];
    idx.forEach(function (i) {
      var isPlayer = lineup[i].type === "player";
      // クルーは同時に盤面に 1 人まで（ほかの枠にクルーがいるなら入れない）
      var crewElsewhere = lineup.some(function (x, k) { return k !== i && L.isCrew(x); }) ||
        subs.some(function (s) { return L.isCrew(s.in); });
      var pool = members.filter(function (m) {
        if (used[m.id] || L.isCoach(m) || (m.type === "player") !== isPlayer) return false;
        return !(crewElsewhere && L.isCrew(m));
      });
      if (!pool.length) return;
      var pick = leastFirst(pool, counts, rng)[0];
      used[pick.id] = true;
      subs.push({ slot: i, out: lineup[i], in: pick });
    });
    return subs;
  };

  /* ---------- 役職の短い札 ---------- */
  L.shortRole = function (m) {
    if (m.type === "mascot") return "マスコット";
    if (m.type === "crew") return "クルー";
    var r = m.role || "";
    if (/ゼネラルマネージャー|GM/.test(r)) return "GM";
    if (/^ヘッドコーチ/.test(r)) return "HC";
    if (/アシスタントヘッドコーチ|アシスタントコーチ/.test(r)) return "AC";
    if (/ストレングス|コンディショニング/.test(r)) return "S&C";
    if (/通訳/.test(r)) return "通訳";
    if (/トレーナー/.test(r)) return "AT";
    if (/マネージャー/.test(r)) return "MG";
    if (/コーチ/.test(r)) return "コーチ";
    return r.slice(0, 4);
  };
  /** コマの札の文字 */
  L.tagText = function (m) { return m.type === "player" ? "#" + m.number : L.shortRole(m); };

  /* ---------- クイズ ---------- */
  /**
   * kind: "face2name"（写真→名前）/ "name2number"（名前→背番号）/ "role"（写真と名前→役職）
   * 返り値 { kind, member, question, choices:[文字], answer: index }
   */
  /** 名前の書き方：カタカナ（と「・」や空白）だけなら "kana"、それ以外（漢字まじり・英字）は "other"。クイズの選択肢をそろえるのに使う */
  L.nameStyle = function (m) { return /^[\u30A0-\u30FF\s]+$/.test(m.name || "") ? "kana" : "other"; };
  L.makeQuiz = function (member, members, rng, kind) {
    var pool, label, question;
    if (!kind) {
      kind = member.type === "player" && rng() < 0.5 ? "name2number" : "face2name";
    }
    members = L.gameMembers(members);
    if (kind === "name2number") {
      pool = members.filter(function (m) { return m.type === "player" && m.id !== member.id; });
      label = function (m) { return "#" + m.number; };
      question = "この選手の背番号は？";
    } else if (kind === "role") {
      pool = members.filter(function (m) { return m.type === "staff" && m.role !== member.role; });
      label = function (m) { return m.role; };
      question = "この人の役職は？";
    } else if (member.type === "player" || member.type === "crew") {
      // 選手はほかの選手、クルーはほかのクルーの名前から
      pool = members.filter(function (m) { return m.id !== member.id && m.type === member.type; });
      // 写真の人と名前の書き方（カタカナだけ／漢字まじり）が同じ人だけを並べる。名前の書き方だけで答えが分かってしまわないように（2026-12-28）
      var alike = pool.filter(function (m) { return L.nameStyle(m) === L.nameStyle(member); });
      if (alike.length >= 2) pool = alike;
      label = function (m) { return m.name; };
      question = "この人はだれ？";
    } else {
      // ヘッドコーチ・バルト：おたがいの名前を先に、足りない分は選手の名前から（クルーの英字名は混ぜない）
      var others = members.filter(function (m) { return m.id !== member.id && m.type !== "player" && m.type !== "crew"; });
      var players = L.shuffleArray(members.filter(function (m) { return m.type === "player"; }), rng);
      players = players.filter(function (m) { return L.nameStyle(m) === L.nameStyle(member); }).concat(players.filter(function (m) { return L.nameStyle(m) !== L.nameStyle(member); }));   // 名前の書き方が同じ選手を先に
      pool = others.concat(players);
      label = function (m) { return m.name; };
      question = "この人はだれ？";
      var ans = label(member), seen0 = {}, wrong0 = [];
      seen0[ans] = true;
      pool.forEach(function (m) { var t = label(m); if (wrong0.length < 2 && !seen0[t]) { seen0[t] = true; wrong0.push(t); } });
      var ch0 = L.shuffleArray([ans].concat(wrong0), rng);
      return { kind: kind, member: member, question: question, choices: ch0, answer: ch0.indexOf(ans) };
    }
    var answerText = label(member);
    var seen = {}; seen[answerText] = true;
    var wrong = [];
    L.shuffleArray(pool.slice(), rng).forEach(function (m) {
      var t = label(m);
      if (wrong.length < 2 && !seen[t]) { seen[t] = true; wrong.push(t); }
    });
    var choices = L.shuffleArray([answerText].concat(wrong), rng);
    return { kind: kind, member: member, question: question, choices: choices, answer: choices.indexOf(answerText) };
  };

  /* ---------- 称号 ---------- */
  /* ---------- 演出の段階（見た目と音の強さ。点数のルールには関係しない） ---------- */
  /**
   * つないだ数から演出の段階を決める。
   * tier 0：3〜4 個（軽い）／1：5〜6 NICE!／2：7〜9 GREAT!／3：10〜14 AMAZING!／4：15 個以上 UNBELIEVABLE!
   * reduce（動きを減らす）のときは、ゆれ・カットイン・紙ふぶき・光の波・花火を止め、粒を大きく減らす（文字と音は残す）。
   */
  L.CHAIN_TIERS = [
    { min: 3, word: null, particles: 6, shake: 0, popSeq: false, rings: false, cheer: 0, horn: false, cutin: 0, screenConfetti: 0, wave: false, fireworks: 0, scoreScale: 1 },
    { min: 5, word: "NICE!", particles: 12, shake: 3, popSeq: false, rings: false, cheer: 0, horn: false, cutin: 0, screenConfetti: 0, wave: false, fireworks: 0, scoreScale: 1.25 },
    { min: 7, word: "GREAT!", particles: 14, shake: 5, popSeq: true, rings: true, cheer: 1, horn: false, cutin: 0, screenConfetti: 0, wave: false, fireworks: 0, scoreScale: 1.6 },
    { min: 10, word: "AMAZING!", particles: 14, shake: 9, popSeq: true, rings: true, cheer: 1.6, horn: true, cutin: 1, screenConfetti: 90, wave: false, fireworks: 0, scoreScale: 1.9 },
    { min: 15, word: "UNBELIEVABLE!", particles: 16, shake: 12, popSeq: true, rings: true, cheer: 3, horn: true, cutin: 2, screenConfetti: 140, wave: true, fireworks: 4, scoreScale: 2.2 }
  ];
  /**
   * なぞっている最中のライン（とコマの輪・上の帯）の段階。消したあとの掛け声の段階（chainTier）とは別。
   * 0：1〜2 個 グレー（まだ消せない）／1：3〜4 オレンジ／2：5〜6 太いオレンジ＋光／3：7〜9 炎／4：10 個以上 レインボー
   */
  L.LINE_TIER_MIN = [1, 3, 5, 7, 10];
  L.lineTier = function (n) {
    var tier = 0;
    for (var i = 0; i < L.LINE_TIER_MIN.length; i++) if (n >= L.LINE_TIER_MIN[i]) tier = i;
    return tier;
  };
  /**
   * コマが消える演出。段階はなぞり中のラインと同じ lineTier で決める（別の境目は持たない）。
   * kind：orange＝はじける／ring＝光の輪／flame＝燃え上がる／rainbow＝虹の粒。
   * per：1 コマの粒の数（合計は FX_PARTICLE_BUDGET 以内）、big：盤面に広がる大きな輪の数、life：1 コマの演出の長さ（ms）
   */
  L.CLEAR_KINDS = ["orange", "orange", "ring", "flame", "rainbow"];
  L.clearFx = function (n, reduce) {
    var tier = L.lineTier(n), kind = L.CLEAR_KINDS[tier], top = L.chainTier(n).tier >= 4;   // top：UNBELIEVABLE! のときはさらに増やす
    var per = { orange: 6, ring: 18, flame: 11, rainbow: top ? 14 : 11 }[kind];
    per = Math.max(1, Math.min(per, Math.floor(L.FX_PARTICLE_BUDGET / n)));
    return {
      tier: tier, kind: kind, per: reduce ? 1 : per,
      big: reduce ? 0 : { orange: 0, ring: 1, flame: 0, rainbow: top ? 3 : 1 }[kind],
      life: reduce ? 260 : { orange: 320, ring: 320, flame: 520, rainbow: 420 }[kind]
    };
  };
  L.chainTier = function (n, reduce) {
    var tier = 0;
    for (var i = 0; i < L.CHAIN_TIERS.length; i++) if (n >= L.CHAIN_TIERS[i].min) tier = i;
    var t = L.CHAIN_TIERS[tier], o = { tier: tier };
    Object.keys(t).forEach(function (k) { o[k] = t[k]; });
    o.particles = Math.min(o.particles * n, L.FX_PARTICLE_BUDGET);   // 1 回で出す粒の合計（上限つき）
    if (reduce) {
      o.shake = 0; o.cutin = 0; o.screenConfetti = 0; o.wave = false; o.fireworks = 0;
      o.particles = Math.ceil(o.particles / 5); o.rings = false;
    }
    return o;
  };
  /** 盤面の粒の上限（低めの性能のスマホでもカクつかない数） */
  L.FX_PARTICLE_BUDGET = 220;
  L.FX_SCREEN_BUDGET = 220;
  /** ボールの連鎖（wave は 0 から。1 が「2 CHAIN!」） */
  L.cascadeFx = function (wave, reduce) {
    var k = Math.min(wave, 5);
    return {
      text: wave > 0 ? (wave + 1) + " CHAIN!" : null,
      size: Math.min(30 + 8 * k, 62),             // 文字の大きさ（px）
      pitch: Math.min(wave, 6) * 2,                // 効果音を半音いくつ上げるか
      particles: reduce ? 6 : Math.min(24 + 14 * k, 90),
      shake: reduce ? 0 : Math.min(6 + 2 * k, 14)
    };
  };

  /* ---------- 時計と、自己ベストとの比較 ----------
   * 「ゲーム内の時間」は前半 24 秒＋後半 24 秒（バスケのショットクロックと同じ）。ブースト中は止まる。
   * 進み方（timeline）は、1 秒進むごとの得点 48 個。[0]＝1 秒後、[23]＝前半終了、[47]＝試合終了の得点。
   */
  L.HALF_MS = 24000;
  L.TIMELINE_LEN = 48;
  /** 残り時間を進める。stopped（ブースト中）なら進まない */
  L.stepTime = function (time, dt, stopped) { return stopped ? time : Math.max(0, time - dt); };
  /** 試合の始まりからのゲーム内の時間（ms） */
  L.elapsed = function (half, time) { return (half - 1) * L.HALF_MS + (L.HALF_MS - time); };
  /** 進み方に、いまの得点を書き足す（1 秒進んでいなければ何もしない） */
  L.recordTimeline = function (tl, elapsedMs, score) {
    var n = Math.min(L.TIMELINE_LEN, Math.floor(elapsedMs / 1000));
    while (tl.length < n) tl.push(score);
    return tl;
  };
  /** ハーフの終わり：時間切れのあとに決まった最後の一手まで、その秒の値に含める */
  L.closeTimeline = function (tl, half, score) {
    L.recordTimeline(tl, half * L.HALF_MS, score);
    tl[half * L.HALF_MS / 1000 - 1] = score;
    return tl;
  };
  L.validTimeline = function (tl, best) {
    return Array.isArray(tl) && tl.length === L.TIMELINE_LEN && tl[tl.length - 1] === best &&
      tl.every(function (v) { return typeof v === "number" && isFinite(v) && v >= 0; });
  };
  /** 自己ベストのときの、同じ時点の得点。進み方が無ければまっすぐな線で代用。自己ベストが無ければ null */
  L.paceAt = function (best, tl, elapsedMs) {
    if (!(best > 0)) return null;
    var s = Math.max(0, Math.min(L.TIMELINE_LEN, elapsedMs / 1000));
    if (!L.validTimeline(tl, best)) return best * s / L.TIMELINE_LEN;
    var i = Math.floor(s), a = i ? tl[i - 1] : 0, b = i < L.TIMELINE_LEN ? tl[i] : a;
    return a + (b - a) * (s - i);
  };
  /**
   * 自己ベストとの比較。mode：none（自己ベストなし）／chase（まだ届いていない）／over（更新中）
   * toBest：あと何点（更新中は 0）、over：何点超えたか、pace：同じ時点の得点、diff：ペースとの差
   */
  L.compareBest = function (score, best, tl, elapsedMs) {
    if (!(best > 0)) return { mode: "none", toBest: 0, over: 0, pace: null, diff: 0 };
    var pace = L.paceAt(best, tl, elapsedMs);
    return {
      mode: score > best ? "over" : "chase", toBest: Math.max(0, best - score), over: Math.max(0, score - best),
      pace: pace, diff: Math.round((score - pace) / 10) * 10
    };
  };
  /**
   * 近づいた合図。1 試合に各 1 回：half（50%）／near（80%）／close（95%）／record（更新）、そのあと 1,000 点ごとに plus。
   * 一度に何段か進んだときは、いちばん上の合図だけを出す。state は { stage, plus }（最初は { stage: 0, plus: 0 }）を書きかえる。
   */
  L.BEST_CUES = [{ id: "half", at: 0.5 }, { id: "near", at: 0.8 }, { id: "close", at: 0.95 }];
  L.nextBestCue = function (state, score, best) {
    if (!(best > 0)) return null;
    var plus = score > best ? Math.floor((score - best) / 1000) : 0;
    if (score > best && state.stage < 4) { state.stage = 4; state.plus = plus; return { id: "record", over: score - best }; }
    if (state.stage >= 4) {
      if (plus <= state.plus) return null;
      state.plus = plus; return { id: "plus", n: plus * 1000 };
    }
    var to = 0;
    L.BEST_CUES.forEach(function (c, i) { if (score >= best * c.at) to = i + 1; });
    if (to <= state.stage) return null;
    state.stage = to;
    return { id: L.BEST_CUES[to - 1].id, toBest: best - score };
  };
  /** 残り 3 秒からの数字（3〜1）。出さないときは 0 */
  L.COUNT_FROM = 3;
  L.countdown = function (time) {
    var n = Math.ceil(time / 1000);
    return n >= 1 && n <= L.COUNT_FROM ? n : 0;
  };

  /* ---------- LED の数字（7 セグメントを丸い粒で） ----------
   * a＝上、b＝右上、c＝右下、d＝下、e＝左下、f＝左上、g＝まん中
   */
  L.LED_SEGMENTS = { "0": "abcdef", "1": "bc", "2": "abdeg", "3": "abcdg", "4": "bcfg", "5": "acdfg", "6": "acdefg", "7": "abc", "8": "abcdefg", "9": "abcdfg", "-": "g", " ": "" };
  /**
   * 1 文字ぶんの粒。thick：セグメントの太さ（粒の列の数）、len：セグメントの長さ（粒の数）。
   * 返り値 { w, h, dots: [{ r, c, on }] }（横 len+2×thick、縦 2×len+3×thick。消えている粒も入る）。":" は粒の点 2 つ、"," は下の点としっぽ
   */
  L.ledGlyph = function (ch, thick, len) {
    var t = thick, h = 2 * len + 3 * t, dots = [];
    function block(r0, c0, rows, cols, on) {
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) dots.push({ r: r0 + r, c: c0 + c, on: on });
    }
    if (ch === ":") {
      var y = t + Math.floor((len - t) / 2);
      block(y, 0, t, t, true); block(h - y - t, 0, t, t, true);
      return { w: t, h: h, dots: dots };
    }
    if (ch === ",") {
      block(h - t - 1, 1, t, t, true); block(h - 1, 0, 1, t, true);   // しっぽを左へずらし、小数点と見分けられるように
      return { w: t + 1, h: h, dots: dots };
    }
    var seg = L.LED_SEGMENTS[ch] || "", right = t + len, mid = t + len, low = mid + t;
    function on(s) { return seg.indexOf(s) >= 0; }
    block(0, t, t, len, on("a")); block(mid, t, t, len, on("g")); block(low + len, t, t, len, on("d"));
    block(t, 0, len, t, on("f")); block(t, right, len, t, on("b"));
    block(low, 0, len, t, on("e")); block(low, right, len, t, on("c"));
    // 縦のセグメントが上下とも点いているときは、あいだのつなぎ目も点ける（2026-12-28）。
    // 「1」が切れた 2 本の点（「:」のよう）に見えず、1 本の棒になる。0・3・4 なども縦の線がつながって読みやすい
    block(mid, 0, t, t, on("e") && on("f")); block(mid, right, t, t, on("b") && on("c"));
    return { w: len + 2 * t, h: h, dots: dots };
  };

  L.TITLES = [
    { id: "first", name: "デビュー", desc: "初めての試合をプレイ" },
    { id: "chain10", name: "10チェーン", desc: "一度に10個つなぐ" },
    { id: "chain15", name: "15チェーン", desc: "一度に15個つなぐ" },
    { id: "cascade2", name: "連鎖", desc: "ボールで連鎖を起こす" },
    { id: "cascade3", name: "3連鎖", desc: "3連鎖以上を達成" },
    { id: "fever", name: "ブースト", desc: "ブーストを発動" },
    { id: "score30k", name: "30,000点", desc: "1試合で30,000点" },
    { id: "plays10", name: "常連ブースター", desc: "10回プレイ" },
    { id: "quiz5", name: "物知り", desc: "クイズに5回正解" },
    { id: "allmet", name: "全員集合", desc: "24人全員のカードを獲得" },
    { id: "crewall", name: "SEIRENES 全員集合", desc: "SEIRENES 全員のカードを獲得" },
    { id: "gold", name: "ゴールドカード", desc: "カードを1枚Lv5に" }
  ];
  /** save と members から、達成している称号 id の一覧 */
  L.evalTitles = function (save, members) {
    members = L.gameMembers(members);
    var st = save.stats || {}, cards = save.cards || {}, got = [];
    function lv(m) { var c = cards[m.id]; return c && c.met ? L.levelFromExp(c.exp || 0) : 0; }
    if ((st.plays || 0) >= 1) got.push("first");
    if ((st.maxChain || 0) >= 10) got.push("chain10");
    if ((st.maxChain || 0) >= 15) got.push("chain15");
    if ((st.maxCascade || 0) >= 2) got.push("cascade2");
    if ((st.maxCascade || 0) >= 3) got.push("cascade3");
    if ((st.fevers || 0) >= 1) got.push("fever");
    if ((st.best || 0) >= 30000) got.push("score30k");
    if ((st.plays || 0) >= 10) got.push("plays10");
    if ((st.quizCorrect || 0) >= 5) got.push("quiz5");
    if (members.length && members.every(function (m) { return cards[m.id] && cards[m.id].met; })) got.push("allmet");
    var crew = members.filter(L.isCrew);
    if (crew.length && crew.every(function (m) { return cards[m.id] && cards[m.id].met; })) got.push("crewall");
    if (members.some(function (m) { return lv(m) >= 5; })) got.push("gold");
    return got;
  };

  if (typeof module !== "undefined" && module.exports) module.exports = L;
  else root.Logic = L;
})(typeof window !== "undefined" ? window : this);
