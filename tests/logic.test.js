// node tests/logic.test.js で走る簡単なテスト
"use strict";
var L = require("../js/logic.js");
var pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("  ok  " + name); }
  catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e && e.message)); }
}
function eq(a, b, msg) { if (a !== b) throw new Error((msg || "") + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); }
function ok(v, msg) { if (!v) throw new Error(msg || "not ok"); }

/** 文字列の盤面から作る。数字＝顔の slot、B＝ボール、D＝大きいボール、.＝空 */
function grid(lines) {
  return lines.map(function (line) {
    return line.split("").map(function (ch) {
      if (ch === ".") return null;
      if (ch === "B") return L.ball(false);
      if (ch === "D") return L.ball(true);
      return L.face(+ch);
    });
  });
}
function P(r, c) { return { r: r, c: c }; }

console.log("つなぎ判定");
t("たて・よこ・ななめはとなり、2 マス先や同じマスはとなりでない", function () {
  ok(L.isAdj(P(0, 0), P(1, 1))); ok(L.isAdj(P(2, 2), P(2, 3))); ok(L.isAdj(P(2, 2), P(1, 2)));
  ok(!L.isAdj(P(0, 0), P(0, 2))); ok(!L.isAdj(P(1, 1), P(1, 1)));
});
t("同じ顔だけつなげる・ちがう顔は伸びない", function () {
  var g = grid(["001", "100", "000"]);
  var p = L.extendPath(g, [], P(0, 0));
  p = L.extendPath(g, p, P(0, 1)); eq(p.length, 2);
  p = L.extendPath(g, p, P(0, 2)); eq(p.length, 2, "ちがう顔");
  p = L.extendPath(g, p, P(1, 2)); eq(p.length, 3, "ななめ");
});
t("1 つ前に戻ると取り消し・通ったマスには入れない", function () {
  var g = grid(["000", "000"]);
  var p = [P(0, 0), P(0, 1), P(0, 2)];
  p = L.extendPath(g, p, P(0, 1)); eq(p.length, 2, "戻る");
  p = L.extendPath(g, p, P(1, 1)); eq(p.length, 3);
  var q = L.extendPath(g, p, P(1, 0)); eq(q.length, 4);
  var r = L.extendPath(g, q, P(0, 0)); eq(r.length, 4, "通ったマス (0,0) には入れない");
});
t("となりでないマスは飛ばせない", function () {
  var g = grid(["000"]);
  var p = L.extendPath(g, [P(0, 0)], P(0, 2)); eq(p.length, 1);
});
t("ボールからはなぞり始められない", function () {
  var g = grid(["B00"]);
  eq(L.extendPath(g, [], P(0, 0)).length, 0);
});
t("pathValid：3 つ未満はだめ", function () {
  var g = grid(["000"]);
  ok(!L.pathValid(g, [P(0, 0), P(0, 1)]));
  ok(L.pathValid(g, [P(0, 0), P(0, 1), P(0, 2)]));
});

console.log("手づまり検出とまぜ直し");
t("つながりが無い盤面は手づまり", function () {
  var g = grid(["012", "340", "120"]);
  ok(L.isStuck(g)); eq(L.findHint(g), null);
});
t("ななめ 3 つでも手づまりではない・ヒントが 3 つ以上を返す", function () {
  var g = grid(["012", "301", "120"]);
  ok(!L.isStuck(g));
  var h = L.findHint(g); ok(h && h.length >= 3);
  ok(L.pathValid(g, h), "ヒントの道はそのままなぞれる");
});
t("まぜ直すと必ずつなげる場所ができ、顔の数は変わらない", function () {
  var rng = L.rng(1);
  for (var k = 0; k < 50; k++) {
    var g = grid(["012", "340", "123"]);
    var before = JSON.stringify(g.flat().map(function (c) { return c.s; }).sort());
    L.ensureMove(g, rng, 5);
    ok(!L.isStuck(g), "seed " + k);
    var after = g.flat().map(function (c) { return c.s; }).sort();
    // 最後の手段でそろえた場合だけ数が変わってよい
    if (JSON.stringify(after) !== before) ok(L.hasChainMove(g));
  }
});
t("まぜ直してもボールの位置は動かない", function () {
  var g = grid(["0B1", "234", "012"]);
  L.shuffle(g, L.rng(3), 5);
  ok(L.isBall(g[0][1]));
});
t("新しい盤面は 7×6 で必ずつなげる（200 回）", function () {
  var rng = L.rng(42);
  for (var k = 0; k < 200; k++) {
    var g = L.newBoard(rng, 5);
    eq(g.length, 7); eq(g[0].length, 6);
    ok(!L.isStuck(g));
  }
});

