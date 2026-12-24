/* ===== 共通：保存・音・CPU・盤の表示と操作・ダイアログ ===== */
const E = ChessEngineFactory();
const $ = (s, el) => (el || document).querySelector(s);
const NAMES = { p: 'ポーン', n: 'ナイト', b: 'ビショップ', r: 'ルーク', q: 'クイーン', k: 'キング' };
const CNAME = { w: 'しろ', b: 'くろ' };
const LEVEL_INFO = {
  1: { name: 'ひよこ', d: 'はじめての人に' },
  2: { name: 'うさぎ', d: 'ルールを おぼえたら' },
  3: { name: 'きつね', d: 'ちょっと 手ごわい' },
  4: { name: 'ふくろう長老', d: 'とても 強い' }
};
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const pieceSvg = (p, cls) => {
  const w = p === p.toUpperCase();
  return `<svg viewBox="0 0 100 100" class="${cls || ''} ${w ? 'pw' : 'pb'}"><use href="#pc-${p.toLowerCase()}"/></svg>`;
};
const starSvg = (on) => `<svg viewBox="0 0 100 100" class="${on ? 'on' : 'off'}"><use href="#star"/></svg>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- 保存（この端末のブラウザだけに保存） ---------- */
const Store = {
  key: 'chess-mori-v1',
  data: null,
  defaults() {
    return {
      settings: { showMoves: true, showDanger: true, sound: true, board: 'mori', coach: true },
      lessons: {}, puzzles: {}, wins: {}, games: 0, save: null
    };
  },
  load() {
    this.data = this.defaults();
    try {
      const raw = localStorage.getItem(this.key);
      if (raw) {
        const d = JSON.parse(raw);
        this.data = Object.assign(this.defaults(), d);
        this.data.settings = Object.assign(this.defaults().settings, d.settings || {});
      }
    } catch (e) { /* 保存できない環境でも そのまま遊べる */ }
  },
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch (e) { /* noop */ } },
  get set() { return this.data.settings; }
};

/* ---------- 効果音（WebAudioで その場で作る） ---------- */
const Sound = {
  ctx: null,
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.ctx = null; }
  },
  tone(freq, t0, dur, type, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, c.currentTime + t0);
    g.gain.setValueAtTime(0.0001, c.currentTime + t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, c.currentTime + t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
    o.connect(g); g.connect(c.destination); o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.02);
  },
  play(kind) {
    if (!Store.set.sound || !this.ctx) return;
    try {
      if (kind === 'move') { this.tone(520, 0, 0.09, 'triangle', 0.25); }
      else if (kind === 'capture') { this.tone(300, 0, 0.12, 'square', 0.12); this.tone(180, 0.05, 0.14, 'triangle', 0.2); }
      else if (kind === 'check') { this.tone(880, 0, 0.12, 'triangle', 0.22); this.tone(1175, 0.11, 0.18, 'triangle', 0.22); }
      else if (kind === 'star') { this.tone(988, 0, 0.1, 'sine', 0.22); this.tone(1319, 0.08, 0.2, 'sine', 0.22); }
      else if (kind === 'bad') { this.tone(240, 0, 0.18, 'sawtooth', 0.08); this.tone(200, 0.12, 0.2, 'sawtooth', 0.08); }
      else if (kind === 'win') { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.12, 0.26, 'triangle', 0.22)); }
      else if (kind === 'tap') { this.tone(700, 0, 0.05, 'sine', 0.12); }
    } catch (e) { /* noop */ }
  }
};

/* ---------- CPU（Web Worker で考える。使えなければ その場で考える） ---------- */
const AI = {
  worker: null, seq: 0, waits: new Map(),
  init() {
    try {
      const src = ChessEngineFactory.toString() +
        '\nconst EN = ChessEngineFactory();\nonmessage = (e) => { const d = e.data; let m = null; try { m = EN.search(d.fen, d.opts); } catch (err) {} postMessage({ id: d.id, m: m && { from: m.from, to: m.to, promo: m.promo } }); };';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      this.worker = new Worker(url);
      this.worker.onmessage = (e) => { const w = this.waits.get(e.data.id); if (w) { this.waits.delete(e.data.id); w(e.data.m); } };
      this.worker.onerror = () => { this.worker = null; this.flush(); };
    } catch (e) { this.worker = null; }
  },
  flush() { for (const [id, w] of this.waits) { this.waits.delete(id); w(undefined); } },
  local(fen, opts) {
    return new Promise((res) => setTimeout(() => {
      const m = E.search(fen, opts); res(m && { from: m.from, to: m.to, promo: m.promo });
    }, 30));
  },
  think(fen, opts) {
    if (!this.worker) return this.local(fen, opts);
    const id = ++this.seq;
    return new Promise((res) => {
      const timer = setTimeout(() => { if (this.waits.has(id)) { this.waits.delete(id); this.worker = null; this.local(fen, opts).then(res); } }, 12000);
      this.waits.set(id, (m) => { clearTimeout(timer); if (m === undefined) this.local(fen, opts).then(res); else res(m); });
      try { this.worker.postMessage({ id, fen, opts }); } catch (e) { this.waits.delete(id); clearTimeout(timer); this.worker = null; this.local(fen, opts).then(res); }
    });
  }
};

/* ---------- 盤の表示 ---------- */
const boardEl = $('#board');
const Board = {
  size: 320,
  rot: 0, // 横向きの向かい合わせでは -90（盤ごと回す）
  disp(i, flipped) { const d = flipped ? 63 - i : i; return [d & 7, d >> 3]; },
  fit() {
    const wrap = $('#board-wrap');
    const pad = 16;
    const s = Math.max(160, Math.floor((Math.min(wrap.clientWidth, wrap.clientHeight) - pad) / 8) * 8);
    if (s !== this.size) { this.size = s; boardEl.style.width = s + 'px'; boardEl.style.height = s + 'px'; }
  },
  idxAt(x, y, flipped) {
    const r = boardEl.getBoundingClientRect();
    let lx = x - r.left, ly = y - r.top;
    // 盤を -90度 回しているときは、画面上の位置を 盤の向きに もどす
    if (this.rot === -90) { const t = lx; lx = r.width - ly; ly = t; }
    const cx = Math.floor(lx / (r.width / 8)), cy = Math.floor(ly / (r.height / 8));
    if (cx < 0 || cx > 7 || cy < 0 || cy > 7) return -1;
    const d = cy * 8 + cx;
    return flipped ? 63 - d : d;
  },
  /* view: { g, flipped, sel, targets:Map(to->{warn}), last, hint, stars:Set, danger:Set, check, wrong, lifted } */
  draw(v, anim) {
    const b = v.g.b;
    let h = '';
    for (let d = 0; d < 64; d++) {
      const i = v.flipped ? 63 - d : d;
      const r = i >> 3, c = i & 7;
      let cls = 'sq ' + (((r + c) & 1) === 0 ? 'l' : 'd');
      if (v.last && (v.last.from === i || v.last.to === i)) cls += ' last';
      if (v.sel === i) cls += ' sel';
      if (v.hint && (v.hint.from === i || v.hint.to === i)) cls += ' hint';
      if (v.check === i) cls += ' check';
      if (v.wrong === i) cls += ' wrong';
      let inner = '';
      if (d >= 56) inner += `<span class="coord f">${'abcdefgh'[c]}</span>`;
      if ((d & 7) === 0) inner += `<span class="coord r">${8 - r}</span>`;
      if (v.stars && v.stars.has(i)) inner += '<svg class="star-on" viewBox="0 0 100 100"><use href="#star"/></svg>';
      const p = b[i];
      if (p) inner += `<div class="piece ${p === p.toUpperCase() ? 'pw' : 'pb'}${v.lifted === i ? ' lifted' : ''}">${pieceSvg(p)}</div>`;
      if (v.danger && v.danger.has(i)) inner += '<span class="mark-danger" aria-hidden="true">!</span>';
      const t = v.targets && v.targets.get(i);
      if (t) inner += `<span class="dot${p || t.ep ? ' cap' : ''}${t.warn ? ' warn' : ''}"></span>`;
      const label = `${'abcdefgh'[c]}${8 - r}${p ? ' ' + CNAME[E.colorOf(p)] + 'の' + NAMES[p.toLowerCase()] : ''}`;
      h += `<div class="${cls}" data-i="${i}" role="gridcell" aria-label="${label}">${inner}</div>`;
    }
    boardEl.innerHTML = h;
    if (anim && anim.length && !reduceMotion()) {
      const sz = boardEl.clientWidth / 8;
      for (const a of anim) {
        const el = boardEl.querySelector(`[data-i="${a.to}"] .piece`);
        if (!el || !el.animate) continue;
        const [fx, fy] = this.disp(a.from, v.flipped), [tx, ty] = this.disp(a.to, v.flipped);
        el.classList.add('moving');
        const an = el.animate([{ transform: `translate(${(fx - tx) * sz}px, ${(fy - ty) * sz}px)` }, { transform: 'none' }],
          { duration: 240, easing: 'cubic-bezier(.3,.7,.35,1)' });
        an.onfinish = () => el.classList.remove('moving');
      }
    }
  },
  flash(text, upsideDown) {
    const f = document.createElement('div');
    f.className = 'big-flash' + (upsideDown ? ' r180' : '');
    const s = document.createElement('span');
    s.textContent = text;
    f.appendChild(s);
    boardEl.appendChild(f);
    setTimeout(() => f.remove(), 1200);
  }
};

/* ---------- 盤のタッチ操作（タップでも ドラッグでも動かせる） ---------- */
const Input = {
  drag: null, handler: null,
  init() {
    const ghost = $('#ghost');
    boardEl.addEventListener('pointerdown', (e) => {
      Sound.unlock();
      if (!this.handler || e.button > 0) return;
      const i = Board.idxAt(e.clientX, e.clientY, this.handler.flipped());
      if (i < 0) return;
      const res = this.handler.down(i);
      if (res === 'drag') {
        this.drag = { from: i, x: e.clientX, y: e.clientY, started: false, id: e.pointerId, wasSel: this.handler.wasSelected };
        try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      }
      e.preventDefault();
    });
    boardEl.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.started && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) {
        d.started = true;
        const sz = boardEl.clientWidth / 8;
        ghost.style.width = sz + 'px'; ghost.style.height = sz + 'px';
        ghost.innerHTML = pieceSvg(this.handler.pieceAt(d.from));
        // 持ち上げたコマも、盤の上と 同じ向きで見せる
        const deg = Board.rot + (this.handler.pieceTurn ? this.handler.pieceTurn(d.from) : 0);
        ghost.style.transform = `translate(-50%, -50%) scale(1.15) rotate(${deg}deg)`;
        ghost.hidden = false;
        const el = boardEl.querySelector(`[data-i="${d.from}"] .piece`);
        if (el) el.classList.add('lifted');
      }
      if (d.started) { ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; }
    });
    const end = (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      ghost.hidden = true;
      if (d.started) {
        const i = e.type === 'pointercancel' ? -1 : Board.idxAt(e.clientX, e.clientY, this.handler.flipped());
        this.handler.drop(d.from, i);
      } else if (d.wasSel) {
        this.handler.tapSelected(d.from);
      }
    };
    boardEl.addEventListener('pointerup', end);
    boardEl.addEventListener('pointercancel', end);
    boardEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }
};

/* ---------- うっかり拡大の防止 ----------
   ふだんは 2本指の拡大を止める（CSSの touch-action と、Safari用の gesturestart の両方）。
   何かの理由で拡大された状態になったら 止めるのをやめて、どこをつまんでも元の大きさにもどせるようにする */
const Zoom = {
  on: false,
  check() {
    this.on = !!window.visualViewport && visualViewport.scale > 1.01;
    document.documentElement.classList.toggle('zoomed', this.on);
  },
  init() {
    for (const type of ['gesturestart', 'gesturechange']) {
      document.addEventListener(type, (e) => { if (!this.on) e.preventDefault(); }, { passive: false });
    }
    if (window.visualViewport) visualViewport.addEventListener('resize', () => this.check());
    window.addEventListener('pageshow', () => this.check());
    this.check();
  }
};

/* ---------- ダイアログ・トースト・紙ふぶき ---------- */
const Modal = {
  onClose: null,
  open(html, opts) {
    const m = $('#modal'), s = $('#sheet');
    // rotate: true か 'rot' で180度、'r90' / 'rm90' で 左右の辺に すわった人へ向ける
    const rot = opts && opts.rotate ? (opts.rotate === true ? 'rot' : opts.rotate) : '';
    s.className = 'sheet' + (rot ? ' ' + rot : '');
    s.innerHTML = html;
    m.hidden = false;
    this.onClose = (opts && opts.onClose) || null;
    this.dismissable = !(opts && opts.locked);
    const f = s.querySelector('[data-autofocus]') || s.querySelector('button');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 30);
    return s;
  },
  close() { $('#modal').hidden = true; $('#sheet').innerHTML = ''; const c = this.onClose; this.onClose = null; if (c) c(); },
  get isOpen() { return !$('#modal').hidden; }
};
$('#modal').addEventListener('pointerdown', (e) => { if (e.target.id === 'modal' && Modal.dismissable) Modal.close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && Modal.isOpen && Modal.dismissable) Modal.close(); });

function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 1800);
}

const Confetti = {
  run() {
    if (reduceMotion()) return;
    const cv = $('#confetti'), ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.scale(dpr, dpr);
    const colors = ['#ffc93c', '#e2692a', '#2f6b4f', '#2f78c4', '#f4dfbd', '#d9482f'];
    const ps = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.3, y: innerHeight * 0.35,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4, s: 6 + Math.random() * 7,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0]
    }));
    const t0 = performance.now();
    const step = (t) => {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of ps) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      }
      if (t - t0 < 2800) requestAnimationFrame(step); else ctx.clearRect(0, 0, innerWidth, innerHeight);
    };
    requestAnimationFrame(step);
  }
};

/* 手の説明文（例：ナイトを f3 へ／ビショップで ポーンを とる） */
function describeMove(g, m) {
  const t = m.p.toLowerCase();
  if (m.flag === 'k' || m.flag === 'q') return 'キャスリング';
  let s = m.cap ? `${NAMES[t]}で ${NAMES[m.cap.toLowerCase()]}を とる（${E.sqName(m.to)}）` : `${NAMES[t]}を ${E.sqName(m.to)} へ`;
  if (m.promo) s += `、${NAMES[m.promo]}に 変身`;
  return s;
}
