/* 保存（localStorage・キーは ovp_ で始める） */
(function () {
  "use strict";
  var KEY = "ovp_save_v1";

  function defaults() {
    var reduce = false;
    try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { /* */ }
    return {
      v: 1,
      // soundSet：サウンドを自分で切り替えたことがある印。無い人は既定（ON）として扱う
      settings: { sound: true, soundSet: false, vibrate: true, reduceMotion: reduce },
      seenHowto: false,
      stats: { plays: 0, best: 0, maxChain: 0, maxCascade: 0, fevers: 0, quizCorrect: 0 },
      bestTimeline: null,   // 自己ベストの試合の進み方（ゲーム内の 1 秒ごとの得点 48 個）。古い保存データには無い
      top: [],          // [{score, date}] 上位 10 回
      cards: {},        // id -> { met: true, exp: 0 }
      appear: {},       // id -> 出た回数
      titles: []        // 達成した称号 id
    };
  }

  function merge(base, saved) {
    Object.keys(saved || {}).forEach(function (k) {
      if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k]) && saved[k] && typeof saved[k] === "object") {
        merge(base[k], saved[k]);
      } else {
        base[k] = saved[k];
      }
    });
    return base;
  }

  var Store = {
    data: null,
    load: function () {
      var d = defaults();
      try {
        var raw = localStorage.getItem(KEY);
        if (raw) d = merge(d, JSON.parse(raw));
      } catch (e) { /* 壊れていたら初期値 */ }
      if (!d.settings.soundSet) d.settings.sound = true;   // 既定が OFF だった頃の保存データもここで ON になる
      Store.data = d;
      return d;
    },
    /** サウンドの切り替え（本人が選んだ印も残す） */
    setSound: function (on) {
      Store.data.settings.sound = !!on; Store.data.settings.soundSet = true;
      Store.save();
    },
    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify(Store.data)); } catch (e) { /* 容量不足などは無視 */ }
    },
    reset: function () {
      var keep = Store.data ? Store.data.settings : null;
      try {
        Object.keys(localStorage).forEach(function (k) { if (k.indexOf("ovp_") === 0) localStorage.removeItem(k); });
      } catch (e) { /* */ }
      Store.data = defaults();
      if (keep) Store.data.settings = keep;   // 音などの設定は残す
      Store.save();
    },
    card: function (id) {
      var c = Store.data.cards[id];
      if (!c) { c = Store.data.cards[id] = { met: false, exp: 0 }; }
      return c;
    }
  };
  window.Store = Store;
})();
