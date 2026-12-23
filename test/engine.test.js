// チェスのルールとCPUのテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const { E } = require('./helpers.js');

const find = (g, from, to, promo) => g.moves().find((m) =>
  m.from === E.sqIndex(from) && m.to === E.sqIndex(to) && (m.promo || '') === (promo || ''));
const play = (g, ...list) => {
  for (const s of list) {
    const m = find(g, s.slice(0, 2), s.slice(2, 4), s[4]);
    assert.ok(m, `${s} が指せない（${g.fen()}）`);
    g.play(m);
  }
  return g;
};

// 手の数が、世界中のチェスソフトで確かめられている正解と一致するか
const PERFT = [
  ['はじめの形', E.START, 4, 197281],
  ['キャスリングやピンが多い形', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['アンパッサンの形', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['プロモーションの形', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
  ['まぎらわしい形', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379]
];
for (const [name, fen, depth, count] of PERFT) {
  test(`動ける手の数：${name}`, () => {
    const g = new E.Game(fen);
    assert.equal(E.perft(g, depth), count);
    assert.equal(g.fen(), new E.Game(fen).fen(), '手を戻したあと、盤が元どおりでない');
  });
}

test('キャスリングは、通り道がねらわれている時とチェック中はできない', () => {
  assert.ok(find(new E.Game('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1'), 'e1', 'g1'));
  assert.ok(!find(new E.Game('4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1'), 'e1', 'g1'), 'f1 がねらわれている');
  const inCheck = new E.Game('k3r3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  assert.ok(!find(inCheck, 'e1', 'g1') && !find(inCheck, 'e1', 'c1'), 'チェック中');
});

test('キャスリングは、キングが一度動いたらできない', () => {
  const g = play(new E.Game('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1'), 'e1e2', 'e8e7', 'e2e1', 'e7e8');
  assert.ok(!find(g, 'e1', 'g1') && !find(g, 'e1', 'c1'));
});

test('アンパッサンは、すぐ次の手だけ', () => {
  const now = play(new E.Game(), 'e2e4', 'a7a6', 'e4e5', 'd7d5');
  assert.equal(find(now, 'e5', 'd6').flag, 'ep');
  const late = play(new E.Game(), 'e2e4', 'a7a6', 'e4e5', 'd7d5', 'h2h3', 'h7h6');
  assert.ok(!find(late, 'e5', 'd6'));
});

test('キングがとられる手は指せない', () => {
  const g = new E.Game('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
  assert.equal(g.moves(E.sqIndex('e2')).length, 0);
});

test('勝ち負けと引き分けの判定', () => {
  const mate = play(new E.Game(), 'f2f3', 'e7e5', 'g2g4', 'd8h4');
  assert.deepEqual([mate.status().reason, mate.status().result, mate.sanList.at(-1)], ['checkmate', 'b', 'Qh4#']);
  assert.equal(new E.Game('k7/8/1Q6/8/8/8/8/7K b - - 0 1').status().reason, 'stalemate');
  assert.equal(new E.Game('k7/8/8/8/8/8/8/6BK w - - 0 1').status().reason, 'material');
  assert.equal(play(new E.Game('k7/8/8/8/8/8/8/R6K w - - 99 80'), 'a1b1').status().reason, 'fifty');
  const round = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  assert.equal(play(new E.Game(), ...round).status().over, false);
  assert.equal(play(new E.Game(), ...round, ...round).status().reason, 'repetition');
});

test('「待った」で、何手でも元にもどせる', () => {
  const g = play(new E.Game(), 'e2e4', 'd7d5', 'e4d5', 'g8f6', 'g1f3', 'f6d5', 'f1c4', 'e7e6', 'e1g1');
  while (g.takeback());
  assert.equal(g.fen(), E.START);
  assert.deepEqual([g.sanList.length, g.keys.length], [0, 1]);
});

const POSITIONS = {
  はじめ: E.START,
  中盤: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
  終盤: '8/5k2/8/8/3K4/8/4P3/8 w - - 0 1',
  手が1つだけ: '7k/8/8/8/8/8/8/K5R1 b - - 0 1'
};
const legal = (fen, m) => new E.Game(fen).moves().some((x) => x.from === m.from && x.to === m.to && x.promo === m.promo);

for (const level of [1, 2, 3, 4, 'hint']) {
  test(`CPU（${level}）は、いつもルールどおりの手を返す`, () => {
    for (const [name, fen] of Object.entries(POSITIONS)) {
      const m = E.search(fen, { level, time: 400 });
      assert.ok(m && legal(fen, m), `${name}の形でおかしな手`);
    }
  });
}

test('CPU（2〜4）とヒントは、1手で勝てる時に見のがさない', () => {
  const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  for (const level of [2, 3, 4, 'hint']) {
    const m = E.search(fen, { level });
    assert.equal(E.sqName(m.to), 'a8', `レベル ${level}`);
  }
});

test('いちばん強いCPUも、4秒以内に指す', () => {
  const t0 = Date.now();
  assert.ok(E.search(POSITIONS.中盤, { level: 4 }));
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0}ms かかった`);
});