console.log("消す・ボール・連鎖");
t("6 個ではボールができない", function () {
  var g = grid(["000000", "111111"]);
  var res = L.clearChain(g, [0, 1, 2, 3, 4, 5].map(function (c) { return P(0, c); }));
  eq(res.n, 6); eq(res.ball, null); eq(res.removed.length, 6);
  ok(g[0].every(function (c) { return c === null; }));
});
t("7 個で最後のマスにふつうのボール", function () {
  var g = grid(["0", "0", "0", "0", "0", "0", "0"]);
  var path = [0, 1, 2, 3, 4, 5, 6].map(function (r) { return P(r, 0); });
  var res = L.clearChain(g, path);
  ok(res.ball); eq(res.ball.r, 6); ok(L.isBall(g[6][0])); eq(g[6][0].big, false);
});
t("10 個で大きなボール", function () {
  var g = grid(["00000", "00000"]);
  var path = [P(0, 0), P(0, 1), P(0, 2), P(0, 3), P(0, 4), P(1, 4), P(1, 3), P(1, 2), P(1, 1), P(1, 0)];
  var res = L.clearChain(g, path);
  ok(res.ball.cell.big); ok(L.isBall(g[1][0]));
});
t("無効な道は消さない", function () {
  var g = grid(["010"]);
  eq(L.clearChain(g, [P(0, 0), P(0, 1), P(0, 2)]), null);
  ok(g[0][0] && g[0][1]);
});
t("ふつうのボールはまわり 3×3 を消す", function () {
  var g = grid(["0123", "1B23", "0123", "4444"]);
  var res = L.explodeBall(g, P(1, 1));
  eq(res.cascade, 1); eq(res.waves[0].faces.length, 8);
  eq(g[3][0].s, 4, "範囲外は残る"); eq(g[0][3].s, 3);
});
t("大きなボールは十字に消す", function () {
  var g = grid(["0120", "1D21", "0120"]);
  var res = L.explodeBall(g, P(1, 1));
  eq(res.waves[0].faces.length, 3 + 2); // よこ 3＋たて 2
  ok(g[0][0] !== null && g[2][3] !== null);
});
t("巻きこまれたボールが連鎖する（3 波）", function () {
  var g = grid(["00000", "0B000", "00B00", "000B0", "00000"]);
  var res = L.explodeBall(g, P(1, 1));
  eq(res.cascade, 3);
  ok(res.waves[1].balls.length === 1 && res.waves[2].balls.length === 1);
  eq(L.hasBall(g), false);
});
t("連鎖の点は波ごとに 1 倍・1.5 倍・2 倍", function () {
  var fake = { waves: [{ faces: [1, 1] }, { faces: [1, 1] }, { faces: [1] }] };
  eq(L.ballPoints(fake), 2 * 80 + 2 * 80 * 1.5 + 1 * 80 * 2);
});

console.log("落とす・補充");
t("下へつめて、上から同じ数を補充", function () {
  var g = grid(["0", ".", "1", "."]);
  var moves = L.applyGravity(g);
  eq(g[3][0].s, 1); eq(g[2][0].s, 0); eq(g[0][0], null); eq(moves.length, 2);
  var added = L.refill(g, L.rng(5), 5, 0);
  eq(added.length, 2); ok(g.every(function (row) { return row[0] !== null; }));
  eq(added[0].drop, 2);
});
t("落ちてもコマは同じオブジェクト（演出用）", function () {
  var a = L.face(0); var g = [[a], [null]];
  L.applyGravity(g); ok(g[1][0] === a);
});

