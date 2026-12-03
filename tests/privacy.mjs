// 入力を外に出さないための約束（README「入力を外に出さないために」）を機械的に確かめる
//   - index.html の CSP が外部との通信を禁じていること・読み込むのは自分のファイルだけであること
//   - 自前の JS が通信・保存の API を使っていないこと
//   - JS に書いてよい外部 URL は、判例・条文の出典へのリンク（courts.go.jp・e-Gov）だけであること
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
for (const d of ["default-src 'self'", "connect-src 'none'", "form-action 'none'", "script-src 'self'", "style-src 'self'", "object-src 'none'", "base-uri 'none'"]) ok(csp.includes(d), 'CSP に ' + d);
ok(!/unsafe-(inline|eval)/.test(csp), 'CSP に unsafe-inline／unsafe-eval が無い');
for (const m of html.matchAll(/(?:\ssrc="([^"]+)"|<link (?![^>]*rel="canonical")[^>]*href="([^"]+)")/g)) { const u = m[1] || m[2]; ok(!/^(https?:)?\/\//.test(u), '外部のファイルを読まない: ' + u); }
for (const m of html.matchAll(/<a ([^>]*)>/g)) if (/href="(https?:)?\/\//.test(m[1])) ok(/target="_blank"/.test(m[1]) && /rel="[^"]*noreferrer/.test(m[1]), '外部へのリンクは新しいタブ・参照元なし: ' + m[1]);
// インラインのスクリプトが無い：<script ...> はすべて src 付き（大文字・属性・空白の違いも拾う）
const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
ok(scripts.length > 0, 'script 要素を見つけた');
for (const m of scripts) ok(/\ssrc\s*=/i.test(m[1]), 'インラインのスクリプトが無い（src 付き）: <script' + m[1] + '>');
// インラインのイベントハンドラー（onclick= など）が無い：タグの中の on〇〇= を大文字・空白・引用符の違いを含めて拾う
for (const m of html.matchAll(/<[a-z][^>]*>/gi)) ok(!/\son[a-z]+\s*=/i.test(m[0]), 'インラインのイベントハンドラーが無い: ' + m[0].slice(0, 80));
// SNS 用のカード（OGP）：画像は自分の公開ページのものだけを指し、そのファイルが site/ にあること
const ogImage = (html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '';
ok(ogImage.startsWith('https://ordinarylawyer.github.io/shubun304/'), 'og:image は自分の公開ページの画像: ' + ogImage);
ok(fs.existsSync(path.join(site, ogImage.replace('https://ordinarylawyer.github.io/shubun304/', ''))), 'og:image のファイルが site/ にある');
ok(/name="twitter:card" content="summary_large_image"/.test(html), 'twitter:card が summary_large_image');
ok(html.includes('<link rel="canonical" href="https://ordinarylawyer.github.io/shubun304/">'), 'canonical が公開ページ');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const banned = /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|EventSource|new\s+Worker|\beval\s*\(|new\s+Function|https?:\/\/(?!www\.courts\.go\.jp\/|laws\.e-gov\.go\.jp\/|www\.nta\.go\.jp\/|www\.w3\.org\/)/;
for (const f of walk(site).filter((f) => f.endsWith('.js'))) {
  const src = fs.readFileSync(f, 'utf8');
  const m = src.match(banned);
  ok(!m, path.relative(site, f) + (m ? ' に ' + m[0] : ''));
  // インラインの style 属性は CSP（style-src 'self'）で効かないので使わない
  ok(!/style="/.test(src), path.relative(site, f) + ' に style 属性が無い');
  // JS が作る外部へのリンクは新しいタブ・参照元なし
  for (const m2 of src.matchAll(/<a [^']*'\s*\+\s*[^+]*\+\s*'"[^']*'/g)) if (/target="_blank"/.test(m2[0])) ok(/noreferrer/.test(m2[0]), 'JS のリンクに noreferrer: ' + path.relative(site, f));
}
console.log(`privacy: PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
