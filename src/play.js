/* ===== 対局（ふたりで・CPU）の進行 ===== */
let S = null;
let TOKEN = 0;

function newSession(o) {
  S = Object.assign({
    kind: '2p', g: null, flipped: false, facing: false, human: { w: true, b: true }, only: null,
    sel: -1, legal: [], last: null, hint: null, wrong: -1, busy: false, thinking: false, over: false,
    clock: null, hintsUsed: 0, mistakes: 0, moveCount: 0, names: { w: 'しろ', b: 'くろ' }, says: {}, token: ++TOKEN
  }, o);
  S.legal = S.g.moves();
  return S;
}

function canPick(i) {
  const g = S.g, p = g.b[i];
  if (!p || E.colorOf(p) !== g.turn || !S.human[g.turn]) return false;
  if (S.only && p.toUpperCase() !== S.only) return false;
  return true;
}

Input.handler = {
  wasSelected: false,
  flipped: () => (S ? S.flipped : false),
  pieceAt: (i) => S.g.b[i],
  pieceTurn: (i) => (S && S.facing && E.colorOf(S.g.b[i]) === 'b' ? 180 : 0),
  down(i) {
    if (!S || S.busy || S.over || Modal.isOpen) return;
    const g = S.g, p = g.b[i];
    this.wasSelected = S.sel === i;
    if (S.sel >= 0 && S.sel !== i) {
      const ms = S.legal.filter(m => m.from === S.sel && m.to === i);
      if (ms.length) { tryMove(ms, false); return; }
    }
    if (p && canPick(i)) {
      if (S.sel !== i) { S.sel = i; Sound.play('tap'); draw(); }
      return 'drag';
    }
    if (S.sel >= 0) { explainIllegal(S.sel, i); S.sel = -1; draw(); return; }
    if (p && E.colorOf(p) !== g.turn && S.kind !== 'lesson') say(`いまは ${CNAME[g.turn]}の ばんだよ。`, '', g.turn);
    else if (p && S.only && p.toUpperCase() !== S.only) say(`このレッスンでは ${NAMES[S.only.toLowerCase()]}を 動かしてね。`);
  },
  drop(from, to) {
    if (!S || to < 0 || to === from) { if (S) draw(); return; }
    const ms = S.legal.filter(m => m.from === from && m.to === to);
    if (ms.length) tryMove(ms, true);
    else { explainIllegal(from, to); draw(); }
  },
  tapSelected() { if (S) { S.sel = -1; draw(); } }
};

function explainIllegal(from, to) {
  const g = S.g, p = g.b[from], q = g.b[to];
  if (!p || (q && E.colorOf(q) === E.colorOf(p))) return;
  const pseudo = g.gen(false).some(m => m.from === from && m.to === to);
  if (pseudo) {
    Sound.play('bad');
    if (g.inCheck()) say('チェックされているよ！ キングを 守る手しか 指せないよ。', 'warn', g.turn);
    else say('そこに動くと キングが とられてしまうから、動けないよ。', 'warn', g.turn);
  } else if (S.kind === 'lesson') {
    say(`${NAMES[p.toLowerCase()]}は そこへは 動けないよ。点（●）のマスを えらんでね。`);
  }
}

function tryMove(ms, dropped) {
  if (ms.length > 1 && ms[0].promo) { askPromo(ms, dropped); return; }
  commit(ms[0], !dropped);
}

function askPromo(ms, dropped) {
  const col = E.colorOf(ms[0].p);
  const html = `<h3>なにに 変身する？</h3><p>ポーンが いちばん奥に ついたよ！</p><div class="promo">` +
    ['q', 'r', 'b', 'n'].map(t => `<button data-pr="${t}" aria-label="${NAMES[t]}">${pieceSvg(col === 'w' ? t.toUpperCase() : t)}<span>${NAMES[t]}</span></button>`).join('') + '</div>';
  const sh = Modal.open(html, { rotate: facingRot(col), locked: true });
  sh.querySelectorAll('[data-pr]').forEach(b => {
    b.onclick = () => { const m = ms.find(x => x.promo === b.dataset.pr); Modal.close(); commit(m, !dropped); };
  });
}

