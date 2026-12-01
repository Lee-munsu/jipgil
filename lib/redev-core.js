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

  /** 투기과열지구 여부: true · false · null(모름). true/false가 아닌 값은 모두 모름으로 봐요(CT-021 P0). */
  function regState(v) { return v === true ? true : v === false ? false : null; }

  function regCheckAction() {
    return { what: '청약홈 규제지역(투기과열지구) 지정 현황에서 구·시 확인', why: '구·시를 고르지 않으면 투기과열지구인지 알 수 없어요. 지정·해제는 바뀔 수 있어요.' };
  }

  /**
   * 조합원 지위 양도 제한 표시. 법률 의미는 stages[].rd(재개발)/rc(재건축)의 일반 기준 설명을 그대로 쓰고,
   * 예외(법정 예외·경과규정·상속 등)는 자동으로 인정하지 않아요. 입주권(분양 대상) 여부는 따로 판정하지 않아요.
   * 결과 status: 'unknown'(단계 미확인) · 'regulation-unknown'(투기과열지구 여부 모름) · 'not-regulated' · 'ok' · 'block'
   *        certainty: 'hold' | 'assumed'(사용자 가정 단계) | 'data'(자료 단계, 기준일 있음)
   */
  function judgeTransfer(o) {
    var s = o.state || { known: false, basis: 'unknown' }, type = o.type === 'recon' ? 'recon' : 'redev', reg = regState(o.regulated);
    var when = type === 'redev' ? '관리처분계획인가' : '조합설립인가', who = type === 'redev' ? '재개발은 ' : '재건축은 ';
    var acts = stageCheckActions(o.region);
    if (!s.known) return { status: 'unknown', certainty: 'hold', level: 'mid', regulated: reg, title: '사업 단계를 확인해야 판정할 수 있어요',
      body: reg === true ? '이 지역은 투기과열지구라 ' + who + when + ' 뒤에 사면 조합원 지위를 넘겨받지 못할 수 있어요. 지금 단계를 먼저 확인하세요.'
        : reg === false ? '투기과열지구가 아니면 이 양도 제한은 적용되지 않아요. 그래도 단계는 입주까지 기간과 위험을 가르니 꼭 확인하세요.'
        : '사업 단계와 투기과열지구 여부를 모두 확인해야 해요. 둘 다 양도 제한을 가르는 기준이에요.',
      actions: reg === null ? [regCheckAction()].concat(acts) : acts };
    var c = s.basis === 'data' ? 'data' : 'assumed', tag = c === 'data' ? '' : ' (고른 단계 기준 · 가정)';
    if (reg === null) return { status: 'regulation-unknown', certainty: 'hold', level: 'mid', regulated: null, title: '투기과열지구인지 확인해야 판정할 수 있어요',
      body: '투기과열지구면 ' + who + when + ' 뒤부터 조합원 지위 양도가 막혀요. 구·시를 고르거나 지정 현황을 확인하세요.', actions: [regCheckAction()].concat(acts) };
    if (!reg) return { status: 'not-regulated', certainty: c, level: 'mid', regulated: false, title: '투기과열지구 양도 제한 대상이 아니에요' + tag,
      body: '이 제한이 없다는 뜻일 뿐 입주권(분양 대상)을 보장하지는 않아요. 분양 신청·권리산정기준일 등은 조합에 확인하고, 규제지역은 바뀔 수 있으니 계약 직전에 다시 확인하세요.', actions: acts };
    var blk = s.stage[type === 'redev' ? 'rd' : 'rc'] === 'block';
    return blk
      ? { status: 'block', certainty: c, level: 'bad', regulated: true, title: '지금 사면 조합원 지위를 넘겨받지 못할 수 있어요' + tag,
          body: '투기과열지구에서는 ' + who + when + ' 뒤에 산 사람에게 조합원 지위가 넘어가지 않아 현금청산 대상이 될 수 있어요. 법정 예외는 자동으로 인정하지 않으니 계약 전에 조합에 서면으로 확인하세요.',
          actions: acts }
      : { status: 'ok', certainty: c, level: 'mid', regulated: true, title: '아직은 양도 제한 단계 전이에요' + tag,
          body: '이 지역은 투기과열지구라 ' + when + ' 뒤부터는 사도 조합원 지위를 넘겨받지 못해요. 그 전에 잔금·등기까지 끝내야 해요.', actions: c === 'data' ? [] : acts };
  }

  /** 단계에서 남은 기간(년). 미확인이면 null. 입력칸을 자동으로 채우는 데 쓰지 말고 stageYearsHint로 안내만 해요. */
  function stageYears(state) { return state && state.known && typeof state.stage.yl === 'number' ? state.stage.yl : null; }

  /** 입력칸 옆 안내용 단계 평균 기간(예시 가정). 칸에 값을 넣지 않아요(CT-022). */
  function stageYearsHint(state) {
    var y = stageYears(state);
    if (y == null) return null;
    return { years: y, text: '고른 단계 평균 ' + state.stage.left + ' (예시 가정 · 이 구역의 공식 일정 아님)', basis: 'stage-average' };
  }

  // ---------- 분담금·수익 계산 ----------
  var GAIN_LABEL = '세금·부담금 전 추정';
  var EXCLUDED = ['양도소득세', '보유세(재산세·종부세)', '재건축 초과이익환수 부담금', '이주비 대출 이자', '중개보수·법무비'];

  /**
   * 분석. input: {raw:{price,appr,...}, houses, regulated(true|false|null), state(stageState 결과),
   *               yearsFromUser:boolean(기간을 사용자가 직접 넣었는지), assumed:{ratio?:bool, rate?:bool}(화면 기본값 그대로인지)}
   * deps: {taxPct: function(price만원, 취득 후 주택 수, 규제여부) → %}  (index.html 공통 함수를 넘겨받음)
   * 결과: {ok, status, errors, warns, missing, core|null, gain|null, scenarios|null, notes, assumptions}
   *   status: 'invalid'(잘못된 값 → 계산 안 함) · 'need-core'(필수 빈칸) · 'core-only'(권리가액·분담금만) · 'full'
   * 기간은 사용자가 직접 넣은 값만 써요. 단계 평균은 stageYearsHint로 안내만 하고 칸을 채우지 않아요(CT-022).
   */
  function analyze(input, deps) {
    input = input || {}; deps = deps || {};
    var v = validateInputs(input.raw), notes = [], assumptions = [];
    var res = { ok: false, status: null, errors: v.errors, warns: v.warns, ids: v.ids, missing: [], core: null, gain: null, scenarios: null, notes: notes,
      assumptions: assumptions, gainLabel: GAIN_LABEL, excluded: EXCLUDED.slice() };
    if (!v.ok) { res.status = 'invalid'; notes.push('잘못된 값이 있어 계산하지 않았어요. 빨간 칸을 고쳐 주세요.'); return res; }
    if (typeof deps.taxPct !== 'function') { res.status = 'invalid'; res.errors = { _deps: '취득세 계산 함수(taxPct)가 없어 계산하지 않았어요.' }; return res; }
    var x = v.values, assumed = input.assumed || {};
    var coreMissing = ['price', 'appr', 'ratio', 'sale'].filter(function (k) { return x[k] == null; });
    if (coreMissing.length) { res.status = 'need-core'; res.missing = coreMissing; return res; }

    var houses = Math.max(0, Math.floor(+input.houses || 0)), reg = regState(input.regulated);
    // 규제 여부를 모르면 2주택 이상 취득세는 높은 쪽(규제지역 중과)으로 계산해요(비용 과소 방지).
    var taxReg = reg === null ? houses + 1 >= 2 : reg;
    var taxRate = deps.taxPct(x.price, houses + 1, taxReg);
    if (typeof taxRate !== 'number' || !isFinite(taxRate) || taxRate < 0) { res.status = 'invalid'; res.errors = { _deps: '취득세율을 계산하지 못했어요.' }; return res; }
    var rights = x.appr * x.ratio / 100, prem = x.price - rights, share = x.sale - rights, tax = x.price * taxRate / 100;
    res.core = {
      rights: rights,                      // 권리가액 = 감정평가액 × 비례율
      premium: prem,                       // 프리미엄 = 매수가 − 권리가액 (음수 가능)
      premiumPctOfRights: prem > 0 && rights > 0 ? Math.round(prem / rights * 100) : null,
      share: share,                        // 추가 분담금(+) / 돌려받는 돈(−) = 분양가 − 권리가액
      taxRatePct: taxRate, tax: tax,       // 취득세 (주택 세율 · 입주권 세율 분기는 법률 검증 후)
      total: x.price + share + tax,        // 총투자금
      cashNow: x.price + tax,              // 지금 필요한 돈
      cashAtMoveIn: share > 0 ? share : 0  // 입주 때 필요한 돈
    };
    notes.push('취득세는 주택 세율로 계산했어요. 철거 뒤 입주권은 세율이 다를 수 있어요(확인 중).');
    assumptions.push({ key: 'tax', text: '취득세: 주택 세율(' + (Math.round(taxRate * 100) / 100) + '%) 기준. 철거 뒤 입주권 세율은 확인 중이에요.' });
    if (reg === null && houses + 1 >= 2) assumptions.push({ key: 'tax-reg', text: '투기과열지구 여부를 몰라 취득세를 규제지역 기준(높은 쪽)으로 계산했어요.' });
    if (assumed.ratio) assumptions.push({ key: 'ratio', text: '비례율 ' + x.ratio + '%는 화면 기본값(가정)이에요. 조합 관리처분 자료 값으로 바꾸세요.' });

    // 기대 차익: 시세·기간·금리가 모두 있어야 하고, 기간은 사용자가 직접 넣은 값이어야 해요.
    var gm = ['after', 'years', 'rate'].filter(function (k) { return x[k] == null; });
    var stage = input.state || { known: false };
    if (input.yearsFromUser !== true && gm.indexOf('years') < 0) gm.push('years');
    if (!stage.known && input.yearsFromUser !== true) gm.push('stage');
    if (gm.length) {
      res.status = 'core-only'; res.missing = gm;
      if (gm.indexOf('years') >= 0) notes.push(stage.known ? '입주까지 남은 기간을 직접 넣으면 기대 차익을 계산해요. 단계 평균은 참고용이에요.'
        : '사업 단계를 확인하지 않아 입주까지 기간을 알 수 없어요. 기간을 직접 넣으면 기대 차익을 계산해요.');
      res.ok = true; return res;
    }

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
      stageBasis: stage.known ? stage.basis : 'user-years' };
    res.scenarios = sc;
    assumptions.push({ key: 'years', text: '입주까지 ' + x.years + '년은 직접 넣은 값이에요' + (stage.known ? '' : ' (사업 단계 미확인)') + '.' });
    assumptions.push({ key: 'rate', text: '금리·기회비용 ' + x.rate + '%' + (assumed.rate ? '는 화면 기본값(가정)이에요' : '') + ', 단리로 계산했어요.' });
    assumptions.push({ key: 'scenario', text: '지연·분담금 증가는 가정 시나리오예요. 지연 때 공사비 증가는 넣지 않았어요.' });
    notes.push('기대 차익은 ' + EXCLUDED.join('·') + '을 빼기 전 추정이에요. 수익을 보장하지 않아요.');
    res.ok = true; res.status = 'full';
    return res;
  }

  // ---------- 화면 연결용 (DOM은 쓰지 않고 그릴 정보만 만들어요) ----------
  /** 입력칸별 상태: 화면이 aria-invalid·aria-describedby·오류 문구를 그대로 붙이면 돼요. */
  function fieldStates(res) {
    var errs = (res && res.errors) || {}, warns = (res && res.warns) || {}, miss = (res && res.missing) || [];
    return KEYS.map(function (k) {
      var id = FIELDS[k].id;
      return { key: k, id: id, msgId: id + '-msg', invalid: !!errs[k], message: errs[k] || warns[k] || null,
        kind: errs[k] ? 'error' : warns[k] ? 'warn' : miss.indexOf(k) >= 0 ? 'missing' : null };
    });
  }

  // ---------- 투자 분석 준비 (CT-022 업무 3) ----------
  // 새 수익률 공식·법률 판정을 만들지 않고 analyze 결과를 다시 묶기만 해요.
  /**
   * investPrep(res, {state, type, regulated, stages}) →
   *  { status, cash, contribution, lockup, delay, irreversible, gain, realReturn }
   */
  function investPrep(res, ctx) {
    ctx = ctx || {};
    var out = { status: 'hold', cash: null, contribution: null, lockup: null, delay: [], irreversible: null, gain: null,
      realReturn: { value: null, status: 'not-defined', reason: '실제 수익률은 세금·대출·자금 투입 시점을 반영하는 공식이 확정되지 않아 계산하지 않아요(CT 결정 대기).' } };
    if (!res || !res.core) return out;
    var c = res.core;
    out.status = res.status === 'full' ? 'ready' : 'partial';
    out.cash = { now: c.cashNow, atMoveIn: c.cashAtMoveIn, total: c.total, basis: '매수가 + 취득세 (입주 때 분담금 별도)',
      excludes: ['대출·전세 보증금 승계', '이주비 대출', '분담금 납부 일정(계약·중도·잔금)', '중개보수·법무비'] };
    out.contribution = { value: c.share, kind: c.share > 0 ? 'pay' : c.share < 0 ? 'refund' : 'none',
      note: '관리처분계획인가 전에는 추정이고, 인가 뒤에도 공사비·분양가 변경으로 달라질 수 있어요.' };
    out.lockup = res.gain ? { years: res.gain.years, source: 'user', note: '입주 전에 팔면 단계에 따라 양도가 막히거나 값이 달라질 수 있어요.' }
      : { years: null, source: null, note: '입주까지 기간을 직접 넣으면 자금이 묶이는 기간을 보여줘요.' };
    out.delay = (res.scenarios || []).filter(function (s) { return s.delayYears > 0; })
      .map(function (s) { return { key: s.key, label: s.label, delayYears: s.delayYears, invest: s.invest, carry: s.carry, gain: s.gain, hypothetical: true }; });
    // 되돌리기 어려운 시점: 기존 stages 자료의 일반 기준만 이름으로 보여주고 자동 판정하지 않아요(법률 검증 대기).
    var st = ctx.stages || [], k = ctx.type === 'recon' ? 'rc' : 'rd', firstBlock = null;
    for (var i = 0; i < st.length; i++) if (st[i][k] === 'block') { firstBlock = st[i]; break; }
    out.irreversible = { autoJudged: false, pendingLegal: true,
      items: [
        firstBlock ? { what: '투기과열지구라면 ' + firstBlock.name + ' 뒤부터 조합원 지위 양도 제한(일반 기준)', stageId: firstBlock.id, applies: regState(ctx.regulated) } : null,
        { what: '분양 신청 마감 — 신청하지 않으면 현금청산 대상이 될 수 있어요', stageId: 'plan', applies: null },
        { what: '이주·철거 — 집이 없어져 대출·세금·거주 조건이 바뀌어요', stageId: 'move', applies: null },
        { what: '계약금 지급·중도금 이행·잔금·등기 — 시점마다 해제 조건이 달라요(계약서 확인)', stageId: null, applies: null }
      ].filter(Boolean),
      note: '법률 검증 결과가 오기 전이라 내 경우에 해당하는지 자동으로 판정하지 않아요.' };
    out.gain = res.gain ? { expected: res.gain.value, label: GAIN_LABEL, estimate: true, excluded: res.excluded } : null;
    return out;
  }

  // ======================================================================
  // 양도 제한 후보 판정 (REDEV-DEV-005 · CT-094)
  //
  // 이 판정은 '설계 후보'예요. 법률 기대값은 GPT 정비사업 담당이 확정하고, 이 코드는 확정된 결과를 내지 않아요.
  //  - 상태는 4종뿐: unknown · restriction_not_applicable · restriction_candidate · exception_review
  //  - 규제 3종(투기과열지구·조정대상지역·토지거래허가)은 서로 독립인 true/false/null. 하나로 다른 것을 추정하지 않아요.
  //  - 입주권(분양 대상)은 이 판정과 별도예요. 항상 hold. exception_review도 승인이 아니에요.
  //  - 최초 사업시행계획인가 신청일(firstBizApply)과 인가일(bizApproval)은 다른 날짜예요. 서로 추정하지 않아요.
  //  - 확인되지 않은 법률·역사 예외는 자동 판정하지 않고 unknown(보류)으로 내려요.
  //  - 실제 ROI·수익률은 계산하지 않아요(roi는 항상 null).
  //  - 공통 금융·지도·데이터 코드는 쓰지 않아요. 전체 구역 중첩은 MAP이 준 증거 요약만 받아요.
  // 날짜는 모두 'YYYY-MM-DD'(한국 날짜)예요. 같은 날이면 선후를 알 수 없어 보류해요.
  // ======================================================================
  var RESTRICTION_STATUS = { unknown: 'unknown', notApplicable: 'restriction_not_applicable', candidate: 'restriction_candidate', exceptionReview: 'exception_review' };
  var LEGAL_BASIS_STATUS = 'design-candidate'; // GPT 정비사업 담당의 법률 기대값 확정 전
  // 날짜 기준값. 서로 다른 규정의 날짜라 이름을 나눠 두었고, 하나로 합치지 않아요(CT-072).
  var LEGAL_DATES = {
    REDEV_REGIME_FIRST_APPLY: '2018-01-25',   // 재개발: 이 날 이후 '최초 사업시행계획인가 신청'부터 현행 양도 제한 적용(그 전은 경과규정 확인)
    RESALE_LIMIT_INTRODUCED: '2017-10-24',    // 재분양(5년) 제한 신설일. 위 날짜와 혼용 금지
    RETRO_37_3_7_FROM: '2025-10-16',          // 시행령 37조3항7호(지정 전 허가 신청) 예외가 소급 적용되는 지정일 하한
    RECON_2Y_SPECIAL_DENIED_FROM: '2015-09-30', // 재건축 2017 경과 특례: 이 날 이후 인가는 불인정(법제처 19-0689). 그 전은 다른 조건 검토 → 보류
    SPECIAL_7056_BEFORE: '2003-12-31'         // 법률 7056 부칙 특례: 최초 조합인가·종전 소유자 취득이 이 날 이전
  };
  var DAYS_REPORT_WINDOW = 60;               // 지정일부터 60일 이내 신고(시행령 37조3항6호). 59일째까지는 확실히 이내, 60일째는 셈법 미정 → 보류
  var YEARS_RESALE_LIMIT = 5;
  // 설명용 근거 표기: GPT 정비사업 담당 댓글(CT-021·050·055·072)에서 옮겼고, 이 코드를 쓴 쪽이 원문을 대조하지는 않았어요.
  var NOTE_REFS = {
    'land-permit-separate-hold': '토지거래허가는 별도 법령 — 이 판정에 섞지 않아요',
    'land-permit-unverified': '토지거래허가 값에 출처·유효기간이 없어 쓰지 않았어요',
    'residency-deferral-hold': '정비사업 이주·철거 거주 유예 전용 규정 미확보(CT-072)',
    'supply-count-hold': '도시정비법 39조·76조 (공급 주택 수는 별도)',
    'cash-liquidation-not-asserted': '도시정비법 77조 (기준일 뒤 단순 매수만으로 현금청산 단정 금지)',
    'rights-allocation-review': '도시정비법 77조 (필지분할 등 권리산정 검토)',
    'resale-limit-review': '도시정비법 72조 6항 (5년 재분양 제한 검토)',
    'resale-limit-history-hold': '재분양 제한 과거 적용례 미확보 — 보류(CT-072)',
    'contract-termination-hold': '민법 565조 · 대법원 2022다256624 (해제 가능 여부는 자동 판정 안 함)',
    'co-owner-representative-separate': '법제처 22-0544 (기존 공유자 대표 변경은 신규 양수인과 별도)',
    'mixed-project-22-0018': '법제처 22-0018 (재개발 단일 조합의 규제지역 혼합 — 재개발 단일 조합에만 적용)',
    'joint-resale-review': '법제처 22-0018 (통합 분양공고 전제 재분양 제한 별도 검토)',
    'joint-resale-unconfirmed': '통합 분양공고 여부 미확인',
    'zone-expansion-not-exclusion': '구역 확대만으로 특례를 배제할 수 없음(판례 precSeq 70772)',
    'newly-included-rights-separate': '새로 편입된 물건의 권리는 따로 확인',
    'current-exceptions-separate': '현행 예외는 별도로 확인',
    'permit-apply-not-before-designation': '허가 신청이 지정일보다 앞서지 않아 37조3항7호 예외 대상 아님',
    'single-acquisition-date-only': '양수 관련 날짜가 하나뿐이라 계약·잔금·등기 사이에 인가일이 끼는지 확인하지 못했어요',
    'acquisition-kind-assumed-ordinary': '양수 종류를 말하지 않아 일반 양수로 가정했어요',
    'residency-exemption-not-auto': '철거·이주 사실만으로 실거주 의무 면제로 보지 않아요 — 승인 기록 확인 전까지 면제 아님',
    'special-right-tax-not-generalized': '특수 입주권의 과세 취급은 일반화하지 않아요 — 사례별 확인',
    'post-notice-residual-rights-unconfirmed': '이전고시 뒤 남은 조합원 권리(청산·정산 등) 여부 미확인',
    'post-notice-bylaws-unconfirmed': '정관·규약상 지위 승계·양도 규정 미확인',
    'post-notice-special-terms-unconfirmed': '매매계약 특약(권리 승계 여부) 미확인',
    'biz-approval-not-used-for-first-apply': '사업시행계획인가일로 최초 신청일을 추정하지 않아요'
  };

  var DATE_KEYS = ['designation', 'contract', 'permitApply', 'permitApprove', 'report', 'balance', 'registration', 'acquisition',
    'unionApproval', 'firstBizApply', 'bizApproval', 'mgmtApproval', 'constructionStart', 'completion', 'transferNotice',
    'priorMgmtApproval', 'newApplication', 'demolition', 'rightsBasis', 'parcelSplit', 'contractFeePaid', 'installmentPlanned',
    'installmentActual', 'firstUnionApproval', 'originalAcquisition', 'zoneExpansion'];
  var REG_KEYS = ['overheated', 'adjustment', 'landPermit'];
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  /** 실제 달력에 있는 'YYYY-MM-DD'(1900~2100)만 통과. 아니면 null. 시각이 붙은 값·슬래시·2월 30일은 모두 null. */
  function parseDate(v) {
    if (typeof v !== 'string') return null;
    var m = DATE_RE.exec(v);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || y > 2100) return null;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return v;
  }
  function cmpDate(a, b) { return a === b ? 0 : (a < b ? -1 : 1); }       // 검증된 날짜 문자열만
  function dayNo(s) { var m = DATE_RE.exec(s); return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000; }
  function addYears(s, n) { var m = DATE_RE.exec(s); return new Date(Date.UTC(+m[1] + n, +m[2] - 1, +m[3])).toISOString().slice(0, 10); }
  function isText(v) { return typeof v === 'string' && v.trim() !== ''; }
  function uniq(a) { var o = []; a.forEach(function (x) { if (o.indexOf(x) < 0) o.push(x); }); return o; }

  /** 규제 한 가지(값+출처+유효기간). 출처·기간이 없거나 기준일을 덮지 못하면 값을 쓰지 않고 null로 내려요(CT-050). */
  function normReg(entry, refDate) {
    var out = { value: null, reason: null };
    if (entry === true || entry === false) { out.reason = 'source-missing'; return out; }   // 출처 없는 값은 모름
    if (!entry || typeof entry !== 'object') { out.reason = 'not-provided'; return out; }
    if (entry.value !== true && entry.value !== false) { out.reason = entry.value == null ? 'unknown' : 'not-boolean'; return out; }
    var s = entry.source;
    if (!s || typeof s !== 'object' || !(isText(s.noticeId) || isText(s.url))) { out.reason = 'source-missing'; return out; }
    var from = parseDate(s.effectiveFrom);
    var openEnded = s.effectiveUntil === null;                  // 열린 기간은 null을 직접 써야 해요(빠뜨린 것과 구분)
    var until = openEnded ? null : parseDate(s.effectiveUntil);
    if (!from || (!openEnded && !until)) { out.reason = 'period-missing'; return out; }
    if (!refDate) { out.reason = 'ref-date-missing'; return out; }
    if (cmpDate(refDate, from) < 0 || (until && cmpDate(refDate, until) > 0)) { out.reason = 'period-not-covering'; return out; }
    out.value = entry.value;
    return out;
  }

  /**
   * 사업 전체(정비구역)와 규제 지역이 겹치는지에 대한 증거 요약 → true / false / null.
   * 공간 계산은 MAP 몫이에요. 여기서는 MAP이 준 요약만 읽어요(공간 연산 없음).
   * true = 후보 증거일 뿐 확정이 아니에요. false는 완전한 공식 경계와 규제 목록이 모두 확인됐을 때만.
   * ev = { relation, overlapAreaM2, toleranceM2, rights:{status}, zone:{official,complete,versionFrom,versionUntil,crs},
   *        regulation:{official,listComplete,noticeId|url,effectiveFrom,effectiveUntil,basis,adminBoundaryAsOf,crs} }
   */
  function overlapVerdict(ev, refDate) {
    var why = [];
    function out(v) { return { verdict: v, reasons: why.slice(), candidateOnly: v === true }; }
    if (!ev || typeof ev !== 'object') { why.push('evidence-missing'); return out(null); }
    var z = ev.zone || {}, r = ev.regulation || {};
    if (typeof ev.toleranceM2 !== 'number' || !isFinite(ev.toleranceM2) || ev.toleranceM2 <= 0) why.push('tolerance-missing');
    if (ev.relation === 'positive-overlap' && (typeof ev.overlapAreaM2 !== 'number' || !isFinite(ev.overlapAreaM2) || ev.overlapAreaM2 < 0)) why.push('overlap-area-invalid');
    if (!ev.rights || ev.rights.status !== 'confirmed') why.push('rights-unconfirmed');          // 이용권 미확인
    if (z.official !== true || r.official !== true) why.push('unofficial-source');               // 공식 자료 아님
    if (!isText(r.noticeId) && !isText(r.url)) why.push('regulation-notice-missing');
    if (!isText(z.crs) || !isText(r.crs)) why.push('crs-missing');
    else if (z.crs.trim().toUpperCase() !== r.crs.trim().toUpperCase()) why.push('crs-mismatch');          // 좌표계가 다르면 변환 근거 없이 비교하지 않아요
    var ref = parseDate(refDate);
    if (!ref) why.push('ref-date-missing');
    var zf = parseDate(z.versionFrom), rf = parseDate(r.effectiveFrom);
    var zuOpen = z.versionUntil === null, ruOpen = r.effectiveUntil === null;
    var zu = zuOpen ? null : parseDate(z.versionUntil), ru = ruOpen ? null : parseDate(r.effectiveUntil);
    if (!zf || (!zuOpen && !zu) || !rf || (!ruOpen && !ru)) why.push('version-period-missing');
    else if (ref && (cmpDate(ref, zf) < 0 || (zu && cmpDate(ref, zu) > 0) || cmpDate(ref, rf) < 0 || (ru && cmpDate(ref, ru) > 0))) why.push('version-not-effective');
    if (r.basis === 'admin-district') {                       // 행정구역 기준 규제는 같은 시점의 행정경계가 있어야 해요(예: 2013 경계는 불가)
      var ab = parseDate(r.adminBoundaryAsOf);
      if (!ab || (rf && cmpDate(ab, rf) < 0)) why.push('admin-boundary-outdated');
    } else if (r.basis !== 'polygon') why.push('basis-unknown');
    if (why.length) return out(null);
    switch (ev.relation) {
      case 'positive-overlap':
        if (typeof ev.toleranceM2 !== 'number' || !(ev.toleranceM2 > 0)) { why.push('tolerance-missing'); return out(null); }
        if (typeof ev.overlapAreaM2 !== 'number' || !isFinite(ev.overlapAreaM2) || !(ev.overlapAreaM2 > ev.toleranceM2)) { why.push('within-tolerance'); return out(null); }
        return out(true);
      case 'no-overlap':
        if (z.complete !== true) why.push('zone-boundary-incomplete');
        if (r.listComplete !== true) why.push('regulation-list-incomplete');
        return why.length ? out(null) : out(false);
      case 'boundary-touch': case 'within-tolerance': case 'point-only': case 'missing':
        why.push(ev.relation); return out(null);
      default:
        why.push('relation-unknown'); return out(null);
    }
  }

  var STATUS_LABEL = {
    unknown: '아직 판정할 수 없어요 · 확인할 자료가 남아 있어요',
    restriction_not_applicable: '이 조항의 양도 제한 대상이 아니에요 · 입주권을 받는다는 뜻은 아니에요',
    restriction_candidate: '양도 제한에 해당할 수 있어요 · 확정이 아니에요',
    exception_review: '예외에 해당하는지 따로 확인해야 해요 · 예외를 인정한다는 뜻이 아니에요'
  };
  function restrictionLabel(status) { return STATUS_LABEL[status] || STATUS_LABEL.unknown; }

  /**
   * 조합원 지위 양도 제한 후보 판정.
   * input = {
   *   type: 'redev'|'recon', legalHistory:{confirmed, transitionConfirmed},
   *   regulation:{ overheated:{value,source}, adjustment:{...}, landPermit:{...} },   // 값은 true|false|null, source={noticeId|url, effectiveFrom, effectiveUntil|null}
   *   project:{ singleAssociation, jointResaleNotice, overlap:{ overheated: <overlapVerdict 증거> } },
   *   dates:{ ... DATE_KEYS ... }, claims:['delay-after-construction'|'recon-2017-2y'|'special-7056-2003'],
   *   evidence:{ permitContract }, context:{ acquisitionKind, sameHouseholdOtherRight, coOwnerTransfer, applicationStatus, residencyDeferralApproved }
   * }
   * 결과 = { status, holds[], why[], notes[], noteRefs{}, exceptionScreens[], rights:{status:'hold',reasons[]}, approval:false, roi:null, legalConfirmed:false, label }
   */
  function judgeRestriction(input) {
    input = input || {};
    var holds = [], why = [], notes = [], screens = [], rightsWhy = ['rights-not-judged'];
    var ctx = input.context || {}, ev = input.evidence || {}, proj = input.project || {}, lh = input.legalHistory || {};
    function hold(c) { if (holds.indexOf(c) < 0) holds.push(c); }
    function note(c) { if (notes.indexOf(c) < 0) notes.push(c); }

    var type = input.type === 'redev' || input.type === 'recon' ? input.type : null;
    var d = {}, rawD = input.dates || {};
    DATE_KEYS.forEach(function (k) {
      var v = rawD[k];
      if (v == null || v === '') { d[k] = null; return; }
      d[k] = parseDate(v);
      if (!d[k]) hold('invalid-date:' + k);
    });
    var rg = input.regulation || {}, reg = {};
    REG_KEYS.forEach(function (k) { reg[k] = normReg(rg[k], d.acquisition); });

    function finish(status) {
      // 규제 3종 중 39조 판정에 쓰는 건 투기과열지구뿐. 나머지는 별도 표시만.
      if (reg.landPermit.value === true) {
        note('land-permit-separate-hold');
        if (d.demolition) { note('residency-deferral-hold'); note('residency-exemption-not-auto'); }
      } else if (rg.landPermit && rg.landPermit.value === true) note('land-permit-unverified');
      if (ctx.specialRight === true) note('special-right-tax-not-generalized');
      if (ctx.sameHouseholdOtherRight === true) { note('supply-count-hold'); rightsWhy.push('supply-count-76'); }
      if (ctx.coOwnerTransfer && typeof ctx.coOwnerTransfer === 'object') note('co-owner-representative-separate');
      var kind = ctx.acquisitionKind == null ? 'purchase' : ctx.acquisitionKind;
      if (d.rightsBasis && d.acquisition && kind === 'purchase' && cmpDate(d.acquisition, d.rightsBasis) > 0) { note('cash-liquidation-not-asserted'); rightsWhy.push('rights-basis-77'); }
      if (d.rightsBasis && d.parcelSplit && cmpDate(d.parcelSplit, d.rightsBasis) > 0) { note('rights-allocation-review'); rightsWhy.push('rights-basis-77'); }
      if (d.priorMgmtApproval && d.newApplication) {
        if (cmpDate(d.priorMgmtApproval, LEGAL_DATES.RESALE_LIMIT_INTRODUCED) < 0) { note('resale-limit-history-hold'); rightsWhy.push('resale-history-hold'); }
        else if (cmpDate(d.newApplication, addYears(d.priorMgmtApproval, YEARS_RESALE_LIMIT)) <= 0) { note('resale-limit-review'); rightsWhy.push('resale-5y-72-6'); }
      }
      if (d.contractFeePaid) note('contract-termination-hold');
      if (ctx.applicationStatus !== 'applied' && ctx.applicationStatus !== 'not-applied') rightsWhy.push('application-status-unknown');
      var refs = {};
      notes.forEach(function (c) { refs[c] = NOTE_REFS[c] || null; });
      return { status: status, holds: holds.slice(), why: uniq(why), notes: notes.slice(), noteRefs: refs, exceptionScreens: screens,
        rights: { status: 'hold', reasons: uniq(rightsWhy) }, approval: false, roi: null, legalConfirmed: false, legalBasisStatus: LEGAL_BASIS_STATUS,
        label: restrictionLabel(status) };
    }
    var U = RESTRICTION_STATUS.unknown, N = RESTRICTION_STATUS.notApplicable, C = RESTRICTION_STATUS.candidate, E = RESTRICTION_STATUS.exceptionReview;

    // ---- 1단계: 핵심 자료·법령 적용 이력·규제 확인 ----
    if (!type) hold('type-unknown');
    if (lh.confirmed !== true) hold('legal-history-unconfirmed');
    if (!d.acquisition) hold('acquisition-date-missing');
    if (reg.overheated.value == null) hold('overheated-' + reg.overheated.reason);
    var viaProject = false;
    if (reg.overheated.value === false) {
      var ov = overlapVerdict((proj.overlap || {}).overheated, d.acquisition);
      if (ov.verdict === true) {
        if (type === 'redev' && proj.singleAssociation === true) viaProject = true;      // 재개발 단일 조합만(22-0018). 다른 경우로 넓히지 않아요
        else hold('project-overlap-scope-unconfirmed');
      } else if (ov.verdict === null) hold('project-overlap-unconfirmed');
      else why.push('not-overheated-project-confirmed');
    }
    if (holds.length) return finish(U);
    if (reg.overheated.value === false && !viaProject) { why.push('not-overheated-confirmed'); return finish(N); }
    if (viaProject) { note('mixed-project-22-0018'); why.push('overheated-via-project-overlap'); }

    // ---- 2단계: 이전고시 이후 · 재개발 경과 · 인가일 확인 ----
    if (d.transferNotice && cmpDate(d.acquisition, d.transferNotice) >= 0) {
      hold('post-transfer-notice');
      // 신축 소유권 거래와 남은 조합원 지위는 별개. 아래 전제가 모두 '확인됨(true)'이어도 지위 승계를 판정하지 않고 보류해요(근거 미확정).
      var pm = ctx.postNotice || {};
      if (pm.residualRights !== true && pm.residualRights !== false) note('post-notice-residual-rights-unconfirmed');
      if (pm.bylawsChecked !== true) note('post-notice-bylaws-unconfirmed');
      if (pm.specialTermsChecked !== true) note('post-notice-special-terms-unconfirmed');
      rightsWhy.push('post-notice-succession-not-judged');
      return finish(U);
    }  // 신축 소유권과 조합원 지위는 별개 — 자동 승계 금지
    var authKey = type === 'recon' ? 'unionApproval' : 'mgmtApproval';
    if (type === 'redev') {
      if (!d.firstBizApply) { hold('first-biz-apply-missing'); if (d.bizApproval) note('biz-approval-not-used-for-first-apply'); }
      else if (cmpDate(d.firstBizApply, LEGAL_DATES.REDEV_REGIME_FIRST_APPLY) < 0) {
        if (lh.transitionConfirmed === true) { why.push('pre-2018-01-25-transition'); return finish(N); }
        hold('transition-unconfirmed');
      }
    }
    if (!d[authKey]) hold(authKey + '-missing');
    if (holds.length) return finish(U);

    // ---- 3단계: 양수 시점과 인가일의 선후 (계약·잔금·등기 중 하나를 일률 기준으로 삼지 않아요) ----
    var acqDates = ['acquisition', 'contract', 'balance', 'registration'].map(function (k) { return d[k]; }).filter(Boolean);
    var before = 0, after = 0, same = 0;
    acqDates.forEach(function (x) { var c = cmpDate(x, d[authKey]); if (c < 0) before++; else if (c > 0) after++; else same++; });
    if (same) { hold('order-ambiguous-same-day'); return finish(U); }
    if (before && after) { hold('acquisition-timing-straddles-authorization'); return finish(U); }
    if (!after) { why.push('acquired-before-authorization'); return finish(N); }
    if (acqDates.length === 1) note('single-acquisition-date-only');

    // ---- 4단계: 예외 후보 (예외를 인정하지 않고 '확인 대상'으로만 표시) ----
    var kind = ctx.acquisitionKind == null ? null : ctx.acquisitionKind;
    if (kind === null) note('acquisition-kind-assumed-ordinary');
    var claims = Array.isArray(input.claims) ? input.claims : [];
    if ((kind === 'inheritance' || kind === 'divorce') && claims.indexOf('special-7056-2003') < 0) hold('acquisition-kind-exception-unconfirmed');
    else if (kind !== null && kind !== 'purchase' && kind !== 'inheritance' && kind !== 'divorce') hold('acquisition-kind-unsupported');

    if (d.designation && d.contract && cmpDate(d.contract, d.designation) < 0 && cmpDate(d.acquisition, d.designation) > 0) {   // 지정 전 계약
      var s6 = { id: 'designation-contract-37-3-6', ref: '도시정비법 시행령 37조 3항 6호', assessment: 'review', missing: [], counted: true };
      if (!d.report) { s6.assessment = 'report-missing'; s6.missing.push('report'); }
      else {
        var diff = dayNo(d.report) - dayNo(d.designation);
        if (diff < 0) { s6.assessment = 'report-before-designation'; s6.counted = false; }
        else if (diff < DAYS_REPORT_WINDOW) s6.assessment = 'within-' + DAYS_REPORT_WINDOW + '-days';
        else if (diff === DAYS_REPORT_WINDOW) hold('report-deadline-day-boundary');
        else { s6.assessment = 'outside-' + DAYS_REPORT_WINDOW + '-days'; s6.counted = false; }
      }
      screens.push(s6);
    }
    if (d.permitApply) {                                                                                                     // 지정 전 허가 신청
      if (!d.designation) hold('designation-missing-for-permit-screen');
      else if (cmpDate(d.designation, LEGAL_DATES.RETRO_37_3_7_FROM) < 0) hold('retroactivity-unconfirmed');
      else if (cmpDate(d.permitApply, d.designation) < 0) {
        var s7 = { id: 'permit-apply-37-3-7', ref: '도시정비법 시행령 37조 3항 7호 (대통령령 36073 부칙 2조)', assessment: 'review', missing: [], counted: true };
        if (!d.permitApprove) s7.missing.push('permit-approval');
        else if (cmpDate(d.permitApprove, d.permitApply) < 0) hold('permit-date-order-invalid');
        if (!d.contract) s7.missing.push('contract');
        else if (d.permitApprove && cmpDate(d.contract, d.permitApprove) < 0) s7.missing.push('contract-not-after-permit');
        if (ev.permitContract !== true) s7.missing.push('permit-contract-evidence');
        screens.push(s7);
      } else note('permit-apply-not-before-designation');
    }
    claims.forEach(function (id) {
      if (id === 'delay-after-construction') {
        var s3 = { id: 'delay-after-construction-37-3-3', ref: '도시정비법 시행령 37조 3항 3호 · 법제처 24-0893', assessment: 'review', missing: [], counted: true };
        if (!d.constructionStart) s3.missing.push('construction-start');
        if (d.completion && cmpDate(d.completion, d.acquisition) === 0) hold('completion-same-day-as-acquisition');
        else if (d.completion && cmpDate(d.completion, d.acquisition) < 0) s3.assessment = 'interpretation-not-recognized';  // 준공 뒤 이전고시 전 양도
        screens.push(s3);
      } else if (id === 'recon-2017-2y') {
        if (type !== 'recon') hold('claim-type-mismatch:recon-2017-2y');
        else if (cmpDate(d.unionApproval, LEGAL_DATES.RECON_2Y_SPECIAL_DENIED_FROM) >= 0) {
          screens.push({ id: 'recon-2017-2y-special', ref: '법제처 19-0689', assessment: 'prior-special-not-recognized', missing: [], counted: true });
          note('current-exceptions-separate');
        } else hold('historical-exception-hold:recon-2017-2y');
      } else if (id === 'special-7056-2003') {
        if (type !== 'recon') hold('claim-type-mismatch:special-7056-2003');
        else if (!d.firstUnionApproval || !d.originalAcquisition) hold('historical-exception-dates-missing');
        else if (cmpDate(d.firstUnionApproval, LEGAL_DATES.SPECIAL_7056_BEFORE) >= 0 || cmpDate(d.originalAcquisition, LEGAL_DATES.SPECIAL_7056_BEFORE) >= 0)
          screens.push({ id: 'special-7056-2003', ref: '법률 7056 부칙 · 시행령 37조 3항 4호', assessment: 'dates-not-met', missing: [], counted: false });
        else if (kind === 'inheritance' || kind === 'divorce') {
          screens.push({ id: 'special-7056-2003', ref: '법률 7056 부칙 · 시행령 37조 3항 4호', assessment: 'review', missing: ['special-evidence'], counted: true });
          if (d.zoneExpansion) { note('zone-expansion-not-exclusion'); note('newly-included-rights-separate'); }
        } else hold('successor-kind-unconfirmed');       // 매매 등으로 넘어간 경우 자동 승계 금지
      } else hold('exception-claim-unsupported:' + String(id).slice(0, 40));
    });
    if (viaProject) note(proj.jointResaleNotice === true ? 'joint-resale-review' : 'joint-resale-unconfirmed');
    if (viaProject && proj.jointResaleNotice === true) rightsWhy.push('resale-5y-72-6');
    if (holds.length) return finish(U);
    var counted = screens.filter(function (s) { return s.counted; });
    if (counted.length) { why.push('exception-screen-matched'); return finish(E); }
    why.push('restriction-requirements-met');
    return finish(C);
  }

  var api = { FIELDS: FIELDS, KEYS: KEYS, GAIN_LABEL: GAIN_LABEL, EXCLUDED: EXCLUDED, parseNumber: parseNumber, validateField: validateField, validateInputs: validateInputs,
    regState: regState, findStage: findStage, stageState: stageState, stageCheckActions: stageCheckActions, judgeTransfer: judgeTransfer,
    stageYears: stageYears, stageYearsHint: stageYearsHint, analyze: analyze, fieldStates: fieldStates, investPrep: investPrep , judgeRestriction: judgeRestriction, overlapVerdict: overlapVerdict, restrictionLabel: restrictionLabel, parseDate: parseDate, RESTRICTION_STATUS: RESTRICTION_STATUS, LEGAL_DATES: LEGAL_DATES};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JGRedev = api;
})(typeof window !== 'undefined' ? window : this);
