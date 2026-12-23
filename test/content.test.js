// パズルとレッスンの問題データのテスト（問題を足した時も、ここで自動的に調べられる）
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, LESSONS, PUZZLES, solveLesson } = require('./helpers.js');

test('番号（id）が重なっていない', () => {
  for (const list of [LESSONS, PUZZLES]) assert.equal(new Set(list.map((x) => x.id)).size, list.length);
});

for (const P of PUZZLES) {
  test(`パズル「${P.name}」は、ちょうど ${P.n}手でチェックメイトできる`, () => {
    const g = new E.Game(P.fen), st = g.status();
    assert.ok(P.name && P.hint, '名前かヒントがない');
    assert.ok(!st.over, 'はじめから終わっている');
    assert.ok(!st.check, 'はじめからチェックされている');
    g.turn = E.other(g.turn);
    assert.ok(!g.inCheck(), '相手のキングを、もうとれる形になっている');
    g.turn = E.other(g.turn);
    assert.ok(E.mateIn(g, P.n), `${P.n}手で勝つ手順がない`);
    if (P.n > 1) assert.ok(!E.mateIn(g, P.n - 1), 'もっと短い手で勝ててしまう');
  });
}

LESSONS.forEach((L, i) => {
  test(`レッスン${i + 1}「${L.title}」は、めやすの ${L.par}手以内にクリアできる`, () => {
    assert.ok(L.title && L.sub && L.intro && L.tip, '説明の文がない');
    assert.ok(solveLesson(L, L.par), 'クリアできる手順がない');
  });
});