function commit(m, animate) {
  const g = S.g, mover = g.turn;
  const san = g.play(m);
  S.last = { from: m.from, to: m.to }; S.sel = -1; S.hint = null; S.wrong = -1; S.moveCount++;
  const anim = animate ? [{ from: m.from, to: m.to }] : [];
  if (m.flag === 'k') anim.push(mover === 'w' ? { from: 63, to: 61 } : { from: 7, to: 5 });
  if (m.flag === 'q') anim.push(mover === 'w' ? { from: 56, to: 59 } : { from: 0, to: 3 });
  S.legal = g.moves();
  if (g.inCheck()) Sound.play('check'); else if (m.cap) Sound.play('capture'); else Sound.play('move');
  S.mode.afterMove(m, san, mover, anim);
}

/* ---------- 画面の描きなおし ---------- */
function draw(anim) {
  if (!S) return;
  const g = S.g, helper = Store.set.showDanger && (S.kind === 'cpu' || S.kind === '2p');
  const v = { g, flipped: S.flipped, sel: S.sel, last: S.last, hint: S.hint, wrong: S.wrong, stars: S.stars };
  if (S.sel >= 0 && (S.kind === 'lesson' || Store.set.showMoves)) {
    const t = new Map();
    for (const m of S.legal) if (m.from === S.sel && !t.has(m.to)) t.set(m.to, { warn: helper && g.moveDanger(m), ep: m.flag === 'ep' });
    v.targets = t;
  }
  if (g.kings[g.turn] >= 0 && g.inCheck()) v.check = g.kings[g.turn];
  if (helper && !S.over && S.human[g.turn]) {
    v.danger = new Set();
    for (let i = 0; i < 64; i++) { const p = g.b[i]; if (p && E.colorOf(p) === g.turn && g.threatened(i)) v.danger.add(i); }
  }
  Board.draw(v, anim);
}

function refresh(anim) {
  S.legal = S.g.moves();
  draw(anim);
  renderBars();
  renderMoves();
  if (S.mode.afterRefresh) S.mode.afterRefresh();
}

function say(text, tone, who) {
  if (S && S.facing) {
    for (const c of (who ? [who] : ['w', 'b'])) S.says[c] = { text, tone: tone || '' };
    for (const c of ['w', 'b']) {
      const el = document.getElementById('say-' + c);
      if (el) { el.innerHTML = (S.says[c] && S.says[c].text) || ''; el.className = 'pb-say ' + ((S.says[c] && S.says[c].tone) || ''); }
    }
    return;
  }
  const b = $('#bubble');
  b.innerHTML = text; b.className = 'bubble ' + (tone || '');
  const c = $('#coach'); c.classList.remove('talk'); void c.offsetWidth; c.classList.add('talk');
}

function material(g, col) {
  let n = 0;
  for (const p of g.b) if (p && E.colorOf(p) === col) n += E.POINTS[p.toLowerCase()];
  return n;
}

function renderBars() {
  const top = S.flipped ? 'w' : 'b', bottom = S.flipped ? 'b' : 'w';
  bar($('#bar-top'), top);
  bar($('#bar-bottom'), bottom);
}

