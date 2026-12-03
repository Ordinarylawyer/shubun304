/*
 * Shubun304 — 画面（入力・結果表示）
 * 入力欄の文字入力では結果だけを描き直し、選択肢の切替え・訴訟物の追加削除では入力欄も描き直す。
 */
(function () {
  'use strict';
  const C = window.C304;
  const E = C.engine, T = C.text;
  let state = E.defaultState();

  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 入力値の変換 ----------
  function parseAmount(s) {
    const t = T.norm(s);
    if (!t) return null;
    if (/^\d[\d,]*$/.test(t)) return Number(t.replace(/,/g, ''));
    const y = T.parseYen(/円$/.test(t) ? t : t + '円');
    return y ? y.value : NaN;
  }
  function showAmount(v) { return v == null || v === '' ? '' : T.formatYen(v).replace(/円$/, ''); }
  function parseDateInput(s) {
    const t = T.norm(s);
    if (!t) return '';
    const d = T.parseDates(t);
    if (d.length) return d[0].value;
    let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = t.match(/^([RHSrhs])(\d{1,2})[./](\d{1,2})[./](\d{1,2})$/);
    if (m) { const y = { R: 2018, H: 1988, S: 1925 }[m[1].toUpperCase()] + Number(m[2]); return y + '-' + m[3].padStart(2, '0') + '-' + m[4].padStart(2, '0'); }
    return 'invalid';
  }
  const getPath = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  function setPath(o, path, v) {
    const ks = path.split('.');
    const last = ks.pop();
    const t = ks.reduce((a, k) => a[k], o);
    t[last] = v;
  }

  // ---------- 部品 ----------
  const radios = (path, opts, cur) => '<div class="opts">' + opts.map(([v, l]) => '<label class="opt"><input type="radio" name="' + esc(path) + '" data-k="' + esc(path) + '" data-t="str" value="' + esc(v) + '"' + (String(cur) === String(v) ? ' checked' : '') + '> ' + l + '</label>').join('') + '</div>';
  const select = (path, opts, cur, t) => '<select data-k="' + esc(path) + '" data-t="' + (t || 'str') + '">' + opts.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
  const check = (path, cur, label, hint) => '<label class="check"><input type="checkbox" data-k="' + esc(path) + '" data-t="bool"' + (cur ? ' checked' : '') + '><span>' + label + (hint ? '<span class="hint block">' + hint + '</span>' : '') + '</span></label>';
  function moneyRow(path, v, opt) {
    opt = opt || {};
    const p = v || {};
    return '<div class="money">' +
      '<label class="mf"><span>' + (opt.pLabel || '元本') + '</span><span class="in"><input type="text" inputmode="decimal" data-k="' + path + '.p" data-t="yen" value="' + esc(showAmount(p.p)) + '" placeholder="例: 300万"><b>円</b></span></label>' +
      (opt.noInterest ? '' :
        '<label class="mf"><span>遅延損害金の起算日</span><input type="text" data-k="' + path + '.s" data-t="date" value="' + esc(p.s ? T.formatDate(p.s) : '') + '" placeholder="例: 令和5年4月1日（空欄＝なし）"></label>' +
        '<label class="mf short"><span>利率（年）</span><span class="in"><input type="text" inputmode="decimal" data-k="' + path + '.r" data-t="num" value="' + esc(p.r == null ? '' : p.r) + '" placeholder="3"><b>%</b></span></label>') +
      '<span class="echo" data-echo="' + path + '"></span>' +
      '</div>';
  }
  const otherSel = (path, cur, levels) => select(path, (levels || [0, 1, 2]).map((i) => [i, E.OTHER_LEVEL[i]]), cur == null ? 0 : cur, 'num');

  // ---------- 入力欄 ----------
  const TYPE_OPTS = [['money', '金銭の支払'], ['deliver', '明渡し・引渡し・登記等の給付'], ['confirm', '確認'], ['form', '形成（取消し等）']];
  const ACT_PH = { deliver: '例: 別紙物件目録記載の建物を明け渡せ', confirm: '例: 原告が別紙物件目録記載の土地について所有権を有する', form: '例: 被告Aと被告Bとの間の別紙物件目録記載の土地の贈与契約を取り消す' };
  const OFS = [['none', '判断していない'], ['accepted', '相殺を認めた（請求債権が消滅）'], ['rejected', '相殺を認めなかった（自働債権の不存在等）']];
  const NM_OPTS = [['full', '全部認容'], ['partial', '一部認容'], ['cond', '引換給付'], ['reject', '棄却']];
  function nmRow(path, o, isDeliver) {
    const opts = isDeliver ? NM_OPTS : NM_OPTS.filter(([v]) => v !== 'cond');
    return '<div class="money">' + '<label class="mf"><span>結論</span>' + select(path + '.cat', opts, o.cat || 'full') + '</label>' +
      (o.cat === 'partial' || o.cat === 'cond' ? '<label class="mf grow"><span>' + (o.cat === 'cond' ? '反対給付' : '認容した範囲') + '</span><input type="text" class="wide" data-k="' + path + '.detail" data-t="text" value="' + esc(o.detail) + '" placeholder="' + (o.cat === 'cond' ? '例: 200万円の支払' : '例: 別紙図面のイ部分') + '"></label>' : '') + '</div>';
  }
  function renderEditor() {
    const st = state;
    const r = E.evaluate(st);
    const P = r.P, LB = r.LB;
    const multi = st.parties.length > 2;
    const pOpts = (side) => st.parties.filter((p) => (side ? p.side === side : p.side !== 'S')).map((p) => [p.id, p.name]);
    const SIDE_OPTS = [['P', '第1審原告'], ['D', '第1審被告'], ['Z', '独立当事者参加人'], ['S', '補助参加人']];
    let h = '';
    // 当事者と控訴
    h += '<div class="card"><h3><span class="ico c1">1</span>当事者と控訴</h3>' +
      '<table class="parties"><thead><tr><th>当事者</th><th>第1審での立場（併合事件では主な立場）</th><th>控訴</th><th>控訴審での呼称</th><th></th></tr></thead><tbody>' +
      st.parties.map((p, i) => '<tr><td><input type="text" class="pname" data-k="parties.' + i + '.name" data-t="text" value="' + esc(p.name) + '" aria-label="当事者の名前"></td>' +
        '<td>' + select('parties.' + i + '.side', SIDE_OPTS, p.side) + (p.side === 'S' ? '<div class="sup">被参加人 ' + select('parties.' + i + '.supports', pOpts().filter(([id]) => id !== p.id), p.supports || '') + '</div>' : '') + '</td>' +
        '<td>' + select('parties.' + i + '.appeal', [['appeal', '控訴した'], ['cross', '附帯控訴した'], ['none', 'していない']], p.appeal) + '</td>' +
        '<td class="muted">' + esc(LB.label(p.id)) + '</td>' +
        '<td>' + (st.parties.length > 2 ? '<button type="button" class="btn small ghost" data-delp="' + i + '">削除</button>' : '') + '</td></tr>').join('') +
      '</tbody></table>' +
      '<div class="row"><button type="button" class="btn small ghost" data-addp="P">＋ 原告</button><button type="button" class="btn small ghost" data-addp="D">＋ 被告</button><button type="button" class="btn small ghost" data-addp="Z">＋ 独立当事者参加人</button><button type="button" class="btn small ghost" data-addp="S">＋ 補助参加人</button></div>' +
      '<p class="hint">附帯控訴は、相手方の控訴に対するものとして扱います。被控訴人が当審で請求を拡張・追加したときは、附帯控訴の欄にかかわらず、その請求について不服申立てがあるものとして判定します（附帯控訴の方式による拡張・追加を認めた最判昭和32年12月13日・最判昭和48年2月15日による）。補助参加人の控訴・附帯控訴は、被参加人のためのものとして扱います（民訴法45条1項）。</p>' +
      (multi ? '<div class="field"><span class="lbl">共同訴訟・参加の形態</span>' + select('coType', [['ordinary', '通常共同訴訟'], ['similar', '類似必要的共同訴訟'], ['inherent', '固有必要的共同訴訟'], ['intervention', '独立当事者参加']], st.parties.some((p) => p.side === 'Z') ? 'intervention' : st.coType) +
        '<p class="hint">通常共同訴訟では、控訴しなかった共同訴訟人に関する部分は控訴審の審判の対象になりません（民訴法39条）。必要的共同訴訟・独立当事者参加では、一人の控訴が全員の利益において効力を生じます（同法40条1項・47条4項）。独立当事者参加人がいるときは独立当事者参加として扱います。</p></div>' : '') +
      '<div class="field"><span class="lbl">仮執行宣言</span>' +
      check('firstProvisional', st.firstProvisional, '第1審判決に仮執行宣言が付いている') +
      (st.firstProvisional ? check('restitutionMotion', st.restitutionMotion, '第1審被告が原状回復（仮執行に基づく給付の返還等）を申し立てた', '民訴法260条2項') : '') +
      check('provisionalMotion', st.provisionalMotion, '当審で第1審原告が仮執行宣言を申し立てた', '民訴法310条') + '</div>' +
      '<div class="field"><span class="lbl">差戻し先（差戻しのとき）</span><input type="text" class="wide" data-k="remandCourt" data-t="text" value="' + esc(st.remandCourt) + '"></div>' +
      '<div class="field"><span class="lbl">第1審の管轄違い（専属管轄）</span>' +
      check('transfer', st.transfer, '第1審の管轄違いを理由に原判決を取り消し、管轄裁判所に移送する', '民訴法309条。特許権等に関する訴え（同法6条1項）を東京地方裁判所・大阪地方裁判所以外の裁判所が第1審として判断した場合など') +
      (st.transfer ? '<label class="mf"><span>移送先</span><input type="text" class="wide" data-k="transferCourt" data-t="text" value="' + esc(st.transferCourt || '') + '"></label>' : '') + '</div>' +
      '</div>';

    h += '<div class="card"><h3><span class="ico c2">2</span>第1審判決の主文</h3>' +
      '<textarea rows="6" data-k="firstText" data-t="text" placeholder="例:&#10;1　被告は、原告に対し、300万円及びこれに対する令和5年4月1日から支払済みまで年3パーセントの割合による金員を支払え。&#10;2　原告のその余の請求を棄却する。">' + esc(st.firstText) + '</textarea>' +
      '<div class="row"><button type="button" class="btn small" id="readFirst">主文から第1審判決の欄に読み込む</button><span class="hint" id="readMsg">金銭の支払を命じた部分（金額・遅延損害金）・訴え却下・仮執行宣言を読み取り、下の訴訟物の「第1審判決」に入れます。請求額や金銭以外の請求は手で入力してください。</span></div>' +
      '</div>';

    st.claims.forEach((c, i) => {
      const b = 'claims.' + i;
      const a = r.claims[i];
      const cc = a.cc;
      const isMoney = c.type === 'money';
      const xl = LB.label(c.pl), yl = LB.label(c.df);
      h += '<div class="card claim" data-i="' + i + '"><h3><span class="ico c3">' + (i + 1) + '</span><input type="text" class="cname" data-k="' + b + '.name" data-t="text" value="' + esc(c.name) + '" aria-label="訴訟物の名前">' +
        (st.claims.length > 1 ? '<button type="button" class="btn small ghost del" data-del="' + i + '">削除</button>' : '') + '</h3>';
      h += '<div class="grid3">' +
        '<div class="field"><span class="lbl">請求をした当事者</span>' + select(b + '.pl', pOpts(), c.pl) + '</div>' +
        '<div class="field"><span class="lbl">相手方</span>' + select(b + '.df', pOpts().filter(([id]) => id !== c.pl), c.df) + '</div>' +
        '<div class="field"><span class="lbl">連帯債務者（「…と連帯して」）</span>' + select(b + '.joint', [['', 'なし']].concat(pOpts().filter(([id]) => id !== c.df && id !== c.pl)), c.joint || '') + '</div>' +
        '</div>' +
        '<div class="field"><span class="lbl">原審の事件（併合事件のとき）</span><input type="text" class="short-in" data-k="' + b + '.caseName" data-t="text" value="' + esc(c.caseName || '') + '" placeholder="例: 甲事件（併合でなければ空欄）"><span class="hint"> 原告・被告は事件ごとに決まります（上の「請求をした当事者」がその事件の原告〔反訴なら反訴原告〕）。</span></div>' +
        check(b + '.counter', c.counter, 'この請求は反訴（' + (c.origin === 'added' ? '当審での反訴' : '第1審の反訴') + '）') +
        (c.counter && c.origin === 'added' ? '<div class="field"><span class="lbl">当審での反訴についての相手方の同意（民訴法300条）</span>' + select(b + '.counterConsent', [['yes', '同意あり'], ['deemed', '異議なく反訴の本案について弁論した（同意の擬制）'], ['no', '同意なし（異議あり）']], c.counterConsent || 'yes') + '</div>' : '');
      if (a.kind === 'final') h += '<p class="note-final">この請求の当事者（' + esc(xl) + '・' + esc(yl) + '）はいずれも控訴も附帯控訴もしていないので、控訴審の審判の対象外です（第1審判決のまま確定）。</p>';
      h += '<div class="grid3">' +
        '<div class="field"><span class="lbl">請求の種類</span>' + select(b + '.type', TYPE_OPTS, c.type) + '</div>' +
        '<div class="field"><span class="lbl">併合の態様</span>' + select(b + '.role', [['single', '単純（又は単一）'], ['primary', '主位的請求'], ['secondary', '予備的請求']], c.role) + '</div>' +
        '<div class="field"><span class="lbl">この請求は</span>' + select(b + '.origin', [['first', '第1審からの請求'], ['added', '当審で追加した請求']], c.origin) + '</div>' +
        '</div>';
      if (!isMoney) h += '<div class="field"><span class="lbl">請求の内容（主文の文言。主文の案に使います）</span><input type="text" class="wide" data-k="' + b + '.act" data-t="text" value="' + esc(c.act) + '" placeholder="' + ACT_PH[c.type] + '"></div>' +
        '<p class="hint">金銭以外の請求では、変更が不利益変更に当たるかどうかに実質判断を伴うため、結論の自動調整はせず、注意を表示します。</p>';

      if (c.origin === 'added') {
        h += '<div class="sub"><div class="subh">当審での請求</div>' + (isMoney ? moneyRow(b + '.claim1', c.claim1) : '<p class="hint">上の「請求の内容」のとおり。</p>') + '</div>';
      } else {
        if (isMoney) h += '<div class="sub"><div class="subh">第1審の請求</div>' + moneyRow(b + '.claim1', c.claim1) + '</div>';
        h += '<div class="sub"><div class="subh">第1審判決</div>' + radios(b + '.res1.mode', [['merits', '本案判決'], ['dismiss', '訴え却下']], c.res1.mode);
        if (c.res1.mode === 'merits') h += isMoney ? moneyRow(b + '.res1', c.res1, { pLabel: '認容額（棄却は0）' }) : nmRow(b + '.res1', c.res1, c.type === 'deliver');
        if (isMoney) {
          const o = c.offset || (c.offset = { j1: c.offset1 ? 'accepted' : 'none', amt1: null, j2: 'none', amt2: null });
          h += '<div class="money"><label class="mf"><span>相殺の抗弁（第1審の判断）</span>' + select(b + '.offset.j1', OFS, o.j1 || 'none') + '</label>' +
            (o.j1 && o.j1 !== 'none' ? '<label class="mf"><span>相殺をもって対抗した額</span><span class="in"><input type="text" inputmode="decimal" data-k="' + b + '.offset.amt1" data-t="yen" value="' + esc(showAmount(o.amt1)) + '" placeholder="例: 200万"><b>円</b></span></label>' : '') + '</div>';
        }
        h += '</div>';

        h += '<div class="sub"><div class="subh">当審での訴えの変更（第1審原告）</div>' +
          select(b + '.change.kind', isMoney ? [['none', 'なし'], ['expand', '請求の拡張'], ['reduce', '請求の減縮（一部取下げ）'], ['exchange', '訴えの交換的変更（全部）'], ['pexchange', '訴えの交換的変更（一部）'], ['withdraw', '訴えの取下げ']] : [['none', 'なし'], ['exchange', '訴えの交換的変更'], ['withdraw', '訴えの取下げ']], c.change.kind);
        if (isMoney && (c.change.kind === 'expand' || c.change.kind === 'reduce' || c.change.kind === 'exchange')) {
          h += '<div class="field"><span class="lbl">' + ({ expand: '拡張後の請求', reduce: '減縮後の請求', exchange: '変更後の新請求' }[c.change.kind]) + '</span>' + moneyRow(b + '.change.claim', c.change.claim) + '</div>';
        }
        if (isMoney && c.change.kind === 'pexchange') {
          h += '<div class="field"><span class="lbl">交換的変更の後に残る旧請求</span>' + moneyRow(b + '.change.claim', c.change.claim) + '</div>' +
            '<div class="field"><span class="lbl">新請求の名称</span><input type="text" class="wide" data-k="' + b + '.change.newName" data-t="text" value="' + esc(c.change.newName || '') + '" placeholder="例: 不当利得返還請求"></div>' +
            '<div class="field"><span class="lbl">新請求</span>' + moneyRow(b + '.change.newClaim', c.change.newClaim || {}) + '</div>' +
            '<p class="hint">旧請求の一部の取下げ（減縮と同じ扱い）と、新請求の追加とに分けて判定します。</p>';
        }
        if (!isMoney && c.change.kind === 'exchange') h += '<p class="hint">変更後の新請求の内容は、上の「請求の内容」に入力してください。</p>';
        if (['reduce', 'exchange', 'pexchange', 'withdraw'].includes(c.change.kind)) h += '<p class="hint">取下げ（減縮部分・旧請求）は効力が生じているものとして扱います（判決の段階では、同意の有無は解決済みのはずです）。</p>';
        h += '</div>';

        if (a.kind !== 'final' && c.change.kind !== 'exchange' && c.change.kind !== 'withdraw') {
          h += '<div class="sub"><div class="subh">不服の範囲（控訴・附帯控訴で求めた変更の限度）</div>';
          if (cc.necessary) h += '<p class="hint">必要的共同訴訟として、不服申立ての限度による調整をしません（合一確定）。</p>';
          else {
            if (cc.plAvail) {
              h += '<div class="field"><span class="lbl">' + esc(xl) + '（請求をした側）：第1審判決より有利な変更を求めた範囲' + (cc.implied ? '（請求の拡張・追加による不服申立て）' : cc.plCross ? '（附帯控訴）' : '') + '</span>' +
                (c.change.kind === 'expand' ? '<p class="hint">拡張後の請求の全部（請求の拡張により、不服申立てがあるものとして判定します）</p>' :
                  radios(b + '.grv.pl.scope', isMoney ? [['all', '請求の全部'], ['partial', '一部（限度を指定）'], ['none', 'この請求には不服なし']] : [['all', '不服あり'], ['none', 'この請求には不服なし']], c.grv.pl.scope) +
                  (isMoney && c.grv.pl.scope === 'partial' ? moneyRow(b + '.grv.pl', c.grv.pl, { pLabel: '求める認容額' }) + '<p class="hint">空欄の項目は第1審判決と同じとして扱います。</p>' : '')) + '</div>';
            } else h += '<p class="hint">' + esc(xl) + '（第1審原告）は、この請求について控訴も附帯控訴（請求の拡張・追加）もしていません → 第1審原告に有利な変更はできません。</p>';
            if (cc.dfAvail) {
              h += '<div class="field"><span class="lbl">' + esc(yl) + '（相手方）：第1審判決より有利な変更（減額・棄却）を求めた範囲' + (cc.dfCross ? '（附帯控訴）' : '') + '</span>' +
                radios(b + '.grv.df.scope', isMoney ? [['all', '請求の棄却まで'], ['partial', '一部（認める限度を指定）'], ['none', 'この請求には不服なし']] : [['all', '不服あり'], ['none', 'この請求には不服なし']], c.grv.df.scope) +
                (isMoney && c.grv.df.scope === 'partial' ? moneyRow(b + '.grv.df', c.grv.df, { pLabel: '認める額' }) + '<p class="hint">空欄の項目は第1審判決と同じとして扱います。</p>' : '') + '</div>';
            } else h += '<p class="hint">' + esc(yl) + '（第1審被告）は、この請求について控訴も附帯控訴もしていません → 第1審被告に有利な変更はできません。</p>';
          }
          h += '</div>';
        }
      }
      if (a.kind !== 'final' && c.change.kind !== 'withdraw') {
        h += '<div class="sub court"><div class="subh">控訴審の判断（裁判所が正当と考える結論）</div>' +
          radios(b + '.court.mode', [['merits', isMoney ? '本案（認容額。棄却は0）' : '本案'], ['dismiss', '訴え却下'], ['remand', '差戻し']], c.court.mode);
        if (c.court.mode === 'merits') h += isMoney ? moneyRow(b + '.court', c.court, { pLabel: '正当な額' }) : nmRow(b + '.court', c.court, c.type === 'deliver');
        if (c.court.mode === 'merits' && isMoney && c.origin !== 'added') {
          const o = c.offset || (c.offset = { j1: 'none', amt1: null, j2: 'none', amt2: null });
          h += '<div class="money"><label class="mf"><span>相殺の抗弁（控訴審の判断）</span>' + select(b + '.offset.j2', OFS, o.j2 || 'none') + '</label>' +
            (o.j2 && o.j2 !== 'none' ? '<label class="mf"><span>相殺をもって対抗した額</span><span class="in"><input type="text" inputmode="decimal" data-k="' + b + '.offset.amt2" data-t="yen" value="' + esc(showAmount(o.amt2)) + '" placeholder="例: 200万"><b>円</b></span></label>' : '') + '</div>' +
            '<p class="hint">相殺の判断には、相殺をもって対抗した額について自働債権の存否に既判力が生じます（民訴法114条2項）。主文の金額が同じでも、相殺の判断が変われば主文の型が変わることがあります。</p>';
        }
        if (isMoney && c.change.kind === 'pexchange') h += '<div class="field"><span class="lbl">新請求（' + esc(c.change.newName || '新請求') + '）について正当な額</span>' + moneyRow(b + '.court2', c.court2 || {}, { pLabel: '正当な額' }) + '</div>';
        if (c.origin !== 'added' && c.res1.mode === 'dismiss' && c.court.mode === 'merits') h += check(b + '.court.noFurther', c.court.noFurther, '事件につき更に弁論をする必要がない（自判する）', '民訴法307条ただし書。チェックがなければ差戻しを結論とします。');
        h += '<p class="hint">不服申立ての限度を気にせず、裁判所が実体的に正しいと考える内容を入力します。' + (isMoney ? 'アプリが不服申立ての限度で調整します。' : '') + '</p></div>';
      }
      h += '</div>';
    });
    h += '<div class="row"><button type="button" class="btn ghost" id="addClaim">＋ 訴訟物を追加</button><span class="hint">請求が複数ある（併合）とき、当事者が複数いるときは、原告と被告の組ごと・請求ごとに追加します。</span></div>';

    $('#editor').innerHTML = h;
    updateEchoes();
  }

  function updateEchoes() {
    document.querySelectorAll('[data-echo]').forEach((el) => {
      const v = getPath(state, el.getAttribute('data-echo')) || {};
      const parts = [];
      if (v.p === 'NaN' || Number.isNaN(v.p)) parts.push('<em class="bad">金額を読めません</em>');
      else if (v.p != null && v.p !== '') parts.push(T.formatYen(v.p));
      if (v.s === 'invalid') parts.push('<em class="bad">日付を読めません</em>');
      else if (v.s) parts.push(T.formatDate(v.s) + 'から' + (v.r != null && v.r !== '' ? T.formatRate(v.r) : '（利率未入力）'));
      el.innerHTML = parts.length ? '→ ' + parts.join(' 及び ') : '';
    });
  }

  // ---------- 結果 ----------
  const LV = { error: ['入力の誤り', 'ng'], adjust: ['調整', 'adj'], warn: ['注意', 'unclear'], info: ['参考', 'na'], ok: ['OK', 'ok'] };
  function refChips(refs) {
    if (!refs || !refs.length) return '';
    return '<div class="refs">' + refs.map((id) => {
      const a = C.ARTICLES[id];
      if (a) return '<a class="ref" href="' + C.EGOV_URL + '" target="_blank" rel="noopener noreferrer" title="' + esc(a.text) + '">' + esc(a.label) + '</a>';
      const c = C.CASES[id];
      if (c) return '<a class="ref case" href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(c.point) + '">' + esc(c.label) + '</a>';
      const l = C.LITS && C.LITS[id.replace(/@.*$/, '')];
      if (l) return '<span class="ref lit" title="' + esc(l.point) + '">' + esc(l.short + (id.includes('@') ? id.replace(/^[^@]*@/, '') : '')) + '</span>';
      return '';
    }).join('') + '</div>';
  }
  function noteList(notes) {
    if (!notes.length) return '';
    return '<ul class="checks">' + notes.map((n) => '<li class="lv-' + n.level + '"><span class="pill ' + LV[n.level][1] + '">' + LV[n.level][0] + '</span><div>' + esc(n.msg) + refChips(n.refs) + '</div></li>').join('') + '</ul>';
  }
  const KIND = { maintain: '第1審判決を維持（控訴棄却）', change: '変更・取消し（自判）', remand: '差戻し', new: '控訴審が第1審として判断', lapsed: '判断しない（取下げで失効）', final: '控訴の対象外（第1審判決のまま確定）' };
  // 当審で訴えの変更があったときの原審の請求（「請求をした側の不服（上限）」の欄に併記する）
  function origClaimNote(a) {
    const ck = a.changeKind;
    const money = a.type === 'money' && a.Cl0;
    const amt = money ? esc(E.describe(a.Cl0, 'money')) : '';
    if (ck === 'expand') return '<br><span class="muted">原審の請求: ' + amt + '（当審で拡張）</span>';
    // 減縮・一部の交換的変更で第1審原告に不服がないときは、変更後の請求も示す
    const after = !a.plGrv && a.Cl && money ? '<br><span class="muted">' + (a.via === 'pexchange' ? '交換的変更の後に残る旧請求' : '減縮後の請求') + ': ' + esc(E.describe(a.Cl, 'money')) + '</span>' : '';
    if (ck === 'reduce' && a.via === 'pexchange') return after + '<br><span class="muted">原審の請求: ' + amt + '（当審で一部を交換的変更）</span>';
    if (ck === 'reduce') return after + '<br><span class="muted">原審の請求: ' + amt + '（当審で減縮）</span>';
    if (ck === 'exchange') return '<br><span class="muted">' + (money ? '原審の請求（旧請求）: ' + amt + '（当審で交換的変更）' : '当審で交換的変更（原審の請求は旧請求）') + '</span>';
    if (a.kind === 'new' && a.newKind === 'pexchange') return '<br><span class="muted">旧請求の一部を当審で交換的に変更した新請求</span>';
    return '';
  }
  function bound(a, side) {
    const note = side === 'pl' ? origClaimNote(a) : '';
    if (a.kind === 'new' || a.kind === 'lapsed' || a.kind === 'final' || !a.A) return (a.kind === 'new' && a.Cl && a.type === 'money' && side === 'pl' ? E.describe(a.Cl, a.type) + '（当審の請求）' : '—') + note;
    if (a.type !== 'money') return (side === 'pl' ? (a.plGrv ? '不服あり' : '<span class="muted">不服なし</span>') : (a.dfGrv ? '不服あり' : '<span class="muted">不服なし</span>')) + note;
    if (side === 'pl') return (a.plGrv ? E.describe(a.U, a.type) + (a.changeKind === 'expand' ? '（拡張後の請求）' : a.changeKind === 'reduce' ? (a.via === 'pexchange' ? '（交換的変更の後に残る旧請求）' : '（減縮後の請求）') : a.plScope === 'partial' ? '（一部）' : '（請求の全部）') : '<span class="muted">不服なし（第1審判決が上限）</span>') + note;
    return a.dfGrv ? (a.dfScope === 'partial' ? E.describe(a.L, a.type) + '（認める限度）' : '請求の棄却まで') : '<span class="muted">不服なし（第1審判決が下限）</span>';
  }

  function renderResult() {
    const r = E.evaluate(state);
    const s = r.summary;
    const FORM = { maintain: '控訴棄却', change: '変更（又は取消し・自判）', remand: '取消し・差戻し', remandPart: '一部差戻し', transfer: '取消し・移送', new: '新請求についての判断（交換的変更・追加）', none: '—' };
    let h = '';
    const m = r.model;
    // 提案する主文
    h += '<div class="section proposal"><h2>控訴審判決の主文（提案） <span class="pill ok">' + esc(FORM[m.form] || '—') + '</span></h2>';
    if (s.error) h += '<p class="input-ng">入力に確認が必要な点があります（下の「入力の誤り」を参照）。</p>';
    let no = 0, sub = 0;
    const numbered = m.lines.map((l) => (/^　/.test(l) ? '　(' + (++sub) + ')' + l : (sub = 0, (++no) + '　' + l)));
    if (m.lines.length) h += '<pre class="model" id="modelText">' + esc(numbered.join('\n')) + '</pre><div class="row"><button type="button" class="btn small" id="copyModel">主文をコピー</button><span class="hint">〔　〕は事案に応じて埋める部分です。訴訟費用の負担割合・仮執行宣言の範囲は裁量で定めます。' + (m.form === 'change' && !(m.alternatives || []).length ? '「原判決中…部分を取り消す。前項の取消部分に係る…請求を棄却する。」という一部取消しの形でも構いません。' : '') + ((m.alternatives || []).length ? '下に「別の書き方」があります。' : '') + '</span></div>';
    else h += '<p class="muted">主文を組み立てられません。入力を確認してください。</p>';
    if (m.notes.length) h += '<ul class="plain">' + m.notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>';
    h += '</div>';
    // 別の書き方
    (m.alternatives || []).forEach((alt, i) => {
      let n2 = 0, s2 = 0;
      const num2 = alt.lines.map((l) => (/^　/.test(l) ? '　(' + (++s2) + ')' + l : (s2 = 0, (++n2) + '　' + l)));
      h += '<div class="section alternative"><h2>別の書き方：' + esc(alt.title) + '</h2>' +
        '<pre class="model" id="altText' + i + '">' + esc(num2.join('\n')) + '</pre>' +
        '<div class="row"><button type="button" class="btn small ghost copy-text" data-target="altText' + i + '">この形をコピー</button></div>' +
        (alt.note ? '<p class="hint">' + esc(alt.note) + '</p>' : '') + '</div>';
    });

    // 移送のときは訴訟物ごとの結論を使わないので、根拠の表は出さない
    if (m.form === 'transfer') { h += '<div class="section"><h2>提案の根拠</h2>' + noteList(r.caseNotes) + '</div>'; $('#result').innerHTML = h; return; }
    // 提案の根拠（訴訟物ごとの審判の範囲）
    h += '<div class="section"><h2>提案の根拠：訴訟物ごとの審判の範囲と到達すべき結論</h2><table class="reqs"><thead><tr><th>訴訟物</th><th>第1審判決</th><th>請求をした側の不服（上限）</th><th>相手方の不服（下限）</th><th>控訴審の判断</th><th>到達すべき結論</th></tr></thead><tbody>';
    r.claims.forEach((a) => {
      const adj = a.adjusted && a.adjusted.length;
      const res = a.kind === 'final' ? E.describe(a.A, a.type, a.Amode) : a.kind === 'lapsed' ? '—' : a.mode === 'remand' ? '差戻し' : a.mode === 'dismiss' ? '訴え却下' : a.R ? E.describe(a.R, a.type) : '—';
      h += '<tr' + (adj ? ' class="target"' : '') + (a.kind === 'final' ? ' class="final"' : '') + '><td><b>' + esc(a.name) + '</b>' + (r.P.multi ? '<br><span class="muted">' + esc(r.LB.label(a.pl) + '→' + r.LB.label(a.df)) + '</span>' : '') + (a.role !== 'single' ? '<br><span class="muted">' + (a.role === 'primary' ? '主位的請求' : '予備的請求') + '</span>' : '') + '</td>' +
        '<td>' + (a.A || a.Amode === 'dismiss' ? E.describe(a.A, a.type, a.Amode) + (a.reduceNote ? '<br><span class="muted">（減縮前: ' + esc(E.describe(a.A0, a.type)) + '）</span>' : '') : '<span class="muted">なし（当審の請求）</span>') + '</td>' +
        '<td>' + bound(a, 'pl') + '</td><td>' + bound(a, 'df') + '</td>' +
        '<td>' + (a.kind === 'lapsed' || a.kind === 'final' ? '—' : a.Vmode && a.Vmode !== 'merits' ? (a.Vmode === 'dismiss' ? '訴え却下' : '差戻し') : a.V ? esc(E.describe(a.V, a.type)) : a.R && a.kind === 'new' ? esc(E.describe(a.R, a.type)) : '—') + '</td>' +
        '<td><b>' + esc(res) + '</b>' + (adj ? ' <span class="pill unclear">調整</span>' : '') + (a.unclear ? ' <span class="pill unclear">要検討</span>' : '') + '<br><span class="muted">' + esc(KIND[a.kind] || '') + '</span></td></tr>';
      if (a.notes.length) h += '<tr class="notes-row"><td colspan="6">' + noteList(a.notes) + '</td></tr>';
    });
    h += '</tbody></table>' + (r.caseNotes.length ? noteList(r.caseNotes) : '') + '</div>';
    $('#result').innerHTML = h;
  }

  function renderRefs() {
    let h = '<table class="ctab"><thead><tr><th>条文・判例</th><th>内容</th></tr></thead><tbody>';
    Object.values(C.ARTICLES).forEach((a) => { h += '<tr><td class="cite"><a href="' + C.EGOV_URL + '" target="_blank" rel="noopener noreferrer">' + esc(a.label) + '</a></td><td class="hold">' + esc(a.text) + '</td></tr>'; });
    Object.values(C.CASES).forEach((c) => { h += '<tr><td class="cite"><a href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">' + esc(c.label) + '</a></td><td class="hold">' + esc(c.point) + '</td></tr>'; });
    Object.values(C.LITS || {}).forEach((l) => { h += '<tr><td class="cite">' + esc(l.label) + '</td><td class="hold">' + esc(l.point) + '</td></tr>'; });
    $('#refTable').innerHTML = h + '</tbody></table>';
  }

  // ---------- イベント ----------
  function readValue(el) {
    const t = el.getAttribute('data-t');
    if (t === 'bool') return el.checked;
    if (t === 'yen') { const v = parseAmount(el.value); return v === null ? null : v; }
    if (t === 'num') { const s = T.norm(el.value); return s === '' ? null : (isNaN(Number(s)) ? null : Number(s)); }
    if (t === 'date') return parseDateInput(el.value);
    return el.value;
  }
  function onField(e, structural) {
    const el = e.target;
    const k = el.getAttribute && el.getAttribute('data-k');
    if (!k) return;
    let v = readValue(el);
    if (el.getAttribute('data-t') === 'yen' && Number.isNaN(v)) v = NaN;
    setPath(state, k, v);
    // 結果の計算では、読めない値は未入力として扱う
    if (structural) renderEditor();
    else updateEchoes();
    renderResult();
  }
  const editor = $('#editor');
  editor.addEventListener('input', (e) => { if (e.target.matches('input[type=text], textarea')) onField(e, false); });
  editor.addEventListener('change', (e) => { if (e.target.matches('select, input[type=radio], input[type=checkbox]')) onField(e, true); else if (e.target.matches('input[type=text]')) onField(e, false); });
  editor.addEventListener('click', (e) => {
    const addp = e.target.closest('[data-addp]');
    if (addp) {
      const side = addp.getAttribute('data-addp');
      const base = { P: 'X', D: 'Y', Z: 'Z', S: 'H' }[side];
      const same = state.parties.filter((p) => p.side === side);
      // 同じ立場の2人目を加えるときは、1人目の名前（X・Y 等）を X1・Y1 等に揃える
      if (same.length === 1 && same[0].name === base) same[0].name = base + '1';
      let n = same.length ? same.length + 1 : '';
      while (n && state.parties.some((p) => p.id === base + n || p.name === base + n)) n++;
      const np = E.newParty(side, n, 'none');
      if (state.parties.some((p) => p.id === np.id)) np.id = np.id + '_' + Date.now().toString(36);
      if (side === 'S') np.supports = (state.parties.find((p) => p.side === 'D') || {}).id || '';
      if (side === 'Z') state.coType = 'intervention';
      state.parties.push(np);
      renderEditor(); renderResult(); return;
    }
    const delp = e.target.closest('[data-delp]');
    if (delp) {
      const i = Number(delp.getAttribute('data-delp'));
      const id = state.parties[i].id;
      state.parties.splice(i, 1);
      ['P', 'D'].forEach((sd) => { if (!state.parties.some((p) => p.side === sd)) state.parties.push(E.newParty(sd, '', 'none')); });
      state.parties.forEach((p) => { if (p.supports === id) p.supports = ''; });
      state.claims.forEach((c) => { if (c.pl === id) c.pl = state.parties.find((p) => p.side === 'P').id; if (c.df === id) c.df = state.parties.find((p) => p.side === 'D').id; if (c.joint === id) c.joint = ''; });
      renderEditor(); renderResult(); return;
    }
    const del = e.target.closest('[data-del]');
    if (del) { state.claims.splice(Number(del.getAttribute('data-del')), 1); renderEditor(); renderResult(); return; }
    if (e.target.id === 'addClaim') {
      const n = state.claims.reduce((m, c) => Math.max(m, Number(String(c.id).replace(/\D/g, '')) || 0), 0) + 1;
      const last = state.claims[state.claims.length - 1];
      state.claims.push(E.newClaim(n, last ? last.pl : undefined, last ? last.df : undefined));
      renderEditor(); renderResult();
      return;
    }
    if (e.target.id === 'readFirst') {
      const fi = E.readFirstInstance(state.firstText);
      if (!fi.claims.length) { $('#readMsg').textContent = '支払を命じる記載・請求棄却・訴え却下を読み取れませんでした。'; return; }
      fi.claims.forEach((x, i) => {
        if (!state.claims[i]) { const n = state.claims.length + 1; state.claims.push(E.newClaim(n)); }
        const c = state.claims[i];
        c.type = 'money';
        if (x.mode === 'dismiss') c.res1 = { mode: 'dismiss', p: null, r: null, s: '' };
        else {
          c.res1 = { mode: 'merits', p: x.p, r: x.r, s: x.s };
          if (x.full && x.p) c.claim1 = { p: x.p, r: x.r, s: x.s };
          if (c.court.p == null) c.court = { mode: 'merits', p: x.p, r: x.r, s: x.s, noFurther: false };
        }
      });
      state.firstProvisional = fi.provisional;
      renderEditor(); renderResult();
      $('#readMsg').textContent = fi.claims.length + '件の給付・判断を読み込みました' + (fi.provisional ? '（仮執行宣言あり）' : '') + '。請求額・不服の範囲・控訴審の判断を確認してください。';
    }
  });
  $('#result').addEventListener('click', (e) => {
    if (e.target.classList && e.target.classList.contains('copy-text')) {
      const t = (document.getElementById(e.target.getAttribute('data-target')) || {}).textContent || '';
      const label = e.target.textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => { e.target.textContent = 'コピーしました'; setTimeout(() => { e.target.textContent = label; }, 1500); });
    }
    if (e.target.id === 'copyModel') {
      const t = $('#modelText').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => { e.target.textContent = 'コピーしました'; setTimeout(() => { e.target.textContent = '主文をコピー'; }, 1500); });
    }
  });

  // 典型パターン
  const sel = $('#preset');
  // 論点（group）ごとに見出しをつけて並べる
  const groups = [];
  C.PRESETS.forEach((p) => { const g = groups.find((x) => x.name === (p.group || 'その他')); if (g) g.list.push(p); else groups.push({ name: p.group || 'その他', list: [p] }); });
  sel.innerHTML = '<option value="">（選択してください）</option>' + groups.map((g) => '<optgroup label="' + esc(g.name) + '">' + g.list.map((p) => '<option value="' + p.id + '">' + esc(p.title) + '</option>').join('') + '</optgroup>').join('');
  sel.addEventListener('change', () => {
    const p = C.PRESETS.find((x) => x.id === sel.value);
    if (!p) { $('#presetInfo').textContent = ''; return; }
    state = p.build();
    $('#presetInfo').textContent = p.desc;
    renderEditor(); renderResult();
  });
  $('#reset').addEventListener('click', () => {
    state = E.defaultState(); sel.value = ''; $('#presetInfo').textContent = '';
    renderEditor(); renderResult();
  });

  renderEditor();
  renderResult();
  renderRefs();
})();
