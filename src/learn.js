/* ===== れんしゅう（レッスン・パズル） ===== */
function practiceControls() {
  renderControls([
    { act: 'back', label: 'もどる' }, { act: 'retry', label: 'やりなおし' },
    { act: 'hint', label: 'ヒント', cls: 'primary' }, { act: 'next', label: 'つぎへ' }
  ]);
}

function goalBox(html) { const el = $('#goalbox'); el.hidden = false; el.innerHTML = html; }

/* ---------- レッスン ---------- */
function startLesson(idx) {
  const L = LESSONS[idx];
  newSession({
    kind: 'lesson', g: new E.Game(L.fen), L, idx, only: L.piece, human: { w: true, b: false },
    stars: new Set((L.stars || []).map(E.sqIndex)), fails: 0, mode: LessonMode
  });
  showScreen('game');
  practiceControls();
  refresh();
  say(L.intro);
}

const GOAL_TEXT = {
  check: '黒のキングに チェックしよう', mate: '1手で チェックメイトしよう', castle: 'キャスリングしよう',
  promote: 'ポーンを 変身させよう', ep: 'アンパッサンで とろう'
};

const LessonMode = {
  afterRefresh() {
    const L = S.L;
    let text;
    if (L.goal === 'stars') {
      const enemies = S.g.b.filter(p => p && E.colorOf(p) === 'b').length;
      const parts = [];
      if (L.stars.length) parts.push(`★ のこり ${S.stars.size}`);
      if (enemies) parts.push(`黒のコマ のこり ${enemies}`);
      text = parts.join('・') || 'クリア！';
    } else text = GOAL_TEXT[L.goal];
    goalBox(`<span>レッスン${S.idx + 1}「${L.title}」 ${text}</span><span class="gmoves">${S.moveCount}手 ／ めやす ${L.par}手</span>`);
  },
  afterMove(m, san, mover, anim) {
    const L = S.L, g = S.g;
    let done = false, fail = null;
    if (L.goal === 'stars') {
      if (S.stars.has(m.to)) { S.stars.delete(m.to); setTimeout(() => Sound.play('star'), 120); }
      const enemies = g.b.some(p => p && E.colorOf(p) === 'b');
      done = !S.stars.size && !enemies;
      if (!done) { g.turn = 'w'; g.ep = -1; }
    } else if (L.goal === 'check') {
      done = g.inCheck();
      fail = 'まだ チェックに なっていないよ。黒のキングを ねらえるマスは どこかな？';
    } else if (L.goal === 'mate') {
      done = g.status().reason === 'checkmate';
      fail = g.inCheck() ? 'チェックだけど、キングが にげられるね。にげ道のない チェックを さがそう。' : 'まだ チェックメイトじゃないよ。黒のキングを ねらおう。';
    } else if (L.goal === 'castle') {
      done = m.flag === 'k' || m.flag === 'q';
      fail = 'キングを ルークの方へ 2マス 横に 動かしてね。';
    } else if (L.goal === 'promote') {
      done = !!m.promo;
    } else if (L.goal === 'ep') {
      done = m.flag === 'ep';
      fail = '黒のポーンが とおった マス（d6）へ、ななめに 進もう。';
    }
    refresh(anim);
    if (done) { S.over = true; return lessonClear(); }
    if (L.goal === 'stars') {
      if (!S.legal.length) say('もう 動けないね。「やりなおし」で もう一度 ためそう。', 'warn');
      else if (m.cap) say(`${NAMES[m.cap.toLowerCase()]}を とった！ その調子。`, 'good');
      else if (!S.stars.has(m.to) && S.stars.size) say(['いいね！ 次の ★は どこかな？', 'その調子！', 'ナイス！ あと少し。'][S.moveCount % 3], 'good');
      return;
    }
    if (fail) {
      S.fails++; S.busy = true; Sound.play('bad');
      say(fail, 'warn');
      setTimeout(() => { if (!S || S.kind !== 'lesson') return; g.takeback(); S.last = null; S.busy = false; refresh(); }, 1300);
    }
  },
  action(act) {
    if (act === 'back') return showLearn();
    if (act === 'retry') return startLesson(S.idx);
    if (act === 'next') return S.idx + 1 < LESSONS.length ? startLesson(S.idx + 1) : startPuzzle(PUZZLES[0].id);
    if (act === 'hint') {
      if (S.busy || S.over) return;
      const L = S.L, g = S.g;
      let m = null;
      if (L.goal === 'stars') m = S.legal.find(x => S.stars.has(x.to) || x.cap);
      else m = S.legal.find(x => {
        g.make(x);
        const ok = L.goal === 'check' ? g.inCheck() : L.goal === 'mate' ? g.inCheck() && !g.moves().length
          : L.goal === 'castle' ? x.flag === 'k' || x.flag === 'q' : L.goal === 'promote' ? !!x.promo : x.flag === 'ep';
        g.undo();
        return ok;
      });
      S.hintsUsed++;
      if (m) { S.hint = { from: m.from, to: m.to }; draw(); say(`青い わくの マスへ 動かしてみよう。${L.tip}`); }
      else say(L.tip);
    }
  }
};