function bar(el, col) {
  if (S.kind === 'lesson' || S.kind === 'puzzle') { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const g = S.g, isTurn = g.turn === col && !S.over;
  const caps = g.stack.filter(st => st.m.cap && E.colorOf(st.m.p) === col).map(st => st.m.cap)
    .sort((a, b) => E.VAL[b.toLowerCase()] - E.VAL[a.toLowerCase()]);
  const diff = material(g, col) - material(g, E.other(col));
  const thinking = S.thinking && S.cpu === col;
  let h = `<svg class="pb-ic" viewBox="0 0 100 100" aria-hidden="true"><use href="#pc-k" class="${col === 'w' ? 'pw' : 'pb'}"/></svg>`;
  h += `<div class="pb-main"><div class="pb-name">${esc(S.names[col])}`;
  if (thinking) h += '<span class="pb-turn">かんがえ中…</span>';
  else if (isTurn) h += '<span class="pb-turn">ばんだよ！</span>';
  h += `</div><div class="pb-caps" aria-label="とったコマ">${caps.map(p => pieceSvg(p)).join('')}${diff > 0 ? `<span class="pb-diff">+${diff}点</span>` : ''}</div>`;
  if (S.facing) h += `<div class="pb-say" id="say-${col}"></div>`;
  h += '</div>';
  if (S.clock) h += `<div class="pb-clock" id="clk-${col}">${fmtClock(S.clock[col])}</div>`;
  if (S.facing && col === 'b') h += '<div class="pb-btns"><button class="btn sm" data-act="undo">待った</button><button class="btn sm" data-act="hint">ヒント</button></div>';
  el.innerHTML = h;
  el.classList.toggle('turn', isTurn);
  if (S.facing) say((S.says[col] && S.says[col].text) || '', (S.says[col] && S.says[col].tone) || '', col);
}

function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderMoves() {
  const el = $('#movelist');
  if (S.kind === 'lesson' || S.kind === 'puzzle') { el.hidden = true; return; }
  el.hidden = false;
  const list = S.g.sanList;
  if (!list.length) { el.innerHTML = '<div class="empty">きふ（指した手の記録）が ここに出るよ。</div>'; return; }
  let h = '';
  for (let i = 0; i < list.length; i += 2) {
    const cur = (j) => (j === list.length - 1 ? ' class="cur"' : '');
    h += `<span class="mn">${i / 2 + 1}.</span><span${cur(i)}>${list[i]}</span><span${cur(i + 1)}>${list[i + 1] || ''}</span>`;
  }
  el.innerHTML = h;
  el.scrollTop = el.scrollHeight;
}

/* ---------- 向かい合わせの画面配置 ----------
   iPadの短い辺どうしで向かい合う。縦向きなら上下、横向きなら左右に すわる */
const SIDE_ORDER = ['bar-top', 'coach', 'goalbox', 'movelist', 'controls', 'bar-bottom'];
function isLandFacing() { return !!(S && S.facing) && $('#screen-game').classList.contains('land'); }
/* ダイアログを その色の人へ向けるための回転 */
function facingRot(col) {
  if (!S || !S.facing) return '';
  if (isLandFacing()) return col === 'w' ? 'rm90' : 'r90';
  return col === 'b' ? 'rot' : '';
}
function layoutGame() {
  const gs = $('#screen-game');
  const facing = !!(S && S.facing);
  const land = facing && window.innerWidth > window.innerHeight;
  gs.classList.toggle('facing', facing);
  gs.classList.toggle('land', land);
  Board.rot = land ? -90 : 0;
  const sl = $('#strip-l'), sr = $('#strip-r'), sli = $('#strip-l-in'), sri = $('#strip-r-in');
  if (land) {
    // 黒は左の辺、白は右の辺。盤に近い側に名前、手もとに ボタン
    if ($('#bar-top').parentNode !== sli) { sli.appendChild($('#bar-top')); sri.append($('#bar-bottom'), $('#controls')); }
    sl.hidden = false; sr.hidden = false;
    const cs = getComputedStyle(gs);
    const W = gs.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const H = gs.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const gap = 12, minSide = 150;
    const bs = Math.floor(Math.max(200, Math.min(H, W - 2 * (minSide + gap))));
    const sw = Math.floor((W - bs - 2 * gap) / 2);
    gs.style.gridTemplateColumns = `${sw}px ${bs}px ${sw}px`;
    for (const el of [sli, sri]) { el.style.width = bs + 'px'; el.style.height = sw + 'px'; }
  } else {
    if ($('#bar-top').parentNode !== $('#side')) { const side = $('#side'); for (const id of SIDE_ORDER) side.appendChild($('#' + id)); }
    sl.hidden = true; sr.hidden = true;
    gs.style.gridTemplateColumns = '';
  }
  Board.fit();
}

function renderControls(list) {
  $('#controls').innerHTML = list.map(b =>
    `<button class="btn ${b.cls || ''}" data-act="${b.act}">${b.label}${b.small ? `<small>${b.small}</small>` : ''}</button>`).join('');
}

/* ---------- 対局モード ---------- */
const GameMode = {
  afterMove(m, san, mover, anim) {
    const g = S.g;
    if (S.kind === '2p' && S.opts.autoFlip) { S.flipped = g.turn === 'b'; anim = []; }
    if (S.clock && !S.clock.running) { S.clock.running = true; S.clock.last = performance.now(); }
    refresh(anim);
    saveGame();
    const st = g.status();
    if (st.over) { setTimeout(() => endGame(st), 500); return; }
    this.comment(m, mover, st);
    maybeCpu();
  },
  comment(m, mover, st) {
    const g = S.g, next = g.turn, t = (g.b[m.to] || m.p).toLowerCase();
    if (st.check) {
      Board.flash('チェック！', S.facing && next === 'b');
      say(`<b>チェック！</b> ${S.names[next] === 'あなた' ? 'きみ' : CNAME[next]}の キングが ねらわれているよ。にげる・ふせぐ・とる のどれかで 守ろう。`, 'warn', next);
      if (S.facing) say(`チェックを かけたよ！`, 'good', mover);
      return;
    }
    if (S.kind === 'cpu' && mover === S.cpu) {
      if (m.cap) say(`CPUは ${describeMove(g, m)}。あっ、${NAMES[m.cap.toLowerCase()]}を とられちゃった。`, 'warn');
      else say(`CPUは <b>${describeMove(g, m)}</b>。きみの ばんだよ。`);
      return;
    }
    const helper = Store.set.showDanger;
    if (helper && g.threatened(m.to)) {
      say(`その${NAMES[t]}、ねらわれているかも！ 「待った」で もどすことも できるよ。`, 'warn', mover);
    } else if (m.cap) {
      say(`ナイス！ ${NAMES[m.cap.toLowerCase()]}を とったよ（${E.POINTS[m.cap.toLowerCase()]}点）。`, 'good', mover);
    } else if (S.kind === 'cpu') {
      say(pickTip(g));
    } else {
      say('いい手だね。', '', mover);
    }
    if (S.kind === '2p') say(`${CNAME[next]}の ばんだよ。`, '', next);
  },
  action(act) {
    if (act === 'undo') return undoGame();
    if (act === 'hint') return hintGame();
    if (act === 'menu') return gameMenu();
    if (act === 'flip') { S.flipped = !S.flipped; refresh(); return; }
    if (act === 'settings') return openSettings();
  }
};

const TIPS = [
  'まん中の 4マスを ポーンや ナイトで ねらうと 強いよ。',
  'ナイトと ビショップを 早めに 外へ 出そう。',
  'キャスリングで キングを 安全な すみへ 動かそう。',
  '相手の 手を見たら「なにを ねらっているかな？」と 考えてみよう。',
  'クイーンを 早く 出しすぎると ねらわれやすいよ。',
  'コマを とる前に、とり返されないか たしかめよう。',
  '「!」マークは とられそうな コマの しるしだよ。'
];
function pickTip(g) {
  const n = g.stack.length;
  if (n < 4) return TIPS[n % 2];
  return TIPS[(n >> 1) % TIPS.length];
}

function maybeCpu() {
  if (S.kind !== 'cpu' || S.over || S.g.turn !== S.cpu) return;
  const tok = S.token = ++TOKEN, t0 = Date.now();
  S.busy = true; S.thinking = true;
  renderBars();
  AI.think(S.g.fen(), { level: S.opts.level }).then(mv => {
    const wait = Math.max(0, 700 - (Date.now() - t0));
    setTimeout(() => {
      if (!S || S.token !== tok) return;
      S.busy = false; S.thinking = false;
      let m = mv && S.legal.find(x => x.from === mv.from && x.to === mv.to && (x.promo || '') === (mv.promo || ''));
      if (!m) m = S.legal[0];
      if (m) commit(m, true);
    }, wait);
  });
}

function undoGame() {
  const g = S.g;
  if (Modal.isOpen) Modal.close();
  if (!g.stack.length) { toast('もどせる手が ないよ'); return; }
  if (S.kind === 'cpu') {
    if (S.busy) { S.token = ++TOKEN; S.busy = false; S.thinking = false; g.takeback(); }
    else { do { g.takeback(); } while (g.turn !== S.opts.human && g.stack.length); }
  } else {
    g.takeback();
    if (S.opts.autoFlip) S.flipped = g.turn === 'b';
  }
  S.over = false; S.sel = -1; S.hint = null;
  const top = g.stack[g.stack.length - 1];
  S.last = top ? { from: top.m.from, to: top.m.to } : null;
  refresh();
  saveGame();
  say('1手 もどしたよ。もう一度 よく 考えてみよう。', '', g.turn);
  maybeCpu();
}

function hintGame() {
  const g = S.g;
  if (S.busy || S.over || !S.human[g.turn]) return;
  const tok = S.token = ++TOKEN, who = g.turn;
  S.busy = true;
  say('ホーホー先生が 考えているよ…', '', who);
  AI.think(g.fen(), { level: 'hint' }).then(mv => {
    if (!S || S.token !== tok) return;
    S.busy = false;
    const m = mv && S.legal.find(x => x.from === mv.from && x.to === mv.to);
    if (!m) return;
    S.hint = { from: m.from, to: m.to }; S.hintsUsed++;
    draw();
    say(`先生なら <b>${describeMove(g, m)}</b> かな。青い わくを 見てね。`, '', who);
  });
}

function gameMenu() {
  const cpu = S.kind === 'cpu';
  const sh = Modal.open(`<h3>メニュー</h3>
    <div class="seg wrap">
      <button class="opt" data-m="resume" data-autofocus>つづける</button>
      <button class="opt" data-m="restart">さいしょから<small>同じ せってい</small></button>
      <button class="opt" data-m="resign">こうさんする</button>
      ${cpu ? '<button class="opt" data-m="settings">せってい</button>' : '<button class="opt" data-m="draw">引き分けにする<small>ふたりが いいよと 言ったら</small></button>'}
    </div>
    <div class="sheet-actions"><button class="btn green" data-m="home">ホームへ<small>あとで つづきから できるよ</small></button></div>`, { rotate: facingRot('w') });
  sh.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
    const k = b.dataset.m;
    if (k === 'resume') Modal.close();
    else if (k === 'restart') { Modal.close(); startGame(S.opts); }
    else if (k === 'resign') { Modal.close(); endGame({ over: true, result: cpu ? S.cpu : E.other(S.g.turn), reason: 'resign' }); }
    else if (k === 'draw') { Modal.close(); endGame({ over: true, result: 'draw', reason: 'agree' }); }
    else if (k === 'settings') openSettings();
    else if (k === 'home') { Modal.close(); goHome(); }
  });
}

