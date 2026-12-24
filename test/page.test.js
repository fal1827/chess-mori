// 本物のブラウザ（Chrome か Edge）で index.html を動かすテスト。先に node src/build.js が必要
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const { LESSONS, PUZZLES, solveLesson } = require('./helpers.js');

const ROOT = path.join(__dirname, '..');
const BROWSER = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
].find((p) => p && fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, proc, profile, ws, base, seq = 0;
const waiting = new Map(), errors = new Map();

function send(method, params, sessionId) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
  });
}

async function start() {
  server = http.createServer((req, res) => {
    const name = req.url.split('?')[0].slice(1) || 'index.html';
    const type = { 'index.html': 'text/html; charset=utf-8', 'apple-touch-icon.png': 'image/png', 'manifest.webmanifest': 'application/manifest+json' }[name];
    if (!type) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': type });
    res.end(fs.readFileSync(path.join(ROOT, name)));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-mori-test-'));
  proc = spawn(BROWSER, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    // 外のサイト（フォント）が止まっていても、テスト結果が変わらないようにする
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
    ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'
  ], { stdio: 'ignore' });

  const portFile = path.join(profile, 'DevToolsActivePort');
  let info = [];
  for (let i = 0; i < 200 && info.length < 2; i++) {
    await sleep(100);
    try { info = fs.readFileSync(portFile, 'utf8').trim().split('\n'); } catch (e) { /* まだ起動中 */ }
  }
  assert.ok(info.length >= 2, 'ブラウザが起動しなかった');
  ws = new WebSocket(`ws://127.0.0.1:${info[0]}${info[1]}`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ブラウザにつながらない')); });
  ws.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.id) {
      const w = waiting.get(d.id);
      waiting.delete(d.id);
      if (d.error) w.reject(new Error(`${w.method}: ${d.error.message}`)); else w.resolve(d.result);
    } else if (d.method === 'Runtime.exceptionThrown') {
      const x = d.params.exceptionDetails;
      errors.get(d.sessionId)?.push((x.exception && x.exception.description) || x.text);
    }
  };
}

async function stop() {
  if (ws && ws.readyState === 1) { const gone = new Promise((r) => proc.once('exit', r)); send('Browser.close').catch(() => {}); await Promise.race([gone, sleep(5000)]); ws.close(); }
  if (proc && proc.exitCode === null) proc.kill();
  if (server) { server.closeAllConnections(); server.close(); }
  if (profile) { try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { /* 一時フォルダなので残っても困らない */ } }
}

