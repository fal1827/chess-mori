// テストで共通に使う道具
const path = require('path');
const src = path.join(__dirname, '..', 'src');
const E = require(path.join(src, 'engine.js'))();
const { LESSONS, PUZZLES } = require(path.join(src, 'data.js'));

/* レッスンの目標を達成する、いちばん短い手順をさがす（limit 手まで。なければ null） */
function solveLesson(L, limit) {
  const movable = (g) => g.moves().filter((m) => m.p.toUpperCase() === L.piece);
  const strip = (m) => ({ from: m.from, to: m.to, promo: m.promo });

  if (L.goal !== 'stars') {
    const g = new E.Game(L.fen);
    const m = movable(g).find((x) => {
      if (L.goal === 'castle') return x.flag === 'k' || x.flag === 'q';
      if (L.goal === 'promote') return !!x.promo;
      if (L.goal === 'ep') return x.flag === 'ep';
      g.make(x);
      const ok = g.inCheck() && (L.goal === 'check' || !g.moves().length);
      g.undo();
      return ok;
    });
    return m ? [strip(m)] : null;
  }

  // ★集め：白だけが続けて動く。盤の形と残りの★を1つの状態として、近い順に調べる
  let layer = [{ fen: L.fen, stars: L.stars.map(E.sqIndex), path: [] }];
  const seen = new Set();
  for (let n = 1; n <= limit; n++) {
    const next = [];
    for (const st of layer) {
      const g = new E.Game(st.fen);
      for (const m of movable(g)) {
        g.make(m);
        const stars = st.stars.filter((s) => s !== m.to);
        const enemies = g.b.some((p) => p && E.colorOf(p) === 'b');
        const steps = st.path.concat(strip(m));
        const fen = g.fen().split(' ')[0] + ' w - - 0 1';
        g.undo();
        if (!stars.length && !enemies) return steps;
        const key = fen + stars.join();
        if (!seen.has(key)) { seen.add(key); next.push({ fen, stars, path: steps }); }
      }
    }
    layer = next;
  }
  return null;
}

module.exports = { E, LESSONS, PUZZLES, solveLesson };