const REASON = {
  checkmate: 'チェックメイト！', stalemate: 'ステイルメイト', fifty: '50手ルール', material: 'コマが たりない',
  repetition: '同じ形が 3回', time: '時間ぎれ', resign: 'こうさん', agree: '話しあって 引き分け'
};
const DRAW_TEXT = {
  stalemate: '動ける手が ないのに チェックされていない時は「ステイルメイト」で 引き分けになるよ。',
  fifty: '50手のあいだ、ポーンが 動かず コマも とられなかったので 引き分け。',
  material: 'どちらも チェックメイトできる コマが 残っていないので 引き分け。',
  repetition: '同じ形が 3回 出てきたので 引き分け。',
  agree: 'ふたりで 話しあって 引き分けに したよ。'
};

function endGame(st) {
  if (!S || S.over && S.result) return;
  S.over = true; S.busy = false; S.thinking = false; S.result = st; S.token = ++TOKEN;
  if (S.clock) S.clock.running = false;
  Store.data.save = null;
  Store.data.games = (Store.data.games || 0) + 1;
  const g = S.g;
  let title, msg, win = false, art;
  if (st.result === 'draw') {
    title = '引き分け'; msg = DRAW_TEXT[st.reason] || '';
    art = pieceSvg('K') + pieceSvg('k');
  } else {
    const wcol = st.result;
    art = pieceSvg(wcol === 'w' ? 'K' : 'k');
    const how = st.reason === 'checkmate' ? 'チェックメイトで' : st.reason === 'time' ? '時間ぎれで' : st.reason === 'resign' ? 'こうさんで' : '';
    if (S.kind === 'cpu') {
      if (wcol === S.opts.human) {
        win = true; title = 'きみの 勝ち！';
        msg = `${how} CPU「${LEVEL_INFO[S.opts.level].name}」に 勝ったよ。すごい！`;
        Store.data.wins[S.opts.level] = (Store.data.wins[S.opts.level] || 0) + 1;
      } else {
        title = 'CPUの 勝ち';
        msg = `${how} 負けちゃった。「待った」で もどって、ちがう手を ためしてみよう。`;
      }
    } else {
      win = true; title = `${CNAME[wcol]}の 勝ち！`;
      msg = `${how} ${CNAME[wcol]}の 勝ち。${CNAME[E.other(wcol)]}も ナイスファイト！`;
    }
  }
  Store.save();
  refresh();
  if (win) { Sound.play('win'); Confetti.run(); }
  const sh = Modal.open(`<div class="result-art">${art}</div>
    <h3 style="text-align:center">${title}</h3>
    <p style="text-align:center"><b>${REASON[st.reason] || ''}</b><br>${msg}</p>
    <div class="sheet-actions" style="justify-content:center">
      <button class="btn primary" data-r="again" data-autofocus>もう一回</button>
      ${g.stack.length && st.reason !== 'resign' && st.reason !== 'agree' ? '<button class="btn" data-r="undo">待った<small>1手もどる</small></button>' : ''}
      <button class="btn" data-r="board">盤を 見る</button>
      <button class="btn green" data-r="home">ホームへ</button>
    </div>`);
  sh.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
    const k = b.dataset.r;
    Modal.close();
    if (k === 'again') startGame(S.opts);
    else if (k === 'undo') { S.result = null; undoGame(); }
    else if (k === 'home') goHome();
  });
  say(`${title} ${REASON[st.reason] || ''}`, win ? 'good' : '');
}