function lessonClear() {
  const L = S.L;
  let stars = L.goal === 'stars' ? (S.moveCount <= L.par ? 3 : S.moveCount <= L.par + 2 ? 2 : 1) : (S.fails ? 2 : 3);
  const prev = Store.data.lessons[L.id] || 0;
  Store.data.lessons[L.id] = Math.max(prev, stars);
  Store.save();
  Sound.play('win');
  if (stars === 3) Confetti.run();
  say(`クリア！ ${L.tip}`, 'good');
  const last = S.idx + 1 >= LESSONS.length;
  setTimeout(() => {
    const sh = Modal.open(`<div class="result-stars">${[1, 2, 3].map(n => starSvg(n <= stars)).join('')}</div>
      <h3 style="text-align:center">「${L.title}」クリア！</h3>
      <p style="text-align:center">${L.goal === 'stars' ? `${S.moveCount}手で クリア（めやすは ${L.par}手）。` : ''}${L.tip}</p>
      <div class="sheet-actions" style="justify-content:center">
        <button class="btn" data-l="again">もう一度</button>
        <button class="btn" data-l="menu">れんしゅう メニュー</button>
        <button class="btn primary" data-l="next" data-autofocus>${last ? 'パズルへ すすむ' : 'つぎの レッスン'}</button>
      </div>`);
    sh.querySelectorAll('[data-l]').forEach(b => b.onclick = () => {
      const k = b.dataset.l; Modal.close();
      if (k === 'again') startLesson(S.idx);
      else if (k === 'menu') showLearn();
      else LessonMode.action('next');
    });
  }, 650);
}

/* ---------- パズル ---------- */
function startPuzzle(id) {
  const idx = PUZZLES.findIndex(p => p.id === id), P = PUZZLES[idx];
  const g = new E.Game(P.fen);
  newSession({ kind: 'puzzle', g, P, idx, me: g.turn, human: { [g.turn]: true }, flipped: g.turn === 'b', step: 0, hintLevel: 0, mode: PuzzleMode });
  showScreen('game');
  practiceControls();
  refresh();
  say(`${CNAME[S.me]}の ばん。<b>${P.n}手で チェックメイト</b>しよう！`);
}

