/* 집길 정비사업(재개발·재건축) 순수 계산 함수 (REDEV-DEV-002)
 * 화면(DOM)·네트워크·저장소를 쓰지 않아요. 브라우저: window.JGRedev, Node: require('./lib/redev-core.js').
 * 아직 index.html에 연결하지 않았어요(통합개발실과 수정 순서 확정 후 연결).
 *
 * 단위: 금액 = 만원(화면 입력과 같음), 비례율·금리 = %, 기간 = 년.
 * 원칙
 *  - 빈칸(미입력)과 실제 0을 구분해요. 빈칸은 null, 0은 0.
 *  - 사업 단계는 처음에 '미확인'(null). 미확인이면 지위 양도·남은 기간·기대 차익을 확정해서 보여주지 않아요.
 *  - 사용자가 고른 단계(가정)와 자료로 확인한 단계(기준일·출처 있음)를 구분해요.
 *  - 기대 차익은 양도세·보유세·재건축 초과이익환수·이주비 이자를 빼지 않은 '세금·부담금 전 추정'이에요.
 *  - 공통 기능(취득세 taxPct, 공통 금융, 지도·데이터)은 복사하지 않고 deps로 받아요.
 *  - 법률·정책 의미는 data/invest.json stages의 rd/rc(ok|block) 값을 그대로 따르고, 여기서 새로 정하지 않아요.
 */