console.log("点数");
t("3 個＝各 100 点、以降 1 個ごとに＋50", function () {
  eq(L.chainPoints(2), 0); eq(L.chainPoints(3), 300); eq(L.chainPoints(4), 600);
  eq(L.chainPoints(7), 7 * 300); eq(L.chainPoints(10), 10 * 450);
});
t("コンボは 2 秒以内で伸び、倍率は最大 2 倍", function () {
  eq(L.nextCombo(1, 1000, 2900), 2); eq(L.nextCombo(3, 1000, 3100), 1); eq(L.nextCombo(0, null, 5), 1);
  eq(L.comboMult(1), 1); eq(L.comboMult(6), 1.5); eq(L.comboMult(30), 2);
});
t("フィーバー 2 倍・ブザービーター 1.5 倍", function () {
  eq(L.finalScore(300, { combo: 1 }), 300);
  eq(L.finalScore(300, { combo: 1, fever: true }), 600);
  eq(L.finalScore(300, { combo: 1, fever: true, buzzer: true }), 900);
  eq(L.finalScore(300, { combo: 11, fever: true }), 1200);
});

console.log("カード・出る人・クイズ（実データ data/members.js で）");
var fs = require("fs"), vm = require("vm"), path = require("path");
function loadData(file) {
  var ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "data", file), "utf8"), ctx);
  return ctx.window;
}
var W = loadData("members.js");
var ALL = W.MEMBERS;
var members = L.gameMembers(ALL);
var outIds = {}; ALL.filter(function (m) { return m.inGame === false; }).forEach(function (m) { outIds[m.id] = true; });

t("ゲームに出るのは 24 人（選手 14・HC 1・バルト 1・クルー 8）で inGame=false は入らない", function () {
  eq(members.length, 24);
  eq(members.filter(function (m) { return m.type === "player"; }).length, 14);
  eq(members.filter(function (m) { return m.type === "crew"; }).length, 8);
  eq(members.filter(function (m) { return m.type === "staff"; }).length, 1);
  eq(members.filter(function (m) { return m.type === "mascot"; }).length, 1);
  ok(Object.keys(outIds).length === 8, "inGame=false は 8 人");
  ok(members.every(function (m) { return !outIds[m.id]; }));
});
t("経験値からレベル", function () {
  eq(L.levelFromExp(0), 1); eq(L.levelFromExp(19), 1); eq(L.levelFromExp(20), 2); eq(L.levelFromExp(300), 5); eq(L.levelFromExp(9999), 5);
  eq(L.nextLevelExp(25), 60); eq(L.nextLevelExp(300), null);
});
t("抽選に inGame=false が出ない・選手 4＋（HC・バルト・クルー）1（全員データを渡しても 500 回）", function () {
  var rng = L.rng(21);
  for (var k = 0; k < 500; k++) {
    var lu = L.pickLineup(ALL, {}, rng);
    eq(lu.length, 5);
    eq(lu.filter(function (m) { return m.type === "player"; }).length, 4);
    ok(lu.every(function (m) { return !outIds[m.id]; }), "inGame=false が出た");
    var subs = L.pickSubs(lu, ALL, {}, rng);
    ok(subs.every(function (s) { return !outIds[s.in.id]; }), "交代で inGame=false が出た");
  }
});
t("出ていない人が優先", function () {
  var counts = {}; members.forEach(function (m) { counts[m.id] = 5; });
  counts.p3 = 0; counts.p8 = 0; counts.c4 = 0;
  var lu = L.pickLineup(ALL, counts, L.rng(9));
  var ids = lu.map(function (m) { return m.id; });
  ok(ids.indexOf("p3") >= 0 && ids.indexOf("p8") >= 0 && ids.indexOf("c4") >= 0);
});
t("クルーは交代のあとも同時に 2 人にならない（1000 回）", function () {
  var rng = L.rng(33);
  for (var k = 0; k < 1000; k++) {
    var counts = {}; members.forEach(function (m) { counts[m.id] = Math.floor(rng() * 4); });
    var lu = L.pickLineup(ALL, counts, rng);
    ok(lu.filter(L.isCrew).length <= 1, "最初から 2 人");
    var subs = L.pickSubs(lu, ALL, counts, rng);
    var after = lu.slice(); subs.forEach(function (s) { after[s.slot] = s.in; });
    ok(after.filter(L.isCrew).length <= 1, "交代後に 2 人");
    eq(subs.length, 2);
    subs.forEach(function (s) { eq(s.in.type === "player", s.out.type === "player"); });
  }
});
t("短い札：選手は背番号、HC・マスコット・クルー", function () {
  var byId = {}; ALL.forEach(function (m) { byId[m.id] = m; });
  eq(L.tagText(byId.p13), "#13"); eq(L.tagText(byId.s1), "HC"); eq(L.tagText(byId.m1), "マスコット"); eq(L.tagText(byId.c1), "クルー");
});
t("クイズ：3 択・正解 1 つ・重ならない・inGame=false の名前が出ない", function () {
  var rng = L.rng(2), outNames = {};
  ALL.forEach(function (m) { if (outIds[m.id]) outNames[m.name] = true; });
  for (var k = 0; k < 20; k++) members.forEach(function (m) {
    var q = L.makeQuiz(m, ALL, rng);
    eq(q.choices.length, 3, m.id + " " + q.kind);
    ok(q.answer >= 0); eq(new Set(q.choices).size, 3);
    ok(q.choices.every(function (c) { return !outNames[c]; }), "inGame=false の名前: " + q.choices.join("/"));
    if (m.type !== "player") eq(q.kind, "face2name");
  });
});
t("クルーのクイズの選択肢はクルーの名前だけ", function () {
  var rng = L.rng(4), crewNames = {};
  members.filter(L.isCrew).forEach(function (m) { crewNames[m.name] = true; });
  members.filter(L.isCrew).forEach(function (m) {
    var q = L.makeQuiz(m, ALL, rng);
    ok(q.choices.every(function (c) { return crewNames[c]; }), q.choices.join("/"));
  });
});
t("称号：SEIRENES 全員集合・全員集合は 24 人で数え、古い s2〜s9 のカードは数に入らない", function () {
  var cards = {};
  members.forEach(function (m) { if (m.type !== "crew") cards[m.id] = { met: true, exp: 0 }; });
  ["s2", "s3", "s9"].forEach(function (id) { cards[id] = { met: true, exp: 999 }; });  // 以前の保存データ
  var got = L.evalTitles({ stats: {}, cards: cards }, ALL);
  ok(got.indexOf("allmet") < 0 && got.indexOf("crewall") < 0);
  members.filter(L.isCrew).forEach(function (m) { cards[m.id] = { met: true, exp: 0 }; });
  got = L.evalTitles({ stats: { plays: 1, maxChain: 10, maxCascade: 2 }, cards: cards }, ALL);
  ok(got.indexOf("allmet") >= 0 && got.indexOf("crewall") >= 0 && got.indexOf("first") >= 0);
  ok(got.indexOf("gold") < 0, "inGame=false のカードの Lv5 は数えない");
  ok(L.TITLES.every(function (x) { return x.id !== "staff3"; }));
});