/* テストごとに、記録が空の新しいタブを開く */
async function openPage(size) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  errors.set(sessionId, []);
  const page = {
    errors: errors.get(sessionId),
    /* ページの中で関数を動かす。S や E など、アプリの変数がそのまま使える */
    async run(fn, ...args) {
      const r = await send('Runtime.evaluate', {
        expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true
      }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async until(fn, what, ms = 15000) {
      const t0 = Date.now();
      while (!(await page.run(fn))) {
        if (Date.now() - t0 > ms) throw new Error(`${what}：${ms / 1000}秒待っても終わらない`);
        await sleep(50);
      }
    },
    async resize([width, height]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
      await page.run(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    },
    /* iPadのような、2本指で拡大できるタッチ端末としてふるまう */
    async asTablet([width, height]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }, sessionId);
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await page.load();
    },
    async load() {
      await send('Page.navigate', { url: `${base}?${++seq}` }, sessionId);
      await page.until(() => document.readyState === 'complete' && location.protocol === 'http:', 'ページの読みこみ');
    },
    mouse: (type, [x, y]) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }, sessionId),
    square: (name) => page.run((n) => {
      const r = document.querySelector(`#board [data-i="${E.sqIndex(n)}"]`).getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, name),
    /* 2本指でつまむ動き。factor が1より大きいと拡大、小さいと縮小。終わったあとの倍率を返す */
    async pinch([x, y], factor) {
      const from = factor > 1 ? 30 : 30 / factor, to = factor > 1 ? 30 * factor : 30;
      const touch = (type, d) => send('Input.dispatchTouchEvent', { type, touchPoints: d ? [{ x, y: y - d, id: 0 }, { x, y: y + d, id: 1 }] : [] }, sessionId);
      await touch('touchStart', from);
      for (let i = 1; i <= 12; i++) { await touch('touchMove', from + (to - from) * i / 12); await sleep(16); }
      await touch('touchEnd');
      await sleep(150);
      return page.run(() => visualViewport.scale);
    },
    /* 指1本で上へなぞる */
    async swipeUp([x, y], distance) {
      const touch = (type, d) => send('Input.dispatchTouchEvent', { type, touchPoints: d === undefined ? [] : [{ x, y: y - d }] }, sessionId);
      await touch('touchStart', 0);
      for (let i = 1; i <= 10; i++) { await touch('touchMove', distance * i / 10); await sleep(16); }
      await touch('touchEnd');
      await sleep(150);
    },
    zoom: (factor) => send('Emulation.setPageScaleFactor', { pageScaleFactor: factor }, sessionId),
    async tap(name) { const p = await page.square(name); await page.mouse('mousePressed', p); await page.mouse('mouseReleased', p); },
    async drag(from, to) {
      const a = await page.square(from), b = await page.square(to);
      await page.mouse('mousePressed', a);
      await page.mouse('mouseMoved', [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      await page.mouse('mouseMoved', b);
      await page.mouse('mouseReleased', b);
    }
  };
  await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  await page.resize(size || [1180, 820]);
  await page.load();
  return page;
}

const LAND = [1180, 820], PORT = [820, 1180];
/* それぞれの場所を2本指で広げてみて、拡大されてしまった場所の名前を返す */
async function zoomedPlaces(p, places) {
  const zoomed = [];
  for (const [name, selector] of Object.entries(places)) {
    const center = await p.run((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, selector);
    const scale = await p.pinch(center, 2.5);
    if (scale > 1.01) { zoomed.push(`${name}（${scale.toFixed(1)}倍）`); await p.zoom(1); }
  }
  return zoomed;
}
const chunk = (list, n) => Array.from({ length: n }, (_, k) => list.filter((_, i) => i % n === k));

const CASES = {
  'ホームとメニューが表示される': async (p) => {
    const r = await p.run(() => {
      const out = [document.title, document.querySelectorAll('.mode').length, document.querySelectorAll('.stat').length];
      showLearn();
      out.push(document.querySelectorAll('[data-lesson]').length, document.querySelectorAll('[data-puzzle]').length);
      return out;
    });
    assert.deepEqual(r, ['チェスのもり', 3, 3, LESSONS.length, PUZZLES.length]);
  },

  'CPU対戦：タップで指すと、CPUが指しかえす。待ったとヒントも動く': async (p) => {
    await p.run(() => startGame({ kind: 'cpu', level: 2, human: 'w' }));
    await p.tap('e2'); await p.tap('e4');
    assert.equal(await p.run(() => S.g.sanList[0]), 'e4');
    await p.until(() => S.g.stack.length === 2 && !S.busy, 'CPUの手');
    await p.run(() => document.querySelector('[data-act="undo"]').click());
    assert.equal(await p.run(() => S.g.fen() === E.START), true);
    await p.run(() => document.querySelector('[data-act="hint"]').click());
    await p.until(() => !!S.hint, 'ヒント');
  },

  'CPU対戦：4つの強さすべてが指す': async (p) => {
    for (const level of [1, 2, 3, 4]) {
      await p.run((lv) => startGame({ kind: 'cpu', level: lv, human: 'b' }), level);
      await p.until(() => S.g.stack.length === 1 && !S.busy, `レベル${level}の手`);
    }
    assert.equal(await p.run(() => !!AI.worker), true, 'CPUの思考が、画面と別に動いていない');
  },

  'ふたり対戦：向かい合わせで、縦向きも横向きもタップとドラッグが合う': async (p) => {
    for (const size of [LAND, PORT]) {
      await p.resize(size);
      await p.run(() => startGame({ kind: '2p', facing: true, clock: 0 }));
      const white = await p.square('e1'), black = await p.square('e8');
      if (size === LAND) assert.ok(white[0] > black[0] + 400, '横向きなのに、左右に向かい合っていない');
      else assert.ok(white[1] > black[1] + 400, '縦向きなのに、上下に向かい合っていない');
      await p.tap('g1'); await p.tap('f3');
      await p.drag('b8', 'c6');
      assert.equal(await p.run(() => S.g.sanList.join(' ')), 'Nf3 Nc6');
    }
  },

  'ふたり対戦：チェックメイトで勝ちの画面が出る': async (p) => {
    await p.run(() => startGame({ kind: '2p', facing: false, autoFlip: false, clock: 5 }));
    for (const [a, b] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) { await p.tap(a); await p.tap(b); }
    await p.until(() => Modal.isOpen, '勝ちの画面');
    assert.equal(await p.run(() => document.querySelector('#sheet h3').textContent), 'くろの 勝ち！');
  },

  'とちゅうで閉じても「つづきから」再開できる': async (p) => {
    await p.run(() => startGame({ kind: '2p', facing: false, clock: 0 }));
    await p.tap('e2'); await p.tap('e4'); await p.tap('c7'); await p.tap('c5');
    await p.load();
    assert.equal(await p.run(() => document.querySelector('#btn-resume').hidden), false);
    await p.run(() => document.querySelector('#btn-resume').click());
    assert.equal(await p.run(() => S.g.sanList.join(' ')), 'e4 c5');
  },

  '2本指でさわっても拡大しない（ホーム・れんしゅう・CPU対戦）': async (p) => {
    await p.asTablet(LAND);
    const zoomed = await zoomedPlaces(p, { ホーム: '.mode' });
    await p.run(() => showLearn());
    zoomed.push(...await zoomedPlaces(p, { れんしゅう: '#lesson-list' }));
    await p.run(() => startGame({ kind: 'cpu', level: 1, human: 'w' }));
    zoomed.push(...await zoomedPlaces(p, { 盤: '#board', きふ: '#movelist', ボタン: '#controls' }));
    assert.deepEqual(zoomed, []);
  },

  '2本指でさわっても拡大しない（向かい合わせ・メニュー）': async (p) => {
    await p.asTablet(LAND);
    await p.run(() => startGame({ kind: '2p', facing: true, clock: 0 }));
    const zoomed = await zoomedPlaces(p, { 盤: '#board', くろの帯: '#bar-top', しろの帯: '#bar-bottom' });
    await p.run(() => gameMenu());
    zoomed.push(...await zoomedPlaces(p, { メニュー: '#sheet' }));
    assert.deepEqual(zoomed, []);
  },

  '指1本のスクロールは、今までどおりできる': async (p) => {
    await p.asTablet(LAND);
    await p.run(() => showLearn());
    await p.swipeUp([590, 600], 200);
    assert.ok(await p.run(() => document.querySelector('#screen-learn').scrollTop) > 50, 'れんしゅうの画面がスクロールしない');
  },

  'もし拡大された状態になっても、盤の上でつまめば元にもどせる': async (p) => {
    await p.asTablet(LAND);
    await p.run(() => startGame({ kind: '2p', facing: true, clock: 0 }));
    await p.zoom(2.5);
    await p.until(() => visualViewport.scale > 2, '拡大');
    assert.ok(await p.pinch([590, 410], 0.2) < 1.01, '拡大されたまま、もどせない');
    await p.tap('e2'); await p.tap('e4');
    assert.equal(await p.run(() => S.g.sanList.join(' ')), 'e4', 'もどしたあと、コマが動かせない');
    assert.ok(await p.pinch([590, 410], 2.5) < 1.01, 'もどしたあと、また拡大できてしまう');
  },

  'どの画面サイズでも、盤とボタンがはみ出したり重なったりしない': async (p) => {
    const sizes = { 'iPad 横': LAND, 'iPad 縦': PORT, 'iPad mini 横': [1133, 744], 'iPad mini 縦': [744, 1133], 'iPad Pro 横': [1366, 1024], 'iPad Pro 縦': [1024, 1366], 'スマホ 縦': [375, 812], 'スマホ 横': [812, 375] };
    const problems = [];
    for (const [name, size] of Object.entries(sizes)) {
      await p.resize(size);
      problems.push(...await p.run(async (label) => {
        const bad = [], frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const box = (el) => el.getBoundingClientRect();
        const screens = {
          CPU対戦: () => startGame({ kind: 'cpu', level: 1, human: 'w' }),
          向かい合わせ: () => startGame({ kind: '2p', facing: true, clock: 10 }),
          となり同士: () => startGame({ kind: '2p', facing: false, clock: 10 }),
          レッスン: () => startLesson(0),
          パズル: () => startPuzzle(PUZZLES[0].id)
        };
        for (const [mode, go] of Object.entries(screens)) {
          go(); await frame(); await frame();
          const b = box(document.querySelector('#board')), at = `${label}・${mode}`;
          if (b.width < 280 || Math.abs(b.width - b.height) > 1) bad.push(`${at}：盤の大きさがおかしい（${Math.round(b.width)}×${Math.round(b.height)}）`);
          for (const el of document.querySelectorAll('#screen-game .pb-main')) if (el.clientWidth && el.clientWidth < 100) bad.push(`${at}：名前と説明の文がつぶれている（幅${el.clientWidth}）`);
          for (const el of [document.querySelector('#board'), ...document.querySelectorAll('#screen-game button, #screen-game .pbar')]) {
            const r = box(el);
            if (!r.width) continue;
            const id = el.id || el.textContent.trim();
            if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(`${at}：「${id}」が画面からはみ出している`);
            if (el.id !== 'board' && r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1) bad.push(`${at}：「${id}」が盤に重なっている`);
          }
        }
        for (const [mode, go] of Object.entries({ ホーム: goHome, れんしゅう: showLearn, ルール: () => showScreen('rules') })) {
          go(); await frame();
          const s = [...document.querySelectorAll('.screen')].find((x) => !x.hidden);
          if (s.scrollWidth > s.clientWidth + 1) bad.push(`${label}・${mode}：横にはみ出している`);
        }
        return bad;
      }, name));
    }
    assert.deepEqual(problems, []);
  }
};

chunk(LESSONS.map((L, i) => ({ i, title: L.title, moves: solveLesson(L, L.par) })), 3).forEach((list, k) => {
  CASES[`レッスンを最後まで進めると★3つでクリアになる（${k + 1}/3）`] = async (p) => {
    for (const { i, title, moves } of list) {
      assert.ok(moves, `「${title}」の手順がない`);
      await p.run((idx) => startLesson(idx), i);
      for (const m of moves) {
        await p.run((mv) => commit(S.legal.find((x) => x.from === mv.from && x.to === mv.to && x.promo === mv.promo), false), m);
      }
      await p.until(() => Modal.isOpen, `「${title}」のクリア画面`);
      assert.equal(await p.run(() => { Modal.close(); return Store.data.lessons[S.L.id]; }), 3, `「${title}」の★`);
    }
  };
});

chunk(PUZZLES, 4).forEach((list, k) => {
  CASES[`パズルを画面で解くと★3つになる（${k + 1}/4）`] = async (p) => {
    for (const P of list) {
      await p.run((id) => startPuzzle(id), P.id);
      for (let n = P.n; n > 0; n--) {
        await p.until(() => !S.busy, `「${P.name}」の相手の手`);
        await p.run((left) => commit(E.mateIn(S.g, left), false), n);
      }
      await p.until(() => Modal.isOpen, `「${P.name}」の正解画面`);
      assert.equal(await p.run(() => { Modal.close(); return Store.data.puzzles[S.P.id]; }), 3, `「${P.name}」の★`);
    }
  };
});

test('画面', { skip: BROWSER || process.env.CI ? false : 'Chrome か Edge が見つからない', timeout: 120000, concurrency: 4 }, async (t) => {
  assert.ok(BROWSER, 'ブラウザが見つからない');
  try {
    await start();
    // 4つのタブで手分けして動かす
    // ONLY=ことば で、名前にその言葉が入ったものだけを試せる
    const jobs = Object.entries(CASES).filter(([name]) => name.includes(process.env.ONLY || ''));
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let job; (job = jobs.shift());) {
        await t.test(job[0], async () => {
          const p = await openPage();
          await job[1](p);
          assert.deepEqual(p.errors, [], 'ページの中でエラーが出た');
        });
      }
    }));
  } finally {
    await stop();
  }
});
