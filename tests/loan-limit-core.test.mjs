// CT-094: 대출 한도 4종 제약 판정 시험. 수치는 모두 '가정 fixture'예요(실제 법률 계수 아님, CT-027 §6 경계 사례 구조).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../lib/loan-limit-core.js');
const F = require('../lib/finance-core.js');

const T = '2026-12-01';
const EV = (o = {}) => ({ sourceId: 'fixture-src', asOf: '2026-11-30', verification: 'verified', temporary: false, validUntil: null, ...o });
const P = (v, o = {}) => ({ valueWon: v, sourceId: 'fixture-price', asOf: '2026-11-30', verification: 'verified', ...o });
const PRICES = { purchasePriceWon: P(1_000_000_000), bidPriceWon: P(1_400_000_000), appraisalValueWon: P(1_200_000_000), marketValueWon: P(1_600_000_000), lenderRecognizedValueWon: P(1_100_000_000), regulatoryPriceWon: P(900_000_000) };
const LTV = (o = {}) => ({ applicability: 'applicable', ltvPct: 50, basisKey: 'purchasePriceWon', evidence: EV(), ...o });
const DSR = (o = {}) => ({ applicability: 'applicable', annualIncomeWon: 100_000_000, dsrLimitPct: 40, paymentRatePct: 4, dsrStressAddOnPp: 0, months: 360, repayMethod: 'annuity', existingAnnualDebtServiceWon: 0, evidence: EV(), ...o });
const CAP = (won, o = {}) => ({ applicability: 'applicable', limitWon: won, evidence: EV(), ...o });
const NA = (o = {}) => ({ applicability: 'not_applicable', evidence: EV(), ...o });
const base = (c = {}, extra = {}) => ({ today: T, prices: PRICES, constraints: { ltv: LTV(), dsr: DSR(), productCap: NA(), regulatoryCap: NA(), ...c }, ...extra });
const clone = (x) => JSON.parse(JSON.stringify(x));

test('4종 모두 판정되면 estimate: 최소 제약이 한도, 원 단위 내림, 동률은 모두 기록', () => {
  const r = L.estimateLimits(base({ productCap: CAP(300_000_000) }));
  assert.equal(r.status, 'estimate');
  assert.equal(r.constraints.ltv.limitWon, 500_000_000);
  assert.equal(r.limitWon, Math.min(500_000_000, r.constraints.dsr.limitWon, 300_000_000));
  assert.ok(Number.isSafeInteger(r.limitWon));
  assert.deepEqual(r.sourceRefs.sort(), ['fixture-price', 'fixture-src']);
  assert.ok(r.assumptions.some((a) => a.includes('원리금균등')));
  // 동률
  const t = L.estimateLimits(base({ productCap: CAP(300_000_000), regulatoryCap: CAP(300_000_000) }));
  assert.deepEqual(t.binding, ['productCap', 'regulatoryCap']);
  assert.equal(t.limitWon, 300_000_000);
  assert.equal(r.ruleVersion, 'loan-limit/1'); assert.equal(r.asOf, T);
});

test('모름(unknown)은 0도 제한 없음도 아님: 한도 HOLD + 부분값은 별도 표시', () => {
  for (const key of L.KEYS) {
    const r = L.estimateLimits(base({ [key]: { applicability: 'unknown' } }));
    assert.equal(r.status, 'hold', key); assert.equal(r.limitWon, null, key);
    assert.equal(r.constraints[key].applicability, 'unknown');
  }
  const r = L.estimateLimits(base({ productCap: { applicability: 'unknown' } }));
  assert.ok(r.partial.upperBoundWon > 0 && r.partial.note.includes('최종 한도 아님'));
  assert.notEqual(r.partial.upperBoundWon, r.limitWon);
  // 규칙이 아예 없거나 applicability 칸이 없어도 모름
  for (const v of [undefined, null, [], {}]) { const x = L.estimateLimits(base({ regulatoryCap: v })); assert.equal(x.status, 'hold'); assert.equal(x.limitWon, null); }
  // 전부 비적용이면 한도가 정해지지 않으므로 보류
  const all = L.estimateLimits(base({ ltv: NA(), dsr: NA() }));
  assert.equal(all.status, 'hold'); assert.ok(all.reasons.includes('no-applicable-constraint'));
});

