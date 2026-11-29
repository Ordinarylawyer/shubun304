/*
 * Shubun304 — 主文テキストの読み取りと書き出し（UIに依存しない純粋関数）
 *
 * 金額（億・万・円、桁区切り）、利率（年3パーセント・年5分・年3%）、日付（令和・平成・昭和・西暦・同年）を扱い、
 * 主文を「項（文）」ごとに分けて、定型句（控訴棄却・取消し・変更・差戻し・支払え・その余の請求棄却・
 * 訴訟費用・仮執行宣言など）を拾い出す。
 */
(function (root) {
  'use strict';
  const C = (root.C304 = root.C304 || {});

  // ---------- 正規化 ----------
  const Z2H = { '０': '0', '１': '1', '２': '2', '３': '3', '４': '4', '５': '5', '６': '6', '７': '7', '８': '8', '９': '9', '，': ',', '．': '.', '％': '%', '（': '(', '）': ')' };
  function norm(s) {
    return String(s || '')
      .replace(/[０-９，．％（）]/g, (c) => Z2H[c])
      .replace(/[ \t　]+/g, '')
      .replace(/\r\n?/g, '\n');
  }

  // ---------- 金額 ----------
  const num = (t) => (t ? Number(t.replace(/,/g, '')) : 0);
  // 文字列の最初の金額を返す（見つからなければ null）
  function parseYen(s) {
    const re = /(\d[\d,]*億)?(\d[\d,]*万)?(\d[\d,]*)?円/g;
    let m;
    while ((m = re.exec(s))) {
      if (!m[1] && !m[2] && !m[3]) continue;
      return { value: num(m[1] && m[1].slice(0, -1)) * 1e8 + num(m[2] && m[2].slice(0, -1)) * 1e4 + num(m[3]), index: m.index, text: m[0] };
    }
    return null;
  }
  // 主文の書き方: 1234567 → 123万4567円
  function formatYen(v) {
    v = Math.round(Number(v) || 0);
    if (v === 0) return '0円';
    const oku = Math.floor(v / 1e8), man = Math.floor((v % 1e8) / 1e4), rest = v % 1e4;
    return (oku ? oku + '億' : '') + (man ? man + '万' : '') + (rest ? String(rest) : '') + '円';
  }

  // ---------- 利率 ----------
  // 年3パーセント／年3%／年3分（=3%）／年14.6パーセント
  function parseRates(s) {
    const out = [];
    const re = /年(\d+(?:\.\d+)?)(パーセント|%|分)(?:(\d)厘)?/g;
    let m;
    while ((m = re.exec(s))) {
      let r = Number(m[1]);
      if (m[2] === '分') r = r + (m[3] ? Number(m[3]) / 10 : 0);
      out.push({ value: r, index: m.index, text: m[0] });
    }
    return out;
  }
  function formatRate(r) {
    return '年' + String(Number(r)) + 'パーセント';
  }

  // ---------- 日付 ----------
  const ERA = { 令和: 2018, 平成: 1988, 昭和: 1925 };
  const pad = (n) => String(n).padStart(2, '0');
  function iso(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function parseDates(s) {
    const out = [];
    const re = /(?:(令和|平成|昭和)(元|\d+)年|(\d{4})年|(同)年)(\d+)月(\d+)日/g;
    let m, lastY = null;
    while ((m = re.exec(s))) {
      let y;
      if (m[1]) y = ERA[m[1]] + (m[2] === '元' ? 1 : Number(m[2]));
      else if (m[3]) y = Number(m[3]);
      else y = lastY;
      if (y == null) continue;
      lastY = y;
      out.push({ value: iso(y, Number(m[5]), Number(m[6])), index: m.index, text: m[0] });
    }
    return out;
  }
  function formatDate(isoStr) {
    if (!isoStr) return '';
    const [y, m, d] = isoStr.split('-').map(Number);
    const t = y * 10000 + m * 100 + d;
    let era, ey;
    if (t >= 20190501) { era = '令和'; ey = y - 2018; }
    else if (t >= 19890108) { era = '平成'; ey = y - 1988; }
    else { era = '昭和'; ey = y - 1925; }
    return era + (ey === 1 ? '元' : ey) + '年' + m + '月' + d + '日';
  }

  // ---------- 給付の内容（金額・附帯請求）----------
  // 「100万円及びこれに対する令和5年4月1日から支払済みまで年3パーセントの割合による金員」
  function parseMoneyPhrase(s) {
    const yen = parseYen(s);
    if (!yen) return null;
    const after = s.slice(yen.index + yen.text.length);
    const res = { p: yen.value, r: null, s: null, notes: [] };
    if (/^及び/.test(after) || /これに対する/.test(after)) {
      const dates = parseDates(after);
      const rates = parseRates(after);
      if (dates.length) res.s = dates[0].value;
      if (rates.length) res.r = rates[0].value;
      if (rates.length > 1) res.notes.push('利率の区分が複数あります（起算日・利率は最初の区分で読み取りました）');
      if (/うち\d/.test(after)) res.notes.push('「うち…に対する」の形の附帯請求は、元本全額に対するものとして読み取りました');
    }
    return res;
  }

  // ---------- 主文の分解 ----------
  // 番号（1　2　…）・改行・句点で項（文）に分ける。番号の後ろの本文だけを残す。
  function splitItems(text) {
    const t = norm(text);
    const raw = t.split(/\n+/).flatMap((line) => line.split(/(?<=。)(?![)」』])/));
    return raw
      .map((x) => x.replace(/^(?:\(?\d+\)?|[一二三四五六七八九十]+)[.、]?(?=\D)/, '').trim())
      .filter((x) => x && x !== '。');
  }

  // 呼称（控訴人Y1・被控訴人・第1審原告X2・控訴人ら 等）を役割と名前に分ける。括弧書き・「兼…」は落とす
  const ROLES = ['附帯被控訴人', '附帯控訴人', '被控訴人', '控訴人', '第1審原告', '第1審被告', '1審原告', '1審被告', '第一審原告', '第一審被告', '原告', '被告'];
  function splitLabel(label) {
    let l = String(label || '').replace(/\([^)]*\)|（[^）]*）/g, '').replace(/兼(附帯被控訴人|附帯控訴人|被控訴人|控訴人)/, '').replace(/^(本件|なお)/, '').trim();
    for (const r of ROLES) {
      if (l.startsWith(r)) {
        const rest = l.slice(r.length);
        const role = /^(第?[1一]審)?原告/.test(r) ? (r.includes('審') ? 'X1' : 'X') : /^(第?[1一]審)?被告/.test(r) ? (r.includes('審') ? 'Y1' : 'Y') : r === '被控訴人' || r === '附帯控訴人' ? 'AE' : 'AT';
        return { role: role, plural: /^ら/.test(rest), name: rest.replace(/^ら/, '') };
      }
    }
    return { role: '?', plural: false, name: l };
  }

  // 主文（第1審判決の主文）を読み取って、項ごとの種類と全体の特徴を返す
  function parseJudgment(text) {
    const items = splitItems(text);
    const out = { items: [], flags: {}, payments: [], others: [], rejected: [], scopes: [], cancelAboveP: null };
    const f = out.flags;
    for (const s of items) {
      const it = { text: s, kinds: [] };
      const add = (k) => { it.kinds.push(k); f[k] = true; };
      if (/各控訴を(いずれも)?棄却/.test(s)) { add('appealRejected'); add('eachAppealRejected'); }
      else if (/(?<!附帯)控訴(及び(本件)?附帯控訴)?を(いずれも)?棄却/.test(s)) add('appealRejected');
      if (/附帯控訴(をいずれも|を)?棄却|控訴及び(本件)?附帯控訴をいずれも棄却/.test(s)) add('crossRejected');
      const rj = s.match(/^(.+?)の(附帯)?控訴を棄却/);
      if (rj && !/^本件/.test(rj[1])) out.rejected.push({ label: rj[1], cross: !!rj[2] });
      if (/附帯控訴/.test(s)) add('mentionsCross');
      if (/原判決を取り消す/.test(s)) add('cancelAll');
      const cp = s.match(/原判決中(.*?)部分を取り消/);
      if (cp) {
        add('cancelPart'); out.scopes.push(cp[1]);
        const m = s.match(/(.+?)を超えて支払を命じた部分/);
        if (m) {
          const mp = parseMoneyPhrase(m[1].replace(/^.*?に対し、?/, ''));
          if (mp) out.cancelAboveP = mp;
        }
      }
      const ch = s.match(/原判決(中(.*?)部分|主文第\d+項)?を次のとおり変更する/);
      if (ch) { add('change'); if (ch[2] != null) { add('changePart'); out.scopes.push(ch[2]); } else if (!ch[1]) add('changeWhole'); }
      if (/変更され(た|ている)/.test(s)) add('changedNote');
      if (/減縮/.test(s)) add('reduceNote');
      if (/交換的変更/.test(s) || /失効/.test(s)) add('lapseNote');
      if (/差し戻す/.test(s)) add('remand');
      // 「なお、原判決主文第1項は、…により、「…を支払え。」と変更されている。」の引用部分
      const qm = s.match(/「([^「」]*を支払え。?)」と変更され/);
      const pay = (qm ? qm[1] : s).match(/^(.+?)は、?(.+?)に対し、?(.+)を支払え/);
      if (pay) {
        const mp = parseMoneyPhrase(pay[3].replace(/^.*?と連帯して、?/, ''));
        add('payment');
        const pm = { payor: pay[1], payee: pay[2], payorL: splitLabel(pay[1]), payeeL: splitLabel(pay[2]), text: s, money: mp, joint: /連帯して/.test(s), restitution: /仮執行/.test(s) || /返還/.test(s) };
        it.payment = pm;
        out.payments.push(pm);
      }
      if (/(明け渡せ|引き渡せ|退去せよ|収去|登記手続をせよ|抹消登記|移転登記|撤去せよ|除去せよ|してはならない|差し止め)/.test(s)) {
        add('otherOrder');
        const m = s.match(/^(.+?)は、?(?:(.+?)から、?.*?の支払を受けるのと引換えに、?)?(?:(.+?)に対し、?)?/);
        const cm = s.match(/から、?(.+?)の支払を受けるのと引換えに/);
        out.others.push({ kind: 'deliver', text: s, cond: /引換え/.test(s), counter: cm ? (parseYen(cm[1]) || {}).value : null, payorL: m ? splitLabel(m[1]) : null, payeeL: m && m[3] ? splitLabel(m[3]) : null });
      }
      if (/確認する/.test(s) && !/原判決/.test(s)) { add('confirm'); out.others.push({ kind: 'confirm', text: s }); }
      if (/(取り消す|分割する|無効とする|変更する)。?$/.test(s) && !/原判決/.test(s)) { add('formative'); out.others.push({ kind: 'form', text: s }); }
      const isNew = /(当審|控訴審)における.*(拡張|追加|新|変更後の)/.test(s) && /棄却/.test(s);
      if (isNew) add('newClaimRejected');
      if (/その余の(本訴|反訴|拡張)?(請求|部分)/.test(s) && /棄却/.test(s)) { add('restRejected'); if (/拡張|当審/.test(s)) add('restInclNew'); }
      else if (!isNew && /請求(をいずれも|を)棄却/.test(s) && !/控訴/.test(s.replace(/被控訴人|控訴人/g, ''))) add('claimRejected');
      if (/訴え(のうち.*)?を却下|反訴を却下/.test(s)) add('dismissed');
      if (/訴訟費用|控訴費用|訴訟の総費用/.test(s)) {
        add('cost');
        if (/第?[1一１]、?[2二２]審|第一、二審|訴訟の総費用|第1審及び第2審|第一審及び第二審/.test(s)) add('costTotal');
        else if (/控訴費用|当審における訴訟費用/.test(s)) add('costAppeal');
        else add('costOther');
        if (/附帯控訴費用|附帯控訴費用を含む/.test(s)) add('costCross');
        if (/との間/.test(s) || /の控訴に係る/.test(s)) add('costSplit');
      }
      if (/仮に執行することができる/.test(s)) add('provisional');
      if (/仮執行.*(返還|支払)|原状回復/.test(s)) add('restitution');
      out.items.push(it);
    }
    return out;
  }

  C.text = { norm, parseYen, formatYen, parseRates, formatRate, parseDates, formatDate, parseMoneyPhrase, splitItems, parseJudgment, splitLabel };

  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : globalThis);