const PuzzleMode = {
  afterRefresh() {
    const P = S.P;
    goalBox(`<span>パズル${S.idx + 1}「${P.name}」 ${CNAME[S.me]}で ${P.n}手メイト</span><span class="gmoves">まちがい ${S.mistakes}回</span>`);
  },
  afterMove(m, san, mover, anim) {
    const g = S.g;
    if (mover !== S.me) { refresh(anim); say('相手は こう 動いたよ。次の手で チェックメイトだ！'); return; }
    const st = g.status();
    if (st.reason === 'checkmate') { refresh(anim); S.over = true; return puzzleClear(); }
    S.step++;
    const left = S.P.n - S.step;
    if (left > 0 && E.forcedMate(g, left)) {
      refresh(anim);
      say('いいね！ 相手は どう にげるかな…', 'good');
      S.busy = true;
      const tok = S.token = ++TOKEN;
      AI.think(g.fen(), { level: 'hint' }).then(mv => {
        setTimeout(() => {
          if (!S || S.token !== tok) return;
          S.busy = false;
          const r = (mv && S.legal.find(x => x.from === mv.from && x.to === mv.to)) || S.legal[0];
          if (r) commit(r, true);
        }, 600);
      });
      return;
    }
    S.step--; S.mistakes++; S.busy = true;
    refresh(anim);
    Sound.play('bad');
    say(g.inCheck() ? 'チェックだけど、キングが にげられちゃう。もう一度 さがそう。' : 'おしい！ ちがう手を さがしてみよう。', 'warn');
    setTimeout(() => { if (!S || S.kind !== 'puzzle') return; g.takeback(); S.last = null; S.busy = false; S.wrong = m.to; refresh(); setTimeout(() => { if (S && S.wrong === m.to) { S.wrong = -1; draw(); } }, 800); }, 1200);
  },
  action(act) {
    if (act === 'back') return showLearn();
    if (act === 'retry') return startPuzzle(S.P.id);
    if (act === 'next') return startPuzzle(PUZZLES[(S.idx + 1) % PUZZLES.length].id);
    if (act === 'hint') {
      if (S.busy || S.over) return;
      const sol = E.mateIn(S.g, S.P.n - S.step);
      S.hintsUsed++; S.hintLevel++;
      if (S.hintLevel === 1) say(`ヒント：${S.P.hint}`);
      else if (sol && S.hintLevel === 2) { S.hint = { from: sol.from, to: -1 }; draw(); say(`青い わくの ${NAMES[sol.p.toLowerCase()]}を 動かすよ。`); }
      else if (sol) { S.hint = { from: sol.from, to: sol.to }; draw(); say(`こたえ：<b>${describeMove(S.g, sol)}</b>`); }
    }
  }
};

function puzzleClear() {
  const P = S.P;
  const stars = 3 - Math.min(2, S.mistakes + Math.max(0, S.hintsUsed - 0));
  Store.data.puzzles[P.id] = Math.max(Store.data.puzzles[P.id] || 0, stars);
  Store.save();
  Board.flash('メイト！');
  Sound.play('win');
  Confetti.run();
  say('チェックメイト！ やったね！', 'good');
  setTimeout(() => {
    const sh = Modal.open(`<div class="result-stars">${[1, 2, 3].map(n => starSvg(n <= stars)).join('')}</div>
      <h3 style="text-align:center">パズル「${P.name}」せいかい！</h3>
      <p style="text-align:center">${stars === 3 ? 'ヒントなし・まちがいなしで とけたね！' : 'とけたね！ 次は ヒントなしで ちょうせんしよう。'}</p>
      <div class="sheet-actions" style="justify-content:center">
        <button class="btn" data-p="menu">れんしゅう メニュー</button>
        <button class="btn primary" data-p="next" data-autofocus>つぎの パズル</button>
      </div>`);
    sh.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
      const k = b.dataset.p; Modal.close();
      if (k === 'menu') showLearn(); else PuzzleMode.action('next');
    });
  }, 900);
}

/* ===== 画面の切りかえ・ホーム・せってい ===== */
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== 'screen-' + name; });
  if (name === 'game') {
    layoutGame();
    requestAnimationFrame(() => layoutGame());
  }
}

function goHome() {
  if (S) S.token = ++TOKEN;
  S = null;
  renderHome();
  showScreen('home');
}

function showLearn() {
  if (S) S.token = ++TOKEN;
  S = null;
  renderLearn();
  showScreen('learn');
}