test('명시적 0은 0: LTV 0%, 상한 0원, 소득 0, 기존 부채 한도 초과는 한도 0(모름 아님)', () => {
  assert.equal(L.estimateLimits(base({ ltv: LTV({ ltvPct: 0 }) })).limitWon, 0);
  assert.deepEqual(L.estimateLimits(base({ ltv: LTV({ ltvPct: 0 }) })).binding, ['ltv']);
  assert.equal(L.estimateLimits(base({ productCap: CAP(0) })).limitWon, 0);
  assert.equal(L.estimateLimits(base({ dsr: DSR({ annualIncomeWon: 0 }) })).limitWon, 0);
  assert.equal(L.estimateLimits(base({ dsr: DSR({ existingAnnualDebtServiceWon: 99_000_000 }) })).constraints.dsr.limitWon, 0);   // 여력 음수 → 0
  assert.equal(L.estimateLimits(base({ dsr: DSR({ existingAnnualDebtServiceWon: 0 }) })).status, 'estimate');                     // 기존 부채 명시적 0
  // 모름 ≠ 0: 기존 부채 모름·소득 모름은 HOLD
  for (const d of [DSR({ existingAnnualDebtServiceWon: undefined }), DSR({ existingAnnualDebtServiceWon: null }), DSR({ annualIncomeWon: null })]) {
    const r = L.estimateLimits(base({ dsr: d })); assert.equal(r.status, 'hold'); assert.equal(r.limitWon, null);
  }
});

test('안전 정수 원 단위: 문자열·소수·음수·NaN·Infinity·지수·상한 초과는 invalid(0으로 바꾸지 않음)', () => {
  for (const bad of ['300000000', 3e8 + 0.5, -1, NaN, Infinity, 1e13 + 1, Number.MAX_SAFE_INTEGER + 2, true, {}, '']) {
    const r = L.estimateLimits(base({ productCap: CAP(bad) }));
    assert.equal(r.status, 'invalid', String(bad)); assert.equal(r.limitWon, null);
  }
  for (const bad of ['50', -1, 100.5, NaN, 33.33333, '0x32', null, undefined, '']) {
    const r = L.estimateLimits(base({ ltv: LTV({ ltvPct: bad }) })); assert.equal(r.status, 'invalid', String(bad));
  }
  for (const bad of [{ months: 0 }, { months: 12.5 }, { months: 601 }, { paymentRatePct: -1 }, { paymentRatePct: 31 }, { dsrStressAddOnPp: 11 }, { dsrLimitPct: 0 }, { dsrLimitPct: 101 }, { repayMethod: 'equal-principal' }, { annualIncomeWon: 1.5 }]) {
    assert.equal(L.estimateLimits(base({ dsr: DSR(bad) })).status, 'invalid', JSON.stringify(bad));
  }
  assert.equal(L.estimateLimits(base({ dsr: DSR({ existingAnnualDebtServiceWon: -5 }) })).status, 'invalid');
  // 소수 퍼센트는 4자리까지 정확히(BigInt로 오차 없이 내림)
  assert.equal(L.estimateLimits(base({ ltv: LTV({ ltvPct: 40.1234 }) })).constraints.ltv.limitWon, 401_234_000);
  assert.equal(L.estimateLimits(base({ ltv: LTV({ ltvPct: 70, basisKey: 'marketValueWon' }) })).constraints.ltv.limitWon, 1_120_000_000);
  // 1e13(상한)에서도 부동소수 오차 없이 정확(BigInt)
  const big = L.estimateLimits(base({ ltv: LTV({ ltvPct: 33.3333 }) }, { prices: { ...PRICES, purchasePriceWon: P(1e13) } }));
  assert.equal(big.constraints.ltv.limitWon, 3_333_330_000_000);
});

test('가격 기준 분리: 고른 하나만 쓰고 min(낙찰, 감정)으로 일반화하지 않아요', () => {
  // 낙찰 14억 · 시세 16억 · 감정 12억 · 인정 11억 · 규제 가격 9억: 기준이 바뀌면 한도가 달라짐
  const by = (k) => L.estimateLimits(base({ ltv: LTV({ basisKey: k, ltvPct: 50 }) })).constraints.ltv.limitWon;
  assert.deepEqual(L.PRICE_KEYS.map(by), [500_000_000, 700_000_000, 600_000_000, 800_000_000, 550_000_000, 450_000_000]);
  // 확인되지 않은 기준 가격 / 기준 키 없음·오타 / 값 없음
  const unv = L.estimateLimits(base({}, { prices: { ...PRICES, purchasePriceWon: P(1e9, { verification: 'unverified' }) } }));
  assert.equal(unv.status, 'hold'); assert.ok(unv.reasons.includes('ltv:basis-unverified'));
  assert.equal(L.estimateLimits(base({ ltv: LTV({ basisKey: undefined }) })).status, 'invalid');
  assert.equal(L.estimateLimits(base({ ltv: LTV({ basisKey: 'bid' }) })).status, 'invalid');
  assert.equal(L.estimateLimits(base({}, { prices: { ...PRICES, purchasePriceWon: undefined } })).status, 'hold');
  assert.equal(L.estimateLimits(base({}, { prices: { ...PRICES, purchasePriceWon: P(1e9, { sourceId: ' ' }) } })).status, 'hold');
  assert.equal(L.estimateLimits(base({}, { prices: { ...PRICES, purchasePriceWon: P(-1) } })).status, 'invalid');
  assert.equal(L.estimateLimits(base({}, { prices: { ...PRICES, purchasePriceWon: P('1000000000') } })).status, 'invalid');
  assert.equal(L.estimateLimits(base({}, { prices: { ...PRICES, purchasePriceWon: P(1e9, { asOf: '2026-12-02' }) } })).status, 'hold');   // 기준일이 미래
});

