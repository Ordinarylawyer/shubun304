// 典型パターンの期待結果とエンジン出力を照合する: node tests/engine.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
globalThis.C304 = {};
['data.js', 'text.js', 'engine.js', 'presets.js'].forEach((f) => require(path.join(here, '..', 'site', 'js', 'engine', f)));
const C = globalThis.C304;
let fail = 0;
// 典型パターン：提案する主文の型・文言・根拠を確かめる
for (const p of C.PRESETS) if (!p.group) { fail++; console.log('FAIL', p.id, '論点（group）がない'); }
for (const p of C.PRESETS) {
  const r = C.engine.evaluate(p.build());
  const text = r.model.lines.join('\n');
  const notes = r.claims.flatMap((a) => a.notes).concat(r.caseNotes);
  const refs = new Set(notes.flatMap((n) => n.refs));
  const unknown = [...refs].filter((id) => !C.ARTICLES[id] && !C.CASES[id] && !(C.LITS && C.LITS[id.replace(/@.*$/, '')]));
  const missingRefs = (p.expect.refs || []).filter((id) => !refs.has(id));
  const missing = (p.expect.has || []).filter((x) => !text.includes(x));
  const altText = (r.model.alternatives || []).map((x) => x.lines.join('\n')).join('\n---\n');
  const altMissing = (p.expect.altHas || []).filter((x) => !altText.includes(x));
  if (altMissing.length) missing.push(...altMissing.map((x) => '（別の書き方）' + x));
  const altExtra = (p.expect.altLacks || []).filter((x) => altText.includes(x));
  const extra = (p.expect.lacks || []).filter((x) => text.includes(x));
  extra.push(...altExtra.map((x) => '（別の書き方）' + x));
  const errors = notes.filter((n) => n.level === 'error').map((n) => n.msg);
  const warnOk = p.expect.warns ? notes.some((n) => n.level === 'warn') : true;
  const ok = r.model.form === p.expect.form && !missing.length && !extra.length && !errors.length && warnOk && !unknown.length && !missingRefs.length && r.model.lines.length > 0;
  if (!ok) fail++;
  console.log(ok ? 'PASS' : 'FAIL', p.id, p.title, ok ? '' : '| form ' + r.model.form + ' (expect ' + p.expect.form + ')' +
    (missing.length ? ' | 足りない文言: ' + JSON.stringify(missing) : '') + (extra.length ? ' | 余分な文言: ' + JSON.stringify(extra) : '') +
    (errors.length ? ' | 入力の誤り: ' + JSON.stringify(errors) : '') + (warnOk ? '' : ' | 注意が出ていない') +
    (unknown.length ? ' | unknown refs: ' + unknown : '') + (missingRefs.length ? ' | missing refs: ' + missingRefs : '') + '\n' + text);
}
// 読み取りの単体テスト
const T = C.text;
const eq = (a, b, m) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) { fail++; console.log('FAIL', m, JSON.stringify(a), '!=', JSON.stringify(b)); } else console.log('PASS', m); };
eq(T.parseYen('金1億2345万6789円').value, 123456789, '金額（億・万）');
eq(T.parseYen('1,234,567円').value, 1234567, '金額（桁区切り）');
eq(T.parseYen(T.norm('３００万円')).value, 3000000, '金額（全角）');
eq(T.formatYen(1234567), '123万4567円', '金額の書き出し');
eq(T.formatYen(100000000), '1億円', '金額の書き出し（億）');
eq(T.parseRates('年5分')[0].value, 5, '利率（分）');
eq(T.parseRates('年14.6パーセント')[0].value, 14.6, '利率（パーセント）');
eq(T.parseDates('令和元年5月1日から同年6月1日まで').map((d) => d.value), ['2019-05-01', '2019-06-01'], '日付（元年・同年）');
eq(T.formatDate('2019-05-01'), '令和元年5月1日', '日付の書き出し');
eq(T.formatDate('2019-04-30'), '平成31年4月30日', '日付の書き出し（平成）');
const mp = T.parseMoneyPhrase('300万円及びこれに対する令和5年4月1日から支払済みまで年3パーセントの割合による金員');
eq([mp.p, mp.r, mp.s], [3000000, 3, '2023-04-01'], '給付の内容');
const fi = C.engine.readFirstInstance('1　被告は、原告に対し、100万円及びこれに対する令和5年4月1日から支払済みまで年3分の割合による金員を支払え。\n2　原告のその余の請求を棄却する。\n3　この判決は、第1項に限り、仮に執行することができる。');
eq([fi.claims[0].p, fi.claims[0].r, fi.claims[0].s, fi.claims[0].full, fi.provisional], [1000000, 3, '2023-04-01', false, true], '第1審主文の読み取り');
const pj = T.parseJudgment('1　本件控訴及び本件附帯控訴をいずれも棄却する。\n2　控訴費用は控訴人の負担とし、附帯控訴費用は被控訴人の負担とする。');
eq([!!pj.flags.appealRejected, !!pj.flags.crossRejected, !!pj.flags.costAppeal, !!pj.flags.costCross], [true, true, true, true], '控訴・附帯控訴棄却の読み取り');
const pj2 = T.parseJudgment('本件附帯控訴を棄却する。');
eq([!!pj2.flags.appealRejected, !!pj2.flags.crossRejected], [false, true], '附帯控訴のみの棄却');
console.log(`engine: ${fail ? 'FAIL ' + fail : 'PASS'}`);
process.exit(fail ? 1 : 0);
