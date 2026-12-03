/*
 * Shubun304（控訴審主文メーカー） — 主文提案エンジン（UIに依存しない純粋関数）
 *
 * evaluate(state) は、
 *   1. 訴訟物（原告1人と被告1人の間の請求）ごとに、第1審判決・不服申立て（控訴・附帯控訴・請求の拡張）・
 *      当審での訴えの変更・控訴審の判断から、控訴審判決で「到達してよい結論」を求め
 *      （民訴法304条の不服申立ての限度。共同訴訟では39条・40条も考慮）、
 *   2. その結論を表す主文の型（控訴棄却／変更・取消自判／差戻し／新請求の判断）を選び、
 *      当事者の呼称・訴訟費用・失効の旨・仮執行宣言を含めた主文の案を作る。
 *
 * 金銭請求は、第1審原告にとっての有利・不利を成分ごと（元本・利率・遅延損害金の起算日）に比べて
 * 不服申立ての限度で調整する。
 * 金銭以外の請求（明渡し・登記・確認・形成など）は、変更が不利益かどうかに実質判断を伴うので、
 * 結論の調整はせず、不服申立てのない方向への変更に「注意」を出すにとどめる。
 */
(function (root) {
  'use strict';
  const C = (root.C304 = root.C304 || {});
  const T = C.text;

  // ---------- 状態の初期値 ----------
  const blankMoney = () => ({ p: null, r: null, s: '' });
  function newParty(side, n, appeal) {
    const nm = ({ P: 'X', D: 'Y', Z: 'Z', S: 'H' }[side] || 'A') + (n || '');
    return { id: nm, side: side, name: nm, appeal: appeal || 'none', supports: '' };
  }
  function newClaim(n, pl, df) {
    return {
      id: 'c' + n,
      name: n === 1 ? '請求' : '請求' + n,
      pl: pl || 'X', df: df || 'Y', // 原告・被告（当事者の id）
      joint: '',              // 連帯債務者（当事者の id。「…と連帯して」）
      type: 'money',          // money | deliver（明渡し・引渡し・登記等の給付）| confirm（確認）| form（形成）
      act: '',                // 金銭以外の請求の内容（主文の文言。例: 別紙物件目録記載の建物を明け渡せ）
      caseName: '',           // 原審の事件（併合事件のとき。例: 甲事件）。原告・被告は事件ごと・請求ごとに決まる
      counter: false,         // 反訴（第1審の反訴、又は当審での反訴〔origin: added〕）
      counterConsent: 'yes',  // 当審での反訴についての相手方の同意（yes | deemed | no）
      role: 'single',         // single | primary | secondary（予備的併合）
      origin: 'first',        // first（第1審からの請求） | added（当審で追加した請求）
      claim1: blankMoney(),   // 請求（第1審。added のときは当審での請求）
      res1: { mode: 'merits', p: null, r: null, s: '', cat: 'full', detail: '' }, // 第1審判決
      offset1: false,         // （旧形式）第1審が相殺の抗弁を容れた
      offset: { j1: 'none', amt1: null, j2: 'none', amt2: null }, // 相殺の抗弁についての判断（第1審・控訴審）。none=判断せず | accepted=認めた | rejected=自働債権の不存在等で認めなかった。amt=相殺をもって対抗した額
      change: { kind: 'none', claim: blankMoney(), newName: '', newClaim: blankMoney() }, // none|expand|reduce|exchange|pexchange（一部の交換的変更）|withdraw
      court2: { mode: 'merits', p: null, r: null, s: '' }, // 一部の交換的変更で追加された新請求についての控訴審の判断
      grv: { pl: { scope: 'all', p: null, r: null, s: '' }, df: { scope: 'all', p: null, r: null, s: '' } },
      court: { mode: 'merits', p: null, r: null, s: '', cat: 'full', detail: '', noFurther: false }
    };
  }
  // 1対1の事件の当事者（控訴人・附帯控訴の有無から）
  function simpleParties(appellant, cross) {
    const X = newParty('P', '', appellant === 'plaintiff' || appellant === 'both' ? 'appeal' : cross && appellant === 'defendant' ? 'cross' : 'none');
    const Y = newParty('D', '', appellant === 'defendant' || appellant === 'both' ? 'appeal' : cross && appellant === 'plaintiff' ? 'cross' : 'none');
    return [X, Y];
  }
  function defaultState() {
    return {
      parties: simpleParties('defendant', false),
      coType: 'ordinary',      // ordinary（通常共同訴訟） | similar（類似必要的） | inherent（固有必要的） | intervention（独立当事者参加）
      firstProvisional: false,
      restitutionMotion: false,
      provisionalMotion: false,
      remandCourt: '○○地方裁判所',
      transfer: false,         // 第1審の管轄違い（専属管轄）を理由に原判決を取り消して移送する（309条）
      transferCourt: '大阪地方裁判所',
      firstText: '',
      claims: [newClaim(1)]
    };
  }

  // ---------- 値の扱い（金銭）----------
  const numOr = (v, d) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));
  const NOINT = '9999-12-31';
  const sKey = (s) => (s ? s : NOINT);
  function vec(o, fallback) {
    o = o || {};
    const fb = fallback || { p: 0, r: 0, s: null };
    const p = numOr(o.p, fb.p);
    if (!p) return { p: 0, r: 0, s: null };
    let s = (o.s === undefined || (o.s === '' && fallback)) ? fb.s : (o.s || null);
    if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) s = fallback ? fb.s : null;
    const r = s ? numOr(o.r, fb.r || 0) : 0;
    return { p: p, r: s ? r : 0, s: r ? s : null };
  }
  const zero = () => ({ p: 0, r: 0, s: null });
  const eqVec = (a, b) => a.p === b.p && (a.p === 0 || (a.r === b.r && sKey(a.s) === sKey(b.s)));
  const minVec = (a, b) => vec({ p: Math.min(a.p, b.p), r: Math.min(a.r, b.r), s: sKey(a.s) > sKey(b.s) ? a.s : b.s });
  const clampNum = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  function clampVec(v, lo, hi) {
    const p = clampNum(v.p, lo.p, hi.p);
    if (!p) return zero();
    const r = clampNum(v.r, Math.min(lo.r, hi.r), hi.r);
    let k = sKey(v.s);
    if (k < sKey(hi.s)) k = sKey(hi.s);
    if (k > sKey(lo.s)) k = sKey(lo.s);
    return vec({ p: p, r: r, s: k === NOINT ? null : k });
  }
  function diffDir(a, b) {
    const up = [], down = [];
    if (a.p > b.p) up.push('p'); else if (a.p < b.p) down.push('p');
    if (a.p && b.p) {
      if (a.r > b.r) up.push('r'); else if (a.r < b.r) down.push('r');
      if (sKey(a.s) < sKey(b.s)) up.push('s'); else if (sKey(a.s) > sKey(b.s)) down.push('s');
    }
    return { up: up, down: down };
  }
  const COMP = { p: '元本', r: '利率', s: '遅延損害金の起算日' };
  // 相殺の抗弁：自働債権について既判力ある判断がされる額（114条2項。認めた場合も認めなかった場合も、対抗した額）
  function offsetOf(c) {
    const o = c.offset || {};
    const j1 = o.j1 && o.j1 !== 'none' ? o.j1 : (c.offset1 ? 'accepted' : 'none');
    const j2 = o.j2 || 'none';
    const a1 = j1 === 'none' ? 0 : numOr(o.amt1, c.offset1 ? Infinity : 0);
    const a2 = j2 === 'none' ? 0 : numOr(o.amt2, 0);
    return { j1, j2, J1: a1, J2: a2, any: j1 !== 'none' || j2 !== 'none' };
  }
  const OFFSET_J = { none: '判断せず', accepted: '相殺を認めた', rejected: '相殺を認めなかった' };

  // ---------- 金銭以外 ----------
  const NM_CAT = { full: '全部認容', partial: '一部認容', cond: '引換給付', reject: '棄却' };
  const NM_RANK = { reject: 0, partial: 1, cond: 1, full: 2 };
  const nmNorm = (s) => T.norm(s || '');
  function describeNM(o, mode) {
    if (mode === 'dismiss') return '訴え却下';
    if (mode === 'remand') return '差戻し';
    if (!o) return '—';
    return NM_CAT[o.cat] + (o.detail && (o.cat === 'partial' || o.cat === 'cond') ? '（' + o.detail + '）' : '');
  }

  function describe(v, type, mode) {
    if (type && type !== 'money') return describeNM(v, mode);
    if (mode === 'dismiss') return '訴え却下';
    if (mode === 'remand') return '差戻し';
    if (!v.p) return '棄却（0円）';
    return T.formatYen(v.p) + (v.s ? '及び ' + T.formatDate(v.s) + 'から' + T.formatRate(v.r) : '（附帯請求なし）');
  }

  // ---------- 当事者と呼称 ----------
  function partyCtx(st) {
    const ps = st.parties || [];
    const byId = {};
    ps.forEach((p) => { byId[p.id] = p; });
    const intervention = st.coType === 'intervention' || ps.some((p) => p.side === 'Z');
    const necessary = st.coType === 'similar' || st.coType === 'inherent' || intervention;
    // 補助参加人の控訴・附帯控訴は、被参加人のためのものとして扱う（45条1項）
    const eff = (p) => {
      if (!p) return 'none';
      if (p.appeal === 'appeal' || ps.some((h) => h.side === 'S' && h.supports === p.id && h.appeal === 'appeal')) return 'appeal';
      if (p.appeal === 'cross' || ps.some((h) => h.side === 'S' && h.supports === p.id && h.appeal === 'cross')) return 'cross';
      return 'none';
    };
    const parties = ps.filter((p) => p.side !== 'S');
    const sideAppeal = (side) => parties.some((p) => p.side === side && eff(p) === 'appeal');
    const sideCross = (side) => parties.some((p) => p.side === side && eff(p) === 'cross');
    const anyAppeal = parties.some((p) => eff(p) === 'appeal');
    const bothSides = !intervention && sideAppeal('P') && sideAppeal('D') && !(st.claims || []).some((c) => c.caseName) ;
    const multi = parties.length > 2;
    const helpers = ps.filter((p) => p.side === 'S');
    const cases = [...new Set((st.claims || []).map((c) => c.caseName || '').filter(Boolean))];
    const multiCase = cases.length > 1;
    // 事件ごとの立場（甲事件原告・乙事件被告 等）
    const caseRoles = {};
    (st.claims || []).forEach((c) => {
      const cn = c.caseName || '';
      const add = (id, r) => { (caseRoles[id] = caseRoles[id] || []); const t = cn + r; if (!caseRoles[id].includes(t)) caseRoles[id].push(t); };
      add(c.pl, c.counter ? '被告（反訴原告）' : '原告'); add(c.df, c.counter ? '原告（反訴被告）' : '被告');
    });
    return { ps, parties, cases, multiCase, caseRoles, byId, necessary, intervention, eff, sideAppeal, sideCross, anyAppeal, bothSides, multi, helpers };
  }
  // 訴訟物ごとの不服申立ての状況
  function claimCtx(c, P) {
    const X = P.byId[c.pl] || {}, Y = P.byId[c.df] || {};
    const plAppeal = P.intervention ? P.anyAppeal : P.necessary ? P.sideAppeal(X.side) : P.eff(X) === 'appeal';
    const dfAppeal = P.intervention ? P.anyAppeal : P.necessary ? P.sideAppeal(Y.side) : P.eff(Y) === 'appeal';
    const plCross = (P.necessary ? P.sideCross(X.side) : P.eff(X) === 'cross') && dfAppeal;
    const dfCross = (P.necessary ? P.sideCross(Y.side) : P.eff(Y) === 'cross') && plAppeal;
    const ch = (c.change && c.change.kind) || 'none';
    const implied = !plAppeal && !plCross && dfAppeal && (ch === 'expand' || c.origin === 'added');
    const plAvail = plAppeal || plCross || implied;
    const dfAvail = dfAppeal || dfCross;
    const inAppeal = plAvail || dfAvail || (P.necessary && P.anyAppeal);
    return { plAppeal, dfAppeal, plCross, dfCross, implied, plAvail, dfAvail, inAppeal, necessary: P.necessary, intervention: P.intervention };
  }
  // 控訴審での呼称
  function labeler(st, P, inAppealIds) {
    const first = (p) => (P.multiCase && P.caseRoles[p.id] ? '第1審' + P.caseRoles[p.id].join('兼') : ({ P: '第1審原告', D: '第1審被告', Z: '第1審参加人' }[p.side] || '第1審当事者'));
    // 相手方から控訴されている当事者か（併合事件・双方控訴で「控訴人兼被控訴人」とする）
    const appealedAgainst = (p) => (st.claims || []).some((c) => (c.pl === p.id && P.eff(P.byId[c.df]) === 'appeal') || (c.df === p.id && P.eff(P.byId[c.pl]) === 'appeal'));
    const role = (p) => {
      if (p.side === 'S') { const sp = P.byId[p.supports]; return (sp ? role(sp) : '') + '補助参加人'; }
      if (P.bothSides) return first(p);
      if (P.eff(p) === 'appeal' && P.multiCase && appealedAgainst(p)) return '控訴人兼被控訴人';
      if (P.eff(p) === 'appeal') return '控訴人';
      if (st.coType === 'inherent' && P.sideAppeal(p.side)) return '控訴人';
      if (inAppealIds.has(p.id)) return '被控訴人';
      return first(p);
    };
    const roles = {};
    P.ps.forEach((p) => { roles[p.id] = role(p); });
    const count = {};
    P.ps.forEach((p) => { count[roles[p.id]] = (count[roles[p.id]] || 0) + 1; });
    const label = (id) => {
      const p = P.byId[id];
      if (!p) return '〔当事者〕';
      const r = roles[id];
      if (p.side === 'S') return r + (count[r] > 1 ? p.name : '');
      return r + (count[r] > 1 || (r.startsWith('第1審') && P.multi) ? p.name : '');
    };
    return { label, roles };
  }

  // ---------- 1 訴訟物ごとの審判範囲 ----------
  function analyzeClaim(c, cc) {
    const out = { id: c.id, name: c.name || '請求', type: c.type, role: c.role, pl: c.pl, df: c.df, counter: !!c.counter, caseName: c.caseName || '', notes: [], adjusted: [], cc: cc, via: c._via || '' };
    const note = (level, msg, refs) => out.notes.push({ level: level, msg: msg, refs: refs || [] });
    const ch = c.change || { kind: 'none' };
    const kind = ch.kind || 'none';
    out.changeKind = kind;

    if (!cc.inAppeal) {
      out.kind = 'final';
      out.A = c.type === 'money' ? vec(c.res1) : { cat: c.res1.cat, detail: c.res1.detail };
      out.Amode = c.res1.mode === 'dismiss' ? 'dismiss' : 'merits';
      note('info', 'この請求の当事者は、いずれも控訴も附帯控訴もしていません。通常共同訴訟では共同訴訟人の一人の控訴は他の共同訴訟人に影響しないので（共同訴訟人独立の原則）、この請求に関する部分は控訴審の審判の対象とならず、主文で触れません。', ['a39_1']);
      return out;
    }
    if (cc.necessary && cc.intervention) note('info', '独立当事者参加訴訟は合一確定が必要です（47条4項による40条の準用）。当事者の一人が控訴した場合、控訴審は、合一確定に必要な限度で、控訴も附帯控訴もしていない当事者に関する部分も変更できるとされています。そのため、この請求については不服申立ての限度による調整をしていません。合一確定に必要な範囲かどうかを確認してください。', ['a47_4', 's48_07_20']);
    else if (cc.necessary) note('info', '必要的共同訴訟（合一確定）では、共同訴訟人の一人の控訴は全員の利益においてその効力を生じます。合一確定に必要な範囲では、上訴・附帯上訴をしていない当事者に関する部分も不利益に変更できるとされています（固有必要的共同訴訟についての判例）。そのため、この請求については不服申立ての限度による調整をしていません。合一確定に必要な範囲かどうかを確認してください。', ['a40_1', 'h22_03_16']);
    if (c.origin === 'added' && c.counter) {
      if (c.counterConsent === 'no') {
        if (c.court.mode !== 'dismiss') note('adjust', '当審での反訴は、相手方の同意（又は異議なく反訴の本案について弁論したことによる同意の擬制）がなければ提起できません。同意がないので、反訴は不適法として却下されます。', ['a300_1', 'a300_2']);
        c = Object.assign({}, c, { court: Object.assign({}, c.court, { mode: 'dismiss' }) });
      } else note('info', '当審での反訴です。相手方の同意' + (c.counterConsent === 'deemed' ? '（異議なく反訴の本案について弁論したことによる同意の擬制）' : '') + 'があるので適法です。控訴審が第1審として判断します。', ['a300_1', 'a300_2']);
    }

    if (kind === 'withdraw') {
      out.kind = 'lapsed';
      out.A = c.type === 'money' ? vec(c.res1) : null; out.R = null; out.mode = 'lapsed';
      note('info', '当審で訴えが取り下げられたため、この請求に関する第1審判決は当然に効力を失います。控訴審はこの請求について判断しませんが、失効したことを主文で明らかにしておくのが望ましい扱いです（「なお、原判決主文第○項は、…の請求の減縮（訴えの取下げ）により、失効している。」）。取り下げた部分の訴訟費用は訴訟が裁判によらないで完結したものとして73条の手続で処理されるので、他の請求について控訴を棄却するなら、残る部分の控訴費用だけを裁判します（本案の裁判の変更ではないので67条2項は適用されません）。', ['a261_1', 'a67_1', 'a73_1', 'inoue@113頁・255頁']);
      return out;
    }
    if (c.type !== 'money') return analyzeNonMoney(c, cc, out, note, kind);

    // ---- 金銭 ----
    const claim0 = vec(c.claim1);
    if (c.origin === 'added' || kind === 'exchange') {
      const Cl = vec(kind === 'exchange' ? ch.claim : c.claim1);
      out.kind = 'new'; out.Cl = Cl; out.A = null; out.newKind = out.newKind || (kind === 'exchange' ? 'exchange' : c._via === 'pexchange' ? 'pexchange' : 'added');
      const cm = c.court.mode;
      if (cm === 'remand') note('error', '当審で初めて審理する請求には第1審判決がないため、差し戻すことはできません。控訴審が判断します。', ['a307', 'a308_1']);
      if (cm === 'dismiss') { out.mode = 'dismiss'; out.R = null; }
      else {
        const V = vec(c.court);
        out.mode = 'merits'; out.V = V; out.R = clampVec(V, zero(), Cl);
        if (!eqVec(out.R, V)) note('error', '裁判所の判断が請求の範囲を超えています。申し立てていない事項について判決することはできません。', ['a246']);
      }
      newNote(out, note);
      return out;
    }

    let Cl = claim0;
    let reduce = false;
    if (kind === 'expand') {
      Cl = vec(ch.claim);
      if (Cl.p < claim0.p) note('warn', '拡張後の請求額が第1審の請求額を下回っています（減縮ではありませんか）。');
      note('info', '請求の拡張（第1審原告）。被控訴人である第1審原告も、附帯控訴の方式により請求を拡張できるとされています。拡張した請求については、附帯控訴の有無の入力にかかわらず不服申立てがあるものとして判定し、拡張部分は控訴審が第1審として判断します。', ['s32_12_13', 'a143_1']);
    } else if (kind === 'reduce') {
      Cl = vec(ch.claim);
      reduce = true;
      if (Cl.p > claim0.p) note('warn', '減縮後の請求額が第1審の請求額を上回っています（拡張ではありませんか）。');
    }
    out.Cl = Cl; out.Cl0 = claim0;
    const A0 = vec(c.res1);
    const Amode = c.res1.mode === 'dismiss' ? 'dismiss' : 'merits';
    let A = A0;
    if (reduce && Amode === 'merits') {
      A = minVec(A0, Cl);
      out.reduceNote = !eqVec(A, A0);
      if (out.reduceNote && c._via === 'pexchange') note('warn', '訴えの一部の交換的変更（旧請求の一部の取下げ）により、第1審判決の認容部分のうち残った旧請求を超える部分は効力を失いました。控訴棄却判決で債務名義となるのは第1審判決なので、控訴を棄却するときは、主文で「なお、原判決主文第○項は、…の訴えの交換的変更により、「…」と変更されている。」と明らかにし、執行の範囲を特定しておくのが望ましい扱いです。訴訟費用は控訴費用（新請求に係る費用を含む）を裁判します。', ['a261_1', 'a67_1', 'a73_1', 's41_01_21', 'inoue@111〜113頁']);
      else if (out.reduceNote) note('warn', '請求の減縮（訴えの一部取下げ）により、第1審判決の認容部分のうち減縮後の請求を超える部分は効力を失いました。控訴棄却判決で債務名義となるのは第1審判決なので、控訴を棄却するときは、主文で「なお、原判決主文第○項は、…の請求の減縮により、「…」と変更されている。」と明らかにし、執行の範囲を特定しておくのが望ましい扱いです。減縮部分の訴訟費用は73条の手続で処理され、控訴審が本案の裁判を変更するものでもないので、訴訟費用は残余部分の控訴費用だけを裁判します（67条1項・2項。訴訟費用の全部について裁判すべきとする見解もあります）。', ['a261_1', 'a67_1', 'a73_1', 'inoue@111〜113頁・255頁']);
      else note('info', '請求の減縮は、第1審判決の認容部分には及びません（棄却部分の一部の取下げ）。');
    }
    out.A0 = A0; out.A = A; out.Amode = Amode;

    // 不服の範囲
    const g = c.grv || {};
    const plScope = cc.plAvail ? ((g.pl && g.pl.scope) || 'all') : 'none';
    const dfScope = cc.dfAvail ? ((g.df && g.df.scope) || 'all') : 'none';
    const plGrv = plScope !== 'none' || (kind === 'expand' && cc.plAvail);
    const dfGrv = dfScope !== 'none';
    let U = A, L = A;
    if (plGrv) {
      if (plScope === 'partial' && kind !== 'expand') {
        U = vec(g.pl, A);
        if (U.p > Cl.p || U.r > Cl.r || sKey(U.s) < sKey(Cl.s)) note('warn', '第1審原告側の不服の範囲が請求を超えています。請求の範囲で判断します。', ['a246']);
        U = clampVec(U, zero(), Cl);
        if (diffDir(U, A).down.length) { note('warn', '第1審原告側の不服の範囲が第1審の認容内容を下回っています。第1審の認容内容を基準にします。'); U = A; }
      } else U = Cl;
    }
    if (dfGrv) {
      if (dfScope === 'partial') {
        L = vec(g.df, A);
        if (diffDir(L, A).up.length) { note('warn', '第1審被告側の不服の範囲（認める限度）が第1審の認容内容を上回っています。第1審の認容内容を基準にします。'); L = A; }
      } else L = zero();
    }
    if (cc.necessary) { U = Cl; L = zero(); }
    out.U = U; out.L = L; out.plGrv = plGrv || cc.necessary; out.dfGrv = dfGrv || cc.necessary;
    out.plScope = plScope; out.dfScope = dfScope;
    if (!plGrv && !dfGrv && !cc.necessary) note('info', 'この請求については、どちらの当事者からも不服申立てがありません（一部控訴の対象外）。第1審判決のとおり維持されます。', ['a296_1', 'a304']);

    const cm = c.court.mode || 'merits';
    const V = cm === 'merits' ? vec(c.court) : null;
    out.V = V; out.Vmode = cm;
    const pG = out.plGrv, dG = out.dfGrv;
    const keep = () => { out.mode = Amode; out.R = A; };
    if (Amode === 'dismiss') {
      if (cm === 'dismiss') keep();
      else if (cm === 'remand') {
        if (pG) { out.mode = 'remand'; out.R = null; note('info', '訴えを却下した第1審判決を取り消す場合は、事件を第1審裁判所に差し戻すのが原則です。', ['a307']); }
        else { keep(); note('adjust', '第1審原告からの不服申立てがないため、訴え却下の判決を取り消すことはできません。', ['a304']); }
      } else if (!c.court.noFurther && pG) {
        out.mode = 'remand'; out.R = null;
        note('warn', '訴えを却下した第1審判決を取り消す場合、事件につき更に弁論をする必要がないとき（307条ただし書）を除き、差し戻さなければなりません。「更に弁論の必要なし（自判）」にチェックがないため、差戻しを結論としました。', ['a307']);
      } else if (!pG) {
        keep(); note('adjust', '第1審原告からの不服申立てがないため、訴え却下の判決を本案判決に変えることはできません。', ['a304']);
      } else if (!V.p) {
        if (dG) { out.mode = 'merits'; out.R = zero(); }
        else {
          keep(); out.adjusted.push({ dir: 'down', comp: 'mode' });
          note('adjust', '控訴審は請求に理由がないと判断していますが、訴え却下の判決に対して第1審原告のみが不服を申し立てている場合に請求を棄却すると、控訴人である第1審原告に第1審判決より不利益な判決となります。控訴を棄却するにとどめるべきです（304条の不利益変更禁止）。', ['a304', 'a302_2', 's35_03_25', 'inoue@82頁']);
        }
      } else {
        out.mode = 'merits'; out.R = clampVec(V, zero(), U);
        if (!eqVec(out.R, V)) { out.adjusted.push({ dir: 'up', comp: 'p' }); note('adjust', '裁判所の判断が第1審原告側の不服の範囲（請求）を超えています。その限度でしか認容できません。', ['a304', 'a246']); }
        note('info', '307条ただし書（更に弁論をする必要がない）により自判します。', ['a307']);
      }
    } else if (cm === 'dismiss') {
      out.mode = 'dismiss'; out.R = null;
      if (!dG && A.p > 0) {
        out.unclear = true;
        note('warn', '要検討：第1審原告のみが不服を申し立てている請求について、控訴審が訴訟要件を欠くとして訴えを却下すると、第1審の認容部分が失われ、控訴人に不利益となります。職権調査事項である訴訟要件の欠缺と不利益変更禁止の関係は見解が分かれるため、結論を確認してください。', ['a304']);
      }
    } else if (cm === 'remand') {
      if (pG || dG) { out.mode = 'remand'; out.R = null; note('info', '本案判決を取り消して差し戻すのは、事件につき更に弁論をする必要があるときです（任意的差戻し）。', ['a308_1']); }
      else { keep(); note('adjust', '不服申立てのない請求について第1審判決を取り消すことはできません。', ['a304']); }
    } else {
      out.mode = 'merits';
      out.R = clampVec(V, L, U);
      const d = diffDir(V, out.R);
      if (d.up.length) {
        out.adjusted.push({ dir: 'up', comp: d.up });
        const overClaim = diffDir(V, Cl).up.length > 0;
        const why = overClaim ? '請求' + (kind === 'reduce' ? '（減縮後の請求）' : kind === 'expand' ? '（拡張後の請求）' : '') + 'を超える部分'
          : plGrv ? '第1審原告側の不服の範囲' + (kind === 'expand' ? '（拡張後の請求）' : (plScope === 'partial' ? '（控訴・附帯控訴で求めた限度）' : '（請求）')) + 'を超える部分'
          : '第1審原告は控訴も附帯控訴（請求の拡張）もしていないため、第1審判決を超える部分';
        note('adjust', '裁判所の判断（' + describe(V, 'money') + '）のうち、' + d.up.map((k) => COMP[k]).join('・') + 'について、' + why + 'は認容できません。' + (plGrv || overClaim ? '' : '控訴人である第1審被告に、第1審判決より不利益な変更となります。'), overClaim ? ['a246'] : plGrv ? ['a304', 'a246'] : ['a304', 'a293_1', 's32_12_13']);
      }
      if (d.down.length) {
        out.adjusted.push({ dir: 'down', comp: d.down });
        const why = dfGrv ? '第1審被告側の不服の範囲（控訴・附帯控訴で求めた限度）を超える部分' : '第1審被告は控訴も附帯控訴もしていないため、第1審判決を下回る部分';
        note('adjust', '裁判所の判断（' + describe(V, 'money') + '）のうち、' + d.down.map((k) => COMP[k]).join('・') + 'について、' + why + 'は変更できません。' + (dfGrv ? '' : '控訴人である第1審原告に、第1審判決より不利益な変更となります。'), ['a304', 'a296_1']);
      }
      if (c.role === 'primary' && !plGrv && A.p === 0 && dfGrv) note('info', '主位的請求を棄却し予備的請求を認容した第1審判決に対し、第1審被告のみが控訴し、第1審原告が控訴も附帯控訴もしない場合、主位的請求に対する第1審の判断の当否は控訴審の審判の対象となりません。', ['s58_03_22']);
      // 相殺の抗弁の判断の変化（主文の金額が同じでも、自働債権について既判力ある判断がされる範囲が変わる）
      const ofs = offsetOf(c);
      out.offset = ofs;
      if (ofs.any && ofs.J1 !== ofs.J2) {
        const same = eqVec(out.R, A);
        const toDf = ofs.J2 < ofs.J1; // 自働債権について判断される範囲が狭まる＝相殺の主張者（相手方）に有利
        const desc = '第1審：' + OFFSET_J[ofs.j1] + (ofs.j1 !== 'none' && isFinite(ofs.J1) ? '（' + T.formatYen(ofs.J1) + '）' : '') + ' → 控訴審：' + OFFSET_J[ofs.j2] + (ofs.j2 !== 'none' ? '（' + T.formatYen(ofs.J2) + '）' : '');
        if (toDf && !dG) {
          if (same) { out.offsetKeep = true; note('adjust', '相殺の抗弁についての判断が変わります（' + desc + '）。相殺の判断には、相殺をもって対抗した額について自働債権の存否に既判力が生じるので、第1審が相殺の抗弁を容れた判断を、相殺に至らない理由（訴求債権の不存在等）に差し替えると、自働債権が既判力で遮断されなくなり、不服を申し立てていない当事者（' + (cc.plAvail ? '控訴人である請求者' : '請求者') + '）に不利益となります。相手方の控訴・附帯控訴がないので、第1審判決を維持して控訴を棄却するにとどめます。', ['s61_09_04', 'a114_2', 'a304']); }
          else note('info', '相殺の抗弁についての判断も変わります（' + desc + '）。結論の金額の変更が不服申立ての限度内かは、上の判定のとおりです。', ['a114_2']);
        } else if (!toDf && !pG) {
          if (same) { out.offsetKeep = true; note('warn', '相殺の抗弁についての判断が変わります（' + desc + '）。自働債権について既判力ある判断がされる範囲が広がり、相殺を主張した相手方に不利益となりますが、請求者は不服を申し立てていません。第1審判決を維持して控訴を棄却するにとどめるべきではないか確認してください。', ['a114_2', 'a304']); }
          else note('info', '相殺の抗弁についての判断も変わります（' + desc + '）。結論の金額の変更が不服申立ての限度内かは、上の判定のとおりです。', ['a114_2']);
        } else if (same) {
          out.offsetOnly = true;
          note('warn', '主文の金額は第1審判決と同じですが、相殺の抗弁についての判断が変わります（' + desc + '）。相殺の判断には既判力が生じ（114条2項）、第1審判決とは既判力の範囲が異なるので、「他の理由により正当」（302条2項）として控訴を棄却するのではなく、原判決を取り消して（変更して）改めて判断する扱いを結論としました（判例の明示はありません。控訴棄却とする見解〔菊井＝村松〕もありますが、既判力の内容と範囲が異なり、取り消せば訴訟の総費用について裁判できる〔67条2項〕ことから、取り消して改めて判断する見解が正当とされています）。', ['a114_2', 'a302_2', 'a305', 'a67_2', 'inoue@66〜67頁・82〜83頁']);
        } else note('info', '相殺の抗弁についての判断も変わります（' + desc + '）。', ['a114_2']);
      }
      if (ofs.j1 === 'none' && ofs.j2 === 'accepted' && dfGrv && !plGrv) note('info', '一部請求を認容した第1審判決に対し第1審被告のみが控訴し、控訴審で相殺の抗弁に理由がある場合でも、債権の総額から自働債権の額を控除した残存額が第1審の認容額を超えるときは、控訴を棄却して差し支えありません。', ['h06_11_22']);
    }
    if (out.mode === 'remand') out.kind = 'remand';
    else if (out.mode === Amode && (Amode === 'dismiss' || eqVec(out.R, A)) && !out.offsetOnly) {
      out.kind = 'maintain';
      if (kind === 'expand') out.expandRejected = true;
    } else {
      out.kind = 'change';
      if (kind === 'expand' && out.mode === 'merits' && Amode === 'merits' && eqVec(A0, claim0) && out.R.p > A.p && out.R.r === A.r && sKey(out.R.s) === sKey(A.s)) out.altForm = true;
    }
    return out;
  }

  function newNote(out, note) {
    if (out.newKind === 'exchange') note('info', '訴えの交換的変更は、新訴の提起と旧訴の取下げです。旧請求に関する第1審判決は取下げにより当然に効力を失うため、控訴を棄却したり、原判決を取り消したり変更したりする対象はありません。新請求については当審の判断として主文を掲げ、失効したことを「なお、原判決は、…の訴えの交換的変更により、失効している。」と明らかにします。第1審判決が全部失効しても、旧訴は裁判によらないで完結したことになり、旧訴に係る訴訟費用は73条の手続で処理されるので、新訴に係る控訴費用のみについて裁判します（新旧の訴えが連続するとみて訴訟の総費用について裁判すべきとする見解〔田中＝右田〕もあります）。', ['s41_01_21', 'a261_1', 'a143_1', 'a67_1', 'a73_1', 'inoue@139頁・260〜261頁']);
    else if (out.newKind === 'pexchange') note('info', '訴えの一部の交換的変更（旧請求の一部の取下げと新請求の追加）により当審で追加された新請求です。控訴審が第1審として判断します。', ['s41_01_21', 'a143_1', 'a261_1']);
    else if (out.counter) return;
    else note('info', '当審での請求の追加（訴えの追加的変更）です。控訴審が第1審として判断します。被控訴人である第1審原告による追加は、附帯控訴の方式によるものとされます。', ['s48_02_15', 'a143_1', 'a297']);
  }

  // 金銭以外の請求：結論の調整はせず、不服申立てのない方向への変更に注意を出す
  function analyzeNonMoney(c, cc, out, note, kind) {
    const pick = (o) => ({ cat: o.cat || 'full', detail: o.detail || '' });
    if (c.origin === 'added' || kind === 'exchange') {
      out.kind = 'new'; out.newKind = kind === 'exchange' ? 'exchange' : 'added'; out.A = null;
      out.mode = c.court.mode === 'dismiss' ? 'dismiss' : 'merits';
      if (c.court.mode === 'remand') note('error', '当審で初めて審理する請求には第1審判決がないため、差し戻すことはできません。', ['a307', 'a308_1']);
      out.R = out.mode === 'merits' ? pick(c.court) : null;
      newNote(out, note);
      return out;
    }
    const Amode = c.res1.mode === 'dismiss' ? 'dismiss' : 'merits';
    const A = Amode === 'merits' ? pick(c.res1) : null;
    out.A = A; out.Amode = Amode;
    const g = c.grv || {};
    const plGrv = (cc.plAvail && (!g.pl || g.pl.scope !== 'none')) || cc.necessary;
    const dfGrv = (cc.dfAvail && (!g.df || g.df.scope !== 'none')) || cc.necessary;
    out.plGrv = plGrv; out.dfGrv = dfGrv; out.plScope = cc.plAvail ? ((g.pl && g.pl.scope) || 'all') : 'none'; out.dfScope = cc.dfAvail ? ((g.df && g.df.scope) || 'all') : 'none';
    const cm = c.court.mode || 'merits';
    out.Vmode = cm;
    const V = cm === 'merits' ? pick(c.court) : null;
    out.V = V;
    if (!plGrv && !dfGrv) { out.mode = Amode; out.R = A; out.kind = 'maintain'; note('info', 'この請求については、どちらの当事者からも不服申立てがありません（一部控訴の対象外）。第1審判決のとおり維持されます。', ['a296_1', 'a304']); return out; }
    if (Amode === 'dismiss' && cm === 'merits' && !c.court.noFurther) {
      out.mode = 'remand'; out.R = null; out.kind = 'remand';
      note('warn', '訴えを却下した第1審判決を取り消す場合、更に弁論をする必要がないとき（307条ただし書）を除き、差し戻さなければなりません。差戻しを結論としました。', ['a307']);
      return out;
    }
    out.mode = cm === 'remand' ? 'remand' : cm;
    out.R = cm === 'merits' ? V : null;
    if (cm === 'remand') { out.kind = 'remand'; return out; }
    const same = Amode === cm && (cm === 'dismiss' || (A.cat === V.cat && nmNorm(A.detail) === nmNorm(V.detail)));
    if (same) { out.kind = 'maintain'; return out; }
    out.kind = 'change';
    // 方向の見当（実質判断を伴うので注意にとどめる）
    const rk = (mode, o) => (mode === 'dismiss' ? 0.5 : NM_RANK[o.cat]);
    const d = rk(cm, V) - rk(Amode, A);
    const msgBase = '金銭以外の請求の変更が不利益変更に当たるかどうかは、給付の内容・範囲・反対給付などの実質判断を伴います。';
    if (d > 0 && !plGrv) note('warn', msgBase + '第1審原告は控訴も附帯控訴もしていないのに、第1審判決（' + describeNM(A, Amode) + '）より第1審原告に有利と見られる結論（' + describeNM(V, cm) + '）になっています。控訴人である第1審被告への不利益変更とならないか確認してください。', ['a304']);
    else if (d < 0 && !dfGrv) note('warn', msgBase + '第1審被告は控訴も附帯控訴もしていないのに、第1審判決（' + describeNM(A, Amode) + '）より第1審原告に不利と見られる結論（' + describeNM(V, cm) + '）になっています。控訴人である第1審原告への不利益変更とならないか確認してください。', ['a304']);
    else if (d === 0 && !(plGrv && dfGrv)) note('warn', msgBase + '第1審判決（' + describeNM(A, Amode) + '）と控訴審の結論（' + describeNM(V, cm) + '）のどちらが第1審原告に有利かは一概に言えません（例：明渡しの範囲、引換給付の反対給付の額）。' + (plGrv ? '第1審被告' : '第1審原告') + 'は不服を申し立てていないので、その者に不利な変更になっていないか確認してください。', ['a304']);
    return out;
  }

  // ---------- 2 あるべき主文の骨格 ----------
  function buildModel(st, an, P, LB) {
    const claimsById = {};
    (st._work || st.claims).forEach((c) => { claimsById[c.id] = c; });
    const lb = LB.label;
    const Xof = (a) => lb(a.pl), Yof = (a) => lb(a.df);
    const m = { lines: [], form: 'none', notes: [], needsRest: false, needsProv: false, needsRestitution: false, costForm: null, pairs: [], LB: LB };
    // 第1審の管轄違い（専属管轄）を理由とする取消し・移送（309条）。訴訟費用の裁判はしない（移送を受けた裁判所が総費用について裁判する。67条2項後段）
    if (st.transfer) {
      m.form = 'transfer'; m.costForm = 'none';
      m.lines.push('原判決を取り消す。', '本件を' + (st.transferCourt || '〔管轄裁判所〕') + 'に移送する。');
      m.notes.push('移送の判決では訴訟費用の負担の裁判をしません。移送を受けた裁判所が、事件を完結する裁判で、第1審・控訴審を含む訴訟の総費用について裁判します（67条2項後段。井上・民事控訴審〔第2版〕253頁）。');
      return m;
    }
    const inA = an.filter((a) => a.kind !== 'final' && a.kind !== 'none');
    const orig = inA.filter((a) => ['maintain', 'change', 'remand'].includes(a.kind));
    const news = inA.filter((a) => a.kind === 'new');
    const lapsed = inA.filter((a) => a.kind === 'lapsed');
    const finals = an.filter((a) => a.kind === 'final');
    if (!orig.length && !news.length) { m.notes.push('判断すべき請求がありません（訴えの取下げにより事件が終了した場合は判決をしません）。'); return m; }
    const single = inA.filter((a) => a.kind !== 'lapsed').length === 1;

    // 当事者の組（原告×被告）
    const pk = (a) => [a.pl, a.df].sort().join('|');
    const pairMap = new Map();
    inA.forEach((a) => { if (!pairMap.has(pk(a))) pairMap.set(pk(a), { key: pk(a), pl: a.pl, df: a.df, list: [] }); pairMap.get(pk(a)).list.push(a); });
    const pairs = [...pairMap.values()];
    pairs.forEach((p) => {
      p.remand = p.list.some((a) => a.kind === 'remand');
      p.change = p.list.some((a) => a.kind === 'change');
      p.lapse = p.list.some((a) => a.kind === 'lapsed' || a.newKind === 'exchange' || a.reduceNote);
      p.counter = p.list.some((a) => a.counter);
      p.newGranted = p.list.some((a) => a.kind === 'new' && a.mode !== 'dismiss' && (a.type === 'money' ? a.R && a.R.p > 0 : a.R && a.R.cat !== 'reject'));
      // 当審の請求（追加・反訴・拡張）がすべて退けられ、その請求をしたのがいずれも控訴人である（当審における訴訟費用はすべて控訴人の負担。井上121頁・主文例1）
      p.newLostBy = [...new Set(p.list.filter((a) => (a.kind === 'new' && !p.newGranted) || a.expandRejected).map((a) => a.pl))];
      p.onlyNew = p.list.every((a) => a.kind === 'new' || a.kind === 'lapsed');
    });
    m.pairs = pairs;
    const multiPair = pairs.length > 1 || finals.length > 0;
    const pairName = (p) => {
      const sameX = pairs.every((q) => q.pl === p.pl) && !finals.some((f) => f.pl !== p.pl);
      return sameX ? lb(p.df) + 'に関する' : lb(p.pl) + 'の' + lb(p.df) + 'に対する請求に関する';
    };

    const isPos = (a) => (a.type === 'money' ? a.R && a.R.p > 0 : a.R && a.R.cat !== 'reject');
    const isPartial = (a) => (a.type === 'money' ? a.mode === 'merits' && a.R && (a.R.p < a.Cl.p || a.R.r < a.Cl.r || sKey(a.R.s) > sKey(a.Cl.s)) : a.mode === 'merits' && a.R && a.R.cat !== 'full');
    m.isPartial = isPartial;
    const payLine = (a) => {
      const c = claimsById[a.id];
      const jt = c.joint && P.byId[c.joint] ? lb(c.joint) + 'と連帯して、' : '';
      if (a.type === 'money') {
        if (!a.R || !a.R.p) return null;
        const intr = a.R.s ? '及びこれに対する' + T.formatDate(a.R.s) + 'から支払済みまで' + T.formatRate(a.R.r) + 'の割合による金員' : '';
        return Yof(a) + 'は、' + Xof(a) + 'に対し、' + jt + T.formatYen(a.R.p) + intr + 'を支払え。';
      }
      if (!a.R || a.R.cat === 'reject') return null;
      const act = c.act || '〔請求の内容〕';
      const det = a.R.detail ? '〔' + a.R.detail + '〕' : '';
      if (a.type === 'confirm') return act + (a.R.cat === 'partial' ? det : '') + (/確認する。?$/.test(act) ? '' : 'ことを確認する。');
      if (a.type === 'form') return act + (a.R.cat === 'partial' ? det : '') + (/。$/.test(act) ? '' : '。');
      if (a.R.cat === 'cond') return Yof(a) + 'は、' + Xof(a) + 'から' + (a.R.detail || '〔反対給付〕') + 'を受けるのと引換えに、' + Xof(a) + 'に対し、' + act + (/。$/.test(act) ? '' : '。');
      return Yof(a) + 'は、' + Xof(a) + 'に対し、' + jt + act + (a.R.cat === 'partial' ? det : '') + (/。$/.test(act) ? '' : '。');
    };
    m.payLine = payLine;
    // 自判部分（請求ごとの給付・確認・形成、その余の請求の棄却、訴え却下）
    const decide = (list) => {
      const out = [];
      const byX = new Map();
      list.forEach((a) => {
        if (a.mode === 'dismiss') { out.push(single ? '本件訴えを却下する。' : '本件訴えのうち' + Xof(a) + 'の' + a.name + 'に係る部分を却下する。'); return; }
        const l = payLine(a);
        if (l) out.push(l);
        const kx = a.pl + (a.counter ? '#c' : '') + (P.multiCase ? '@' + a.caseName : '');
        if (!byX.has(kx)) byX.set(kx, { x: a.pl, ctr: a.counter, cs: P.multiCase ? a.caseName : '', pos: false, partial: false, merits: 0, exp: false });
        const b = byX.get(kx);
        b.merits++;
        if (isPos(a)) b.pos = true;
        if (isPartial(a)) b.partial = true;
        if (a.changeKind === 'expand') b.exp = true;
      });
      byX.forEach((b) => {
        const x = b.x;
        const inc = b.exp ? '（当審における拡張請求を含む。）' : '';
        const nm = b.ctr ? '反訴請求' : (list.some((a) => a.counter) || an.some((a) => a.counter && (a.pl === b.x || a.df === b.x)) ? '本訴請求' : '請求');
        const ys = list.filter((a) => a.pl === x && !!a.counter === b.ctr).map(Yof).filter((v, i, s2) => s2.indexOf(v) === i);
        const toY = (multiPair && !b.ctr ? lb(x) + 'の' + ys.join('及び') + 'に対する' : lb(x) + 'の') + (b.cs ? b.cs + 'に係る' : '');
        if (b.pos && b.partial) out.push(toY + 'その余の' + nm + inc + 'を棄却する。');
        else if (!b.pos && b.merits) out.push(toY + nm + inc + (b.merits > 1 ? 'をいずれも' : 'を') + '棄却する。');
        if (b.partial || !b.pos) m.needsRest = true;
      });
      return out;
    };
    // 失効の旨・減縮による変更の旨（井上・民事控訴審〔第2版〕113頁・139頁の主文例に倣い「なお、…」の形で示す）
    const no1 = orig.length + lapsed.length === 1 ? '1' : '○';
    const lapseLines = (pairList) => {
      const l = [];
      const exch = pairList.flatMap((p) => p.list.filter((a) => a.newKind === 'exchange'));
      const laps = pairList.flatMap((p) => p.list.filter((a) => a.kind === 'lapsed'));
      const restOrig = pairList.flatMap((p) => p.list.filter((a) => ['maintain', 'change', 'remand'].includes(a.kind)));
      const whoOf = (list) => [...new Set(list.map(Xof))].join('及び');
      if (exch.length || laps.length) {
        if (!restOrig.length && !multiPair) l.push('なお、原判決は、' + whoOf(exch.concat(laps)) + 'の訴えの' + [exch.length ? '交換的変更' : '', laps.length ? '取下げ' : ''].filter(Boolean).join('及び') + 'により、失効している。');
        else {
          exch.forEach((a) => l.push('なお、原判決中' + (multiPair ? Xof(a) + 'の' + Yof(a) + 'に対する' : '') + a.name + '（旧請求）に関する部分は、' + Xof(a) + 'の訴えの交換的変更により、失効している。'));
          laps.forEach((a) => l.push('なお、原判決中' + (multiPair ? Xof(a) + 'の' + Yof(a) + 'に対する' : '') + a.name + 'に関する部分は、' + Xof(a) + 'の訴えの取下げにより、失効している。'));
        }
      }
      return l;
    };
    const reduceLines = (pairList) => {
      const l = [];
      pairList.forEach((p) => {
        if (p.change) return;
        p.list.filter((a) => a.reduceNote).forEach((a) => {
          const pl = payLine(a);
          const by = Xof(a) + 'の' + (a.via === 'pexchange' ? '訴えの交換的変更（旧請求の一部の取下げ）' : '請求の減縮');
          l.push('なお、原判決主文第' + no1 + '項は、' + by + 'により、' + (pl ? '「' + pl + '」と変更されている。' : '失効している。'));
        });
      });
      return l;
    };
    const newLines = (list) => list.filter((a) => a.kind === 'new').flatMap((a) => {
      const nm = Xof(a) + 'の当審における' + (a.counter ? '反訴' : a.name);
      if (a.mode === 'dismiss') return [a.counter ? nm + 'を却下する。' : '本件訴えのうち' + nm + 'に係る部分を却下する。'];
      const pl = payLine(a);
      if (!pl) return [nm + 'に係る請求を棄却する。'];
      return isPartial(a) ? [pl, nm + 'に係るその余の請求を棄却する。'] : [pl];
    });
    const ratio = (list, x, y) => {
      const ms = list.filter((a) => a.mode === 'merits');
      const allZero = ms.every((a) => !isPos(a)), allFull = ms.length && ms.every((a) => !isPartial(a));
      return allZero ? x + 'の負担とする。' : allFull ? y + 'の負担とする。' : 'これを〔○〕分し、その〔○〕を' + x + 'の負担とし、その余を' + y + 'の負担とする。';
    };
    // 訴訟の総費用の書き方：一方の全部負担なら「第1、2審とも」、割合なら「第1、2審を通じて」（井上・民事控訴審〔第2版〕の主文例）
    const totalCost = (subj, r) => (/^これを/.test(r) ? subj + 'は、第1、2審を通じて' + r : subj + 'は第1、2審とも' + r);
    const COST_X = '訴訟費用（控訴費用、附帯控訴費用を含む。）'; // 附帯控訴に基づいて第1審判決（本案）を変更する場合（井上107〜108頁・254頁）
    m.totalCost = totalCost;
    const appellantsOf = (p) => [p.pl, p.df].filter((id) => P.eff(P.byId[id]) === 'appeal');
    const crossOf = (p) => [p.pl, p.df].filter((id) => P.eff(P.byId[id]) === 'cross');

    const remPairs = pairs.filter((p) => p.remand);
    const chgPairs = pairs.filter((p) => !p.remand && p.change);
    const keepPairs = pairs.filter((p) => !p.remand && !p.change && !p.onlyNew);
    const newPairs = pairs.filter((p) => !p.remand && !p.change && p.onlyNew);
    m.form = remPairs.length && !chgPairs.length && !keepPairs.length && !newPairs.length ? 'remand' : chgPairs.length ? 'change' : keepPairs.length ? 'maintain' : 'new';
    if (remPairs.length && m.form !== 'remand') m.form = 'remandPart';
    m.anyChange = chgPairs.length > 0; m.anyKeep = keepPairs.length > 0; m.multiPair = multiPair;

    // 差戻し
    if (m.form === 'remand' && !multiPair) {
      m.lines.push('原判決を取り消す。', '本件を' + (st.remandCourt || '〔第1審裁判所〕') + 'に差し戻す。');
      m.costForm = 'none';
      return m;
    }
    remPairs.forEach((p) => m.lines.push('原判決中' + pairName(p) + '部分を取り消し、同部分につき、本件を' + (st.remandCourt || '〔第1審裁判所〕') + 'に差し戻す。'));
    if (remPairs.length && m.form !== 'remand') m.notes.push('一部を差し戻す場合、差し戻さない部分についての主文と訴訟費用の扱い（差戻審に委ねるか）は事案に応じて確認してください。');

    // 控訴棄却＋附帯控訴に基づく拡張請求の認容（井上・122頁の主文例4）
    const altCase = !multiPair && !P.bothSides && chgPairs.length === 1 && !remPairs.length && !news.length && !chgPairs[0].lapse
      && chgPairs[0].list.some((a) => a.kind === 'change') && chgPairs[0].list.filter((a) => a.kind === 'change').every((a) => a.altForm && a.type === 'money');
    if (altCase) {
      const p = chgPairs[0];
      const at = appellantsOf(p)[0] || p.df;
      m.form = 'maintain'; m.altForm = true; m.altCase = true; m.anyChange = false; m.anyKeep = true;
      m.lines.push('本件控訴について', '　本件控訴を棄却する。', '　控訴費用は' + lb(at) + 'の負担とする。', '本件附帯控訴について');
      const alts = p.list.filter((a) => a.kind === 'change');
      let partial = false;
      alts.forEach((a) => {
        const diff = { p: a.R.p - a.A.p, r: a.R.r, s: a.R.s };
        const intr = diff.s ? '及びこれに対する' + T.formatDate(diff.s) + 'から支払済みまで' + T.formatRate(diff.r) + 'の割合による金員' : '';
        m.lines.push('　' + Yof(a) + 'は、' + Xof(a) + 'に対し、' + T.formatYen(diff.p) + intr + 'を支払え。');
        if (isPartial(a)) partial = true;
      });
      if (partial) { m.lines.push('　本件附帯控訴に基づくその余の拡張請求を棄却する。'); m.needsRest = true; }
      m.lines.push('　附帯控訴費用は、' + (partial ? 'これを〔○〕分し、その〔○〕を' + Xof(alts[0]) + 'の負担とし、その余を' + Yof(alts[0]) + 'の負担とする。' : lb(at) + 'の負担とする。'));
      m.costForm = 'appeal'; m.altCross = true;
      m.pairs.forEach((q) => { q.cost = 'appeal'; });
      m.needsProv = true; if (st.provisionalMotion) m.lines.push('この判決は、第2項(1)に限り、仮に執行することができる。');
      m.notes.push('第1審の認容部分を全部維持し、附帯控訴に基づく拡張部分を認容する場合の主文です（控訴棄却と拡張部分の給付命令を分け、控訴費用と附帯控訴費用をそれぞれ裁判する。井上・民事控訴審〔第2版〕122頁の主文例3・4の形）。');
      // 別の書き方
      // 第1審判決は訴訟費用の裁判を含めて全部維持されるので、どの形でも、裁判するのは当審で生じた費用（控訴費用・附帯控訴費用）だけである
      // （井上・民事控訴審〔第2版〕254頁(4)、260頁）。主文の形が変わっても、訴訟費用の負担の裁判は変わらない。
      const X0 = Xof(alts[0]), Y0 = Yof(alts[0]);
      const crossCost = '附帯控訴費用は、' + (partial ? 'これを〔○〕分し、その〔○〕を' + X0 + 'の負担とし、その余を' + Y0 + 'の負担とする。' : lb(at) + 'の負担とする。');
      // (a) 控訴棄却と附帯控訴に基づく給付を項に分けて並べる形（井上108頁の主文例4）
      const alt1 = [lb(at) + 'の本件控訴を棄却する。'];
      alts.forEach((a) => {
        const diff = { p: a.R.p - a.A.p, r: a.R.r, s: a.R.s };
        const intr = diff.s ? '及びこれに対する' + T.formatDate(diff.s) + 'から支払済みまで' + T.formatRate(diff.r) + 'の割合による金員' : '';
        alt1.push(X0 + 'の附帯控訴に基づき、' + Yof(a) + 'は、' + Xof(a) + 'に対し、' + T.formatYen(diff.p) + intr + 'を支払え。');
      });
      if (partial) alt1.push(X0 + 'の附帯控訴に基づくその余の拡張請求を棄却する。');
      // 全部認容なら当審の費用はすべて控訴人の負担（井上108頁）。一部認容なら、控訴費用と附帯控訴費用を分けて提案と同じ負担にする
      alt1.push(partial ? '控訴費用は' + lb(at) + 'の負担とし、' + crossCost : '当審における訴訟費用は、すべて' + lb(at) + 'の負担とする。');
      if (st.provisionalMotion) alt1.push('この判決は、第2項に限り、仮に執行することができる。');
      // (b) 第1審判決の主文第1項（本案）を書き直す形。費用は(a)・提案と同じく当審の費用だけを裁判する
      const alt2 = ['原判決主文第1項を次のとおり変更する。'].concat(decide(alts).map((l) => '　' + l));
      alt2.push('控訴費用は' + lb(at) + 'の負担とする。', crossCost);
      if (st.provisionalMotion) alt2.push('この判決は、第1項(1)に限り、仮に執行することができる。');
      m.alternatives = [{
        title: '控訴棄却と附帯控訴に基づく給付を項に分けて並べる形',
        lines: alt1,
        note: '井上・民事控訴審〔第2版〕108頁の主文例4の形です。第1審判決は訴訟費用の裁判を含めて全部維持されるので、当審で生じた訴訟費用（控訴費用・附帯控訴費用）だけを裁判します（同書254頁）。'
      }, {
        title: '原判決の本案部分（主文第1項）を書き直す形',
        lines: alt2,
        note: '第1審の認容額と拡張部分をまとめて給付を命じる形です。第1審の判断は正当で、第1審判決の訴訟費用の裁判も維持されるので、書き直すのは本案部分（主文第1項）に限り、訴訟費用は提案する主文と同じく当審で生じた費用（控訴費用・附帯控訴費用）だけを裁判します（訴訟の総費用について裁判する形にはしません）。'
      }];
      return m;
    }
    // 控訴棄却（維持される組）
    if (keepPairs.length) {
      const ats = new Set(), crs = new Set();
      keepPairs.forEach((p) => { appellantsOf(p).forEach((id) => ats.add(id)); crossOf(p).forEach((id) => crs.add(id)); });
      // 維持される組の控訴人のうち、変更される組の控訴人でもある者は個別に書けないので、全体で判断
      const allKeep = !chgPairs.length && !remPairs.length;
      const atsInChange = new Set(chgPairs.flatMap(appellantsOf));
      const rejAts = [...ats].filter((id) => !atsInChange.has(id));
      if (allKeep && !multiPair) {
        if (P.bothSides) m.lines.push('本件各控訴をいずれも棄却する。');
        else if (crs.size) m.lines.push('本件控訴及び本件附帯控訴をいずれも棄却する。');
        else m.lines.push('本件控訴を棄却する。');
      } else if (allKeep && rejAts.length > 1 && !crs.size) m.lines.push('本件各控訴をいずれも棄却する。');
      else {
        rejAts.forEach((id) => m.lines.push(lb(id) + 'の控訴を棄却する。'));
        [...crs].forEach((id) => m.lines.push(lb(id) + 'の附帯控訴を棄却する。'));
      }
      m.needsCrossDisposal = crs.size > 0;
      m.rejAts = rejAts; m.rejCross = [...crs];
    }
    // 原判決を変更する場合に、控訴・附帯控訴のどちらに理由があるかを判定する（当事者が2人、金銭の請求に限る）
    function crossDisposal(p) {
      const sides = [p.pl, p.df].map((id) => ({ id: id, eff: P.eff(P.byId[id]) }));
      const filed = sides.filter((x) => x.eff === 'appeal' || x.eff === 'cross');
      if (filed.length < 2) return null; // 一方だけの不服申立てなら、従来どおり「原判決を次のとおり変更する。」
      const ch = p.list.filter((a) => a.kind === 'change');
      if (!ch.length || ch.some((a) => a.type !== 'money' || a.mode !== 'merits' || !a.R)) return null;
      const gainOf = (a) => {
        const A = a.A && a.Amode === 'merits' ? a.A : { p: 0, r: a.R.r, s: a.R.s };
        if (a.R.p !== A.p) return a.R.p > A.p ? 'pl' : 'df';
        if (a.R.r !== A.r) return a.R.r > A.r ? 'pl' : 'df';
        if (sKey(a.R.s) !== sKey(A.s)) return sKey(a.R.s) < sKey(A.s) ? 'pl' : 'df';
        return 'none';
      };
      const gains = new Set(ch.map(gainOf));
      const plWin = gains.has('pl'), dfWin = gains.has('df');
      if (plWin === dfWin) return null; // 双方に一部ずつ理由がある場合は「本件控訴及び本件附帯控訴に基づき」とするなど事案による
      const name = (x) => (x.eff === 'cross' ? '本件附帯控訴' : P.bothSides ? lb(x.id) + 'の控訴' : '本件控訴');
      const win = sides.find((x) => x.id === (plWin ? p.pl : p.df));
      const lose = sides.find((x) => x.id === (plWin ? p.df : p.pl));
      const after = [];
      if (lose.eff === 'appeal' || lose.eff === 'cross') after.push(name(lose) + 'を棄却する。');
      // 理由のない側が第1審原告で、当審で請求を拡張していた場合は、拡張請求の棄却を別の項にする
      const exp = !plWin && p.list.some((a) => a.changeKind === 'expand');
      if (exp) after.push(lose.eff === 'cross' ? '本件附帯控訴に基づく' + lb(p.pl) + 'の拡張請求を棄却する。' : lb(p.pl) + 'の当審における拡張請求を棄却する。');
      return { basis: name(win), after: after, dropInc: exp };
    }

    // 変更（変更される組）
    if (chgPairs.length) {
      const whole = !multiPair || (chgPairs.length === pairs.filter((p) => !p.onlyNew).length && !finals.length);
      const chgList = (pl) => pl.flatMap((p) => p.list.filter((a) => ['maintain', 'change'].includes(a.kind)));
      // 控訴と附帯控訴（又は双方の控訴）があるときは、理由のある側の不服申立てに基づいて変更し、理由のない側の不服申立てを棄却する
      // （例：東京高判平成30年1月30日〔平成28年（ネ）第3276号ほか〕の主文「本件控訴に基づき、原判決を次のとおり変更する。」「本件附帯控訴を棄却する。」「本件附帯控訴に基づく被控訴人の拡張請求を棄却する。」）
      const xd = !multiPair && chgPairs.length === 1 ? crossDisposal(chgPairs[0]) : null;
      if (whole && xd) {
        m.lines.push(xd.basis + 'に基づき、原判決を次のとおり変更する。');
        decide(chgList(chgPairs)).forEach((l) => m.lines.push('　' + (xd.dropInc ? l.replace('（当審における拡張請求を含む。）', '') : l)));
        xd.after.forEach((l) => m.lines.push(l));
        m.crossDisposed = true;
      } else if (whole) {
        m.lines.push('原判決を次のとおり変更する。');
        decide(chgList(chgPairs)).forEach((l) => m.lines.push('　' + l));
      } else {
        chgPairs.forEach((p) => {
          m.lines.push('原判決中' + pairName(p) + '部分を次のとおり変更する。');
          decide(chgList([p])).forEach((l) => m.lines.push('　' + l));
        });
      }
      m.altForm = !multiPair && chgPairs.every((p) => p.list.filter((a) => a.kind === 'change').every((a) => a.altForm) && !p.lapse);
      m.wholeChange = whole;
    }
    reduceLines(pairs).forEach((l) => m.lines.push(l));
    // 当審の判断（拡張請求の棄却・追加請求・交換的変更後の新請求）
    keepPairs.forEach((p) => { if (p.list.some((a) => a.expandRejected) && !crossOf(p).length) m.lines.push(lb(p.pl) + 'の当審における拡張請求を棄却する。'); });
    newLines(inA).forEach((l) => m.lines.push(l));

    // 訴訟費用
    // 総費用の裁判は、本案の裁判を変更する場合（67条2項）と、当事者の組の第1審判決が全部失効し控訴審が改めて判断する場合に限る。
    // 減縮・一部の取下げ・併合請求の一部の取下げは当事者の行為であり、控訴を棄却するなら控訴費用だけを裁判する（67条1項）。
    // 訴えの交換的変更・取下げで第1審判決が全部失効した場合も、旧訴に係る費用は73条の手続で処理されるので、新訴に係る控訴費用のみを裁判する（井上・255頁、260〜261頁。反対説あり）。
    const costOf = (p) => (p.change ? 'total' : 'appeal');
    pairs.forEach((p) => { p.cost = p.remand ? 'none' : costOf(p); });
    const costPairs = pairs.filter((p) => p.cost !== 'none');
    const kinds = new Set(costPairs.map((p) => p.cost));
    m.costForm = kinds.size === 1 ? [...kinds][0] : kinds.size ? 'mixed' : 'none';
    if (!multiPair) {
      const p = costPairs[0];
      const main0 = p ? (p.list.find((a) => !a.counter) || p.list[0]) : null;
      const csJoin = P.multiCase ? P.cases.join('・') + 'を通じ、' : '';
      if (p && p.cost === 'total') {
        const r = ratio(p.list.filter((a) => !a.counter), Xof(main0), Yof(main0));
        if (p.counter || csJoin) m.lines.push('訴訟費用は、' + csJoin + (p.counter ? '本訴反訴を通じ、第1、2審とも、' : '第1、2審とも、') + (p.counter ? '〔本訴・反訴の結果に応じた負担の割合〕とする。' : r));
        else m.lines.push(totalCost(crossOf(p).length ? COST_X : '訴訟費用', r));
      }
      else if (p) {
        const newGranted = p.newGranted;
        const at = appellantsOf(p), cr = crossOf(p);
        if (p.onlyNew) { const r = ratio(p.list.filter((a) => a.kind === 'new'), lb(p.pl), lb(p.df)); m.lines.push('控訴費用は' + (/^これを/.test(r) ? '、' : '') + r); }
        else if (!newGranted && p.newLostBy.length === 1 && at.length === 1 && p.newLostBy[0] === at[0] && !cr.length) m.lines.push('当審における訴訟費用はすべて' + lb(at[0]) + 'の負担とする。');
        else if (newGranted) m.lines.push('控訴費用（当審で追加・変更した請求に係る費用を含む。）は、これを〔○〕分し、その〔○〕を' + lb(p.pl) + 'の負担とし、その余を' + lb(p.df) + 'の負担とする。');
        else if (P.bothSides) m.lines.push('控訴費用は各自の負担とする。');
        else if (cr.length) m.lines.push('控訴費用は' + lb(at[0]) + 'の負担とし、附帯控訴費用は' + lb(cr[0]) + 'の負担とする。');
        else m.lines.push('控訴費用は' + lb(at[0] || p.df) + 'の負担とする。');
      }
    } else if (P.intervention) {
      m.lines.push(m.costForm === 'appeal' ? '控訴費用は、' + [...new Set(costPairs.flatMap(appellantsOf))].map(lb).join('及び') + 'の負担とする。' : '訴訟費用は、第1、2審を通じて（参加によって生じた費用を含む。）、〔各当事者の負担割合〕とする。');
    } else {
      costPairs.forEach((p) => {
        const x = lb(p.pl), y = lb(p.df);
        if (p.cost === 'total') m.lines.push(totalCost(x + 'と' + y + 'との間の訴訟費用', ratio(p.list, x, y)));
        else if (p.onlyNew) m.lines.push(x + 'と' + y + 'との間の控訴費用は、' + ratio(p.list.filter((a) => a.kind === 'new'), x, y));
        else {
          const at = appellantsOf(p), cr = crossOf(p);
          m.lines.push(x + 'と' + y + 'との間の控訴費用は、' + (cr.length ? lb(at[0]) + 'の控訴に係るものは' + lb(at[0]) + 'の負担とし、附帯控訴に係るものは' + lb(cr[0]) + 'の負担とする。' : (at.length > 1 ? '各自の負担とする。' : (at.length ? lb(at[0]) : y) + 'の負担とする。')));
        }
      });
    }
    // 補助参加によって生じた訴訟費用（66条）
    P.helpers.forEach((h) => {
      const sp = h.supports;
      const ps = costPairs.filter((p) => p.pl === sp || p.df === sp);
      const tot = ps.some((p) => p.cost === 'total');
      const lost = ps.length && ps.every((p) => !p.change && appellantsOf(p).includes(sp));
      m.lines.push('補助参加によって生じた' + (tot ? '訴訟費用は第1、2審とも' : '控訴費用は') + (lost ? lb(h.id) : '〔' + lb(h.id) + '又は相手方〕') + 'の負担とする。');
      m.needsHelperCost = true;
    });
    // 仮執行宣言
    const newPay = inA.some((a) => a.type === 'money' && a.mode === 'merits' && a.R && a.R.p > 0 && (!a.A || a.R.p > a.A.p || a.Amode === 'dismiss'));
    // 仮執行宣言（259条1項・310条）：控訴審判決で支払を命じる項（原判決を変更・取り消して自判する項、当審の請求の認容）があり、申立てがあるときに付ける。
    // 減額して変更する場合も、変更後の給付条項に仮執行宣言を付ける（例：東京高判平成30年1月30日「この判決は、第1項（1）に限り、仮に執行することができる。」）。
    const payNos = provNumbers(m.lines);
    if (newPay || (payNos.length && m.form !== 'maintain')) {
      m.needsProv = true;
      if (st.provisionalMotion) m.lines.push('この判決は、' + (payNos.length ? payNos.join('及び') : '第〔○〕項') + 'に限り、仮に執行することができる。');
    }
    // 原状回復（260条2項）
    const reduced = orig.some((a) => a.type === 'money' && a.A && a.A.p > 0 && (a.kind === 'remand' || (a.R && a.R.p < a.A.p) || a.mode === 'dismiss'));
    if (st.firstProvisional && reduced) {
      m.notes.push('第1審判決の仮執行宣言は、本案判決を変更する限度で効力を失い、維持された限度では効力を失いません（260条1項）。担保の条件は変更部分に対応して当然には変わらないので、担保額を改めたり無条件にしたりするときは、主文で仮執行宣言の内容を改めます（井上・民事控訴審〔第2版〕281〜283頁）。');
      if (st.restitutionMotion) {
        m.needsRestitution = true;
        const a = orig.find((x) => x.type === 'money' && x.A && x.A.p > 0);
        const idx = m.lines.findIndex((l) => /費用/.test(l));
        m.lines.splice(idx < 0 ? m.lines.length : idx, 0, Xof(a) + 'は、' + Yof(a) + 'に対し、〔仮執行宣言に基づく給付額〕円及びこれに対する〔給付の日〕から支払済みまで〔法定利率〕の割合による金員を支払え。');
      }
    }
    // 失効の旨（取下げ・交換的変更）
    lapseLines(pairs).forEach((l) => m.lines.push(l));
    m.alternatives = (m.alternatives || []).concat(alternatives(m, { inA, orig, multiPair, pairs, payLine, ratio, isPartial, appellantsOf, crossOf, lb, Xof, Yof, st, P }));
    return m;
  }

  // 主文の行（「　」で始まる行は直前の項の(1)(2)…）から、支払を命じる項の番号を「第1項(1)」「第3項」の形で返す
  function provNumbers(lines) {
    const out = [];
    let n = 0, k = 0;
    lines.forEach((l) => {
      if (/^　/.test(l)) k++; else { n++; k = 0; }
      if (/を支払え。$/.test(l) && !/^なお、/.test(l) && !/仮執行宣言に基づく給付額/.test(l)) out.push({ n: n, k: k });
    });
    // 同じ項の(1)(2)はまとめる（「第1項(1)及び(2)」）
    const res = [];
    out.forEach((x, i) => res.push(i > 0 && out[i - 1].n === x.n && x.k ? '(' + x.k + ')' : '第' + x.n + '項' + (x.k ? '(' + x.k + ')' : '')));
    return res;
  }

  // ---------- 別の書き方 ----------
  // 提案する主文と並べて示す、誤りではない書き方の違い・見解の違いによる形
  function alternatives(m, x) {
    const out = [];
    const { inA, orig, multiPair, payLine, ratio, isPartial, appellantsOf, lb, Xof, Yof, st, P } = x;
    const P_eff = (id) => (P && P.byId[id] ? P.eff(P.byId[id]) : 'none');
    const intrOf = (v) => (v.s ? '及びこれに対する' + T.formatDate(v.s) + 'から支払済みまで' + T.formatRate(v.r) + 'の割合による金員' : '');
    const provLine = (no) => (st.provisionalMotion ? ['この判決は、第' + no + '項に限り、仮に執行することができる。'] : []);
    const isCost = (l) => /^(訴訟費用|控訴費用|当審における訴訟費用)/.test(l) || /との間の(訴訟費用|控訴費用)/.test(l);

    // (1) 一部取消しの形（金銭請求1件、元本だけが変わる単純な変更）
    const ch = !multiPair && inA.length === 1 && inA[0].kind === 'change' && inA[0].type === 'money' && inA[0].mode === 'merits' && inA[0].Amode === 'merits'
      && !inA[0].offsetOnly && (!inA[0].changeKind || inA[0].changeKind === 'none') && !inA[0].reduceNote ? inA[0] : null;
    if (ch && ch.R && ch.A && ch.R.p !== ch.A.p && (ch.R.p === 0 || ch.A.p === 0 || (ch.R.r === ch.A.r && sKey(ch.R.s) === sKey(ch.A.s)))) {
      const a = ch, X = Xof(a), Y = Yof(a), full = (v) => v.p >= a.Cl.p;
      // その余の不服申立ての棄却（控訴か附帯控訴か）
      const restOf = (id) => (P_eff(id) === 'appeal' ? lb(id) + 'のその余の控訴を棄却する。' : P_eff(id) === 'cross' ? lb(id) + 'のその余の附帯控訴を棄却する。' : null);
      const L = [];
      if (a.R.p < a.A.p) {
        // 減額（第1審原告に不利な変更）
        if (a.R.p === 0) L.push(full(a.A) ? '原判決を取り消す。' : '原判決中' + Y + '敗訴部分を取り消す。', full(a.A) ? X + 'の請求を棄却する。' : '前項の取消部分に係る' + X + 'の請求を棄却する。');
        else { L.push('原判決中、' + Y + 'に対し' + T.formatYen(a.R.p) + intrOf(a.R) + 'を超えて支払を命じた部分を取り消す。', '前項の取消部分に係る' + X + 'の請求を棄却する。'); const r0 = restOf(a.df); if (r0) L.push(r0); }
      } else {
        // 増額（第1審原告に有利な変更）
        const d = { p: a.R.p - a.A.p, r: a.R.r, s: a.R.s };
        if (a.A.p === 0) {
          L.push('原判決を取り消す。', Y + 'は、' + X + 'に対し、' + T.formatYen(a.R.p) + intrOf(a.R) + 'を支払え。');
          if (!full(a.R)) L.push(X + 'のその余の請求を棄却する。');
        } else if (full(a.R)) {
          L.push('原判決中' + X + '敗訴部分を取り消す。', Y + 'は、' + X + 'に対し、' + T.formatYen(d.p) + intrOf(d) + 'を支払え。');
        } else {
          L.push('原判決中' + X + '敗訴部分のうち' + T.formatYen(d.p) + intrOf(d).replace(/^及び/, '及び') + 'の支払請求を棄却した部分を取り消す。', Y + 'は、' + X + 'に対し、' + T.formatYen(d.p) + intrOf(d) + 'を支払え。'); const r1 = restOf(a.pl); if (r1) L.push(r1);
        }
      }
      const hasCross = (x.crossOf ? x.crossOf({ pl: a.pl, df: a.df }) : []).length > 0;
      // 相手方も控訴・附帯控訴をしていれば、理由のないその不服申立てを棄却する
      const lose = a.R.p < a.A.p ? a.pl : a.df, le = P_eff(lose);
      if (le === 'appeal' || le === 'cross') L.push((le === 'cross' ? '本件附帯控訴' : P && P.bothSides ? lb(lose) + 'の控訴' : '本件控訴') + 'を棄却する。');
      L.push(m.totalCost(hasCross ? '訴訟費用（控訴費用、附帯控訴費用を含む。）' : '訴訟費用', ratio([a], X, Y)));
      const payNo = L.findIndex((l) => /を支払え。$/.test(l));
      if (payNo >= 0) L.push(...provLine(payNo + 1));
      out.push({ title: '一部取消しの形', lines: L, note: '原判決を全体として書き直さず、変更する部分だけを取り消して自判する形です。「原判決を次のとおり変更する。」の形と結論は同じです。' });
    }

    // (2) 相殺の判断だけが変わる場合：控訴棄却とする見解
    const offs = inA.filter((a) => a.kind === 'change');
    if (!multiPair && offs.length && offs.every((a) => a.offsetOnly) && inA.every((a) => a.kind === 'change' || a.kind === 'maintain')) {
      const at = [...new Set(x.pairs.flatMap(appellantsOf))];
      out.push({
        title: '控訴棄却とする見解による形',
        lines: ['本件控訴を棄却する。', '控訴費用は' + (at.length ? at.map(lb).join('及び') : '〔控訴人〕') + 'の負担とする。'],
        note: '相殺の抗弁についての判断は判決の主文には示されず理由中にとどまるとして、主文の結論が同じなら控訴を棄却すべきとする見解（菊井＝村松）による形です。井上・民事控訴審〔第2版〕66〜67頁は、既判力の内容と範囲が異なり、取り消せば訴訟の総費用について裁判できる（67条2項）として、原判決を取り消して改めて判断する見解を正当としています。'
      });
    }

    // (3) 減縮・取下げ・交換的変更があるのに控訴費用のみとする場合：訴訟の総費用とする見解
    const lapsePair = !multiPair && x.pairs.length === 1 && x.pairs[0].cost === 'appeal' && x.pairs[0].lapse && !m.altCase;
    if (lapsePair) {
      const p = x.pairs[0];
      const ms = p.list.filter((a) => a.mode === 'merits' && a.kind !== 'lapsed' && (a.R || a.A));
      const ci = m.lines.findIndex(isCost);
      if (ci >= 0 && ms.length) {
        const L = m.lines.slice();
        const fake = ms.map((a) => Object.assign({}, a, { R: a.R || a.A }));
        // 減縮・取下げがあるときは、失効した部分を含めた負担の割合になるので、割合は〔○〕で示す
        const share = p.list.some((a) => a.reduceNote || a.kind === 'lapsed') ? 'これを〔○〕分し、その〔○〕を' + lb(p.pl) + 'の負担とし、その余を' + lb(p.df) + 'の負担とする。' : ratio(fake, lb(p.pl), lb(p.df));
        L.splice(ci, 1, m.totalCost('訴訟費用', share));
        out.push({
          title: '訴訟の総費用について裁判する見解による形',
          lines: L,
          note: '減縮部分も含めて訴訟費用の全部について審判すべきとする見解、交換的変更の新旧の訴えを連続するものとみて第1審以来の訴訟の総費用について裁判すべきとする見解（いずれも田中＝右田。井上・民事控訴審〔第2版〕255頁・261頁で紹介）による形です。提案する主文は、失効した部分の費用は73条の手続で処理されるとして、控訴費用（新訴に係る控訴費用）だけを裁判する形です。'
        });
      }
    }

    // (4) 失効・変更の旨の従来の書き方
    const oldLines = [];
    let changed = false;
    m.lines.forEach((l) => {
      let mm = l.match(/^なお、(原判決主文第.+?項)は、(.+?)により、「(.+)」と変更されている。$/);
      if (mm) { changed = true; oldLines.push(mm[1] + 'は、当審における' + mm[2].replace(/^.+?の(?=請求の減縮|訴えの)/, '') + 'により、次のとおり変更された。', '　' + mm[3]); return; }
      mm = l.match(/^なお、(.+?)は、(.+?)により、失効している。$/);
      if (mm) { changed = true; oldLines.push(mm[1] + 'は、当審における' + mm[2].replace(/^.+?の(?=請求の減縮|訴えの)/, '') + 'により失効した。'); return; }
      oldLines.push(l);
    });
    if (changed) out.push({
      title: '従来の書き方（「次のとおり変更された」「失効した」）',
      lines: oldLines,
      note: '請求の減縮・訴えの取下げ・交換的変更で第1審判決の全部又は一部が効力を失ったことを、「なお、…」とせずに主文の一項として示す書き方です。提案する主文は、井上・民事控訴審〔第2版〕113頁・139頁の主文例に倣った「なお、…と変更されている。」「なお、…失効している。」の形です。'
    });
    return out;
  }

  // ---------- 全体 ----------
  function evaluate(st) {
    if (!st.parties) st.parties = simpleParties(st.appellant || 'defendant', st.cross);
    const P = partyCtx(st);
    // 一部の交換的変更は、旧請求の減縮（一部取下げ）と、新請求の追加とに分けて扱う
    const work = st.claims.map((c) => (c.change && c.change.kind === 'pexchange' && c.type === 'money'
      ? Object.assign({}, c, { change: Object.assign({}, c.change, { kind: 'reduce' }), _via: 'pexchange' }) : c));
    st.claims.forEach((c) => {
      if (!(c.change && c.change.kind === 'pexchange' && c.type === 'money')) return;
      const n = Object.assign(newClaim(1, c.pl, c.df), { id: c.id + 'n', name: c.change.newName || '新請求', origin: 'added', claim1: c.change.newClaim || blankMoney(), court: Object.assign({ mode: 'merits', noFurther: false }, c.court2 || {}), _via: 'pexchange' });
      work.push(n);
    });
    const ccs = work.map((c) => claimCtx(c, P));
    const an = new Array(work.length);
    work.forEach((c, i) => { an[i] = analyzeClaim(c, ccs[i]); });
    const inAppealIds = new Set();
    an.forEach((a, i) => { if (ccs[i].inAppeal) { inAppealIds.add(a.pl); inAppealIds.add(a.df); } });
    const LB = labeler(st, P, inAppealIds);
    const caseNotes = [];
    if (ccs.some((cc) => cc.implied)) caseNotes.push({ level: 'info', msg: '被控訴人（第1審原告）が当審で請求を拡張・追加しています。判例は附帯控訴の方式による請求の拡張・追加を認めており、本アプリでは、附帯控訴の有無の入力にかかわらず、拡張・追加した請求について不服申立てがあるものとして判定しています（附帯控訴の方式・手数料の納付も確認してください）。', refs: ['s32_12_13', 's48_02_15', 'a293_1'] });
    if (st.transfer) caseNotes.push({ level: 'info', msg: '第1審の管轄違いを理由に原判決を取り消すので、事件を管轄裁判所（' + (st.transferCourt || '〔管轄裁判所〕') + '）に移送します（309条）。控訴審では第1審の管轄違いを主張できないのが原則ですが、専属管轄については主張できます（299条1項ただし書）。特許権等に関する訴えは東京地方裁判所又は大阪地方裁判所の専属管轄に属します（6条1項）。ただし、第1審が東京地方裁判所又は大阪地方裁判所で、他方の専属管轄に属するにすぎないときは、管轄違いを主張できません（299条2項）。移送するときは、訴訟物ごとの「控訴審の判断」は主文に使いません。', refs: ['a309', 'a299_1', 'a299_2', 'a6_1', 'a67_2', 'inoue@253頁'] });
    if (P.ps.some((p) => p.appeal === 'cross')) caseNotes.push({ level: 'info', msg: '附帯控訴は、控訴の取下げ又は不適法としての控訴の却下があったときは効力を失います（控訴の要件を備えるものは独立した控訴とみなされます）。', refs: ['a293_2'] });
    if (!P.ps.some((p) => p.appeal === 'appeal')) caseNotes.push({ level: 'error', msg: '控訴した当事者が設定されていません。', refs: [] });
    if (st.coType === 'similar') caseNotes.push({ level: 'info', msg: '類似必要的共同訴訟（複数の株主が共同して追行する株主代表訴訟など）で共同訴訟人の一部が上訴した場合、上訴をしなかった者は上訴人にはなりません。主文での呼称に注意してください。', refs: ['h12_07_07', 'a40_1'] });
    if (P.intervention) caseNotes.push({ level: 'info', msg: '独立当事者参加訴訟では、当事者の一人が控訴すると、上訴の相手方とされず自ら上訴もしなかった当事者は、控訴審で被控訴人の地位に立ちます。', refs: ['s50_03_13', 'a47_4'] });
    if (P.helpers.length) caseNotes.push({ level: 'info', msg: '補助参加人は上訴を提起できます（被参加人の訴訟行為と抵触するときは効力を有しません）。補助参加人の控訴・附帯控訴は被参加人のためのものとして扱い、被参加人を控訴人等と表示しています。補助参加によって生じた訴訟費用の負担（補助参加人と相手方との間）についても主文で裁判します。', refs: ['a45_1', 'a45_2', 'a66'] });
    if (st.coType === 'inherent') caseNotes.push({ level: 'info', msg: '固有必要的共同訴訟では、共同訴訟人の一人の控訴は全員の利益においてその効力を生じます。合一確定の要請に反する第1審判決は、上訴・附帯上訴のない当事者に関する部分も含めて、合一確定に必要な限度で変更できます。', refs: ['a40_1', 'h22_03_16'] });
    if (P.ps.filter((p) => p.side === 'D').length > 1 && st.coType === 'ordinary') caseNotes.push({ level: 'info', msg: '通常共同訴訟では、共同被告の一人の控訴は他の共同被告に影響しません（同時審判申出共同訴訟（41条）の場合は、各共同被告に係る控訴事件の弁論・裁判は併合されます）。', refs: ['a39_1', 'a41_3'] });
    const st2 = Object.assign({}, st, { _work: work });
    const model = buildModel(st2, an, P, LB);
    const all = an.flatMap((a) => a.notes).concat(caseNotes);
    const count = (lv) => all.filter((x) => x.level === lv).length;
    return { P: P, LB: LB, claims: an, caseNotes: caseNotes, model: model, summary: { error: count('error'), warn: count('warn') } };
  }

  function readFirstInstance(text) {
    const Pz = T.parseJudgment(text);
    const res = { claims: [], provisional: !!Pz.flags.provisional, flags: Pz.flags };
    const pays = Pz.payments.filter((p) => p.money);
    if (Pz.flags.dismissed && !pays.length) res.claims.push({ mode: 'dismiss' });
    else if (pays.length) pays.forEach((p) => res.claims.push({ mode: 'merits', p: p.money.p, r: p.money.r, s: p.money.s || '', full: !Pz.flags.restRejected, payor: p.payorL.name, payee: p.payeeL.name }));
    else if (Pz.flags.claimRejected) res.claims.push({ mode: 'merits', p: 0, r: null, s: '' });
    return res;
  }

  C.engine = { newClaim, newParty, simpleParties, defaultState, evaluate, readFirstInstance, vec, describe, describeNM, NM_CAT };

  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof window !== 'undefined' ? window : globalThis);
