// src/ のファイルを1つのHTMLにまとめる。 node src/build.js
// - index.html          … GitHub Pages などで公開する完成版
// - artifact/index.html … Claude の Artifact 用（<head> なし）
const fs = require('fs'), path = require('path');
const d = __dirname, rd = (f) => fs.readFileSync(path.join(d, f), 'utf8');
const js = ['engine.js', 'data.js', 'core.js', 'play.js', 'learn.js'].map(rd).join('\n;\n');
const page = rd('index.html').replace('/*STYLE*/', () => rd('style.css')).replace('/*SCRIPTS*/', () => js);
const out = path.join(d, '..');
fs.mkdirSync(path.join(out, 'artifact'), { recursive: true });
fs.writeFileSync(path.join(out, 'artifact', 'index.html'), page);
const head = [
  '<!doctype html>', '<html lang="ja">', '<head>', '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="description" content="小学生向けのチェスアプリ。iPadで2人対戦、CPU対戦、コマの動き方レッスンとチェックメイトパズル。">',
  '<link rel="icon" href="apple-touch-icon.png">',
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}[hidden]{display:none!important}</style>', ''
].join('\n');
const svgStart = page.indexOf('<!-- コマの絵');
fs.writeFileSync(path.join(out, 'index.html'), head + page.slice(0, svgStart) + '</head>\n<body>\n' + page.slice(svgStart) + '\n</body>\n</html>\n');
console.log('built', (page.length / 1024).toFixed(1) + 'KB');