test('근거·유효기간: 출처 없음·미검증·부분·만료·시작 전·역전·형식 오류·한시 null → 그 제약은 모름(HOLD)', () => {
  const cases = {
    'evidence-missing': undefined, 'source-missing': EV({ sourceId: '' }), 'asOf-invalid': EV({ asOf: '2026-02-30' }), 'asOf-future': EV({ asOf: '2026-12-02' }),
    'evidence-unverified': EV({ verification: 'unverified' }), 'evidence-partial': EV({ verification: 'partial' }), 'temporary-missing': EV({ temporary: undefined }),
    'validUntil-missing': (() => { const e = EV(); delete e.validUntil; return e; })(), 'temporary-needs-validUntil': EV({ temporary: true, validUntil: null }),
    'validUntil-invalid': EV({ validUntil: '2026/12/31' }), 'validFrom-invalid': EV({ validFrom: 'x' }), 'validity-reversed': EV({ validFrom: '2027-01-01', validUntil: '2026-12-31' }),
    'not-yet': EV({ validFrom: '2026-12-02', validUntil: '2026-12-31' }), expired: EV({ validUntil: '2026-11-30' })
  };
  for (const [code, ev] of Object.entries(cases)) {
    for (const mk of [(e) => CAP(5e8, { evidence: e }), (e) => NA({ evidence: e })]) {
      const r = L.estimateLimits(base({ regulatoryCap: mk(ev) }));
      assert.equal(r.status, 'hold', code); assert.equal(r.limitWon, null, code);
      assert.equal(r.constraints.regulatoryCap.applicability, 'unknown', code);
      assert.ok(r.reasons.some((x) => x === 'regulatoryCap:evidence:' + code), code + ' ← ' + r.reasons.join());
    }
  }
  // 경계(KST): 만료일 당일은 유효, 다음 날은 만료. 시작일 당일부터 유효
  const day = (today, o) => L.estimateLimits(base({ regulatoryCap: CAP(5e8, { evidence: EV(o) }) }, { today })).status;
  assert.equal(day('2026-12-31', { temporary: true, validUntil: '2026-12-31' }), 'estimate');
  assert.equal(day('2027-01-01', { temporary: true, validUntil: '2026-12-31' }), 'hold');
  assert.equal(day('2026-12-01', { validFrom: '2026-12-01', validUntil: null }), 'estimate');
  assert.equal(day('2026-11-30', { validFrom: '2026-12-01', validUntil: null }), 'hold');
  assert.equal(day('2026-12-01', { temporary: false, validUntil: null }), 'estimate');                  // 근거 있는 무기한
  // 근거가 없으면 '비적용'도 인정하지 않음(상한이 없다고 가정하지 않아요)
  assert.equal(L.estimateLimits(base({ productCap: { applicability: 'not_applicable' } })).status, 'hold');
});

test('상충: 같은 제약의 적용 vs 비적용, 중복 id → HOLD · 적용 여러 개는 가장 작은 값', () => {
  const c = L.estimateLimits(base({ regulatoryCap: [CAP(4e8, { id: 'a' }), NA({ id: 'b' })] }));
  assert.equal(c.status, 'hold'); assert.ok(c.reasons.includes('regulatoryCap:conflict-applicable-vs-not_applicable')); assert.equal(c.limitWon, null);
  const d = L.estimateLimits(base({ regulatoryCap: [CAP(4e8, { id: 'a' }), CAP(3e8, { id: 'a' })] }));
  assert.equal(d.status, 'hold'); assert.ok(d.reasons.includes('regulatoryCap:conflict-duplicate-id'));
  const m = L.estimateLimits(base({ regulatoryCap: [CAP(4e8, { id: 'a' }), CAP(3e8, { id: 'b' })] }));
  assert.equal(m.status, 'estimate'); assert.equal(m.constraints.regulatoryCap.limitWon, 3e8); assert.equal(m.limitWon, 3e8);
  // 규칙 하나라도 근거 불량이면 전체 모름(좋은 규칙이 나쁜 규칙을 덮지 않음)
  const e = L.estimateLimits(base({ regulatoryCap: [CAP(4e8, { id: 'a' }), CAP(3e8, { id: 'b', evidence: EV({ verification: 'unverified' }) })] }));
  assert.equal(e.status, 'hold'); assert.equal(e.limitWon, null);
  // invalid가 hold보다 우선
  assert.equal(L.estimateLimits(base({ productCap: { applicability: 'unknown' }, regulatoryCap: CAP('x') })).status, 'invalid');
  assert.equal(L.estimateLimits(base({ extra: NA() })).status, 'invalid');                               // 모르는 제약 이름
  assert.equal(L.estimateLimits(base({ productCap: { applicability: 'maybe' } })).status, 'invalid');
});

