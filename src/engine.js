/* チェスのルールとCPU思考。Web Worker でも使えるよう、1つの関数にまとめている。 */
function ChessEngineFactory() {
  'use strict';
  const FILES = 'abcdefgh';
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
  const POINTS = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const INF = 1e9, MATE = 100000;

  const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const KN_T = [], KG_T = [], RAY_D = [], RAY_O = [];
  for (let s = 0; s < 64; s++) {
    const r = s >> 3, c = s & 7;
    KN_T[s] = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
      .filter(([a, b]) => inside(r + a, c + b)).map(([a, b]) => (r + a) * 8 + c + b);
    KG_T[s] = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]
      .filter(([a, b]) => inside(r + a, c + b)).map(([a, b]) => (r + a) * 8 + c + b);
    const ray = (dirs) => dirs.map(([dr, dc]) => {
      const out = []; let rr = r + dr, cc = c + dc;
      while (inside(rr, cc)) { out.push(rr * 8 + cc); rr += dr; cc += dc; }
      return out;
    }).filter(a => a.length);
    RAY_D[s] = ray([[-1,-1],[-1,1],[1,-1],[1,1]]);
    RAY_O[s] = ray([[-1,0],[1,0],[0,-1],[0,1]]);
  }
  // キャスリング権: 1=白キング側 2=白クイーン側 4=黒キング側 8=黒クイーン側
  const CR = new Array(64).fill(15);
  CR[60] = 12; CR[63] = 14; CR[56] = 13; CR[4] = 3; CR[7] = 11; CR[0] = 7;

  const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
  const sqIndex = (n) => (8 - parseInt(n[1], 10)) * 8 + FILES.indexOf(n[0]);
  const colorOf = (p) => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);
  const other = (c) => (c === 'w' ? 'b' : 'w');

  function Game(fen) { this.load(fen || START); }

  Game.prototype.load = function (fen) {
    const parts = fen.trim().split(/\s+/);
    const b = new Array(64).fill('');
    let s = 0;
    for (const ch of parts[0]) {
      if (ch === '/') continue;
      if (ch >= '1' && ch <= '8') s += +ch; else b[s++] = ch;
    }
    this.b = b;
    this.turn = parts[1] || 'w';
    const cs = parts[2] || '-';
    this.castle = (cs.includes('K') ? 1 : 0) | (cs.includes('Q') ? 2 : 0) | (cs.includes('k') ? 4 : 0) | (cs.includes('q') ? 8 : 0);
    this.ep = parts[3] && parts[3] !== '-' ? sqIndex(parts[3]) : -1;
    this.half = +(parts[4] || 0);
    this.full = +(parts[5] || 1);
    this.kings = { w: b.indexOf('K'), b: b.indexOf('k') };
    this.stack = [];
    this.keys = [this.key()];
    this.sanList = [];
    this.startFen = fen;
  };

  Game.prototype.key = function () {
    return this.b.map(p => p || '.').join('') + this.turn + this.castle + this.ep;
  };

  Game.prototype.fen = function () {
    let out = '';
    for (let r = 0; r < 8; r++) {
      let e = 0;
      for (let c = 0; c < 8; c++) {
        const p = this.b[r * 8 + c];
        if (!p) e++; else { if (e) { out += e; e = 0; } out += p; }
      }
      if (e) out += e;
      if (r < 7) out += '/';
    }
    const cs = (this.castle & 1 ? 'K' : '') + (this.castle & 2 ? 'Q' : '') + (this.castle & 4 ? 'k' : '') + (this.castle & 8 ? 'q' : '');
    return `${out} ${this.turn} ${cs || '-'} ${this.ep >= 0 ? sqName(this.ep) : '-'} ${this.half} ${this.full}`;
  };

  /* sq が by 色のコマに攻撃されているか */
  Game.prototype.attacked = function (sq, by) {
    if (sq < 0) return false;
    const b = this.b, c = sq & 7, r = sq >> 3;
    if (by === 'w') {
      if (r < 7) { if (c > 0 && b[sq + 7] === 'P') return true; if (c < 7 && b[sq + 9] === 'P') return true; }
    } else if (r > 0) {
      if (c > 0 && b[sq - 9] === 'p') return true; if (c < 7 && b[sq - 7] === 'p') return true;
    }
    const W = by === 'w';
    const N = W ? 'N' : 'n', K = W ? 'K' : 'k', B = W ? 'B' : 'b', R = W ? 'R' : 'r', Q = W ? 'Q' : 'q';
    for (const t of KN_T[sq]) if (b[t] === N) return true;
    for (const t of KG_T[sq]) if (b[t] === K) return true;
    for (const ray of RAY_D[sq]) for (const t of ray) { const p = b[t]; if (p) { if (p === B || p === Q) return true; break; } }
    for (const ray of RAY_O[sq]) for (const t of ray) { const p = b[t]; if (p) { if (p === R || p === Q) return true; break; } }
    return false;
  };

  /* sq を攻撃している by 色のコマの一覧 */
  Game.prototype.attackers = function (sq, by) {
    const b = this.b, c = sq & 7, r = sq >> 3, out = [];
    const add = (s) => out.push({ sq: s, t: b[s].toLowerCase() });
    if (by === 'w') {
      if (r < 7) { if (c > 0 && b[sq + 7] === 'P') add(sq + 7); if (c < 7 && b[sq + 9] === 'P') add(sq + 9); }
    } else if (r > 0) {
      if (c > 0 && b[sq - 9] === 'p') add(sq - 9); if (c < 7 && b[sq - 7] === 'p') add(sq - 7);
    }
    const W = by === 'w';
    const N = W ? 'N' : 'n', K = W ? 'K' : 'k', B = W ? 'B' : 'b', R = W ? 'R' : 'r', Q = W ? 'Q' : 'q';
    for (const t of KN_T[sq]) if (b[t] === N) add(t);
    for (const t of KG_T[sq]) if (b[t] === K) add(t);
    for (const ray of RAY_D[sq]) for (const t of ray) { const p = b[t]; if (p) { if (p === B || p === Q) add(t); break; } }
    for (const ray of RAY_O[sq]) for (const t of ray) { const p = b[t]; if (p) { if (p === R || p === Q) add(t); break; } }
    return out;
  };

  /* ルール上動ける手（自分のキングがとられるかは後で確かめる） */
  Game.prototype.gen = function (capsOnly) {
    const b = this.b, us = this.turn, them = other(us), moves = [];
    const add = (from, to, p, cap, flag, promo) => moves.push({ from, to, p, cap, flag: flag || '', promo: promo || '' });
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (!p || colorOf(p) !== us) continue;
      const t = p.toLowerCase();
      if (t === 'p') {
        const dir = us === 'w' ? -8 : 8, startRank = us === 'w' ? 6 : 1, promoRank = us === 'w' ? 0 : 7;
        const r = s >> 3, c = s & 7, one = s + dir;
        if (one < 0 || one > 63) continue;
        if (!b[one]) {
          if ((one >> 3) === promoRank) { for (const pr of 'qrbn') add(s, one, p, '', '', pr); }
          else if (!capsOnly) {
            add(s, one, p, '');
            if (r === startRank && !b[one + dir]) add(s, one + dir, p, '', 'dbl');
          }
        }
        for (const dc of [-1, 1]) {
          const cc = c + dc;
          if (cc < 0 || cc > 7) continue;
          const to = one + dc, q = b[to];
          if (q && colorOf(q) === them) {
            if ((to >> 3) === promoRank) { for (const pr of 'qrbn') add(s, to, p, q, '', pr); }
            else add(s, to, p, q);
          } else if (!q && to === this.ep) add(s, to, p, us === 'w' ? 'p' : 'P', 'ep');
        }
      } else if (t === 'n' || t === 'k') {
        for (const to of (t === 'n' ? KN_T : KG_T)[s]) {
          const q = b[to];
          if (!q) { if (!capsOnly) add(s, to, p, ''); } else if (colorOf(q) === them) add(s, to, p, q);
        }
        if (t === 'k' && !capsOnly) this.genCastle(s, us, add);
      } else {
        const rays = t === 'b' ? RAY_D[s] : t === 'r' ? RAY_O[s] : RAY_D[s].concat(RAY_O[s]);
        for (const ray of rays) for (const to of ray) {
          const q = b[to];
          if (!q) { if (!capsOnly) add(s, to, p, ''); }
          else { if (colorOf(q) === them) add(s, to, p, q); break; }
        }
      }
    }
    return moves;
  };

  Game.prototype.genCastle = function (s, us, add) {
    const b = this.b, them = other(us), a = (x) => this.attacked(x, them);
    if (us === 'w') {
      if (s !== 60 || b[60] !== 'K') return;
      if ((this.castle & 1) && b[63] === 'R' && !b[61] && !b[62] && !a(60) && !a(61) && !a(62)) add(60, 62, 'K', '', 'k');
      if ((this.castle & 2) && b[56] === 'R' && !b[57] && !b[58] && !b[59] && !a(60) && !a(59) && !a(58)) add(60, 58, 'K', '', 'q');
    } else {
      if (s !== 4 || b[4] !== 'k') return;
      if ((this.castle & 4) && b[7] === 'r' && !b[5] && !b[6] && !a(4) && !a(5) && !a(6)) add(4, 6, 'k', '', 'k');
      if ((this.castle & 8) && b[0] === 'r' && !b[1] && !b[2] && !b[3] && !a(4) && !a(3) && !a(2)) add(4, 2, 'k', '', 'q');
    }
  };

  Game.prototype.make = function (m) {
    const b = this.b, us = this.turn;
    this.stack.push({ m, castle: this.castle, ep: this.ep, half: this.half, full: this.full });
    b[m.from] = '';
    if (m.flag === 'ep') b[us === 'w' ? m.to + 8 : m.to - 8] = '';
    b[m.to] = m.promo ? (us === 'w' ? m.promo.toUpperCase() : m.promo) : m.p;
    if (m.flag === 'k') { if (us === 'w') { b[63] = ''; b[61] = 'R'; } else { b[7] = ''; b[5] = 'r'; } }
    else if (m.flag === 'q') { if (us === 'w') { b[56] = ''; b[59] = 'R'; } else { b[0] = ''; b[3] = 'r'; } }
    const t = m.p.toLowerCase();
    if (t === 'k') this.kings[us] = m.to;
    this.castle &= CR[m.from] & CR[m.to];
    this.ep = m.flag === 'dbl' ? (m.from + m.to) >> 1 : -1;
    this.half = (t === 'p' || m.cap) ? 0 : this.half + 1;
    if (us === 'b') this.full++;
    this.turn = other(us);
  };

  Game.prototype.undo = function () {
    const st = this.stack.pop();
    if (!st) return null;
    const m = st.m, b = this.b;
    this.turn = other(this.turn);
    const us = this.turn;
    b[m.from] = m.p;
    if (m.flag === 'ep') { b[m.to] = ''; b[us === 'w' ? m.to + 8 : m.to - 8] = m.cap; }
    else b[m.to] = m.cap;
    if (m.flag === 'k') { if (us === 'w') { b[63] = 'R'; b[61] = ''; } else { b[7] = 'r'; b[5] = ''; } }
    else if (m.flag === 'q') { if (us === 'w') { b[56] = 'R'; b[59] = ''; } else { b[0] = 'r'; b[3] = ''; } }
    if (m.p.toLowerCase() === 'k') this.kings[us] = m.from;
    this.castle = st.castle; this.ep = st.ep; this.half = st.half; this.full = st.full;
    return m;
  };

  Game.prototype.moves = function (from) {
    const us = this.turn, them = other(us), out = [];
    for (const m of this.gen(false)) {
      if (from != null && m.from !== from) continue;
      this.make(m);
      if (!this.attacked(this.kings[us], them)) out.push(m);
      this.undo();
    }
    return out;
  };

  Game.prototype.inCheck = function () { return this.attacked(this.kings[this.turn], other(this.turn)); };

  Game.prototype.san = function (m) {
    if (m.flag === 'k') return 'O-O';
    if (m.flag === 'q') return 'O-O-O';
    const t = m.p.toLowerCase();
    if (t === 'p') {
      let s = m.cap ? FILES[m.from & 7] + 'x' : '';
      s += sqName(m.to);
      if (m.promo) s += '=' + m.promo.toUpperCase();
      return s;
    }
    let s = t.toUpperCase();
    const others = this.moves().filter(o => o.to === m.to && o.p === m.p && o.from !== m.from);
    if (others.length) {
      const sameFile = others.some(o => (o.from & 7) === (m.from & 7));
      const sameRank = others.some(o => (o.from >> 3) === (m.from >> 3));
      if (!sameFile) s += FILES[m.from & 7]; else if (!sameRank) s += sqName(m.from)[1]; else s += sqName(m.from);
    }
    if (m.cap) s += 'x';
    return s + sqName(m.to);
  };

  /* 対局として1手すすめる（棋譜と同一局面の記録もする） */
  Game.prototype.play = function (m) {
    const san = this.san(m);
    this.make(m);
    let suffix = '';
    if (this.inCheck()) suffix = this.moves().length ? '+' : '#';
    this.sanList.push(san + suffix);
    this.keys.push(this.key());
    return san + suffix;
  };

  Game.prototype.takeback = function () {
    if (!this.stack.length) return null;
    this.keys.pop(); this.sanList.pop();
    return this.undo();
  };

  Game.prototype.insufficient = function () {
    const pcs = [];
    for (let s = 0; s < 64; s++) { const p = this.b[s]; if (p && p.toLowerCase() !== 'k') pcs.push([p.toLowerCase(), s]); }
    if (!pcs.length) return true;
    if (pcs.length === 1 && (pcs[0][0] === 'n' || pcs[0][0] === 'b')) return true;
    if (pcs.every(x => x[0] === 'b')) {
      const col = (x) => ((x[1] >> 3) + (x[1] & 7)) & 1;
      return pcs.every(x => col(x) === col(pcs[0]));
    }
    return false;
  };

  Game.prototype.status = function () {
    const moves = this.moves(), check = this.inCheck();
    if (!moves.length) return check
      ? { over: true, result: other(this.turn), reason: 'checkmate', check }
      : { over: true, result: 'draw', reason: 'stalemate', check };
    if (this.half >= 100) return { over: true, result: 'draw', reason: 'fifty', check };
    if (this.insufficient()) return { over: true, result: 'draw', reason: 'material', check };
    const k = this.keys[this.keys.length - 1];
    let n = 0; for (const x of this.keys) if (x === k) n++;
    if (n >= 3) return { over: true, result: 'draw', reason: 'repetition', check };
    return { over: false, check, moves };
  };

  /* sq のコマが「とられそう」か（守りがない、または安いコマにねらわれている） */
  Game.prototype.threatened = function (sq) {
    const p = this.b[sq];
    if (!p) return false;
    const t = p.toLowerCase();
    if (t === 'k') return false;
    const c = colorOf(p), att = this.attackers(sq, other(c));
    if (!att.length) return false;
    const minAtt = Math.min(...att.map(a => VAL[a.t]));
    if (minAtt < VAL[t]) return true;
    return !this.attacked(sq, c);
  };

  /* この手を指すと、動かしたコマがとられそうか */
  Game.prototype.moveDanger = function (m) {
    this.make(m);
    const d = this.threatened(m.to);
    this.undo();
    return d;
  };

  // ---------- CPU ----------
  const PST = {
    p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5,
        0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
    n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30,
        -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
    b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10,
        -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
    r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
        -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
    q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5,
        0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
    k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
        -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
    ke: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30,
         -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50]
  };

  function evaluate(g) {
    const b = g.b;
    let score = 0, nonPawn = 0, wk = -1, bk = -1, mat = 0;
    for (let s = 0; s < 64; s++) {
      const p = b[s];
      if (!p) continue;
      const t = p.toLowerCase(), w = p !== t;
      if (t === 'k') { if (w) wk = s; else bk = s; continue; }
      if (t !== 'p') nonPawn += VAL[t];
      mat += w ? VAL[t] : -VAL[t];
      const v = VAL[t] + PST[t][w ? s : s ^ 56];
      score += w ? v : -v;
    }
    const end = nonPawn <= 1300;
    if (wk >= 0) score += (end ? PST.ke : PST.k)[wk];
    if (bk >= 0) score -= (end ? PST.ke : PST.k)[bk ^ 56];
    // 勝っている終盤では、相手キングを端へ追いつめ、自分のキングを近づける
    if (end && wk >= 0 && bk >= 0 && Math.abs(mat) >= 400) {
      const loser = mat > 0 ? bk : wk;
      const lr = loser >> 3, lc = loser & 7;
      const edge = Math.max(3 - lr, lr - 4) + Math.max(3 - lc, lc - 4);
      const dist = Math.abs((wk >> 3) - (bk >> 3)) + Math.abs((wk & 7) - (bk & 7));
      const bonus = edge * 12 + (14 - dist) * 5;
      score += mat > 0 ? bonus : -bonus;
    }
    return g.turn === 'w' ? score : -score;
  }

  function orderMoves(moves) {
    for (const m of moves) {
      let s = 0;
      if (m.cap) s += 10000 + 10 * VAL[m.cap.toLowerCase()] - VAL[m.p.toLowerCase()] / 10;
      if (m.promo) s += m.promo === 'q' ? 9000 : 100;
      if (m.flag === 'k' || m.flag === 'q') s += 50;
      m._o = s;
    }
    moves.sort((a, b) => b._o - a._o);
    return moves;
  }

  function tick(S) {
    if ((++S.nodes & 2047) === 0 && Date.now() > S.deadline) S.abort = true;
    return S.abort;
  }

  function quiesce(S, alpha, beta, qd) {
    if (tick(S)) return 0;
    const g = S.g, stand = evaluate(g);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd > 6) return stand;
    const us = g.turn, them = other(us);
    const moves = orderMoves(g.gen(true));
    for (const m of moves) {
      if (m.promo && m.promo !== 'q') continue;
      g.make(m);
      if (g.attacked(g.kings[us], them)) { g.undo(); continue; }
      const sc = -quiesce(S, -beta, -alpha, qd + 1);
      g.undo();
      if (S.abort) return 0;
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }

  function negamax(S, depth, alpha, beta, ply) {
    if (tick(S)) return 0;
    const g = S.g;
    if (depth <= 0) return S.qs ? quiesce(S, alpha, beta, 0) : evaluate(g);
    if (g.half >= 100) return 0;
    const us = g.turn, them = other(us);
    const moves = orderMoves(g.gen(false));
    let legal = 0, best = -INF;
    for (const m of moves) {
      g.make(m);
      if (g.attacked(g.kings[us], them)) { g.undo(); continue; }
      legal++;
      const sc = -negamax(S, depth - 1, -beta, -alpha, ply + 1);
      g.undo();
      if (S.abort) return 0;
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    if (!legal) return g.attacked(g.kings[us], them) ? -MATE + ply : 0;
    return best;
  }

  const LEVELS = {
    1: { depth: 1, qs: false, noise: 260, random: 0.3, time: 800 },
    2: { depth: 2, qs: true, noise: 70, random: 0.05, time: 1500 },
    3: { depth: 3, qs: true, noise: 15, random: 0, time: 2500 },
    4: { depth: 6, qs: true, noise: 0, random: 0, time: 2200 },
    hint: { depth: 4, qs: true, noise: 0, random: 0, time: 1500 }
  };

  /* 局面(FEN)で一番よさそうな手を返す */
  function search(fen, opts) {
    const cfg = Object.assign({}, LEVELS[(opts && opts.level) || 3], opts || {});
    const g = new Game(fen);
    const root = orderMoves(g.moves());
    if (!root.length) return null;
    if (cfg.random && Math.random() < cfg.random) return root[Math.floor(Math.random() * root.length)];
    // すぐにチェックメイトできるなら、強いレベルでは必ず指す
    if (!cfg.noise || cfg.noise < 100) {
      for (const m of root) {
        g.make(m);
        const mate = g.inCheck() && !g.moves().length;
        g.undo();
        if (mate) return m;
      }
    }
    const S = { g, nodes: 0, abort: false, deadline: Date.now() + cfg.time, qs: cfg.qs };
    let scored = root.map(m => [m, 0]);
    for (let d = 1; d <= cfg.depth; d++) {
      const cur = [];
      let alpha = -INF;
      for (const [m] of scored) {
        g.make(m);
        const sc = cfg.noise ? -negamax(S, d - 1, -INF, INF, 1) : -negamax(S, d - 1, -INF, -alpha, 1);
        g.undo();
        if (S.abort) break;
        cur.push([m, sc]);
        if (sc > alpha) alpha = sc;
      }
      if (S.abort && d > 1) break;
      if (cur.length) {
        cur.sort((a, b) => b[1] - a[1]);
        scored = cur.concat(scored.filter(x => !cur.some(y => y[0] === x[0])));
      }
      if (S.abort || alpha > MATE - 100) break;
    }
    let best = scored[0][0], bestScore = -INF;
    for (const [m, sc] of scored) {
      const v = sc + (cfg.noise ? (Math.random() * 2 - 1) * cfg.noise : 0);
      if (v > bestScore) { bestScore = v; best = m; }
    }
    return best;
  }

  /* 手番の側が n 手以内にチェックメイトできる手を返す（なければ null） */
  function mateIn(g, n) {
    for (const m of g.moves()) {
      g.make(m);
      const replies = g.moves();
      let ok;
      if (!replies.length) ok = g.inCheck();
      else if (n <= 1) ok = false;
      else ok = replies.every(r => { g.make(r); const v = !!mateIn(g, n - 1); g.undo(); return v; });
      g.undo();
      if (ok) return m;
    }
    return null;
  }

  /* 相手の手番の局面で、こちらがあと n 手以内に必ずチェックメイトできるか */
  function forcedMate(g, n) {
    const replies = g.moves();
    if (!replies.length) return g.inCheck();
    if (n <= 0) return false;
    return replies.every(r => { g.make(r); const ok = !!mateIn(g, n); g.undo(); return ok; });
  }

  function perft(g, d) {
    if (!d) return 1;
    let n = 0;
    for (const m of g.moves()) { g.make(m); n += perft(g, d - 1); g.undo(); }
    return n;
  }

  return { Game, START, VAL, POINTS, LEVELS, sqName, sqIndex, colorOf, other, search, mateIn, forcedMate, perft, evaluate };
}
if (typeof module !== 'undefined') module.exports = ChessEngineFactory;