function renderHome() {
  const d = Store.data, sv = d.save;
  const rb = $('#btn-resume');
  if (sv && sv.moves && sv.moves.length) {
    rb.hidden = false;
    const who = sv.opts.kind === 'cpu' ? `CPU「${LEVEL_INFO[sv.opts.level].name}」と たいせん中` : 'ふたりで たいせん中';
    $('#resume-label').textContent = `${who}・${Math.ceil(sv.moves.length / 2)}手目`;
  } else rb.hidden = true;
  const lessonStars = LESSONS.reduce((a, l) => a + (d.lessons[l.id] || 0), 0);
  const puzzleDone = PUZZLES.filter(p => d.puzzles[p.id]).length;
  const wins = Object.values(d.wins).reduce((a, b) => a + b, 0);
  $('#home-progress').innerHTML = `
    <div class="stat"><div class="stat-k">レッスンの ★</div><div class="stat-v">${lessonStars}<small>/ ${LESSONS.length * 3}</small></div></div>
    <div class="stat"><div class="stat-k">とけた パズル</div><div class="stat-v">${puzzleDone}<small>/ ${PUZZLES.length}</small></div></div>
    <div class="stat"><div class="stat-k">CPUに 勝った</div><div class="stat-v">${wins}<small>回</small></div></div>`;
}

function renderLearn() {
  const d = Store.data;
  $('#lesson-list').innerHTML = LESSONS.map((l, i) => {
    const st = d.lessons[l.id] || 0;
    return `<button class="card${st ? ' done' : ''}" data-lesson="${i}">
      <svg class="card-ic" viewBox="0 0 100 100" aria-hidden="true"><use href="#pc-${l.piece.toLowerCase()}"/></svg>
      <span class="card-tx"><span class="card-t">${i + 1}. ${l.title}</span><span class="card-s">${l.sub}</span>
      <span class="card-stars" aria-label="★${st}こ">${[1, 2, 3].map(n => starSvg(n <= st)).join('')}</span></span></button>`;
  }).join('');
  for (const n of [1, 2]) {
    $('#puzzle-list-' + n).innerHTML = PUZZLES.map((p, i) => ({ p, i })).filter(x => x.p.n === n).map(({ p, i }) => {
      const st = d.puzzles[p.id] || 0;
      return `<button class="card${st ? ' done' : ''}" data-puzzle="${p.id}">
        <span class="card-num">${i + 1}</span>
        <span class="card-tx"><span class="card-t">${p.name}</span>
        <span class="card-stars" aria-label="★${st}こ">${[1, 2, 3].map(k => starSvg(k <= st)).join('')}</span></span></button>`;
    }).join('');
  }
}

function renderRules() {
  const R = [
    ['k', 'キング', 'どの方向にも 1マス。チェックメイトされたら 負け。', '—'],
    ['q', 'クイーン', 'たて・よこ・ななめに 何マスでも。いちばん 強い。', '9点'],
    ['r', 'ルーク', 'たて・よこに 何マスでも。', '5点'],
    ['b', 'ビショップ', 'ななめに 何マスでも。ずっと 同じ色のマス。', '3点'],
    ['n', 'ナイト', 'L字に ジャンプ。コマを とびこえられる。', '3点'],
    ['p', 'ポーン', '前に1マス（さいしょは2マスも OK）。とる時は ななめ前。', '1点']
  ];
  const X = [
    ['勝ちかた', '相手のキングを チェックして、どうやっても にげられなくする「チェックメイト」で 勝ち。'],
    ['キャスリング', 'キングと ルークが まだ動いていない時、キングを2マス動かし ルークを となりへ。チェック中は できない。'],
    ['プロモーション', 'ポーンが いちばん奥へ ついたら、クイーン・ルーク・ビショップ・ナイトに 変身。'],
    ['アンパッサン', '相手のポーンが 2マス進んで となりに来た すぐあとだけ、ななめ前に進んで とれる。'],
    ['引き分け', '動ける手が ないのに チェックされていない（ステイルメイト）、同じ形が 3回、コマが たりない など。'],
    ['先手は しろ', 'しろが 先に指して、そのあと 1手ずつ こうたい。右下のマスが 白になるように 盤をおくよ。']
  ];
  $('#rules-body').innerHTML =
    R.map(([t, n, d, pt]) => `<div class="rule"><h4><svg viewBox="0 0 100 100" aria-hidden="true"><use href="#pc-${t}"/></svg>${n}<span class="pts">${pt}</span></h4><p>${d}</p></div>`).join('') +
    X.map(([n, d]) => `<div class="rule"><h4>${n}</h4><p>${d}</p></div>`).join('');
}

