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

  // ---------- 입력 검사 ----------
  function checkLoan(o) {
    var err = [];
    if (!fin(o.principalWon) || o.principalWon <= 0 || o.principalWon > MAX_WON) err.push('principalWon');
    if (!fin(o.annualRatePct) || o.annualRatePct < 0 || o.annualRatePct > MAX_RATE) err.push('annualRatePct');
    if (!Number.isInteger(o.months) || o.months < 1 || o.months > MAX_MONTHS) err.push('months');
    if (o.method != null && ['annuity', 'equal_principal', 'bullet'].indexOf(o.method) < 0) err.push('method');
    return err;
  }

  // 원리금균등 월 상환 계수(원금 1원당 월 상환액)
  function annuityFactor(annualRatePct, months) {
    var r = annualRatePct / 100 / 12;
    return r === 0 ? 1 / months : r / (1 - Math.pow(1 + r, -months));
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
  function resolveRate(o) {
    var mode = o.mode || 'auto', today = o.today || todayKST(), warn = [];
    if (mode === 'manual' || (o.manual != null && o.manual !== '')) {
      var mv = Number(o.manual);
      if (!fin(mv) || mv < 0 || mv > MAX_RATE) return { status: 'invalid', ratePct: null, source: 'manual', warnings: ['manual-out-of-range'] };
      return { status: 'ok', ratePct: mv, source: 'manual', warnings: [] };
    }
    var e = o.entry;
    if (!e || !fin(e.ratePct)) return { status: 'missing', ratePct: null, source: null, warnings: ['no-rate'] };
    if (e.validUntil && isDay(e.validUntil) && today > e.validUntil) return { status: 'expired', ratePct: null, source: 'auto', basis: e, warnings: ['expired: 직접 입력하거나 가정임을 밝히고 선택하세요'] };
    if (e.verification_status !== 'verified') warn.push('unverified');
    if (e.substitute) warn.push('substitute: ' + (e.substituteNote || '유형이 다른 대표금리를 대신 써요'));
    var bump = mode === 'conservative' ? (fin(o.scenarioBumpPp) ? o.scenarioBumpPp : 1) : 0;
    return { status: 'ok', ratePct: e.ratePct + bump, source: mode === 'conservative' ? 'conservative' : 'auto', scenarioBumpPp: bump, hypothetical: bump !== 0, basis: e, warnings: warn };
  }

  // ---------- 규제 ----------
  // rule.validUntil(YYYY-MM-DD, 한국 날짜)이 지났으면 expired. 기한이 없으면 'no-expiry'. 자동 연장하지 않아요.
  function regulationStatus(rule, today) {
    today = today || todayKST();
    if (!rule) return 'unknown';
    if (rule.validUntil == null) return 'no-expiry';
    if (!isDay(rule.validUntil)) return 'unknown';
    return today > rule.validUntil ? 'expired' : 'active';
  }

  // 스트레스 DSR: 상환 계산 금리(paymentRatePct)에 규제 가산(dsrStressAddOnPp)을 더해 연 원리금을 계산(원리금균등만).
  function calculateStressDSR(o) {
    var err = [];
    if (!fin(o.annualIncomeWon) || o.annualIncomeWon <= 0 || o.annualIncomeWon > MAX_WON) err.push('annualIncomeWon');
    if (o.existingAnnualDebtServiceWon != null && (!fin(o.existingAnnualDebtServiceWon) || o.existingAnnualDebtServiceWon < 0)) err.push('existingAnnualDebtServiceWon');
    if (!fin(o.dsrStressAddOnPp) || o.dsrStressAddOnPp < 0 || o.dsrStressAddOnPp > 10) err.push('dsrStressAddOnPp');
    if (!fin(o.dsrLimitPct) || o.dsrLimitPct <= 0 || o.dsrLimitPct > 100) err.push('dsrLimitPct');
    var le = checkLoan({ principalWon: o.principalWon, annualRatePct: o.paymentRatePct, months: o.months, method: 'annuity' });
    err = err.concat(le.map(function (k) { return k === 'annualRatePct' ? 'paymentRatePct' : k; }));
    if (o.method && o.method !== 'annuity') err.push('method-unsupported');
    if (err.length) return { ok: false, err: err };
    var stressRate = o.paymentRatePct + o.dsrStressAddOnPp;
    var annual = Math.round(o.principalWon * annuityFactor(stressRate, o.months) * 12);
    var total = annual + (o.existingAnnualDebtServiceWon || 0);
    var dsr = total / o.annualIncomeWon * 100;
    return { ok: true, err: [], stressRatePct: stressRate, annualDebtServiceWon: annual, totalAnnualDebtServiceWon: total, dsrPct: Math.round(dsr * 100) / 100, withinLimit: dsr <= o.dsrLimitPct + 1e-9 };
  }

  // 대출 한도 추정 = min(LTV, 상한, DSR 한도). 규제 기한이 지났거나 필요한 값이 없으면 판정 보류(hold).
  function estimateLoanLimit(o) {
    var today = o.today || todayKST(), st = regulationStatus(o.regulation, today);
    if (st === 'expired') return { status: 'hold', reason: 'regulation-expired', limitWon: null, regulation: st };
    if (st === 'unknown') return { status: 'hold', reason: 'regulation-unknown', limitWon: null, regulation: st };
    var err = [];
    if (!fin(o.priceWon) || o.priceWon <= 0 || o.priceWon > MAX_WON) err.push('priceWon');
    if (!fin(o.annualIncomeWon) || o.annualIncomeWon < 0 || o.annualIncomeWon > MAX_WON) err.push('annualIncomeWon');
    if (!fin(o.ltvPct) || o.ltvPct < 0 || o.ltvPct > 100) err.push('ltvPct');
    if (o.capWon != null && (!fin(o.capWon) || o.capWon < 0)) err.push('capWon');
    if (!fin(o.dsrLimitPct) || o.dsrLimitPct <= 0 || o.dsrLimitPct > 100) err.push('dsrLimitPct');
    if (!fin(o.paymentRatePct) || o.paymentRatePct < 0 || o.paymentRatePct > MAX_RATE) err.push('paymentRatePct');
    if (!fin(o.dsrStressAddOnPp) || o.dsrStressAddOnPp < 0 || o.dsrStressAddOnPp > 10) err.push('dsrStressAddOnPp');
    if (!Number.isInteger(o.months) || o.months < 1 || o.months > MAX_MONTHS) err.push('months');
    if (o.existingAnnualDebtServiceWon != null && (!fin(o.existingAnnualDebtServiceWon) || o.existingAnnualDebtServiceWon < 0)) err.push('existingAnnualDebtServiceWon');
    if (err.length) return { status: 'invalid', err: err, limitWon: null, regulation: st };
    var ltv = o.priceWon * o.ltvPct / 100;
    var cap = o.capWon == null ? Infinity : o.capWon;
    var f = annuityFactor(o.paymentRatePct + o.dsrStressAddOnPp, o.months) * 12;
    var room = o.annualIncomeWon * o.dsrLimitPct / 100 - (o.existingAnnualDebtServiceWon || 0);
    var dsr = Math.max(0, room / f);
    var parts = [['ltv', ltv], ['cap', cap], ['dsr', dsr]].filter(function (x) { return isFinite(x[1]); });
    var by = parts.reduce(function (a, b) { return b[1] < a[1] ? b : a; });
    return { status: 'estimate', limitWon: Math.max(0, Math.floor(by[1])), bindingConstraint: by[0],
      parts: { ltvWon: Math.floor(ltv), capWon: o.capWon == null ? null : o.capWon, dsrWon: Math.floor(dsr) }, regulation: st };
  }

  // ---------- 자료 검사 ----------
  // ds: finance-rates 형식(docs/FINANCE-DATA-SPEC.md). 형식 오류는 errors(사용 금지), 주의는 warnings.
  function validateFinanceData(ds, today) {
    today = today || todayKST();
    var errors = [], warnings = [];
    if (!ds || typeof ds !== 'object') return { ok: false, errors: ['not-object'], warnings: [] };
    if (ds.schemaVersion !== SCHEMA) errors.push('schemaVersion');
    if (!Array.isArray(ds.rates)) errors.push('rates');
    var src = ds.sources && typeof ds.sources === 'object' ? ds.sources : null;
    if (!src) errors.push('sources');
    var seen = {};
    (ds.rates || []).forEach(function (r, i) {
      var at = 'rates[' + i + ']' + (r && r.id ? '(' + r.id + ')' : '');
      if (!r || typeof r !== 'object') { errors.push(at + ' not-object'); return; }
      if (!r.id || seen[r.id]) errors.push(at + ' id'); seen[r.id] = 1;
      if (!r.productType) errors.push(at + ' productType');
      if (r.unit !== 'annual_pct') errors.push(at + ' unit');
      if (r.ratePct !== null && (!fin(r.ratePct) || r.ratePct < 0 || r.ratePct > MAX_RATE)) errors.push(at + ' ratePct');
      if (!isMonth(r.baseMonth)) errors.push(at + ' baseMonth');
      ['publishedAt', 'retrievedAt'].forEach(function (k) { if (r[k] != null && !isDay(r[k])) errors.push(at + ' ' + k); });
      if (r.validUntil != null && !isDay(r.validUntil)) errors.push(at + ' validUntil');
      if (['verified', 'unverified', 'stale'].indexOf(r.verification_status) < 0) errors.push(at + ' verification_status');
      if (!r.sourceId || !src || !src[r.sourceId]) errors.push(at + ' sourceId');
      if (r.substitute && !r.substituteNote) errors.push(at + ' substituteNote');
      if (r.validUntil && isDay(r.validUntil) && today > r.validUntil) warnings.push(at + ' expired');
      if (r.retrievedAt && r.publishedAt && r.retrievedAt < r.publishedAt) warnings.push(at + ' retrievedAt<publishedAt');
    });
    if (src) Object.keys(src).forEach(function (k) {
      var s = src[k] || {};
      if (!/^https:\/\//.test(s.url || '')) errors.push('sources.' + k + ' url');
      if (['allowed', 'unverified', 'restricted'].indexOf(s.license_status) < 0) errors.push('sources.' + k + ' license_status');
      if (s.license_status !== 'allowed') warnings.push('sources.' + k + ' license-not-confirmed');
    });
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  var api = { SCHEMA: SCHEMA, MAX_WON: MAX_WON, todayKST: todayKST, annuityFactor: annuityFactor, calculateSchedule: calculateSchedule, calculateRepayment: calculateRepayment,
    calculateInterestCost: calculateInterestCost, calculateRateScenarios: calculateRateScenarios, resolveRate: resolveRate, regulationStatus: regulationStatus,
    calculateStressDSR: calculateStressDSR, estimateLoanLimit: estimateLoanLimit, validateFinanceData: validateFinanceData };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JGFinance = api;
})(typeof self !== 'undefined' ? self : this);