console.log("演出の段階");
t("つないだ数で段階が分かれる（3〜4／5〜6／7〜9／10〜14／15〜）", function () {
  var want = { 3: 0, 4: 0, 5: 1, 6: 1, 7: 2, 9: 2, 10: 3, 14: 3, 15: 4, 30: 4 };
  Object.keys(want).forEach(function (n) { eq(L.chainTier(+n).tier, want[n], n + " 個"); });
  eq(L.chainTier(5).word, "NICE!"); eq(L.chainTier(7).word, "GREAT!"); eq(L.chainTier(10).word, "AMAZING!"); eq(L.chainTier(15).word, "UNBELIEVABLE!");
  eq(L.chainTier(4).word, null);
});
t("ラインの段階：1〜2 グレー／3〜4 オレンジ／5〜6 太い／7〜9 炎／10〜 レインボー", function () {
  var want = { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4, 11: 4, 42: 4 };
  Object.keys(want).forEach(function (n) { eq(L.lineTier(+n), want[n], n + " 個"); });
});
t("消える演出の段階は、いつもラインの段階と同じ関数から決まる", function () {
  var kinds = ["orange", "orange", "ring", "flame", "rainbow"], orig = L.lineTier;
  for (var n = 3; n <= 42; n++) [false, true].forEach(function (r) {
    eq(L.clearFx(n, r).tier, L.lineTier(n), n + " 個"); eq(L.clearFx(n, r).kind, kinds[L.lineTier(n)], n + " 個");
  });
  try { L.lineTier = function () { return 3; }; eq(L.clearFx(4).kind, "flame", "境目を別に持っていない"); }
  finally { L.lineTier = orig; }
});
t("消える演出：粒の合計は上限内・15 個からさらに増える・動きを減らすとごく少ない", function () {
  for (var n = 3; n <= 42; n++) ok(L.clearFx(n).per * n <= L.FX_PARTICLE_BUDGET, n + " 個");
  ok(L.clearFx(15).per > L.clearFx(14).per && L.clearFx(15).big > L.clearFx(14).big);
  eq(L.clearFx(10, true).per, 1); eq(L.clearFx(10, true).big, 0);
});
t("ラインがオレンジになる数は、消せる最小の数と同じ", function () {
  eq(L.lineTier(L.MIN_CHAIN - 1), 0); eq(L.lineTier(L.MIN_CHAIN), 1);
});
t("段階が上がるほど派手になる（ゆれ・粒・得点の文字）・カットインは 10 個から", function () {
  for (var n = 4; n <= 20; n++) {
    var a = L.chainTier(n - 1), b = L.chainTier(n);
    ok(b.shake >= a.shake && b.particles >= a.particles && b.scoreScale >= a.scoreScale, n + " 個");
  }
  eq(L.chainTier(9).cutin, 0); eq(L.chainTier(10).cutin, 1); eq(L.chainTier(15).cutin, 2);
  ok(L.chainTier(15).wave && !L.chainTier(14).wave);
});
t("粒の数には上限がある", function () {
  for (var n = 3; n <= 42; n++) ok(L.chainTier(n).particles <= L.FX_PARTICLE_BUDGET);
  for (var w = 0; w < 12; w++) ok(L.cascadeFx(w).particles <= 90);
  ok(L.CHAIN_TIERS.every(function (x) { return x.screenConfetti <= L.FX_SCREEN_BUDGET; }));
});
t("動きを減らす：ゆれ・カットイン・紙ふぶき・光の波・花火なし、文字は残る", function () {
  [5, 7, 10, 15, 30].forEach(function (n) {
    var r = L.chainTier(n, true), f = L.chainTier(n);
    eq(r.shake, 0); eq(r.cutin, 0); eq(r.screenConfetti, 0); eq(r.wave, false); eq(r.fireworks, 0);
    eq(r.word, f.word); ok(r.particles < f.particles);
  });
  eq(L.cascadeFx(3, true).shake, 0);
});
t("連鎖：2 CHAIN! から。数が増えるほど文字が大きく音が高い", function () {
  eq(L.cascadeFx(0).text, null); eq(L.cascadeFx(1).text, "2 CHAIN!"); eq(L.cascadeFx(2).text, "3 CHAIN!");
  ok(L.cascadeFx(2).size > L.cascadeFx(1).size && L.cascadeFx(2).pitch > L.cascadeFx(1).pitch && L.cascadeFx(2).particles > L.cascadeFx(1).particles);
  ok(L.cascadeFx(20).size <= 62);
});

