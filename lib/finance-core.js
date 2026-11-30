/* 집길 공통 금융 계산 (HOME-003) — 순수 함수만. 화면(DOM)·네트워크·저장소를 쓰지 않아요.
 * 브라우저: window.JGFinance, Node: require('./lib/finance-core.js').
 * 단위 규칙: 금액 = 원(정수로 반올림해 돌려줌), 기간 = 개월, 금리 = 연 %, 금리 차이 = %p(pp).
 *   paymentRatePct(실제 상환 계산 금리) · scenarioBumpPp(가상 시나리오 가산) · dsrStressAddOnPp(규제 스트레스 가산)는 서로 독립이에요.
 * 원칙: 모르는 값은 null(0으로 채우지 않음). 기한이 지난 규제는 자동 연장하지 않고 한도 판정을 보류해요.
 *   사용자가 직접 넣은 금리는 자동값으로 덮어쓰지 않아요. 결과는 모두 추정이며 금융회사 심사와 다를 수 있어요.
 * 상세 규격: docs/FINANCE-DATA-SPEC.md
 */
(function (root) {
  'use strict';
  var SCHEMA = 1;
  var MAX_WON = 1e13;      // 10조원: 넘으면 단위 실수로 보고 계산하지 않아요
  var MAX_MONTHS = 600;    // 50년
  var MAX_RATE = 30;       // 연 30%

  function todayKST(now) { now = now || new Date(); return new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10); }
  var isDay = function (s) { if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false; var d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
  var isMonth = function (s) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(s || ''); };
  var fin = function (v) { return typeof v === 'number' && isFinite(v); };
  var has = function (o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); };

  // 단위 변환(화면은 만원, 이 모듈은 원). 연결할 때 이 두 함수만 써요.
  function manToWon(v) { return fin(v) ? Math.round(v * 10000) : null; }
  function wonToMan(v) { return fin(v) ? v / 10000 : null; }

  // 금리 값 읽기: 숫자 또는 "4.5" 같은 10진 문자열만. null·빈칸·공백·true/false·"0x5"·"1e1"은 금리가 아니에요.
  // 반환: {st:'missing'|'invalid'|'ok', v}. 명시적 0은 ok(0%)예요.
  function parseRate(v) {
    if (v === undefined || v === null) return { st: 'missing', v: null };
    if (typeof v === 'string') { var t = v.trim(); if (t === '') return { st: 'missing', v: null }; if (!/^\d+(\.\d+)?$/.test(t)) return { st: 'invalid', v: null }; v = Number(t); }
    else if (typeof v !== 'number') return { st: 'invalid', v: null };
    if (!fin(v) || v < 0 || v > MAX_RATE) return { st: 'invalid', v: null };
    return { st: 'ok', v: v };
  }

  // 기한 상태(금리·규제 공통). validUntil 키가 없으면 unknown(작성자가 빠뜨림 → 보류), null이면 no-expiry(기한 없음을 명시),
  // 형식 오류는 invalid, effectiveFrom 전이면 not-yet, 지나면 expired. 날짜는 한국 날짜(YYYY-MM-DD).
  function validityStatus(rec, today) {
    today = today || todayKST();
    if (!rec || typeof rec !== 'object') return 'unknown';
    var ef = has(rec, 'effectiveFrom') && rec.effectiveFrom != null ? rec.effectiveFrom : null;
    if (ef !== null && !isDay(ef)) return 'invalid';
    // 시작일이 종료일보다 늦은 모순 자료는 '아직 시작 전'이 아니라 오류예요(QA-003).
    if (ef !== null && has(rec, 'validUntil') && isDay(rec.validUntil) && ef > rec.validUntil) return 'invalid';
    if (ef !== null && today < ef) return 'not-yet';
    if (!has(rec, 'validUntil')) return 'unknown';
    if (rec.validUntil === null) return 'no-expiry';
    if (!isDay(rec.validUntil)) return 'invalid';
    return today > rec.validUntil ? 'expired' : 'active';
  }

  // ---------- 입력 검사 ----------
  function checkLoan(o) {
    var err = [];
    if (!Number.isInteger(o.principalWon) || o.principalWon < 0 || o.principalWon > MAX_WON) err.push('principalWon');   // 원 단위 정수, 0원 허용
    if (!fin(o.annualRatePct) || o.annualRatePct < 0 || o.annualRatePct > MAX_RATE) err.push('annualRatePct');
    if (!Number.isInteger(o.months) || o.months < 1 || o.months > MAX_MONTHS) err.push('months');
    if (o.method != null && ['annuity', 'equal_principal', 'bullet'].indexOf(o.method) < 0) err.push('method');
    return err;
  }

  // 원리금균등 월 상환 계수(원금 1원당 월 상환액)
  function annuityFactor(annualRatePct, months) {
    var r = annualRatePct / 100 / 12;
    // 아주 작은 금리에서도 정확하게: 1-(1+r)^-n = -expm1(-n·log1p(r))
    return r === 0 ? 1 / months : r / -Math.expm1(-months * Math.log1p(r));
  }

  // ---------- 상환 일정 ----------
  // method: annuity(원리금균등) · equal_principal(원금균등) · bullet(만기일시). 월 단위, 마지막 달에 남은 원금 정리.
  function calculateSchedule(o) {
    var err = checkLoan(o); if (err.length) return { ok: false, err: err, rows: [] };
    // 원 단위 정수로 계산해요: 이자 = 남은 원금 × 월 이율(반올림). 원리금균등은 매달 같은 금액, 마지막 달에 남은 원금 정리.
    var P = Math.round(o.principalWon), n = o.months, r = o.annualRatePct / 100 / 12, m = o.method || 'annuity', bal = P, rows = [];
    var pay = m === 'annuity' ? Math.round(P * annuityFactor(o.annualRatePct, n)) : null, eq = Math.round(P / n);
    for (var k = 1; k <= n; k++) {
      var it = Math.round(bal * r), pr;
      if (k === n) pr = bal;
      else if (m === 'annuity') pr = Math.min(bal, Math.max(0, pay - it));
      else if (m === 'equal_principal') pr = Math.min(bal, eq);
      else pr = 0;
      bal -= pr;
      rows.push({ month: k, principalWon: pr, interestWon: it, paymentWon: pr + it, balanceWon: bal });
    }
    return { ok: true, err: [], rows: rows };
  }

  function calculateRepayment(o) {
    var s = calculateSchedule(o); if (!s.ok) return { ok: false, err: s.err };
    var pays = s.rows.map(function (x) { return x.paymentWon; });
    var ti = s.rows.reduce(function (a, x) { return a + x.interestWon; }, 0);
    return { ok: true, err: [], method: o.method || 'annuity', firstPaymentWon: pays[0], maxPaymentWon: Math.max.apply(null, pays), lastPaymentWon: pays[pays.length - 1],
      totalInterestWon: ti, totalPaymentWon: o.principalWon + ti, annualFirstYearWon: pays.slice(0, 12).reduce(function (a, b) { return a + b; }, 0) };
  }

  // 정해진 기간(개월) 안에 내는 이자 — 예: 2·5·10년 비교. 대출 기간보다 길면 대출 기간까지만.
  function calculateInterestCost(o, horizonMonths) {
    if (!Number.isInteger(horizonMonths) || horizonMonths < 1) return { ok: false, err: ['horizonMonths'] };
    var s = calculateSchedule(o); if (!s.ok) return { ok: false, err: s.err };
    var rows = s.rows.slice(0, horizonMonths);
    return { ok: true, err: [], months: rows.length, interestWon: rows.reduce(function (a, x) { return a + x.interestWon; }, 0),
      principalPaidWon: rows.reduce(function (a, x) { return a + x.principalWon; }, 0), balanceWon: rows.length ? rows[rows.length - 1].balanceWon : o.principalWon };
  }

  // 가상 금리 시나리오: 기준 금리에 scenarioBumpPp를 더한 경우들. 실제 금리 예측이 아니에요.
  function calculateRateScenarios(o, bumpsPp) {
    bumpsPp = bumpsPp || [0, 1];
    return bumpsPp.map(function (pp) {
      var rate = o.annualRatePct + pp;
      var r = calculateRepayment(Object.assign({}, o, { annualRatePct: rate }));
      return { scenarioBumpPp: pp, annualRatePct: rate, hypothetical: pp !== 0, result: r };
    });
  }

  // ---------- 금리 고르기 ----------
  // entry: 자료의 금리 한 건(규격 참고). manual: 사용자가 넣은 연 %(있으면 그대로 사용, 덮어쓰지 않음).
  // mode: 'auto' | 'conservative'(자동 + scenarioBumpPp, 가상) | 'manual'.
  // o: {entry, source(출처 레코드), dataset({sample, sources}), manual, mode, scenarioBumpPp, today}
  // 자동 적용은 '운영 가능' 자료만: 검증됨(verified) + 시험용 아님 + 이용허락(allowed) + 기한 active. 아니면 blocked(금리 null, 참고값 candidatePct만).
  function resolveRate(o) {
    o = o || {};
    var mode = o.mode || 'auto', today = o.today || todayKST(), warn = [];
    var m = parseRate(o.manual);
    if (mode === 'manual' || m.st !== 'missing') {
      // 직접 입력은 자동값으로 덮어쓰지 않아요. 빈칸·공백·null은 0%가 아니라 '입력 없음'.
      if (m.st === 'missing') return { status: 'missing', ratePct: null, source: 'manual', warnings: ['manual-empty'] };
      if (m.st === 'invalid') return { status: 'invalid', ratePct: null, source: 'manual', warnings: ['manual-invalid'] };
      return { status: 'ok', ratePct: m.v, source: 'manual', warnings: [] };
    }
    var e = o.entry;
    if (!e || e.ratePct === undefined || e.ratePct === null) return { status: 'missing', ratePct: null, source: null, warnings: ['no-rate'] };
    // 자료의 금리는 숫자여야 해요. "4.2" 같은 문자열은 '없음'이 아니라 자료 오류로 진단해요(QA-003). 사용자에게는 어느 쪽이든 적용 안 함.
    if (typeof e.ratePct !== 'number') return { status: 'invalid', ratePct: null, source: null, warnings: ['data-rate-not-number'] };
    if (parseRate(e.ratePct).st !== 'ok') return { status: 'invalid', ratePct: null, source: null, warnings: ['data-rate-out-of-range'] };
    var ds = o.dataset || {}, src = o.source || (ds.sources && e.sourceId ? ds.sources[e.sourceId] : null);
    var vs = validityStatus(e, today), block = [];
    if (vs !== 'active') block.push('validity-' + vs);
    if (e.verification_status !== 'verified') block.push('unverified');
    if (e.sample === true || ds.sample === true) block.push('sample');
    if (!src || src.license_status !== 'allowed') block.push('license-not-allowed');
    if (e.substitute) warn.push('substitute: ' + (e.substituteNote || '유형이 다른 대표금리를 대신 써요'));
    var bump = 0;
    if (mode === 'conservative') {
      var bp = o.scenarioBumpPp === undefined ? 1 : o.scenarioBumpPp;
      if (!fin(bp) || bp < 0 || bp > 5) return { status: 'invalid', ratePct: null, source: 'conservative', warnings: ['bump-out-of-range'] };
      bump = bp;
    }
    var rate = Math.round((e.ratePct + bump) * 1e6) / 1e6;
    if (rate > MAX_RATE) return { status: 'invalid', ratePct: null, source: mode, warnings: ['rate-out-of-range'] };
    if (block.length) return { status: vs === 'expired' ? 'expired' : 'blocked', ratePct: null, candidatePct: rate, source: 'auto', basis: e, warnings: block.concat(warn) };
    return { status: 'ok', ratePct: rate, source: mode === 'conservative' ? 'conservative' : 'auto', scenarioBumpPp: bump, hypothetical: bump !== 0, basis: e, warnings: warn };
  }

  // ---------- 규제 ----------
  // 규제 항목별 기한(validityStatus) + 검증 상태. active·no-expiry이면서 verified일 때만 '사용 가능'.
  // 반환: active · no-expiry · expired · not-yet · invalid · unknown(키 없음) · unverified. 자동 연장하지 않아요.
  function regulationStatus(rule, today) {
    var vs = validityStatus(rule, today);
    if (vs !== 'active' && vs !== 'no-expiry') return vs;
    if (rule.verification_status !== 'verified') return 'unverified';
    return vs;
  }

  // 스트레스 DSR: 상환 계산 금리(paymentRatePct)에 규제 가산(dsrStressAddOnPp)을 더해 연 원리금을 계산(원리금균등만).
  function calculateStressDSR(o) {
    var err = [];
    if (!fin(o.annualIncomeWon) || o.annualIncomeWon <= 0 || o.annualIncomeWon > MAX_WON) err.push('annualIncomeWon');
    var debtKnown = o.existingAnnualDebtServiceWon !== undefined && o.existingAnnualDebtServiceWon !== null;   // 미입력 ≠ 0원
    if (debtKnown && (!fin(o.existingAnnualDebtServiceWon) || o.existingAnnualDebtServiceWon < 0)) err.push('existingAnnualDebtServiceWon');
    if (!fin(o.dsrStressAddOnPp) || o.dsrStressAddOnPp < 0 || o.dsrStressAddOnPp > 10) err.push('dsrStressAddOnPp');
    if (!fin(o.dsrLimitPct) || o.dsrLimitPct <= 0 || o.dsrLimitPct > 100) err.push('dsrLimitPct');
    var le = checkLoan({ principalWon: o.principalWon, annualRatePct: o.paymentRatePct, months: o.months, method: 'annuity' });
    err = err.concat(le.map(function (k) { return k === 'annualRatePct' ? 'paymentRatePct' : k; }));
    if (o.method && o.method !== 'annuity') return { ok: false, status: 'hold', err: ['method-unsupported'], reason: '원리금균등 외 상환방식의 DSR 계산 기준은 공식 확인 전이라 보류해요' };
    if (err.length) return { ok: false, err: err };
    var stressRate = o.paymentRatePct + o.dsrStressAddOnPp;
    var annual = Math.round(o.principalWon * annuityFactor(stressRate, o.months) * 12);
    var total = annual + (debtKnown ? o.existingAnnualDebtServiceWon : 0);
    var dsr = total / o.annualIncomeWon * 100;
    // 기존 부채를 모르면 DSR은 '새 대출만'의 값이고 한도 판정은 하지 않아요(null).
    return { ok: true, err: [], stressRatePct: stressRate, annualDebtServiceWon: annual, totalAnnualDebtServiceWon: debtKnown ? total : null, existingDebtKnown: debtKnown,
      dsrPct: Math.round(dsr * 100) / 100, withinLimit: debtKnown ? dsr <= o.dsrLimitPct + 1e-9 : null };
  }

  // 대출 한도 추정 = min(LTV, 상한, DSR 한도). 규제 기한이 지났거나 필요한 값이 없으면 판정 보류(hold).
  function estimateLoanLimit(o) {
    // 원리금균등·loanrules의 LTV/상한/DSR 구조를 가정한 추정. 규제가 사용 가능(active·no-expiry+verified)할 때만 계산해요.
    var today = o.today || todayKST(), st = regulationStatus(o.regulation, today);
    if (st !== 'active' && st !== 'no-expiry') return { status: 'hold', reason: 'regulation-' + st, limitWon: null, regulation: st };
    if (o.existingAnnualDebtServiceWon === undefined || o.existingAnnualDebtServiceWon === null) return { status: 'hold', reason: 'existing-debt-unknown', limitWon: null, regulation: st };
    var err = [];
    if (!fin(o.priceWon) || o.priceWon <= 0 || o.priceWon > MAX_WON) err.push('priceWon');
    if (!fin(o.annualIncomeWon) || o.annualIncomeWon < 0 || o.annualIncomeWon > MAX_WON) err.push('annualIncomeWon');
    if (!fin(o.ltvPct) || o.ltvPct < 0 || o.ltvPct > 100) err.push('ltvPct');
    if (o.capWon != null && (!fin(o.capWon) || o.capWon < 0)) err.push('capWon');
    if (!fin(o.dsrLimitPct) || o.dsrLimitPct <= 0 || o.dsrLimitPct > 100) err.push('dsrLimitPct');
    if (!fin(o.paymentRatePct) || o.paymentRatePct < 0 || o.paymentRatePct > MAX_RATE) err.push('paymentRatePct');
    if (!fin(o.dsrStressAddOnPp) || o.dsrStressAddOnPp < 0 || o.dsrStressAddOnPp > 10) err.push('dsrStressAddOnPp');
    if (!Number.isInteger(o.months) || o.months < 1 || o.months > MAX_MONTHS) err.push('months');
    if (!fin(o.existingAnnualDebtServiceWon) || o.existingAnnualDebtServiceWon < 0) err.push('existingAnnualDebtServiceWon');
    if (err.length) return { status: 'invalid', err: err, limitWon: null, regulation: st };
    var ltv = o.priceWon * o.ltvPct / 100;
    var cap = o.capWon == null ? Infinity : o.capWon;
    var f = annuityFactor(o.paymentRatePct + o.dsrStressAddOnPp, o.months) * 12;
    var room = o.annualIncomeWon * o.dsrLimitPct / 100 - o.existingAnnualDebtServiceWon;
    var dsr = Math.max(0, room / f);
    var parts = [['ltv', ltv], ['cap', cap], ['dsr', dsr]].filter(function (x) { return isFinite(x[1]); });
    var by = parts.reduce(function (a, b) { return b[1] < a[1] ? b : a; });
    return { status: 'estimate', limitWon: Math.max(0, Math.floor(by[1])), bindingConstraint: by[0],
      parts: { ltvWon: Math.floor(ltv), capWon: o.capWon == null ? null : o.capWon, dsrWon: Math.floor(dsr) }, regulation: st };
  }

  // ---------- 자료 검사 ----------
  // ds: finance-rates 형식(docs/FINANCE-DATA-SPEC.md). 형식 오류는 errors(사용 금지), 주의는 warnings.
  // ---------- 규제 항목 관리 (DEV-004) ----------
  // loanrules.json의 regulations[] 하나하나를 검사해요. 규칙:
  //  - temporary(한시) 규제는 validUntil 날짜가 꼭 있어야 해요(null 불가).
  //  - validUntil: null(기한 없음)은 verified인 비한시 규제에만 허용.
  //  - 키 누락·형식 오류·기한 지남·시작 전·미검증이면 그 규제가 걸린 판정만 보류(hold). 월 상환액·이자 계산은 영향 없음.
  //  - 자동 연장·자동 해제 없음.
  // [CT-021] 규제 검증을 둘로 나눠요.
  //  ① 기간 검증(regulationPeriodCheck): 시행일·종료일·한시 여부 + 최상위 verification_status(기간을 공식 자료로 확인했는지)
  //  ② 실질 규칙 검증(regulationRuleCheck): rule.verification_status(수치·대상·조건을 공식 자료로 확인했는지) + 적용 상품 범위
  // 판정에는 둘 다 통과해야 써요. 기간만 확인된 규제(예: 지방 스트레스 DSR — 기간 확인, 0.75%p 일괄 적용은 미확인)는 보류.
  var RULE_ST = ['verified', 'partial', 'unverified'];
  var RULE_BASIS = ['regulation-text', 'official-notice', 'official-press', 'official-draft', 'secondary'];
  function regulationPeriodCheck(rule, today) {
    today = today || todayKST();
    if (!rule || typeof rule !== 'object') return { status: 'unknown', usable: false, problems: ['not-object'], daysLeft: null };
    var problems = [], st = validityStatus(rule, today);
    if (rule.temporary === true && (st === 'no-expiry')) { st = 'invalid'; problems.push('temporary-needs-validUntil'); }
    if (typeof rule.temporary !== 'boolean') problems.push('temporary-missing');
    if (rule.verification_status !== 'verified') problems.push('period-unverified');
    if (st !== 'active' && st !== 'no-expiry') problems.unshift('validity-' + st);
    var usable = (st === 'active' || st === 'no-expiry') && rule.verification_status === 'verified' && typeof rule.temporary === 'boolean';
    var daysLeft = null;
    if (isDay(rule.validUntil)) daysLeft = Math.round((Date.parse(rule.validUntil + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 864e5);
    return { status: usable ? st : (st === 'active' || st === 'no-expiry' ? 'unverified' : st), usable: usable, problems: problems, daysLeft: daysLeft };
  }

  // opts.product: 상품 유형(없으면 범위 검사를 건너뜀). rule.productScope(없으면 예전 최상위 productScope) 밖이면 product-not-covered.
  function regulationRuleCheck(rule, opts) {
    var r = rule && rule.rule;
    if (!r || typeof r !== 'object') return { status: 'missing', usable: false, problems: ['rule-missing'], basis: null };
    var problems = [], st = RULE_ST.indexOf(r.verification_status) >= 0 ? r.verification_status : 'unverified';
    if (st !== 'verified') problems.push('rule-' + st);
    var scope = Array.isArray(r.productScope) ? r.productScope : (Array.isArray(rule.productScope) ? rule.productScope : null);
    var product = opts && opts.product;
    var covered = !product || !scope || scope.indexOf(product) >= 0;
    if (!covered) problems.push('product-not-covered');
    var usable = st === 'verified' && covered;
    return { status: usable ? 'verified' : (st !== 'verified' ? st : 'product-not-covered'), usable: usable, problems: problems, basis: r.basis || null, productScope: scope };
  }

  // 두 검증을 합친 결과. status: 기간이 먼저(만료·형식 오류 등), 기간이 통과하면 규칙 상태('rule-partial' 등).
  function regulationCheck(rule, today, opts) {
    if (!rule || typeof rule !== 'object') return { id: null, status: 'unknown', usable: false, problems: ['not-object'], daysLeft: null, period: null, rule: null };
    var p = regulationPeriodCheck(rule, today), r = regulationRuleCheck(rule, opts);
    var status = !p.usable ? p.status : (!r.usable ? (r.status === 'product-not-covered' ? r.status : 'rule-' + r.status) : p.status);
    return { id: rule.id || null, status: status, usable: p.usable && r.usable, problems: p.problems.concat(r.problems), daysLeft: p.daysLeft, period: p, rule: r };
  }

  // 판정 영역(예: 'zones.local', 'landPermit')에 걸린 규제를 모아 사용 가능 여부를 정해요. 걸린 규제가 하나도 없으면 unknown(보류).
  // 반환: { usable, status, rules:[regulationCheck...], blocking:[id] }
  function regulationsFor(lr, target, today, opts) {
    var regs = lr && Array.isArray(lr.regulations) ? lr.regulations : [];
    var hit = regs.filter(function (g) { return g && Array.isArray(g.appliesTo) && g.appliesTo.indexOf(target) >= 0; });
    if (!hit.length) return { usable: false, status: 'unknown', rules: [], blocking: [], reason: 'no-regulation-record' };
    var rs = hit.map(function (g) { return regulationCheck(g, today, opts); });
    var bad = rs.filter(function (r) { return !r.usable; });
    var blocking = bad.map(function (r) { return r.id; });
    var order = ['expired', 'invalid', 'unknown', 'not-yet', 'unverified', 'rule-missing', 'rule-unverified', 'rule-partial', 'product-not-covered'];
    var worst = bad.map(function (r) { return r.status; }).sort(function (x, y) { return order.indexOf(x) - order.indexOf(y); })[0];
    // blockingDetail.part: period(기간 검증 실패) · rule(실질 규칙 미확인·상품 범위 밖)
    var detail = bad.map(function (r) { return { id: r.id, part: r.period && !r.period.usable ? 'period' : 'rule', status: r.status }; });
    return { usable: !blocking.length, status: blocking.length ? worst : 'active', rules: rs, blocking: blocking, blockingDetail: detail };
  }

  // 대출 한도 판정에 필요한 규제(구역 + DSR + 상한)를 한 번에 확인해 estimateLoanLimit의 regulation 값으로 쓸 수 있게 돌려줘요.
  // opts.product: 대출 상품 유형('variable' 변동형 기본 — loanrules.assume과 같음). 규제의 productScope 밖이면 그 판정은 보류(일괄 적용 금지, HOME-004).
  function loanLimitRegulation(lr, zoneKey, today, opts) {
    var o = { product: (opts && opts.product) || 'variable' };
    var targets = ['zones.' + zoneKey, 'dsr'];
    var z = lr && lr.zones && lr.zones[zoneKey];
    if (z && z.cap) targets.push('caps');
    var parts = targets.map(function (t) { return regulationsFor(lr, t, today, o); });
    var bad = parts.filter(function (x) { return !x.usable; });
    var usable = !bad.length, seen = {}, blocking = [], detail = [];
    bad.forEach(function (x) {
      if (!x.blocking.length) { blocking.push(x.reason || x.status); return; }
      x.blockingDetail.forEach(function (d) { if (seen[d.id]) return; seen[d.id] = 1; blocking.push(d.id); detail.push(d); });
    });
    var order = ['expired', 'invalid', 'unknown', 'not-yet', 'unverified', 'rule-missing', 'rule-unverified', 'rule-partial', 'product-not-covered'];
    var status = usable ? 'active' : bad.map(function (x) { return x.status; }).sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); })[0];
    // estimateLoanLimit은 regulationStatus를 쓰므로 같은 모양으로 바꿔 줘요.
    return { usable: usable, status: status, product: o.product, blocking: blocking, blockingDetail: detail,
      regulation: usable ? { validUntil: null, verification_status: 'verified' } : { validUntil: 'blocked', verification_status: 'unverified' } };
  }

  // 화면 안내용: 만료·곧 만료(갱신 확인)·미검증·형식 문제 목록. soonDays 안에 끝나는 한시 규제는 '갱신 확인 필요'.
  // level: hold(판정 보류 중) · renew(곧 끝남, 연장 여부 확인) · info
  function regulationNotices(lr, today, opts) {
    today = today || todayKST(); opts = opts || {};
    var soon = fin(opts.soonDays) ? opts.soonDays : 45, out = [];
    (lr && Array.isArray(lr.regulations) ? lr.regulations : []).forEach(function (g) {
      var c = regulationCheck(g, today), t = (g && g.title) || (g && g.id) || '규제';
      if (c.status === 'expired') out.push({ id: c.id, level: 'hold', code: g.validUntilKind === 'review' ? 'review-overdue' : 'expired', title: t, validUntil: g.validUntil,
        text: t + (g.validUntilKind === 'review' ? ' — 점검 기한(' + g.validUntil + ')이 지났어요. 다시 확인하기 전까지 관련 판정을 보류해요.' : ' — 기한(' + g.validUntil + ')이 지났어요. 연장·변경 공고를 확인하기 전까지 관련 판정을 보류해요.' + (g.afterExpiry ? ' ' + g.afterExpiry : '')) });
      else if (c.status === 'invalid' || c.status === 'unknown') out.push({ id: c.id, level: 'hold', code: 'validity-' + c.status, title: t, text: t + ' — 기한 정보가 없거나 형식이 맞지 않아 관련 판정을 보류해요.' });
      else if (c.status === 'not-yet') out.push({ id: c.id, level: 'info', code: 'not-yet', title: t, text: t + ' — ' + g.effectiveFrom + '부터 적용돼요.' });
      else {
        if (c.status === 'unverified') out.push({ id: c.id, level: 'hold', code: 'unverified', title: t, text: t + ' — 기간을 공식 자료로 확인하기 전이라 관련 판정을 보류해요.' });
        else if (c.rule && !c.rule.usable && c.rule.status !== 'product-not-covered') out.push({ id: c.id, level: 'hold', code: 'rule-' + c.rule.status, title: t,
          text: t + ' — ' + (c.rule.status === 'partial' ? '기간은 확인했지만 적용 조건(수치·대상)이 일부만 확인돼' : c.rule.status === 'missing' ? '적용 조건 정보가 없어' : '적용 조건(수치·대상)을 공식 자료로 확인하기 전이라') + ' 관련 판정을 보류해요.' });
        var review = g.validUntilKind === 'review';
        if ((g.temporary === true || review) && c.daysLeft != null && c.daysLeft >= 0 && c.daysLeft <= soon)
          out.push({ id: c.id, level: 'renew', code: review ? 'review-due' : 'expiring', title: t, validUntil: g.validUntil, daysLeft: c.daysLeft,
            text: t + ' — ' + g.validUntil + (review ? '까지 다시 확인해야 해요(점검 기한, ' : '에 끝나요(') + c.daysLeft + '일 남음).' + (review ? '' : ' 연장 여부를 확인해야 해요.') });
      }
    });
    var rank = { hold: 0, renew: 1, info: 2 };
    return out.sort(function (a, b) { return rank[a.level] - rank[b.level]; });
  }

  // loanrules.json 규제 목록 형식 검사(데이터 담당·CI용). 오류 = 사용 금지.
  function validateRegulations(lr) {
    var errors = [], seen = {};
    if (!lr || typeof lr !== 'object') return { ok: false, errors: ['not-object'] };
    if (!Array.isArray(lr.regulations)) return { ok: false, errors: ['regulations'] };
    var src = lr.sources && typeof lr.sources === 'object' ? lr.sources : {};
    lr.regulations.forEach(function (g, i) {
      var at = 'regulations[' + i + ']' + (g && g.id ? '(' + g.id + ')' : '');
      if (!g || typeof g !== 'object') { errors.push(at + ' not-object'); return; }
      if (!g.id || seen[g.id]) errors.push(at + ' id'); seen[g.id] = 1;
      if (!g.title) errors.push(at + ' title');
      if (typeof g.temporary !== 'boolean') errors.push(at + ' temporary');
      if (!has(g, 'validUntil')) errors.push(at + ' validUntil-missing');
      else if (g.validUntil !== null && !isDay(g.validUntil)) errors.push(at + ' validUntil-format');
      if (g.temporary === true && g.validUntil === null) errors.push(at + ' temporary-needs-validUntil');
      if (g.validUntil === null && g.verification_status !== 'verified') errors.push(at + ' null-needs-verified');
      if (g.effectiveFrom != null && !isDay(g.effectiveFrom)) errors.push(at + ' effectiveFrom-format');
      if (isDay(g.effectiveFrom) && isDay(g.validUntil) && g.effectiveFrom > g.validUntil) errors.push(at + ' effectiveFrom>validUntil');
      if (['verified', 'unverified', 'stale'].indexOf(g.verification_status) < 0) errors.push(at + ' verification_status');
      if (g.verification_status === 'verified' && !isDay(g.verifiedAt)) errors.push(at + ' verifiedAt');
      if (g.validUntilKind != null && g.validUntilKind !== 'review') errors.push(at + ' validUntilKind');
      if (g.validUntilKind === 'review' && !isDay(g.validUntil)) errors.push(at + ' review-needs-date');
      if (!g.sourceId || !src[g.sourceId]) errors.push(at + ' sourceId');
      (g.alsoSources || []).forEach(function (k) { if (!src[k]) errors.push(at + ' alsoSources:' + k); });
      if (!Array.isArray(g.appliesTo) || !g.appliesTo.length) errors.push(at + ' appliesTo');
      // 실질 규칙 검증 칸(CT-021)
      var r = g.rule;
      if (!r || typeof r !== 'object' || Array.isArray(r)) { errors.push(at + ' rule'); return; }
      if (RULE_ST.indexOf(r.verification_status) < 0) errors.push(at + ' rule.verification_status');
      if (RULE_BASIS.indexOf(r.basis) < 0) errors.push(at + ' rule.basis');
      if (!r.sourceId || !src[r.sourceId]) errors.push(at + ' rule.sourceId');
      if (r.verification_status !== 'unverified' && !isDay(r.verifiedAt)) errors.push(at + ' rule.verifiedAt');
      if (r.verification_status === 'verified' && (r.basis === 'secondary' || r.basis === 'official-draft')) errors.push(at + ' rule.verified-needs-official-final');   // 기사·예고안만으로는 verified 금지
      if (r.verification_status !== 'verified' && !r.note) errors.push(at + ' rule.note');                                                                         // 무엇이 미확인인지 적기
      if (r.productScope != null && (!Array.isArray(r.productScope) || !r.productScope.length || r.productScope.some(function (x) { return ['variable', 'mixed', 'periodic', 'fixed'].indexOf(x) < 0; }))) errors.push(at + ' rule.productScope');
    });
    return { ok: errors.length === 0, errors: errors };
  }

  // operational: 형식이 맞고(ok) 시험용이 아니며 모든 출처 이용허락이 allowed일 때만 true → 운영 자동 적용 가능.
  // ds.regulations(선택): 규제 항목별 기한·검증 상태 검사(validUntil 키 필수, 기한 없음은 null로 명시).
  function validateFinanceData(ds, today) {
    today = today || todayKST();
    var errors = [], warnings = [];
    if (!ds || typeof ds !== 'object' || Array.isArray(ds)) return { ok: false, operational: false, errors: ['not-object'], warnings: [] };
    if (ds.schemaVersion !== SCHEMA) errors.push('schemaVersion');
    var rates = Array.isArray(ds.rates) ? ds.rates : null;
    if (!rates) errors.push('rates');
    var src = ds.sources && typeof ds.sources === 'object' && !Array.isArray(ds.sources) ? ds.sources : null;
    if (!src) errors.push('sources');
    var seen = {}, licOk = true;
    (rates || []).forEach(function (r, i) {
      var at = 'rates[' + i + ']' + (r && r.id ? '(' + r.id + ')' : '');
      if (!r || typeof r !== 'object') { errors.push(at + ' not-object'); return; }
      if (!r.id || seen[r.id]) errors.push(at + ' id'); seen[r.id] = 1;
      if (!r.productType) errors.push(at + ' productType');
      if (r.unit !== 'annual_pct') errors.push(at + ' unit');
      if (r.ratePct !== null && (typeof r.ratePct !== 'number' || !fin(r.ratePct) || r.ratePct < 0 || r.ratePct > MAX_RATE)) errors.push(at + ' ratePct');
      if (!isMonth(r.baseMonth)) errors.push(at + ' baseMonth');
      ['publishedAt', 'retrievedAt'].forEach(function (k) { if (r[k] != null && !isDay(r[k])) errors.push(at + ' ' + k); });
      var vs = validityStatus(r, today);
      if (vs === 'unknown') errors.push(at + ' validUntil-missing');
      else if (vs === 'no-expiry') errors.push(at + ' validUntil-null');   // 금리는 기한 필수 — resolveRate와 같은 규칙(QA-003)
      else if (vs === 'invalid') errors.push(at + (isDay(r.effectiveFrom) && isDay(r.validUntil) && r.effectiveFrom > r.validUntil ? ' effectiveFrom>validUntil' : ' validity-invalid'));
      else if (vs === 'expired' || vs === 'not-yet') warnings.push(at + ' ' + vs);
      if (['verified', 'unverified', 'stale'].indexOf(r.verification_status) < 0) errors.push(at + ' verification_status');
      else if (r.verification_status !== 'verified') warnings.push(at + ' ' + r.verification_status);
      if (!r.sourceId || !src || !src[r.sourceId]) errors.push(at + ' sourceId');
      if (r.substitute && !r.substituteNote) errors.push(at + ' substituteNote');
      if (r.retrievedAt && r.publishedAt && r.retrievedAt < r.publishedAt) warnings.push(at + ' retrievedAt<publishedAt');
    });
    if (has(ds, 'regulations')) {
      if (!Array.isArray(ds.regulations)) errors.push('regulations');
      else ds.regulations.forEach(function (g, i) {
        var at = 'regulations[' + i + ']' + (g && g.id ? '(' + g.id + ')' : '');
        if (!g || typeof g !== 'object') { errors.push(at + ' not-object'); return; }
        if (!g.id) errors.push(at + ' id');
        var vs = validityStatus(g, today);
        if (vs === 'unknown') errors.push(at + ' validUntil-missing');
        else if (vs === 'invalid') errors.push(at + (isDay(g.effectiveFrom) && isDay(g.validUntil) && g.effectiveFrom > g.validUntil ? ' effectiveFrom>validUntil' : ' validity-invalid'));
        else if (vs === 'expired') warnings.push(at + ' expired');
        if (g.verification_status !== 'verified') warnings.push(at + ' unverified');
        if (!g.sourceId || !src || !src[g.sourceId]) errors.push(at + ' sourceId');
      });
    }
    if (src) Object.keys(src).forEach(function (k) {
      var x = src[k] || {};
      if (!/^https:\/\//.test(x.url || '')) errors.push('sources.' + k + ' url');
      if (['allowed', 'unverified', 'restricted'].indexOf(x.license_status) < 0) errors.push('sources.' + k + ' license_status');
      if (x.license_status !== 'allowed') { licOk = false; warnings.push('sources.' + k + ' license-not-confirmed'); }
    });
    if (ds.sample === true) warnings.push('sample-dataset');
    var ok = errors.length === 0;
    return { ok: ok, operational: ok && ds.sample !== true && licOk, errors: errors, warnings: warnings };
  }

  var api = { regulationCheck: regulationCheck, regulationsFor: regulationsFor, loanLimitRegulation: loanLimitRegulation, regulationNotices: regulationNotices, validateRegulations: validateRegulations, SCHEMA: SCHEMA, MAX_WON: MAX_WON, todayKST: todayKST, manToWon: manToWon, wonToMan: wonToMan, parseRate: parseRate, validityStatus: validityStatus, regulationPeriodCheck: regulationPeriodCheck, regulationRuleCheck: regulationRuleCheck, annuityFactor: annuityFactor, calculateSchedule: calculateSchedule, calculateRepayment: calculateRepayment,
    calculateInterestCost: calculateInterestCost, calculateRateScenarios: calculateRateScenarios, resolveRate: resolveRate, regulationStatus: regulationStatus,
    calculateStressDSR: calculateStressDSR, estimateLoanLimit: estimateLoanLimit, validateFinanceData: validateFinanceData };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JGFinance = api;
})(typeof self !== 'undefined' ? self : this);