/* ---------- はじめる前の せってい ---------- */
function segHtml(name, opts, cur) {
  return `<div class="seg" data-seg="${name}">${opts.map(o =>
    `<button class="opt" data-v="${o.v}" aria-pressed="${String(o.v) === String(cur)}">${o.l}${o.s ? `<small>${o.s}</small>` : ''}</button>`).join('')}</div>`;
}
function bindSegs(sh, state) {
  sh.querySelectorAll('[data-seg]').forEach(seg => {
    seg.querySelectorAll('.opt').forEach(b => b.onclick = () => {
      seg.querySelectorAll('.opt').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      state[seg.dataset.seg] = b.dataset.v;
      Sound.unlock(); Sound.play('tap');
      if (state.onChange) state.onChange(seg.dataset.seg, b.dataset.v, sh);
    });
  });
}

function setup2p() {
  const st = { sit: 'facing', clock: '0', flip: 'no' };
  const sh = Modal.open(`<h3>ふたりで たいせん</h3>
    <div class="field"><span class="field-k">すわりかた</span>
      ${segHtml('sit', [{ v: 'facing', l: '向かい合わせ', s: 'iPadを 平らにおいて 短い辺どうしで' }, { v: 'side', l: 'となり同士', s: '同じ向きから 見る' }], st.sit)}</div>
    <div class="field" id="f-flip" hidden><span class="field-k">ばんごとに 盤を回す</span>
      ${segHtml('flip', [{ v: 'no', l: '回さない' }, { v: 'yes', l: '回す', s: '手番の人が 手前' }], st.flip)}</div>
    <div class="field"><span class="field-k">持ち時間</span>
      ${segHtml('clock', [{ v: '0', l: 'なし' }, { v: '10', l: '10分' }, { v: '5', l: '5分' }], st.clock)}</div>
    <div class="sheet-actions"><button class="btn" data-x="cancel">やめる</button><button class="btn primary" data-x="go" data-autofocus>はじめる</button></div>`);
  st.onChange = (k, v, s) => { if (k === 'sit') s.querySelector('#f-flip').hidden = v !== 'side'; };
  bindSegs(sh, st);
  sh.querySelector('[data-x="cancel"]').onclick = () => Modal.close();
  sh.querySelector('[data-x="go"]').onclick = () => {
    Modal.close();
    startGame({ kind: '2p', facing: st.sit === 'facing', autoFlip: st.sit === 'side' && st.flip === 'yes', clock: +st.clock });
  };
}

function setupCpu() {
  const st = { level: String(Store.data.lastLevel || 1), color: 'w' };
  const lv = (n) => `<span class="lv-dots" aria-hidden="true">${[1, 2, 3, 4].map(k => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span>`;
  const sh = Modal.open(`<h3>CPUと たいせん</h3>
    <div class="field"><span class="field-k">CPUの つよさ</span>
      <div class="seg wrap" data-seg="level">${[1, 2, 3, 4].map(n =>
        `<button class="opt" data-v="${n}" aria-pressed="${String(n) === st.level}">${lv(n)}${LEVEL_INFO[n].name}<small>${LEVEL_INFO[n].d}${Store.data.wins[n] ? `・${Store.data.wins[n]}勝` : ''}</small></button>`).join('')}</div></div>
    <div class="field"><span class="field-k">きみの色</span>
      ${segHtml('color', [{ v: 'w', l: 'しろ', s: '先に 指す' }, { v: 'b', l: 'くろ', s: 'あとに 指す' }, { v: 'any', l: 'おまかせ' }], st.color)}</div>
    <div class="sheet-actions"><button class="btn" data-x="cancel">やめる</button><button class="btn primary" data-x="go" data-autofocus>はじめる</button></div>`);
  bindSegs(sh, st);
  sh.querySelector('[data-x="cancel"]').onclick = () => Modal.close();
  sh.querySelector('[data-x="go"]').onclick = () => {
    Modal.close();
    Store.data.lastLevel = +st.level; Store.save();
    startGame({ kind: 'cpu', level: +st.level, human: st.color });
  };
}