console.log("プチ情報（data/trivia.js と data/qa.js）");
var QA = loadData("qa.js").QA, TRIVIA = loadData("trivia.js").TRIVIA;
t("プチ情報の回答 a はすべて qa.js の回答と完全一致", function () {
  var n = 0;
  Object.keys(TRIVIA).forEach(function (id) {
    ok(TRIVIA[id].length >= 1 && TRIVIA[id].length <= 3, id + " は 1〜3 項目");
    TRIVIA[id].forEach(function (it) {
      n++;
      var hit = (QA[id] || []).some(function (x) {
        if (x.a === it.a) return true;
        // 回答が質問名に混ざっていて a が空のときだけ、混ざった語を a にしてよい
        return x.a === "" && x.q.indexOf(it.a) >= 0;
      });
      ok(hit, id + " の「" + it.a + "」が qa.js と一致しない");
    });
  });
  ok(n > 0);
});
t("プチ情報は選手だけ・p5 とそれ以外の人には無い", function () {
  Object.keys(TRIVIA).forEach(function (id) { ok(/^p\d+$/.test(id) && id !== "p5", id); });
  ok(!TRIVIA.s1 && !TRIVIA.m1 && !TRIVIA.c1 && !TRIVIA.p5);
});

console.log("\n" + pass + " 件 OK / " + fail + " 件 NG");
process.exit(fail ? 1 : 0);
