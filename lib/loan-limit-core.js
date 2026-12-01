/* 집길 대출 한도 4종 제약 판정 (CT-094, 통합개발실) — 독립 순수 함수. 화면·네트워크·저장소·법률 계수 없음.
 * 브라우저: window.JGLoanLimit, Node: require('./lib/loan-limit-core.js'). lib/finance-core.js를 고치지 않고 따로 있어요.
 * 규격: docs/CT-027 (공통 금융·세금 계약 §2) — LTV · DSR · 상품 상한 · 규제 상한 각각
 *   applicable(적용) / not_applicable(비적용, 근거 필수) / unknown(모름) 중 하나. 하나라도 모르면 최종 한도는 HOLD.
 * 원칙: 모름을 0 또는 '제한 없음'으로 채우지 않음 · 명시적 0은 0 · 금액은 원 단위 안전 정수 · 가격 기준 값은 따로 두고 고른 것만 사용 ·
 *       근거(출처·기준일·검증)와 유효기간이 맞지 않으면 그 제약은 모름으로 취급 · 같은 제약에 상충하는 규칙이 있으면 HOLD.
 * 이 모듈은 실제 법률 수치를 담지 않아요. 호출하는 쪽이 검증된 값을 넣어요(숫자는 입력, 판정만 해요). 실제 승인액이 아니라 추정이에요.
 */