function saveGame() {
  if (!S || (S.kind !== 'cpu' && S.kind !== '2p') || S.over) return;
  Store.data.save = {
    opts: S.opts, moves: S.g.stack.map(st => [st.m.from, st.m.to, st.m.promo]),
    clock: S.clock ? { w: S.clock.w, b: S.clock.b } : null, at: Date.now()
  };
  Store.save();
}

function startGame(opts, saved) {
  const g = new E.Game();
  newSession({ kind: opts.kind, g, opts, mode: GameMode });
  if (opts.kind === 'cpu') {
    let human = opts.human;
    if (human === 'any') { human = Math.random() < 0.5 ? 'w' : 'b'; opts = Object.assign({}, opts, { human }); S.opts = opts; }
    S.cpu = E.other(human);
    S.human = { w: human === 'w', b: human === 'b' };
    S.flipped = human === 'b';
    S.names = { [human]: 'あなた', [S.cpu]: `CPU ${LEVEL_INFO[opts.level].name}` };
  } else {
    S.facing = !!opts.facing;
    if (opts.clock) S.clock = { w: opts.clock * 60000, b: opts.clock * 60000, running: false, last: 0 };
  }
  if (saved) {
    for (const [from, to, promo] of saved.moves) {
      const m = g.moves().find(x => x.from === from && x.to === to && (x.promo || '') === (promo || ''));
      if (!m) break;
      g.play(m);
    }
    const top = g.stack[g.stack.length - 1];
    if (top) S.last = { from: top.m.from, to: top.m.to };
    if (saved.clock && S.clock) { S.clock.w = saved.clock.w; S.clock.b = saved.clock.b; S.clock.running = g.stack.length > 0; S.clock.last = performance.now(); }
    if (S.kind === '2p' && opts.autoFlip) S.flipped = g.turn === 'b';
  }
  showScreen('game');
  $('#goalbox').hidden = true;
  if (S.facing) {
    renderControls([
      { act: 'menu', label: 'メニュー' }, { act: 'undo', label: '待った', small: '1手もどる' },
      { act: 'hint', label: 'ヒント', small: '先生に聞く' }, { act: 'settings', label: 'せってい' }
    ]);
  } else {
    renderControls([
      { act: 'menu', label: 'メニュー' }, { act: 'undo', label: '待った', small: '1手もどる' },
      { act: 'hint', label: 'ヒント', small: '先生に聞く', cls: 'primary' },
      S.kind === '2p' ? { act: 'flip', label: '盤を回す' } : { act: 'settings', label: 'せってい' }
    ]);
  }
  refresh();
  if (saved) say('つづきから はじめるよ。', '');
  else if (S.kind === 'cpu') say(S.opts.human === 'w' ? 'きみは <b>しろ</b>。しろが 先に 指すよ。動かしたいコマを タッチしてね。' : 'きみは <b>くろ</b>。CPUの しろが 先に 指すよ。');
  else {
    say('しろが 先に 指すよ。動かしたいコマを タッチしてね。', '', 'w');
    say('くろは しろの次に 指すよ。', '', 'b');
  }
  maybeCpu();
}

setInterval(() => {
  if (!S || !S.clock) return;
  const c = S.clock, now = performance.now();
  if (S.over || !c.running || Modal.isOpen || $('#screen-game').hidden) { c.last = now; return; }
  const t = S.g.turn;
  c[t] -= now - c.last; c.last = now;
  const el = document.getElementById('clk-' + t);
  if (el) { el.textContent = fmtClock(c[t]); el.classList.toggle('low', c[t] < 30000); }
  if (c[t] <= 0) { c[t] = 0; endGame({ over: true, result: E.other(t), reason: 'time' }); }
}, 200);