(function (root) {
  'use strict';

  // ---------- 입력 칸 규격 ----------
  // key: 계산 키, id: 화면 입력칸 id(연결 시 aria-invalid 표시용)
  // gt0: 0 불가(0보다 커야), min/max: 포함 범위. 금액 최대 500,000만원 = 50억원.
  var FIELDS = {
    price: { id: 'rc-price', label: '매수가', unit: '만원', gt0: true, max: 500000, need: 'core' },
    appr:  { id: 'rc-appr',  label: '감정평가액', unit: '만원', gt0: true, max: 500000, need: 'core' },
    ratio: { id: 'rc-ratio', label: '비례율', unit: '%', gt0: true, max: 300, need: 'core' },
    sale:  { id: 'rc-sale',  label: '조합원 분양가', unit: '만원', gt0: true, max: 500000, need: 'core' },
    after: { id: 'rc-after', label: '완공 후 예상 시세', unit: '만원', gt0: true, max: 500000, need: 'gain' },
    years: { id: 'rc-years', label: '입주까지 남은 기간', unit: '년', min: 0, max: 30, need: 'gain' },
    rate:  { id: 'rc-rate',  label: '금리·기회비용', unit: '%', min: 0, max: 20, need: 'gain' }
  };
  var KEYS = Object.keys(FIELDS);
  var UNIT_SUSPECT_MAN = 100; // 금액이 100만원보다 작으면 단위(만원) 실수일 수 있어요 → 경고만

  // 허용 형식: 123 · 123.45 · .5 · 1,234,567(세 자리 쉼표). 앞뒤 공백 허용.
  // 막는 형식: 0x10(16진수) · 0b1 · 0o7 · 1e5(지수) · Infinity · NaN · '1 2' · '+5' · '−5'(유니코드 빼기) · '12abc'
  var NUM_RE = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
  var COMMA_RE = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

  /** 문자열 하나를 숫자로. 빈칸이면 {empty:true, value:null}. 형식이 틀리면 {error:'format'}. */
  function parseNumber(raw) {
    if (raw == null) return { empty: true, value: null, error: null };
    if (typeof raw === 'number') {
      if (!isFinite(raw)) return { empty: false, value: null, error: 'format' };
      return { empty: false, value: raw, error: null };
    }
    var s = String(raw).trim();
    if (s === '') return { empty: true, value: null, error: null };
    if (COMMA_RE.test(s)) s = s.replace(/,/g, '');
    if (!NUM_RE.test(s)) return { empty: false, value: null, error: 'format' };
    var n = Number(s);
    if (!isFinite(n)) return { empty: false, value: null, error: 'overflow' }; // 숫자 형식은 맞지만 너무 큼(예: 1 뒤에 0이 400개)
    if (n === 0) n = 0; // -0 → 0
    return { empty: false, value: n, error: null };
  }

  function fmtLimit(f, v) {
    if (f.unit === '만원') return v >= 10000 ? (v / 10000) + '억원' : v.toLocaleString('ko-KR') + '만원';
    return v + f.unit;
  }

  /** 입력칸 하나 검사. 결과: {key, id, value|null, empty, error|null, code|null, warn|null} */
  function validateField(key, raw) {
    var f = FIELDS[key];
    if (!f) return { key: key, value: null, empty: false, error: '알 수 없는 입력칸이에요.', code: 'unknown' };
    var p = parseNumber(raw), out = { key: key, id: f.id, value: null, empty: p.empty, error: null, code: null, warn: null };
    if (p.empty) return out;
    if (p.error === 'overflow') { out.code = 'max'; out.error = f.label + ': 최대 ' + fmtLimit(f, f.max) + '까지 계산해요.'; return out; }
    if (p.error) { out.code = 'format'; out.error = f.label + ': 숫자만 넣어 주세요 (예: 70000). 0x·e 같은 기호는 쓸 수 없어요.'; return out; }
    var n = p.value;
    if (n < 0) { out.code = 'negative'; out.error = f.label + ': 0보다 작을 수 없어요.'; return out; }
    if (f.gt0 && n === 0) { out.code = 'zero'; out.error = f.label + ': 0보다 커야 해요. 모르면 빈칸으로 두세요.'; return out; }
    if (f.min != null && n < f.min) { out.code = 'min'; out.error = f.label + ': ' + fmtLimit(f, f.min) + ' 이상으로 넣어 주세요.'; return out; }
    if (n > f.max) { out.code = 'max'; out.error = f.label + ': 최대 ' + fmtLimit(f, f.max) + '까지 계산해요.' + (f.unit === '만원' ? ' 단위(만원)를 확인해 주세요.' : ''); return out; }
    out.value = n;
    if (f.unit === '만원' && n < UNIT_SUSPECT_MAN) out.warn = f.label + '이 ' + n + '만원이에요. 단위가 만원이 맞는지 확인해 주세요.';
    return out;
  }

  /** 모든 칸 검사. raw: {price:'70000', ...}. 결과: {values, errors:{key:msg}, warns, empty:[key]} */
  function validateInputs(raw) {
    raw = raw || {};
    var values = {}, errors = {}, warns = {}, empty = [], ids = {};
    KEYS.forEach(function (k) {
      var r = validateField(k, raw[k]);
      values[k] = r.value; ids[k] = r.id;
      if (r.error) errors[k] = r.error;
      else if (r.empty) empty.push(k);
      if (r.warn) warns[k] = r.warn;
    });
    return { values: values, errors: errors, warns: warns, empty: empty, ids: ids, ok: Object.keys(errors).length === 0 };
  }

  // ---------- 사업 단계 ----------
  // basis: 'unknown'(미확인) · 'user'(사용자가 고른 단계 = 가정) · 'data'(구역 자료로 확인, asOf·src 필요)
  function findStage(stages, id) {
    if (!id || !Array.isArray(stages)) return null;
    for (var i = 0; i < stages.length; i++) if (stages[i].id === id) return { stage: stages[i], index: i };
    return null;
  }

  /** 단계 상태 만들기. 잘못된 id·자료 단계인데 기준일 없음 → 미확인으로 내려요. */
  function stageState(stages, o) {
    o = o || {};
    var hit = findStage(stages, o.stageId);
    if (!hit) return { known: false, basis: 'unknown', stageId: null, index: -1, stage: null, asOf: null, src: null,
      label: '사업 단계 미확인', note: '사업 단계를 아직 확인하지 않았어요. 단계에 따라 살 수 있는지, 입주까지 얼마나 걸리는지가 크게 달라져요.' };
    var basis = o.basis === 'data' && o.asOf ? 'data' : 'user';
    var st = hit.stage;
    return { known: true, basis: basis, stageId: st.id, index: hit.index, stage: st, asOf: basis === 'data' ? o.asOf : null, src: basis === 'data' ? (o.src || null) : null,
      label: basis === 'data' ? st.name + ' (자료 기준일 ' + o.asOf + ')' : st.name + ' (내가 고른 단계 · 가정)',
      note: basis === 'data' ? '구역 자료에 적힌 단계예요. 기준일 뒤에 단계가 바뀌었을 수 있으니 조합·구청에 확인하세요.'
        : '직접 고른 단계라 실제와 다를 수 있어요. 아래 자료로 실제 단계를 확인하세요.' };
  }

  /** 사업 단계를 확인할 자료와 다음 행동. region이 '서울'이면 정비사업 정보몽땅을 먼저. */
  function stageCheckActions(region) {
    var a = [];
    if (region === '서울') a.push({ what: '정비사업 정보몽땅에서 구역 이름으로 찾기', why: '서울 정비사업의 현재 단계·조합 정보공개를 볼 수 있어요.' });
    else a.push({ what: '시·구청 누리집의 정비사업 현황에서 구역 이름으로 찾기', why: '구역 지정·인가 고시가 올라와요.' });
    a.push({ what: '토지이음에 주소를 넣어 정비구역 지정 여부 확인', why: '정비구역이 아니면 입주권 자체가 없을 수 있어요.' });
    a.push({ what: '조합(추진위)에 현재 단계와 인가 날짜를 서면으로 확인', why: '조합설립인가·관리처분계획인가 날짜가 양도 제한을 가르는 기준이에요.' });
    a.push({ what: '매도인에게 조합원 지위·분양 신청 여부 서류 요청', why: '단계가 늦을수록 매수 뒤 입주권을 못 받는 경우가 생겨요.' });
    return a;
  }

  /**
   * 조합원 지위 양도 판정. 법률 의미는 stages[].rd(재개발)/rc(재건축) 값을 그대로 씀.
   * 결과 status: 'unknown'(단계 미확인 → 판정 보류) · 'not-regulated' · 'ok' · 'block'
   *        certainty: 'hold' | 'assumed'(사용자 가정 단계) | 'data'(자료 단계, 기준일 있음)
   */
  function judgeTransfer(o) {
    var s = o.state || { known: false, basis: 'unknown' }, type = o.type === 'recon' ? 'recon' : 'redev', reg = o.regulated === true;
    var when = type === 'redev' ? '관리처분계획인가' : '조합설립인가';
    if (!s.known) return { status: 'unknown', certainty: 'hold', level: 'mid', title: '사업 단계를 확인해야 판정할 수 있어요',
      body: reg ? '이 지역은 투기과열지구라 ' + (type === 'redev' ? '재개발은 ' : '재건축은 ') + when + ' 뒤에 사면 입주권을 못 받을 수 있어요. 지금 단계를 먼저 확인하세요.'
        : '투기과열지구가 아니면 단계와 관계없이 조합원 지위를 넘겨받는 것이 원칙이에요. 그래도 단계는 입주까지 기간과 위험을 가르니 꼭 확인하세요.',
      actions: stageCheckActions(o.region) };
    var c = s.basis === 'data' ? 'data' : 'assumed', tag = c === 'data' ? '' : ' (고른 단계 기준 · 가정)';
    if (!reg) return { status: 'not-regulated', certainty: c, level: 'ok', title: '조합원 지위 양도 제한이 없어요' + tag,
      body: '투기과열지구가 아니라서 단계와 관계없이 사면 조합원 지위를 넘겨받아요. 다만 규제지역은 바뀔 수 있으니 계약 직전에 다시 확인하세요.', actions: c === 'data' ? [] : stageCheckActions(o.region) };
    var blk = s.stage[type === 'redev' ? 'rd' : 'rc'] === 'block';
    return blk
      ? { status: 'block', certainty: c, level: 'bad', title: '지금 사면 입주권을 못 받을 수 있어요' + tag,
          body: '투기과열지구에서는 ' + (type === 'redev' ? '재개발은 관리처분계획인가' : '재건축은 조합설립인가') + ' 뒤에 산 사람에게 조합원 지위가 넘어가지 않아 현금청산 대상이 될 수 있어요. 법정 예외는 계약 전에 조합에 서면으로 확인하세요.',
          actions: stageCheckActions(o.region) }
      : { status: 'ok', certainty: c, level: 'mid', title: '아직은 조합원 지위를 넘겨받을 수 있어요' + tag,
          body: '이 지역은 투기과열지구라 ' + when + ' 뒤부터는 사도 입주권을 못 받아요. 그 전에 잔금·등기까지 끝내야 해요.', actions: c === 'data' ? [] : stageCheckActions(o.region) };
  }

  /** 단계에서 남은 기간(년). 미확인이면 null → 계산기 기간을 자동으로 채우지 않아요. */
  function stageYears(state) { return state && state.known && typeof state.stage.yl === 'number' ? state.stage.yl : null; }

  // ---------- 분담금·수익 계산 ----------
  var GAIN_LABEL = '세금·부담금 전 추정';
  var EXCLUDED = ['양도소득세', '보유세(재산세·종부세)', '재건축 초과이익환수 부담금', '이주비 대출 이자', '중개보수·법무비'];

  /**
   * 분석. input: {raw:{price,appr,...}, houses, regulated, state(stageState 결과), yearsFromUser:boolean}
   * deps: {taxPct: function(price만원, 취득 후 주택 수, 규제여부) → %}  (index.html 공통 함수를 넘겨받음)
   * 결과: {ok, status, errors, warns, missing, core|null, gain|null, scenarios|null, notes}
   *   status: 'invalid'(잘못된 값 → 계산 안 함) · 'need-core'(필수 빈칸) · 'core-only'(권리가액·분담금만) · 'full'
   */
  function analyze(input, deps) {
    input = input || {}; deps = deps || {};
    var v = validateInputs(input.raw), notes = [];
    var res = { ok: false, status: null, errors: v.errors, warns: v.warns, ids: v.ids, missing: [], core: null, gain: null, scenarios: null, notes: notes, gainLabel: GAIN_LABEL, excluded: EXCLUDED.slice() };
    if (!v.ok) { res.status = 'invalid'; notes.push('잘못된 값이 있어 계산하지 않았어요. 빨간 칸을 고쳐 주세요.'); return res; }
    if (typeof deps.taxPct !== 'function') { res.status = 'invalid'; res.errors = { _deps: '취득세 계산 함수(taxPct)가 없어 계산하지 않았어요.' }; return res; }
    var x = v.values;
    var coreMissing = ['price', 'appr', 'ratio', 'sale'].filter(function (k) { return x[k] == null; });
    if (coreMissing.length) { res.status = 'need-core'; res.missing = coreMissing; return res; }

    var houses = Math.max(0, Math.floor(+input.houses || 0)), reg = input.regulated === true;
    var taxRate = deps.taxPct(x.price, houses + 1, reg);
    if (typeof taxRate !== 'number' || !isFinite(taxRate) || taxRate < 0) { res.status = 'invalid'; res.errors = { _deps: '취득세율을 계산하지 못했어요.' }; return res; }
    var rights = x.appr * x.ratio / 100, prem = x.price - rights, share = x.sale - rights, tax = x.price * taxRate / 100;
    res.core = {
      rights: rights,                      // 권리가액 = 감정평가액 × 비례율
      premium: prem,                       // 프리미엄 = 매수가 − 권리가액 (음수 가능)
      premiumPctOfRights: prem > 0 && rights > 0 ? Math.round(prem / rights * 100) : null,
      share: share,                        // 추가 분담금(+) / 돌려받는 돈(−) = 분양가 − 권리가액
      taxRatePct: taxRate, tax: tax,       // 취득세 (주택 세율 · 입주권 세율 분기는 REDEV-DEV-003)
      total: x.price + share + tax,        // 총투자금
      cashNow: x.price + tax,              // 지금 필요한 돈
      cashAtMoveIn: share > 0 ? share : 0  // 입주 때 필요한 돈
    };
    notes.push('취득세는 주택 세율로 계산했어요. 철거 뒤 입주권은 세율이 다를 수 있어요(확인 중).');

    // 기대 차익: 시세·기간·금리가 모두 있어야 해요. 기간은 사용자가 넣었거나, 단계를 확인(가정 포함)해 채운 값만.
    var gm = ['after', 'years', 'rate'].filter(function (k) { return x[k] == null; });
    var stage = input.state || { known: false };
    if (!gm.length && !stage.known && !input.yearsFromUser) gm.push('stage');
    if (gm.length) { res.status = 'core-only'; res.missing = gm; if (gm.indexOf('stage') >= 0) notes.push('사업 단계를 확인하지 않아 입주까지 기간을 알 수 없어요. 단계를 고르거나 기간을 직접 넣으면 기대 차익을 계산해요.'); res.ok = true; return res; }

    var run = function (y, sh) { var t = x.price + sh + tax, it = (x.price + tax) * x.rate / 100 * y; return { invest: t, carry: it, gain: x.after - t - it }; };
    var bump = Math.abs(x.sale) * 0.1;
    var sc = [
      { key: 'base', label: '기본', delayYears: 0, shareBump: 0, hypothetical: false },
      { key: 'late', label: '2년 늦어지면', delayYears: 2, shareBump: 0, hypothetical: true },
      { key: 'up', label: '분담금 +분양가 10%', delayYears: 0, shareBump: bump, hypothetical: true },
      { key: 'both', label: '둘 다', delayYears: 2, shareBump: bump, hypothetical: true }
    ].map(function (s) { var r = run(x.years + s.delayYears, share + s.shareBump); s.invest = r.invest; s.carry = r.carry; s.gain = r.gain; return s; });
    var all = [rights, prem, share, tax].concat(sc.map(function (s) { return s.gain; }));
    if (!all.every(isFinite)) { res.status = 'invalid'; res.errors = { _calc: '계산 결과가 너무 커서 보여줄 수 없어요. 단위를 확인해 주세요.' }; res.core = null; return res; }
    res.gain = { value: sc[0].gain, carry: sc[0].carry, years: x.years, ratePct: x.rate, label: GAIN_LABEL, estimate: true,
      stageBasis: stage.known ? stage.basis : (input.yearsFromUser ? 'user-years' : 'unknown') };
    res.scenarios = sc;
    if (stage.known && stage.basis === 'user' && !input.yearsFromUser) notes.push('입주까지 기간은 고른 단계의 평균(가정)으로 채웠어요.');
    notes.push('기대 차익은 ' + EXCLUDED.join('·') + '을 빼기 전 추정이에요. 수익을 보장하지 않아요.');
    res.ok = true; res.status = 'full';
    return res;
  }

  var api = { FIELDS: FIELDS, KEYS: KEYS, GAIN_LABEL: GAIN_LABEL, EXCLUDED: EXCLUDED, parseNumber: parseNumber, validateField: validateField, validateInputs: validateInputs,
    findStage: findStage, stageState: stageState, stageCheckActions: stageCheckActions, judgeTransfer: judgeTransfer, stageYears: stageYears, analyze: analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JGRedev = api;
})(typeof window !== 'undefined' ? window : this);