(function (root) {
  'use strict';
  var RULE_VERSION = 'loan-limit/1';
  var MAX_WON = 1e13;                     // finance-core와 같은 상한(10조원): 넘으면 단위 실수로 봄
  var MAX_MONTHS = 600, MAX_RATE = 30;    // 기간·금리 프로그램 안전 범위(법률 기준 아님)
  var KEYS = ['ltv', 'dsr', 'productCap', 'regulatoryCap'];
  var PRICE_KEYS = ['purchasePriceWon', 'bidPriceWon', 'appraisalValueWon', 'marketValueWon', 'lenderRecognizedValueWon', 'regulatoryPriceWon'];
  var APPL = ['applicable', 'not_applicable', 'unknown'];

  function todayKST(now) { now = now || new Date(); return new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10); }
  function isDay(s) { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; var d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; }
  function has(o, k) { return !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function missing(v) { return v === undefined || v === null; }                              // 공백 문자열·NaN은 '없음'이 아니라 형식 오류로 봐요
  function safeWon(v) { return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_WON; }   // 명시적 0 허용
  function finNum(v) { return typeof v === 'number' && isFinite(v); }

  // ---------- 근거·유효기간 ----------
  // ev = {sourceId, asOf, verification:'verified'|'partial'|'unverified', validFrom?, validUntil, temporary:boolean}
  // 반환 {usable, code}: usable=false면 그 제약은 '모름'으로 취급(HOLD). code = 이유.
  function evidenceCheck(ev, today) {
    if (!isObj(ev)) return { usable: false, code: 'evidence-missing' };
    if (typeof ev.sourceId !== 'string' || !ev.sourceId.trim()) return { usable: false, code: 'source-missing' };
    if (!isDay(ev.asOf)) return { usable: false, code: 'asOf-invalid' };
    if (ev.asOf > today) return { usable: false, code: 'asOf-future' };
    if (ev.verification !== 'verified') return { usable: false, code: ev.verification === 'partial' ? 'evidence-partial' : 'evidence-unverified' };
    if (typeof ev.temporary !== 'boolean') return { usable: false, code: 'temporary-missing' };
    if (!has(ev, 'validUntil')) return { usable: false, code: 'validUntil-missing' };          // 키 없음 = 모름(보류), null = 기한 없음
    if (ev.validUntil === null) { if (ev.temporary) return { usable: false, code: 'temporary-needs-validUntil' }; }
    else if (!isDay(ev.validUntil)) return { usable: false, code: 'validUntil-invalid' };
    if (!missing(ev.validFrom) && !isDay(ev.validFrom)) return { usable: false, code: 'validFrom-invalid' };
    if (!missing(ev.validFrom) && ev.validUntil !== null && ev.validFrom > ev.validUntil) return { usable: false, code: 'validity-reversed' };
    if (!missing(ev.validFrom) && today < ev.validFrom) return { usable: false, code: 'not-yet' };
    if (ev.validUntil !== null && today > ev.validUntil) return { usable: false, code: 'expired' };
    return { usable: true, code: 'ok' };
  }

  // ---------- 가격 기준 ----------
  // prices[key] = {valueWon, sourceId, asOf, verification} — 여섯 가지는 서로 다른 값이라 섞지 않아요.
  function priceBasis(prices, key, today) {
    if (PRICE_KEYS.indexOf(key) < 0) return { ok: false, status: 'invalid', code: 'basisKey-unknown' };
    var p = isObj(prices) ? prices[key] : null;
    if (missing(p)) return { ok: false, status: 'hold', code: 'basis-missing' };
    if (!isObj(p)) return { ok: false, status: 'invalid', code: 'basis-format' };
    if (missing(p.valueWon)) return { ok: false, status: 'hold', code: 'basis-missing' };
    if (!safeWon(p.valueWon)) return { ok: false, status: 'invalid', code: 'basis-valueWon' };
    if (typeof p.sourceId !== 'string' || !p.sourceId.trim()) return { ok: false, status: 'hold', code: 'basis-source-missing' };
    if (!isDay(p.asOf)) return { ok: false, status: 'hold', code: 'basis-asOf-invalid' };
    if (p.asOf > today) return { ok: false, status: 'hold', code: 'basis-asOf-future' };
    if (p.verification !== 'verified') return { ok: false, status: 'hold', code: 'basis-unverified' };   // 확인되지 않은 가격으로 한도를 만들지 않음
    return { ok: true, valueWon: p.valueWon, ref: p.sourceId, key: key };
  }

  // ---------- 개별 규칙 계산 ----------
  function annuityFactor(annualRatePct, months) { var r = annualRatePct / 100 / 12; return r === 0 ? 1 / months : r / -Math.expm1(-months * Math.log1p(r)); }
  function pctScaled(pct) {   // 소수 4자리까지의 %를 정수(1e-4%)로. 더 정밀하면 거부(부동소수 오차 방지)
    if (!finNum(pct) || pct < 0 || pct > 100) return null;
    var s = Math.round(pct * 1e4); return Math.abs(pct * 1e4 - s) < 1e-6 ? s : null;
  }

  // 한 규칙(rule) → {applicability, limitWon|null, status:'ok'|'hold'|'invalid', code, refs[]}
  function evalRule(key, rule, ctx) {
    var out = { key: key, applicability: 'unknown', limitWon: null, status: 'hold', code: null, refs: [] };
    if (!isObj(rule)) { out.code = 'rule-missing'; return out; }
    if (APPL.indexOf(rule.applicability) < 0) { out.status = missing(rule.applicability) ? 'hold' : 'invalid'; out.code = missing(rule.applicability) ? 'applicability-missing' : 'applicability-invalid'; return out; }
    out.applicability = rule.applicability;
    if (rule.applicability === 'unknown') { out.code = 'unknown'; return out; }
    var ev = evidenceCheck(rule.evidence, ctx.today);
    if (isObj(rule.evidence) && typeof rule.evidence.sourceId === 'string') out.refs.push(rule.evidence.sourceId);
    if (!ev.usable) { out.applicability = 'unknown'; out.status = 'hold'; out.code = 'evidence:' + ev.code; return out; }   // 근거 없는 적용/비적용은 모름
    if (rule.applicability === 'not_applicable') { out.status = 'ok'; out.code = 'not-applicable'; return out; }

    // applicable: 값이 꼭 있어야 해요(없거나 형식 오류 = 입력 오류)
    var lim;
    if (key === 'productCap' || key === 'regulatoryCap') {
      if (!safeWon(rule.limitWon)) { out.status = 'invalid'; out.code = 'limitWon-invalid'; return out; }
      lim = rule.limitWon;                                      // 명시적 0 = 한도 0원
    } else if (key === 'ltv') {
      var ps = pctScaled(rule.ltvPct);
      if (ps === null) { out.status = 'invalid'; out.code = 'ltvPct-invalid'; return out; }          // 0은 허용, 문자열·음수·101·초정밀은 거부
      var b = priceBasis(ctx.prices, rule.basisKey, ctx.today);
      if (!b.ok) { out.status = b.status; out.code = b.code; out.applicability = b.status === 'hold' ? 'unknown' : out.applicability; return out; }
      out.refs.push(b.ref); out.basisKey = b.key; out.basisWon = b.valueWon;
      lim = Number(BigInt(b.valueWon) * BigInt(ps) / 1000000n);   // 원 단위 내림, 부동소수 없이
    } else {   // dsr
      var income = rule.annualIncomeWon, errs = [];
      if (missing(income)) { out.code = 'income-missing'; out.applicability = 'unknown'; return out; }
      if (!safeWon(income)) errs.push('annualIncomeWon');
      var dp = pctScaled(rule.dsrLimitPct); if (dp === null || dp === 0) errs.push('dsrLimitPct');
      if (!finNum(rule.paymentRatePct) || rule.paymentRatePct < 0 || rule.paymentRatePct > MAX_RATE) errs.push('paymentRatePct');
      if (!finNum(rule.dsrStressAddOnPp) || rule.dsrStressAddOnPp < 0 || rule.dsrStressAddOnPp > 10) errs.push('dsrStressAddOnPp');
      if (!Number.isInteger(rule.months) || rule.months < 1 || rule.months > MAX_MONTHS) errs.push('months');
      if (rule.repayMethod !== 'annuity') errs.push('repayMethod');            // 원리금균등만 추정. 다른 방식은 한도 계산 안 함
      if (errs.length) { out.status = 'invalid'; out.code = 'dsr-input:' + errs.join(','); return out; }
      if (missing(rule.existingAnnualDebtServiceWon)) { out.applicability = 'unknown'; out.code = 'existing-debt-unknown'; return out; }   // 모름 ≠ 0
      if (!safeWon(rule.existingAnnualDebtServiceWon)) { out.status = 'invalid'; out.code = 'dsr-input:existingAnnualDebtServiceWon'; return out; }
      var room = Number(BigInt(income) * BigInt(dp) / 1000000n) - rule.existingAnnualDebtServiceWon;
      var f = annuityFactor(rule.paymentRatePct + rule.dsrStressAddOnPp, rule.months) * 12;
      lim = Math.max(0, Math.floor(room / f));
      out.assumption = '원리금균등 추정(스트레스 가산 포함), 실제 심사와 달라요';
    }
    if (!safeWon(lim)) { out.status = 'invalid'; out.code = 'limit-overflow'; return out; }
    out.status = 'ok'; out.limitWon = lim; out.code = 'applicable';
    return out;
  }

  // 제약 하나에 규칙이 여러 개일 수 있어요(rules[] 또는 단일). 합치는 규칙:
  //  - 하나라도 invalid → invalid · 하나라도 모름/보류 → 모름(HOLD)
  //  - 같은 제약에 적용과 비적용이 함께 있으면 상충 → HOLD(어느 쪽도 고르지 않음)
  //  - 같은 id 중복 → 상충 · 적용이 여러 개면 가장 작은 값(동률은 모두 기록)
  function resolveConstraint(key, spec, ctx) {
    var list = Array.isArray(spec) ? spec : (spec === undefined || spec === null ? [] : [spec]);
    var res = { key: key, applicability: 'unknown', limitWon: null, status: 'hold', reasons: [], refs: [], rules: [] };
    if (!list.length) { res.reasons.push(key + ':rule-missing'); return res; }
    var seen = {}, dup = false;
    list.forEach(function (r) { if (isObj(r) && !missing(r.id)) { if (seen[r.id]) dup = true; seen[r.id] = 1; } });
    var ev = list.map(function (r) { return evalRule(key, r, ctx); });
    res.rules = ev.map(function (e) { return { applicability: e.applicability, status: e.status, code: e.code, limitWon: e.limitWon, basisKey: e.basisKey || null }; });
    ev.forEach(function (e) { e.refs.forEach(function (x) { if (res.refs.indexOf(x) < 0) res.refs.push(x); }); });
    var bad = ev.filter(function (e) { return e.status === 'invalid'; });
    if (bad.length) { res.status = 'invalid'; res.reasons = bad.map(function (e) { return key + ':' + e.code; }); return res; }
    if (dup) { res.reasons.push(key + ':conflict-duplicate-id'); return res; }
    var hold = ev.filter(function (e) { return e.status !== 'ok'; });
    if (hold.length) { res.reasons = hold.map(function (e) { return key + ':' + e.code; }); return res; }
    var app = ev.filter(function (e) { return e.applicability === 'applicable'; }), na = ev.filter(function (e) { return e.applicability === 'not_applicable'; });
    if (app.length && na.length) { res.reasons.push(key + ':conflict-applicable-vs-not_applicable'); return res; }
    res.status = 'ok';
    if (na.length) { res.applicability = 'not_applicable'; return res; }
    res.applicability = 'applicable';
    res.limitWon = app.reduce(function (m, e) { return e.limitWon < m ? e.limitWon : m; }, app[0].limitWon);
    res.assumptions = app.filter(function (e) { return e.assumption; }).map(function (e) { return e.assumption; });
    return res;
  }

  // ---------- 최종 판정 ----------
  // input = {today?, prices:{...여섯 가격}, constraints:{ltv, dsr, productCap, regulatoryCap}}
  // 반환 {status:'estimate'|'hold'|'invalid', limitWon(내림 원, hold면 null), binding:[동률 포함 제약], constraints, partial?, reasons[], assumptions[], sourceRefs[], asOf, ruleVersion}
  function estimateLimits(input) {
    var out = { status: 'hold', limitWon: null, binding: [], constraints: {}, reasons: [], assumptions: ['추정값이며 실제 승인액이 아니에요'], sourceRefs: [], asOf: null, ruleVersion: RULE_VERSION };
    if (!isObj(input)) { out.status = 'invalid'; out.reasons.push('input-missing'); return out; }
    var today = missing(input.today) ? todayKST() : input.today;
    if (!isDay(today)) { out.status = 'invalid'; out.reasons.push('today-invalid'); return out; }
    out.asOf = today;
    var cs = isObj(input.constraints) ? input.constraints : {};
    var unknownKeys = Object.keys(cs).filter(function (k) { return KEYS.indexOf(k) < 0; });
    if (unknownKeys.length) { out.status = 'invalid'; out.reasons.push('constraint-unknown:' + unknownKeys.join(',')); return out; }
    var ctx = { today: today, prices: input.prices };
    var anyInvalid = false, anyHold = false, applicable = [];
    KEYS.forEach(function (k) {
      var r = resolveConstraint(k, cs[k], ctx);
      out.constraints[k] = { applicability: r.applicability, status: r.status, limitWon: r.limitWon, reasons: r.reasons, rules: r.rules };
      r.refs.forEach(function (x) { if (out.sourceRefs.indexOf(x) < 0) out.sourceRefs.push(x); });
      (r.assumptions || []).forEach(function (a) { if (out.assumptions.indexOf(a) < 0) out.assumptions.push(a); });
      if (r.status === 'invalid') { anyInvalid = true; out.reasons = out.reasons.concat(r.reasons); }
      else if (r.status !== 'ok') { anyHold = true; out.reasons = out.reasons.concat(r.reasons); }
      if (r.status === 'ok' && r.applicability === 'applicable') applicable.push({ key: k, limitWon: r.limitWon });
    });
    if (anyInvalid) { out.status = 'invalid'; }
    else if (anyHold) { out.status = 'hold'; }
    else if (!applicable.length) { out.status = 'hold'; out.reasons.push('no-applicable-constraint'); }   // 전부 비적용이면 한도가 정해지지 않음 → 보류
    else {
      var min = applicable.reduce(function (m, x) { return x.limitWon < m ? x.limitWon : m; }, applicable[0].limitWon);
      out.status = 'estimate'; out.limitWon = min;
      out.binding = applicable.filter(function (x) { return x.limitWon === min; }).map(function (x) { return x.key; });
      return out;
    }
    // 부분 계산: 확인된 제약만의 최소값. 최종 한도가 아니고 0도 승인도 아니에요.
    var ok = [];
    KEYS.forEach(function (k) { var c = out.constraints[k]; if (c.status === 'ok' && c.applicability === 'applicable') ok.push(c.limitWon); });
    if (!anyInvalid && ok.length) out.partial = { upperBoundWon: Math.min.apply(null, ok), note: '확인된 제약만의 값(모르는 제약이 있어 실제 한도는 이보다 작거나 같을 수 있어요). 최종 한도 아님' };
    return out;
  }

  // ---------- 기존 finance-core.estimateLoanLimit 호환 ----------
  // 모든 제약이 판정되고 LTV·DSR가 적용일 때만 기존 입력 모양으로 바꿔요. 기존 함수는 capWon null을 '제한 없음'으로 보므로
  // 모름 상태에서는 절대 넘기지 않아요(ok:false). 비적용 상한(둘 다)만 capWon:null로 넘겨요.
  function toLegacyInput(input, extra) {
    var r = estimateLimits(input);
    if (r.status !== 'estimate') return { ok: false, reason: 'not-estimate:' + r.status, result: r };
    var c = r.constraints, ltv = (input.constraints.ltv), dsr = input.constraints.dsr;
    var one = function (x) { return Array.isArray(x) ? (x.length === 1 ? x[0] : null) : x; };
    ltv = one(ltv); dsr = one(dsr);
    if (!ltv || !dsr || c.ltv.applicability !== 'applicable' || c.dsr.applicability !== 'applicable') return { ok: false, reason: 'legacy-needs-single-applicable-ltv-and-dsr', result: r };
    var caps = [c.productCap, c.regulatoryCap].filter(function (x) { return x.applicability === 'applicable'; }).map(function (x) { return x.limitWon; });
    var legacy = {
      priceWon: c.ltv.rules[0].basisKey ? input.prices[c.ltv.rules[0].basisKey].valueWon : null, ltvPct: ltv.ltvPct,
      capWon: caps.length ? Math.min.apply(null, caps) : null,
      annualIncomeWon: dsr.annualIncomeWon, dsrLimitPct: dsr.dsrLimitPct, paymentRatePct: dsr.paymentRatePct, dsrStressAddOnPp: dsr.dsrStressAddOnPp,
      months: dsr.months, existingAnnualDebtServiceWon: dsr.existingAnnualDebtServiceWon, today: r.asOf
    };
    for (var k in (extra || {})) if (Object.prototype.hasOwnProperty.call(extra, k)) legacy[k] = extra[k];   // regulation 등은 호출하는 쪽이 넣어요
    return { ok: true, legacy: legacy, result: r };
  }

  var api = { RULE_VERSION: RULE_VERSION, KEYS: KEYS, PRICE_KEYS: PRICE_KEYS, estimateLimits: estimateLimits, evidenceCheck: evidenceCheck, priceBasis: priceBasis, toLegacyInput: toLegacyInput };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.JGLoanLimit = api;
})(typeof self !== 'undefined' ? self : this);