function openSettings() {
  const s = Store.set;
  const tg = (k, t, d) => `<div class="toggle"><span><b>${t}</b><small>${d}</small></span><button class="sw" role="switch" data-k="${k}" aria-checked="${!!s[k]}" aria-label="${t}"></button></div>`;
  const sh = Modal.open(`<h3>せってい</h3>
    <div>
      ${tg('showMoves', 'うごけるマスを 見せる', 'コマを タッチすると 点（●）で 教えるよ')}
      ${tg('showDanger', 'あぶないコマを 教える', 'とられそうな コマに「!」、あぶないマスを 赤い点で')}
      ${tg('sound', '効果音', 'コマを 動かした時の 音')}
    </div>
    <div class="field"><span class="field-k">盤の色</span>
      ${segHtml('board', [{ v: 'mori', l: 'もり' }, { v: 'ki', l: 'き' }, { v: 'umi', l: 'うみ' }], s.board)}</div>
    <div class="field"><span class="field-k">きろく</span>
      <div id="reset-area"><button class="btn sm" data-x="reset">★や 勝ちの きろくを 消す</button></div></div>
    <div class="sheet-actions"><button class="btn primary" data-x="close" data-autofocus>とじる</button></div>`,
    { rotate: $('#screen-game').hidden ? '' : facingRot('w') });
  sh.querySelectorAll('.sw').forEach(b => b.onclick = () => {
    s[b.dataset.k] = !s[b.dataset.k]; b.setAttribute('aria-checked', String(s[b.dataset.k])); Store.save();
    Sound.unlock(); Sound.play('tap');
    if (S) draw();
  });
  const st = { onChange: (k, v) => { s.board = v; Store.save(); applyBoardTheme(); } };
  bindSegs(sh, st);
  sh.querySelector('[data-x="close"]').onclick = () => Modal.close();
  sh.querySelector('[data-x="reset"]').onclick = () => {
    const area = sh.querySelector('#reset-area');
    area.innerHTML = '<p style="margin-bottom:8px">ほんとうに 消す？ もとに もどせないよ。</p><div class="sheet-actions" style="justify-content:flex-start"><button class="btn sm" data-x="no">やめる</button><button class="btn sm primary" data-x="yes">消す</button></div>';
    area.querySelector('[data-x="no"]').onclick = () => { area.innerHTML = '<span>消さずに のこしたよ。</span>'; };
    area.querySelector('[data-x="yes"]').onclick = () => {
      const keep = Store.data.settings;
      Store.data = Store.defaults(); Store.data.settings = keep; Store.save();
      area.innerHTML = '<span>きろくを 消したよ。</span>';
      renderHome();
    };
  };
}

function applyBoardTheme() { $('#app').dataset.board = Store.set.board || 'mori'; }

/* ---------- はじまり ---------- */
function init() {
  Store.load();
  applyBoardTheme();
  AI.init();
  Input.init();
  Zoom.init();
  renderHome();
  renderRules();
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      Sound.unlock();
      const k = go.dataset.go;
      if (k === 'home') goHome();
      else if (k === 'learn') showLearn();
      else if (k === 'rules') showScreen('rules');
      else if (k === 'setup-2p') setup2p();
      else if (k === 'setup-cpu') setupCpu();
      else if (k === 'settings') openSettings();
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act && S && S.mode) { Sound.unlock(); S.mode.action(act.dataset.act); return; }
    const les = e.target.closest('[data-lesson]');
    if (les) { Sound.unlock(); startLesson(+les.dataset.lesson); return; }
    const pz = e.target.closest('[data-puzzle]');
    if (pz) { Sound.unlock(); startPuzzle(pz.dataset.puzzle); }
  });
  $('#btn-resume').onclick = () => { const sv = Store.data.save; if (sv) startGame(sv.opts, sv); };
  if (window.ResizeObserver) new ResizeObserver(() => Board.fit()).observe($('#board-wrap'));
  // 縦横が変わったら、向かい合わせの配置も 組みなおす
  window.addEventListener('resize', () => { if (!$('#screen-game').hidden) layoutGame(); else Board.fit(); });
}
init();
