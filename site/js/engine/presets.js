/*
 * Shubun304 — 典型パターン（判例の事案・実務で迷いやすい場面）
 *
 * 各パターンは、論点（group。選択肢の見出し）、入力（build）、期待される結果（expect）を持つ。
 *   form  : 提案する主文の型（maintain=控訴棄却 / change=変更・取消自判 / remand=差戻し / new=新請求のみ）
 *   has   : 提案する主文に含まれるべき文言
 *   lacks : 提案する主文に含まれてはならない文言
 *   altHas: 別の書き方（原判決を変更する形など）に含まれるべき文言
 *   altLacks: 別の書き方に含まれてはならない文言
 *   warns : true なら「注意」が出ること
 *   refs  : 結果に表示されるべき判例
 * テスト（tests/engine.mjs）は、全パターンについてこれを確かめる。
 */
(function (root) {
  'use strict';
  const C = (root.C304 = root.C304 || {});

  const D = '令和5年4月1日', DI = '2023-04-01';
  const intr = (y) => y + '及びこれに対する' + D + 'から支払済みまで年3パーセントの割合による金員';
  const M = (man) => man * 10000;

  // 金銭請求1件の状態を作る小道具
  function base(o) {
    const E = C.engine;
    const st = E.defaultState();
    st.parties = E.simpleParties(o.appellant || 'defendant', !!o.cross);
    st.firstText = o.firstText || '';
    st.remandCourt = o.remandCourt || '大阪地方裁判所';
    const c = st.claims[0];
    c.name = o.name || '貸金返還請求';
    c.claim1 = { p: M(o.claim), r: 3, s: o.claimS || DI };
    c.res1 = o.dismiss1 ? { mode: 'dismiss', p: null, r: null, s: '' } : { mode: 'merits', p: M(o.granted), r: 3, s: DI };
    c.court = Object.assign({ mode: 'merits', p: M(o.court != null ? o.court : o.granted), r: 3, s: DI, noFurther: false }, o.courtX || {});
    if (o.change) c.change = Object.assign({}, o.change);
    if (o.offset1) c.offset1 = true;
    return st;
  }


  // 複数当事者の状態を作る小道具
  //   parties: [['X','P','none'],['Y1','D','appeal'],['H','S','appeal','Y1'],...]
  //   claims : [{pl,df,name,claim,granted,court,type,act,res1,court,counter,origin,counterConsent,change,court2}]
  function multi(o) {
    const E = C.engine;
    const st = E.defaultState();
    st.parties = o.parties.map(([id, side, appeal, supports]) => ({ id: id, side: side, name: id, appeal: appeal, supports: supports || '' }));
    st.coType = o.coType || 'ordinary';
    st.claims = o.claims.map((x, i) => {
      const c = E.newClaim(i + 1, x.pl, x.df);
      c.name = x.name || c.name;
      c.type = x.type || 'money';
      c.act = x.act || '';
      c.counter = !!x.counter;
      if (x.origin) c.origin = x.origin;
      if (x.counterConsent) c.counterConsent = x.counterConsent;
      if (c.type === 'money') {
        c.claim1 = { p: M(x.claim), r: 3, s: DI };
        c.res1 = { mode: 'merits', p: M(x.granted || 0), r: 3, s: DI };
        c.court = { mode: 'merits', p: M(x.court != null ? x.court : x.granted), r: 3, s: DI, noFurther: false };
      } else {
        c.res1 = Object.assign({ mode: 'merits', cat: 'full', detail: '' }, x.res1 || {});
        c.court = Object.assign({ mode: 'merits', cat: 'full', detail: '', noFurther: false }, x.court || {});
      }
      if (x.change) c.change = Object.assign({ newName: '', newClaim: { p: null, r: null, s: '' } }, x.change);
      if (x.court2 != null) c.court2 = { mode: 'merits', p: M(x.court2), r: 3, s: DI };
      if (x.joint) c.joint = x.joint;
      if (x.caseName) c.caseName = x.caseName;
      if (x.offset) c.offset = Object.assign({ j1: 'none', amt1: null, j2: 'none', amt2: null }, x.offset);
      return c;
    });
    return st;
  }

  // 第1審判決の主文（例）を、入力された第1審判決から作る
  function firstText(st) {
    const T = C.text;
    const ps = st.parties.filter((p) => p.side !== 'S');
    const many = (side) => ps.filter((p) => p.side === side).length > 1;
    const multiCase = new Set(st.claims.map((c) => c.caseName || '')).size > 1;
    // 併合事件では「甲事件原告X」「乙事件被告Y」のように事件ごとの立場で表示する
    const labC = (id, c, asPl) => { const p = ps.find((q) => q.id === id); if (!p) return '〔当事者〕'; if (multiCase) return (c.caseName || '') + (asPl ? (c.counter ? '反訴原告' : '原告') : (c.counter ? '反訴被告' : '被告')) + p.name; if (c.counter && ps.length === 2) return asPl ? '反訴原告' : '反訴被告'; const r = { P: '原告', D: '被告', Z: '参加人' }[p.side]; return r + (many(p.side) || ps.length > 2 ? p.name : ''); };
    const lab = (id) => labC(id, {}, (ps.find((q) => q.id === id) || {}).side === 'P');
    const lines = [], payIdx = [];
    const rest = new Map();
    const cl = st.claims.filter((c) => c.origin !== 'added');
    cl.forEach((c) => {
      const key = c.pl + (c.counter ? '#c' : '');
      const keyC = key + (multiCase ? '@' + c.caseName : '');
      if (!rest.has(keyC)) rest.set(keyC, { x: c.pl, ctr: c.counter, c: c, pos: false, part: false, n: 0, ys: [] });
      const b = rest.get(keyC);
      const lab = (id) => labC(id, c, id === c.pl);
      if (c.res1.mode === 'dismiss') { lines.push(cl.length === 1 ? '本件訴えを却下する。' : '本件訴えのうち' + lab(c.pl) + 'の' + c.name + 'に係る部分を却下する。'); return; }
      b.n++; if (!b.ys.includes(lab(c.df))) b.ys.push(lab(c.df));
      if (c.type === 'money') {
        const g = Number(c.res1.p) || 0, q = Number(c.claim1.p) || 0;
        if (g > 0) {
          const intr = c.res1.s ? '及びこれに対する' + T.formatDate(c.res1.s) + 'から支払済みまで' + T.formatRate(c.res1.r) + 'の割合による金員' : '';
          lines.push(lab(c.df) + 'は、' + lab(c.pl) + 'に対し、' + T.formatYen(g) + intr + 'を支払え。'); payIdx.push(lines.length); b.pos = true;
        }
        if (g < q) b.part = true;
      } else {
        const act = c.act || '〔請求の内容〕';
        const end = /。$/.test(act) ? '' : '。';
        if (c.res1.cat === 'reject') { /* 棄却 */ }
        else {
          b.pos = true;
          if (c.res1.cat !== 'full') b.part = true;
          if (c.type === 'confirm') lines.push(act + (/確認する。?$/.test(act) ? '' : 'ことを確認する。'));
          else if (c.type === 'form') lines.push(act + end);
          else if (c.res1.cat === 'cond') lines.push(lab(c.df) + 'は、' + lab(c.pl) + 'から' + (c.res1.detail || '〔反対給付〕') + 'を受けるのと引換えに、' + lab(c.pl) + 'に対し、' + act + end);
          else lines.push(lab(c.df) + 'は、' + lab(c.pl) + 'に対し、' + act + (c.res1.cat === 'partial' && c.res1.detail ? '〔' + c.res1.detail + '〕' : '') + end);
        }
      }
    });
    rest.forEach((b) => {
      const nm = b.ctr ? '反訴請求' : '請求';
      const lx = labC(b.x, b.c, true);
      const toY = ps.length > 2 && !b.ctr && !multiCase ? lx + 'の' + b.ys.join('及び') + 'に対する' : lx + 'の';
      if (b.pos && b.part) lines.push(toY + 'その余の' + nm + 'を棄却する。');
      else if (!b.pos && b.n) lines.push(toY + nm + (b.n > 1 ? 'をいずれも' : 'を') + '棄却する。');
    });
    // 訴訟費用
    const counter = cl.some((c) => c.counter);
    const money1 = cl.length === 1 && cl[0].type === 'money' && cl[0].res1.mode !== 'dismiss' ? cl[0] : null;
    const allWin = cl.every((c) => c.res1.mode !== 'dismiss' && (c.type === 'money' ? Number(c.res1.p) >= Number(c.claim1.p) && Number(c.claim1.p) > 0 : c.res1.cat === 'full'));
    const allLose = cl.every((c) => c.res1.mode === 'dismiss' || (c.type === 'money' ? !Number(c.res1.p) : c.res1.cat === 'reject'));
    const head = '訴訟費用は、' + (multiCase ? [...new Set(cl.map((c) => c.caseName).filter(Boolean))].join('・') + 'を通じ、' : '') + (counter ? '本訴反訴を通じ、' : '');
    if (ps.length === 2 && !counter && !multiCase && allWin) lines.push('訴訟費用は' + lab(cl[0].df) + 'の負担とする。');
    else if (ps.length === 2 && !counter && !multiCase && allLose) lines.push('訴訟費用は' + lab(cl[0].pl) + 'の負担とする。');
    else if (money1 && ps.length === 2) {
      const q = Number(money1.claim1.p), g = Number(money1.res1.p);
      let den = 10, num = Math.round((q - g) / q * 10);
      const gcd = (a, b) => (b ? gcd(b, a % b) : a);
      const k = gcd(num, den); num /= k; den /= k;
      lines.push('訴訟費用は、これを' + den + '分し、その' + num + 'を' + lab(money1.pl) + 'の負担とし、その余を' + lab(money1.df) + 'の負担とする。');
    } else lines.push(head + '〔当事者ごとの負担の割合〕とする。');
    if (st.parties.some((p) => p.side === 'S')) lines.push('補助参加によって生じた訴訟費用は、〔補助参加人又は相手方〕の負担とする。');
    if (payIdx.length) lines.push('この判決は、第' + payIdx.join('項及び第') + '項に限り、仮に執行することができる。');
    return lines.map((l, i) => (i + 1) + '　' + l).join('\n');
  }

  C.PRESETS = [
    {
      id: 'p01', group: '基本の型（控訴棄却・変更）', title: '被告控訴・控訴審も第1審と同じ結論 → 控訴棄却',
      desc: '請求500万円のうち300万円を認容した第1審判決に被告が控訴。控訴審も300万円が相当と判断。',
      build: () => base({ claim: 500, granted: 300, court: 300, firstText: '1　被告は、原告に対し、' + intr('300万円') + 'を支払え。\n2　原告のその余の請求を棄却する。\n3　訴訟費用は、これを5分し、その2を原告の負担とし、その余を被告の負担とする。\n4　この判決は、第1項に限り、仮に執行することができる。' }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '控訴費用は控訴人の負担とする。'] }
    },
    {
      id: 'p02', group: '基本の型（控訴棄却・変更）', title: '被告控訴・控訴審は減額が相当 → 原判決を変更',
      desc: '第1審300万円認容（請求500万円）に被告が控訴。控訴審は200万円が相当と判断。',
      build: () => base({ claim: 500, granted: 300, court: 200 }),
      expect: { form: 'change', has: ['原判決を次のとおり変更する。', '控訴人は、被控訴人に対し、200万円及びこれに対する令和5年4月1日から支払済みまで年3パーセントの割合による金員を支払え。', '被控訴人のその余の請求を棄却する。', '訴訟費用は、第1、2審を通じて'], altHas: ['原判決中、控訴人に対し200万円', 'を超えて支払を命じた部分を取り消す。', '前項の取消部分に係る被控訴人の請求を棄却する。', '控訴人のその余の控訴を棄却する。'] }
    },
    {
      id: 'p03', group: '基本の型（控訴棄却・変更）', title: '原告控訴・控訴審は増額が相当 → 原判決を変更',
      desc: '第1審300万円認容（請求500万円）に原告が控訴。控訴審は400万円が相当と判断。',
      build: () => base({ appellant: 'plaintiff', claim: 500, granted: 300, court: 400 }),
      expect: { form: 'change', has: ['被控訴人は、控訴人に対し、400万円', '控訴人のその余の請求を棄却する。', '訴訟費用は、第1、2審を通じて'], altHas: ['原判決中控訴人敗訴部分のうち100万円', '被控訴人は、控訴人に対し、100万円', '控訴人のその余の控訴を棄却する。'] }
    },
    {
      id: 'p04', group: '基本の型（控訴棄却・変更）', title: '被告控訴・原告附帯控訴・いずれも理由なし → 控訴・附帯控訴をいずれも棄却',
      desc: '第1審300万円認容に被告が控訴、原告が附帯控訴（500万円まで）。控訴審はいずれも理由がないと判断。',
      build: () => base({ cross: true, claim: 500, granted: 300, court: 300 }),
      expect: { form: 'maintain', has: ['本件控訴及び本件附帯控訴をいずれも棄却する。', '附帯控訴費用は被控訴人の負担とする。'] }
    },
    {
      id: 'p05', group: '不利益変更禁止（304条）', title: '被告のみ控訴・控訴審は第1審より高い額が相当と判断 → 不服申立ての限度で控訴棄却（不利益変更禁止）',
      desc: '第1審300万円認容、被告のみ控訴、原告は附帯控訴なし。控訴審は400万円が相当と判断した。被告の不服申立ての限度を超えて増額できないので、第1審判決を維持する。',
      build: () => base({ claim: 500, granted: 300, court: 400 }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。'], lacks: ['400万円'], refs: [] }
    },
    {
      id: 'p06', group: '不利益変更禁止（304条）', title: '被告のみ控訴・控訴審は遅延損害金の起算日を早めるべきと判断 → 控訴棄却（不利益変更禁止）',
      desc: '原告は令和4年4月1日からの遅延損害金を請求したが、第1審は300万円と令和5年4月1日からの遅延損害金を認容。被告のみ控訴。控訴審は起算日を令和4年4月1日とすべきと考えた。起算日の前倒しも控訴人に不利益なので、第1審判決を維持する。',
      build: () => base({ claim: 500, claimS: '2022-04-01', granted: 300, court: 300, courtX: { s: '2022-04-01' } }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。'], lacks: ['令和4年'] }
    },
    {
      id: 'p07', group: '不利益変更禁止（304条）', title: '原告のみ控訴・控訴審は第1審より低い額が相当と判断 → 控訴棄却（不利益変更禁止）',
      desc: '第1審300万円認容に原告のみが控訴（500万円全額を求める）。被告は附帯控訴をしていない。控訴審は200万円が相当と考えた。原告に不利益な減額はできないので、第1審判決を維持する。',
      build: () => base({ appellant: 'plaintiff', claim: 500, granted: 300, court: 200 }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。'], lacks: ['200万円'] }
    },
    {
      id: 'p08', group: '請求の拡張と附帯控訴', title: '原告控訴・当審で請求を拡張・一部認容 → 原判決を変更',
      desc: '請求300万円のうち100万円を認容した第1審判決に原告が控訴し、当審で500万円に拡張。控訴審は350万円が相当と判断。',
      build: () => base({ appellant: 'plaintiff', claim: 300, granted: 100, court: 350, change: { kind: 'expand', claim: { p: M(500), r: 3, s: DI } } }),
      expect: { form: 'change', has: ['被控訴人は、控訴人に対し、350万円', '控訴人のその余の請求（当審における拡張請求を含む。）を棄却する。'] }
    },
    {
      id: 'p09', group: '請求の拡張と附帯控訴', title: '全部認容・被告控訴・原告が附帯控訴で拡張・拡張部分も認容 → 控訴棄却＋附帯控訴に基づく給付',
      desc: '第1審は請求300万円を全部認容。被告控訴、原告は当審で400万円に拡張（附帯控訴の方式による拡張）。控訴審は400万円全部を相当と判断。控訴については控訴棄却と控訴費用、附帯控訴については拡張部分の給付と附帯控訴費用を定めた（井上・民事控訴審〔第2版〕122頁の主文例4の形）。',
      build: () => base({ claim: 300, granted: 300, court: 400, change: { kind: 'expand', claim: { p: M(400), r: 3, s: DI } } }),
      expect: { form: 'maintain', has: ['本件控訴について', '本件控訴を棄却する。', '本件附帯控訴について', '控訴人は、被控訴人に対し、100万円', '附帯控訴費用は、控訴人の負担とする。'], altHas: ['被控訴人の附帯控訴に基づき、控訴人は、被控訴人に対し、100万円', '当審における訴訟費用は、すべて控訴人の負担とする。', '原判決主文第1項を次のとおり変更する。', '控訴人は、被控訴人に対し、400万円'], altLacks: ['第1、2審'], refs: ['s32_12_13'] }
    },
    {
      id: 'p10', group: '請求の拡張と附帯控訴', title: '全部認容・被告控訴・原告が附帯控訴で拡張・拡張部分の一部を認容 → 控訴棄却＋附帯控訴に基づく給付＋その余の拡張請求の棄却',
      desc: '第1審は請求300万円を全部認容。被告控訴、原告は当審で400万円に拡張（附帯控訴の方式による拡張）。控訴審は350万円を相当と判断。控訴は棄却し、附帯控訴については超過部分50万円の給付と、その余の拡張請求の棄却、附帯控訴費用の負担を定める（井上・民事控訴審〔第2版〕122頁の主文例3・4を組み合わせた形）。',
      build: () => base({ claim: 300, granted: 300, court: 350, change: { kind: 'expand', claim: { p: M(400), r: 3, s: DI } } }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '本件附帯控訴について', '控訴人は、被控訴人に対し、50万円及びこれに対する令和5年4月1日から支払済みまで年3パーセントの割合による金員を支払え。', '本件附帯控訴に基づくその余の拡張請求を棄却する。', '附帯控訴費用は、これを〔○〕分し'], lacks: ['被控訴人のその余の拡張請求', '原判決を次のとおり変更する。'], altHas: ['被控訴人の附帯控訴に基づくその余の拡張請求を棄却する。', '控訴費用は控訴人の負担とし、附帯控訴費用は、これを〔○〕分し', '原判決主文第1項を次のとおり変更する。', '控訴人は、被控訴人に対し、350万円'], altLacks: ['第1、2審'] }
    },
    {
      id: 'p11', group: '請求の拡張と附帯控訴', title: '一部認容・被告控訴・原告が附帯控訴して拡張・控訴審は減額 → 本件控訴に基づき変更＋附帯控訴の棄却＋拡張請求の棄却',
      desc: '請求500万円のうち300万円を認容した第1審判決に被告が控訴し、原告は附帯控訴をした上で請求を600万円に拡張した。控訴審は200万円を相当と判断。被告の控訴に理由があり、原告の附帯控訴（拡張請求を含む）には理由がないので、「本件控訴に基づき、原判決を次のとおり変更する。」「本件附帯控訴を棄却する。」「本件附帯控訴に基づく被控訴人の拡張請求を棄却する。」とする（東京高判平成30年1月30日〔平成28年（ネ）第3276号、平成29年（ネ）第1125号〕の主文の形）。当審で仮執行宣言の申立てがあり、減額して変更した給付条項に仮執行宣言を付ける。',
      build: () => { const st = base({ claim: 500, granted: 300, court: 200, cross: true, change: { kind: 'expand', claim: { p: M(600), r: 3, s: DI } } }); st.provisionalMotion = true; return st; },
      expect: { form: 'change', has: ['本件控訴に基づき、原判決を次のとおり変更する。', '控訴人は、被控訴人に対し、200万円及びこれに対する令和5年4月1日から支払済みまで年3パーセントの割合による金員を支払え。', '被控訴人のその余の請求を棄却する。', '本件附帯控訴を棄却する。', '本件附帯控訴に基づく被控訴人の拡張請求を棄却する。', '訴訟費用は、第1、2審を通じて', 'この判決は、第1項(1)に限り、仮に執行することができる。'], lacks: ['（当審における拡張請求を含む。）', '（控訴費用、附帯控訴費用を含む。）'] }
    },
    {
      id: 'p12', group: '請求の拡張と附帯控訴', title: '一部認容・被告控訴・原告附帯控訴・控訴審は増額 → 本件附帯控訴に基づき変更＋控訴の棄却',
      desc: '請求500万円のうち300万円を認容した第1審判決に被告が控訴し、原告が附帯控訴をした。控訴審は400万円を相当と判断。原告の附帯控訴に理由があり、被告の控訴には理由がないので、「本件附帯控訴に基づき、原判決を次のとおり変更する。」「本件控訴を棄却する。」とする。',
      build: () => base({ claim: 500, granted: 300, court: 400, cross: true }),
      expect: { form: 'change', has: ['本件附帯控訴に基づき、原判決を次のとおり変更する。', '控訴人は、被控訴人に対し、400万円', '被控訴人のその余の請求を棄却する。', '本件控訴を棄却する。'], lacks: ['本件附帯控訴を棄却する。'], altHas: ['被控訴人のその余の附帯控訴を棄却する。', '本件控訴を棄却する。'] }
    },
    {
      id: 'p13', group: '請求の減縮・訴えの取下げ', title: '当審で請求を減縮（500万円→250万円）・第1審の認容額（300万円）を下回る → 控訴棄却＋「なお、…と変更されている」',
      desc: '請求500万円のうち300万円を認容した第1審判決に被告が控訴。原告は当審で請求を250万円に減縮。控訴審は250万円を相当と判断。',
      build: () => base({ claim: 500, granted: 300, court: 250, change: { kind: 'reduce', claim: { p: M(250), r: 3, s: DI } } }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', 'なお、原判決主文第1項は、被控訴人の請求の減縮により、「控訴人は、被控訴人に対し、250万円', 'と変更されている。', '控訴費用は控訴人の負担とする。'], lacks: ['第1、2審'], altHas: ['訴訟費用は、第1、2審を通じてこれを〔○〕分し', '原判決主文第1項は、当審における請求の減縮により、次のとおり変更された。'] }
    },
    {
      id: 'p14', group: '請求の減縮・訴えの取下げ', title: '100万円の請求を80万円に減縮し、80万円を認容 → 控訴棄却＋控訴費用のみ',
      desc: '請求100万円を全部認容した第1審判決に被告が控訴。原告は当審で請求を80万円に減縮し、控訴審は80万円を相当と判断。原審の判断を正当として控訴を棄却するので、訴訟費用は控訴費用だけを裁判し、第1審の訴訟費用の裁判は維持される。',
      build: () => base({ claim: 100, granted: 100, court: 80, change: { kind: 'reduce', claim: { p: M(80), r: 3, s: DI } } }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '「控訴人は、被控訴人に対し、80万円', '控訴費用は控訴人の負担とする。'], lacks: ['第1、2審'] }
    },
    {
      id: 'p15', group: '請求の減縮・訴えの取下げ', title: '併合請求の一方を当審で取り下げた → 控訴棄却＋控訴費用＋「なお、…失効している」',
      desc: '貸金（500万円中300万円認容）と損害賠償（100万円認容）を認容した第1審判決に被告が控訴。原告は当審で損害賠償請求の訴えを取り下げた。貸金について控訴棄却。',
      build: () => {
        const st = base({ claim: 500, granted: 300, court: 300 });
        const c2 = C.engine.newClaim(2);
        c2.name = '損害賠償請求'; c2.claim1 = { p: M(100), r: 3, s: DI }; c2.res1 = { mode: 'merits', p: M(100), r: 3, s: DI };
        c2.change = { kind: 'withdraw', claim: { p: null, r: null, s: '' } };
        st.claims.push(c2);
        return st;
      },
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '控訴費用は控訴人の負担とする。', 'なお、原判決中損害賠償請求に関する部分は、被控訴人の訴えの取下げにより、失効している。'], lacks: ['第1、2審'], altHas: ['訴訟費用は、第1、2審を通じてこれを〔○〕分し', '原判決中損害賠償請求に関する部分は、当審における訴えの取下げにより失効した。'] }
    },
    {
      id: 'p16', group: '訴えの交換的変更', title: '訴えの交換的変更（全部） → 新請求の判断＋控訴費用＋「なお、原判決は、…失効している」',
      desc: '第1審は貸金300万円を全部認容。被告控訴後、原告は当審で不当利得返還請求200万円に交換的に変更し、控訴審は200万円を相当と判断。旧請求に関する第1審判決は失効しているので、控訴棄却・取消し・変更の対象はない。訴訟費用は新訴に係る控訴費用について裁判する（総費用とする反対説あり）。',
      build: () => {
        const st = base({ claim: 300, granted: 300, change: { kind: 'exchange', claim: { p: M(200), r: 3, s: DI } }, court: 200 });
        st.claims[0].name = '貸金返還請求→不当利得返還請求';
        return st;
      },
      expect: { form: 'new', has: ['控訴人は、被控訴人に対し、200万円', '控訴費用は控訴人の負担とする。', 'なお、原判決は、被控訴人の訴えの交換的変更により、失効している。'], lacks: ['本件控訴を棄却', '原判決を取り消す', '第1、2審'], refs: ['s41_01_21'], altHas: ['訴訟費用は第1、2審とも控訴人の負担とする。', '原判決は、当審における訴えの交換的変更により失効した。'] }
    },
    {
      id: 'p17', group: '訴えの交換的変更', title: '訴えの一部の交換的変更 → 控訴棄却＋変更されている旨＋新請求の判断',
      desc: '貸金500万円の請求のうち300万円を認容した第1審判決に被告が控訴。原告は当審で、貸金請求を200万円に減らし、その分を不当利得返還請求300万円に交換的に変更した（一部の交換的変更）。控訴審は貸金200万円・不当利得100万円が相当と判断。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y', 'D', 'appeal']], claims: [{ pl: 'X', df: 'Y', name: '貸金返還請求', claim: 500, granted: 300, court: 200, change: { kind: 'pexchange', claim: { p: M(200), r: 3, s: DI }, newName: '不当利得返還請求', newClaim: { p: M(300), r: 3, s: DI } }, court2: 100 }] }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '訴えの交換的変更（旧請求の一部の取下げ）により、「控訴人は、被控訴人に対し、200万円', '控訴人は、被控訴人に対し、100万円', '被控訴人の当審における不当利得返還請求に係るその余の請求を棄却する。'] }
    },
    {
      id: 'p18', group: '予備的併合・相殺の抗弁', title: '予備的併合：被告のみ控訴・控訴審は主位的請求に理由ありと考えた → 主位的請求は審判の対象外（最判昭和58年3月22日）',
      desc: '主位的請求を棄却し予備的請求を認容した第1審判決に被告のみが控訴。原告は控訴も附帯控訴もしない。控訴審は主位的請求に理由があり予備的請求に理由がないと考えた。主位的請求は控訴審の審判の対象とならないので、主位的請求を認容することはできない。',
      build: () => {
        const st = base({ claim: 500, granted: 0, court: 500 });
        const E = C.engine;
        const c1 = st.claims[0];
        c1.name = '主位的請求（売買代金）'; c1.role = 'primary'; c1.claim1 = { p: M(500), r: null, s: '' }; c1.res1 = { mode: 'merits', p: 0, r: null, s: '' }; c1.court = { mode: 'merits', p: M(500), r: null, s: '' };
        const c2 = E.newClaim(2);
        c2.name = '予備的請求（不当利得）'; c2.role = 'secondary'; c2.claim1 = { p: M(500), r: null, s: '' }; c2.res1 = { mode: 'merits', p: M(500), r: null, s: '' }; c2.court = { mode: 'merits', p: 0, r: null, s: '' };
        st.claims.push(c2);
        return st;
      },
      expect: { form: 'change', has: ['原判決を次のとおり変更する。', '棄却する。'], lacks: ['500万円'], refs: ['s58_03_22'] }
    },
    {
      id: 'p19', group: '予備的併合・相殺の抗弁', title: '相殺の抗弁で棄却・原告のみ控訴・控訴審は訴求債権の不存在と判断 → 控訴棄却（最判昭和61年9月4日）',
      desc: '訴求債権の存在を認めつつ相殺の抗弁を容れて請求を棄却した第1審判決に原告のみが控訴。控訴審は訴求債権がそもそも存在しないと判断し、取消し・自判の案を作った。',
      tweak: (st) => { st.claims[0].offset = { j1: 'accepted', amt1: M(300), j2: 'none', amt2: null }; return st; },
      build: () => base({ appellant: 'plaintiff', claim: 300, granted: 0, court: 0 }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。'], refs: ['s61_09_04'] }
    },
    {
      id: 'p20', group: '予備的併合・相殺の抗弁', title: '相殺の抗弁で棄却・被告が控訴・控訴審は訴求債権の不存在と判断 → 原判決を変更して請求棄却（相殺の判断だけが変わる）',
      desc: '訴求債権（300万円）の存在を認めつつ、被告の相殺の抗弁（自働債権300万円）を容れて請求を棄却した第1審判決に、被告が控訴（自働債権を失わないよう、訴求債権の不存在による棄却を求める）。控訴審は訴求債権が存在しないと判断。主文の結論（請求棄却）は同じだが、相殺の判断の既判力の範囲が変わる。',
      build: () => base({ claim: 300, granted: 0, court: 0 }),
      tweak: (st) => { st.claims[0].offset = { j1: 'accepted', amt1: M(300), j2: 'none', amt2: null }; return st; },
      expect: { form: 'change', has: ['原判決を次のとおり変更する。', '被控訴人の請求を棄却する。', '訴訟費用は第1、2審とも被控訴人の負担とする。'], altHas: ['本件控訴を棄却する。', '控訴費用は控訴人の負担とする。'] }
    },
    {
      id: 'p21', group: '訴え却下・差戻し・移送', title: '訴え却下の第1審判決・原告控訴・訴えは適法 → 取消し・差戻し',
      desc: '第1審は訴えを却下。原告が控訴し、控訴審は訴えを適法と判断。更に弁論をする必要がある。',
      build: () => base({ appellant: 'plaintiff', claim: 300, dismiss1: true, court: 200 }),
      expect: { form: 'remand', has: ['原判決を取り消す。', '本件を大阪地方裁判所に差し戻す。'], lacks: ['費用'] }
    },
    {
      id: 'p22', group: '訴え却下・差戻し・移送', title: '特許権侵害訴訟を専属管轄のない地方裁判所が判断 → 取り消して大阪地方裁判所に移送（専属管轄違い）',
      desc: '特許権侵害に基づく損害賠償請求（1000万円）について、神戸地方裁判所が500万円を認容した。被告が大阪高等裁判所に控訴し、専属管轄違い（民訴法6条1項2号により大阪地方裁判所の専属管轄）を主張した。控訴審は、管轄違いを理由に原判決を取り消し、事件を大阪地方裁判所に移送する（309条）。移送の判決では訴訟費用の裁判をしない。',
      build: () => { const st = base({ name: '特許権侵害に基づく損害賠償請求', claim: 1000, granted: 500, court: 500 }); st.transfer = true; st.transferCourt = '大阪地方裁判所'; return st; },
      expect: { form: 'transfer', has: ['原判決を取り消す。', '本件を大阪地方裁判所に移送する。'], lacks: ['費用', '控訴を棄却'], refs: ['a309', 'a299_1', 'a6_1'] }
    },
    {
      id: 'p23', group: '共同訴訟・参加', title: '共同被告の一人だけが控訴 → その被告に関する部分だけを変更（通常共同訴訟）',
      desc: '原告Xの被告Y1に対する請求（300万円認容）と被告Y2に対する請求（200万円認容）。Y1だけが控訴し、控訴審はY1の支払額を100万円とすべきと判断。Y2に関する部分は控訴されず確定している。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y1', 'D', 'appeal'], ['Y2', 'D', 'none']], claims: [{ pl: 'X', df: 'Y1', name: '貸金返還請求', claim: 300, granted: 300, court: 100 }, { pl: 'X', df: 'Y2', name: '保証債務履行請求', claim: 200, granted: 200 }] }),
      expect: { form: 'change', has: ['原判決中控訴人に関する部分を次のとおり変更する。', '被控訴人と控訴人との間の訴訟費用は'], lacks: ['原判決を次のとおり変更する。'] }
    },
    {
      id: 'p24', group: '共同訴訟・参加', title: '共同被告がそれぞれ控訴・一方は棄却、一方は変更',
      desc: '原告Xの被告Y1に対する請求（300万円認容）と被告Y2に対する請求（200万円認容）に、Y1・Y2がそれぞれ控訴。控訴審はY1の控訴は理由がなく、Y2の支払額は100万円とすべきと判断。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y1', 'D', 'appeal'], ['Y2', 'D', 'appeal']], claims: [{ pl: 'X', df: 'Y1', name: '貸金返還請求', claim: 300, granted: 300, court: 300 }, { pl: 'X', df: 'Y2', name: '保証債務履行請求', claim: 200, granted: 200, court: 100 }] }),
      expect: { form: 'change', has: ['控訴人Y1の控訴を棄却する。', '原判決中控訴人Y2に関する部分を次のとおり変更する。', '被控訴人と控訴人Y1との間の控訴費用は', '被控訴人と控訴人Y2との間の訴訟費用は、第1、2審を通じて'] }
    },
    {
      id: 'p25', group: '共同訴訟・参加', title: '固有必要的共同訴訟：合一確定のため、控訴しない被告の部分も変更（最判平成22年3月16日）',
      desc: '共同被告Y1・Y2に対する抹消登記手続請求（固有必要的共同訴訟）で、第1審はY1に対する請求を認容し、Y2に対する請求を棄却した。Y1のみが控訴。控訴審はY1・Y2のいずれに対する請求にも理由があると判断。',
      build: () => {
        const st = multi({ coType: 'inherent', parties: [['X', 'P', 'none'], ['Y1', 'D', 'appeal'], ['Y2', 'D', 'none']], claims: [
          { pl: 'X', df: 'Y1', name: '抹消登記手続請求', type: 'deliver', act: '別紙物件目録記載の土地について、別紙登記目録記載の所有権移転登記の抹消登記手続をせよ', res1: { cat: 'full' }, court: { cat: 'full' } },
          { pl: 'X', df: 'Y2', name: '抹消登記手続請求', type: 'deliver', act: '別紙物件目録記載の土地について、別紙登記目録記載の所有権移転登記の抹消登記手続をせよ', res1: { cat: 'reject' }, court: { cat: 'full' } }] });
        return st;
      },
      expect: { form: 'change', has: ['原判決中控訴人Y2に関する部分を次のとおり変更する。'], refs: ['h22_03_16'] }
    },
    {
      id: 'p26', group: '共同訴訟・参加', title: '独立当事者参加：参加人のみ控訴、合一確定のため全体を変更（最判昭和48年7月20日）',
      desc: '原告Xが被告Yに債権500万円の支払を求め、参加人Zが、債権は自分に帰属するとして、Xに対し債権の確認を、Yに対し支払を求めた（独立当事者参加）。第1審はXの請求を認容し、Zの請求をいずれも棄却。Zのみが控訴し、控訴審は債権はZに帰属すると判断。',
      build: () => multi({ coType: 'intervention', parties: [['X', 'P', 'none'], ['Y', 'D', 'none'], ['Z', 'Z', 'appeal']], claims: [
        { pl: 'X', df: 'Y', name: '債権の支払請求', claim: 500, granted: 500, court: 0 },
        { pl: 'Z', df: 'Y', name: '債権の支払請求（参加）', claim: 500, granted: 0, court: 500 },
        { pl: 'Z', df: 'X', name: '債権の確認請求（参加）', type: 'confirm', act: '控訴人と被控訴人Xとの間において、控訴人が別紙債権目録記載の債権を有する', res1: { cat: 'reject' }, court: { cat: 'full' } }] }),
      expect: { form: 'change', has: ['原判決を次のとおり変更する。', '被控訴人Xの被控訴人Yに対する請求を棄却する。', '参加によって生じた費用を含む。'], refs: ['s48_07_20'] }
    },
    {
      id: 'p27', group: '共同訴訟・参加', title: '補助参加人だけが控訴・理由なし → 控訴棄却＋補助参加によって生じた費用の裁判',
      desc: '被告Yの補助参加人Hだけが控訴した（Y自身は控訴していない）。控訴審は第1審と同じ結論。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y', 'D', 'none'], ['H', 'S', 'appeal', 'Y']], claims: [{ pl: 'X', df: 'Y', name: '貸金返還請求', claim: 300, granted: 300, court: 300 }] }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '補助参加によって生じた控訴費用は控訴人補助参加人の負担とする。'] }
    },
    {
      id: 'p28', group: '反訴・併合事件', title: '本訴と反訴：反訴だけ一部認容に変更',
      desc: '原告Xの貸金請求（本訴）300万円を全部認容し、被告Yの損害賠償請求（反訴）200万円を棄却した第1審判決に、Yが本訴・反訴とも控訴。控訴審は本訴は第1審のとおり、反訴は50万円の限度で理由があると判断。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y', 'D', 'appeal']], claims: [{ pl: 'X', df: 'Y', name: '貸金返還請求（本訴）', claim: 300, granted: 300, court: 300 }, { pl: 'Y', df: 'X', name: '損害賠償請求（反訴）', counter: true, claim: 200, granted: 0, court: 50 }] }),
      expect: { form: 'change', has: ['被控訴人は、控訴人に対し、50万円', '控訴人のその余の反訴請求を棄却する。', '本訴反訴を通じ'] }
    },
    {
      id: 'p29', group: '反訴・併合事件', title: '当審での反訴に相手方の同意がない → 控訴棄却＋反訴の却下',
      desc: '原告Xの貸金請求300万円を全部認容した第1審判決に被告Yが控訴し、当審で反訴（損害賠償100万円）を提起したが、Xは同意せず、異議を述べている。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y', 'D', 'appeal']], claims: [{ pl: 'X', df: 'Y', name: '貸金返還請求', claim: 300, granted: 300, court: 300 }, { pl: 'Y', df: 'X', name: '損害賠償請求（当審反訴）', counter: true, origin: 'added', counterConsent: 'no', claim: 100, court: 100 }] }),
      expect: { form: 'maintain', has: ['本件控訴を棄却する。', '控訴人の当審における反訴を却下する。', '当審における訴訟費用はすべて控訴人の負担とする。'] }
    },
    {
      id: 'p30', group: '反訴・併合事件', title: '併合事件（甲事件・乙事件）で当事者の立場が事件ごとに逆・双方控訴',
      desc: '甲事件（XがYに貸金300万円を請求）と乙事件（YがXに損害賠償200万円を請求。別訴を併合）。第1審は甲事件で200万円を認容し、乙事件の請求を棄却した。Xは甲事件について、Yは乙事件について控訴した。控訴審は甲事件は第1審のとおり、乙事件は50万円の限度で理由があると判断。',
      build: () => multi({ parties: [['X', 'P', 'appeal'], ['Y', 'D', 'appeal']], claims: [
        { pl: 'X', df: 'Y', caseName: '甲事件', name: '貸金返還請求', claim: 300, granted: 200, court: 200 },
        { pl: 'Y', df: 'X', caseName: '乙事件', name: '損害賠償請求', claim: 200, granted: 0, court: 50 }] }),
      expect: { form: 'change', has: ['控訴人兼被控訴人Yは、控訴人兼被控訴人Xに対し、200万円', '甲事件に係るその余の請求を棄却する。', '甲事件・乙事件を通じ'] }
    },
    {
      id: 'p31', group: '金銭以外の請求', title: '建物明渡し：無条件認容を引換給付に変更',
      desc: '第1審は建物の明渡しを無条件で認容。被告が控訴し、控訴審は立退料200万円の支払と引換えに明渡しを命じるのが相当と判断。',
      build: () => multi({ parties: [['X', 'P', 'none'], ['Y', 'D', 'appeal']], claims: [{ pl: 'X', df: 'Y', name: '建物明渡請求', type: 'deliver', act: '別紙物件目録記載の建物を明け渡せ', res1: { cat: 'full' }, court: { cat: 'cond', detail: '200万円の支払' } }] }),
      expect: { form: 'change', has: ['200万円の支払を受けるのと引換えに', '被控訴人のその余の請求を棄却する。'] }
    },
    {
      id: 'p32', group: '金銭以外の請求', title: '建物明渡し：原告のみ控訴・立退料の増額（不利益変更かどうかは注意として表示）',
      desc: '第1審は立退料200万円の支払との引換給付を命じた。原告のみが無条件の明渡しを求めて控訴。控訴審は立退料300万円との引換えが相当と考えた。不利益変更かどうかは実質判断を伴うので、注意にとどめる。',
      build: () => multi({ parties: [['X', 'P', 'appeal'], ['Y', 'D', 'none']], claims: [{ pl: 'X', df: 'Y', name: '建物明渡請求', type: 'deliver', act: '別紙物件目録記載の建物を明け渡せ', res1: { cat: 'cond', detail: '200万円の支払' }, court: { cat: 'cond', detail: '300万円の支払' } }] }),
      expect: { form: 'change', has: ['300万円の支払を受けるのと引換えに'], warns: true }
    }
  ];

  // すべてのパターンに第1審判決の主文（例）を付ける
  C.PRESETS.forEach((p) => {
    const b = p.build;
    p.build = () => { let st = b(); if (p.tweak) st = p.tweak(st); if (!st.firstText) st.firstText = firstText(st); return st; };
  });
  C.firstText = firstText;
})(typeof window !== 'undefined' ? window : globalThis);