test('입력 방어: 입력 변경 없음·되돌려 쓰기 없음·today 형식·null 입력', () => {
  const inp = base({ productCap: CAP(3e8) }); const snap = clone(inp);
  L.estimateLimits(inp); assert.deepEqual(inp, snap);
  assert.equal(L.estimateLimits(null).status, 'invalid'); assert.equal(L.estimateLimits(undefined).status, 'invalid'); assert.equal(L.estimateLimits('x').status, 'invalid');
  assert.equal(L.estimateLimits(base({}, { today: '2026-13-01' })).status, 'invalid');
  assert.equal(L.estimateLimits({ prices: PRICES, constraints: base().constraints }).asOf, L.estimateLimits({ today: undefined, prices: PRICES, constraints: base().constraints }).asOf);
  assert.equal(L.estimateLimits({ today: T }).status, 'hold');                                           // 제약이 하나도 없음 = 전부 모름
});

test('기존 finance-core 호환: 같은 입력이면 estimateLoanLimit과 같은 한도·구속 제약', () => {
  const reg = { validUntil: null, verification_status: 'verified' };
  const cases = [base({ productCap: CAP(300_000_000) }), base(), base({ ltv: LTV({ ltvPct: 70, basisKey: 'marketValueWon' }), regulatoryCap: CAP(900_000_000) }),
    base({ dsr: DSR({ existingAnnualDebtServiceWon: 20_000_000, paymentRatePct: 5.25, dsrStressAddOnPp: 1.5, months: 300 }) })];
  for (const inp of cases) {
    const a = L.toLegacyInput(inp, { regulation: reg });
    assert.equal(a.ok, true);
    const old = F.estimateLoanLimit(a.legacy);
    assert.equal(old.status, 'estimate');
    assert.equal(a.result.limitWon, old.limitWon, JSON.stringify(a.legacy));
    const map = { ltv: 'ltv', dsr: 'dsr', productCap: 'cap', regulatoryCap: 'cap' };
    assert.ok(a.result.binding.map((k) => map[k]).includes(old.bindingConstraint));
  }
  // 기존 함수의 위험(capWon null = 제한 없음)을 어댑터가 막아요: 상한이 모름이면 legacy 입력을 만들지 않음
  const unk = L.toLegacyInput(base({ productCap: { applicability: 'unknown' } }), { regulation: reg });
  assert.equal(unk.ok, false); assert.equal(unk.legacy, undefined);
  assert.equal(F.estimateLoanLimit({ ...L.toLegacyInput(base(), { regulation: reg }).legacy, capWon: null }).status, 'estimate');   // 비적용 둘 다 → null은 의도된 '제한 없음'
  // LTV 비적용은 기존 함수 입력으로 표현 불가 → 거부(임의로 100%로 바꾸지 않음)
  assert.equal(L.toLegacyInput(base({ ltv: NA() }), { regulation: reg }).ok, false);
  // 복수 규칙(rules[])은 기존 형식으로 못 바꿈
  assert.equal(L.toLegacyInput(base({ ltv: [LTV()] }), { regulation: reg }).ok, true);
  assert.equal(L.toLegacyInput(base({ ltv: [LTV(), LTV({ id: 'x' })] }), { regulation: reg }).ok, false);
});

test('finance-core를 건드리지 않았어요(독립 모듈): 기존 export·결과 그대로', () => {
  assert.equal(typeof F.estimateLoanLimit, 'function');
  assert.equal(F.calculateRepayment({ principalWon: 500_000_000, annualRatePct: 4.5, months: 360, method: 'annuity' }).ok, true);
  assert.equal(F.estimateLoanLimit({ priceWon: 1e9, ltvPct: 50, annualIncomeWon: 1e8, dsrLimitPct: 40, paymentRatePct: 4, dsrStressAddOnPp: 0, months: 360, existingAnnualDebtServiceWon: 0, regulation: { validUntil: null, verification_status: 'verified' } }).status, 'estimate');
});
