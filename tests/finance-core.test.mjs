// HOME-003 공통 금융 순수 함수 시험. 네트워크·화면 없음. 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../lib/finance-core.js');
const sample = JSON.parse(readFileSync(new URL('./fixtures/finance-rates.sample.json', import.meta.url), 'utf8'));
const LR = JSON.parse(readFileSync(new URL('../data/loanrules.json', import.meta.url), 'utf8'));
const T = '2026-11-29';
const L = (o) => ({ principalWon: 300_000_000, annualRatePct: 4.5, months: 360, method: 'annuity', ...o });
// 운영 가능한 자료(검증됨·시험용 아님·이용허락 allowed)를 시험용으로 만든 것
const PROD = { ...sample, sample: false, sources: { 'ecos-sample': { ...sample.sources['ecos-sample'], license_status: 'allowed' } } };
const M = { ...sample.rates[0] };                      // 검증됨, 기한 2026-12-31
const REG = { id: 'reg', validUntil: null, verification_status: 'verified' };

// ---------- 상환 ----------
test('원리금균등: 3억·연 4.5%·30년 → 월 1,520,056원(계수 공식과 일치), 매달 같은 금액', () => {
  const r = F.calculateRepayment(L());
  const f = 0.045 / 12, exp = Math.round(300_000_000 * f / (1 - Math.pow(1 + f, -360)));
  assert.equal(r.firstPaymentWon, exp);
  assert.equal(r.firstPaymentWon, 1_520_056);
  const s = F.calculateSchedule(L());
  assert.equal(new Set(s.rows.slice(0, -1).map((x) => x.paymentWon)).size, 1);
  assert.equal(s.rows.at(-1).balanceWon, 0);
  assert.equal(s.rows.reduce((a, x) => a + x.principalWon, 0), 300_000_000);
  assert.equal(r.totalPaymentWon, s.rows.reduce((a, x) => a + x.paymentWon, 0));   // 상환표 합계와 같음
});

test('원금균등: 원금은 매달 같고 상환액은 줄어요, 총이자는 원리금균등보다 적어요', () => {
  const s = F.calculateSchedule(L({ method: 'equal_principal' }));
  assert.ok(s.rows[0].paymentWon > s.rows[200].paymentWon);
  assert.equal(s.rows[0].principalWon, Math.round(300_000_000 / 360));
  assert.equal(s.rows.reduce((a, x) => a + x.principalWon, 0), 300_000_000);
  assert.ok(F.calculateRepayment(L({ method: 'equal_principal' })).totalInterestWon < F.calculateRepayment(L()).totalInterestWon);
});

test('만기일시: 마지막 달에 원금 전액, 그 전엔 이자만', () => {
  const s = F.calculateSchedule(L({ months: 24, method: 'bullet' }));
  assert.equal(s.rows[0].principalWon, 0);
  assert.equal(s.rows[0].interestWon, Math.round(300_000_000 * 0.045 / 12));
  assert.equal(s.rows.at(-1).principalWon, 300_000_000);
});

test('금리 0%와 아주 작은 금리: 유한한 값, 0%와 거의 같음', () => {
  const r0 = F.calculateRepayment(L({ annualRatePct: 0, months: 12, principalWon: 1_200_000 }));
  assert.equal(r0.totalInterestWon, 0);
  assert.equal(r0.firstPaymentWon, 100_000);
  for (const tiny of [1e-12, 1e-9, 1e-6]) {
    const f = F.annuityFactor(tiny, 360);
    assert.ok(Number.isFinite(f) && Math.abs(f * 360 - 1) < 1e-4, String(tiny));
    const r = F.calculateRepayment(L({ annualRatePct: tiny }));
    assert.ok(r.ok && Number.isFinite(r.firstPaymentWon) && Math.abs(r.firstPaymentWon - 833_333) <= 1, String(tiny));
  }
});

test('원금: 원 단위 정수만, 0원은 정상(상환 0원)', () => {
  const z = F.calculateRepayment(L({ principalWon: 0 }));
  assert.equal(z.ok, true);
  assert.equal(z.totalPaymentWon, 0);
  assert.equal(z.firstPaymentWon, 0);
  for (const p of [0.5, 300_000_000.6, -1, 1e14, NaN, '300000000']) assert.equal(F.calculateRepayment(L({ principalWon: p })).ok, false, String(p));
});

test('입력 검사: 금리 범위·소수 기간·방식', () => {
  for (const bad of [{ annualRatePct: -0.1 }, { annualRatePct: 31 }, { annualRatePct: '4.5' }, { months: 0 }, { months: 12.5 }, { months: 601 }, { method: 'weird' }]) {
    const r = F.calculateRepayment(L(bad));
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
});

test('기간별 이자(2·5·10년 비교용)는 늘어나고, 대출 기간을 넘으면 대출 기간까지만', () => {
  const y2 = F.calculateInterestCost(L(), 24), y5 = F.calculateInterestCost(L(), 60), y10 = F.calculateInterestCost(L(), 120);
  assert.ok(y2.interestWon < y5.interestWon && y5.interestWon < y10.interestWon);
  assert.equal(y10.balanceWon, 300_000_000 - y10.principalPaidWon);
  assert.equal(F.calculateInterestCost(L({ months: 12 }), 120).months, 12);
  assert.equal(F.calculateInterestCost(L(), 0).ok, false);
});

test('가상 금리 시나리오: +1pp는 hypothetical, 상환액이 늘어요', () => {
  const [a, b] = F.calculateRateScenarios(L(), [0, 1]);
  assert.equal(a.hypothetical, false);
  assert.equal(b.hypothetical, true);
  assert.ok(b.result.firstPaymentWon > a.result.firstPaymentWon);
});

// ---------- 금리 고르기 ----------
test('금리 값 읽기: null·빈칸·공백·true/false·16진수·지수는 금리가 아니에요, 명시적 0은 0%', () => {
  for (const v of [undefined, null, '', '   ']) assert.equal(F.parseRate(v).st, 'missing', JSON.stringify(v));
  for (const v of [true, false, '0x5', '1e1', '-1', '4.5%', 'abc', NaN, Infinity, 31, [], {}]) assert.equal(F.parseRate(v).st, 'invalid', String(v));
  assert.deepEqual(F.parseRate('0'), { st: 'ok', v: 0 });
  assert.deepEqual(F.parseRate(0), { st: 'ok', v: 0 });
  assert.deepEqual(F.parseRate(' 4.25 '), { st: 'ok', v: 4.25 });
  assert.deepEqual(F.parseRate(30), { st: 'ok', v: 30 });
});

test('직접 입력: 빈칸·공백·null은 0%가 아니라 missing, 잘못된 값은 invalid, 자동값으로 덮어쓰지 않음 (QA-002 P1-A)', () => {
  for (const v of ['', ' ', null, undefined]) {
    const r = F.resolveRate({ mode: 'manual', manual: v, entry: M, dataset: PROD, today: T });
    assert.equal(r.status, 'missing', JSON.stringify(v));
    assert.equal(r.ratePct, null);
  }
  for (const v of [true, false, '0x5', 40]) assert.equal(F.resolveRate({ mode: 'manual', manual: v, today: T }).status, 'invalid', String(v));
  assert.equal(F.resolveRate({ mode: 'manual', manual: '0', today: T }).ratePct, 0);                          // 명시적 0%
  const r = F.resolveRate({ mode: 'auto', manual: 3.2, entry: M, dataset: PROD, today: T });
  assert.equal(r.ratePct, 3.2);
  assert.equal(r.source, 'manual');
  assert.equal(F.resolveRate({ mode: 'auto', manual: '', entry: M, dataset: PROD, today: T }).source, 'auto');   // 빈칸 = 직접 입력 아님
  assert.equal(F.resolveRate({ mode: 'auto', manual: true, entry: M, dataset: PROD, today: T }).status, 'invalid');
});

test('자동 금리: 운영 가능한 자료만 적용, 시험용·미검증·이용허락 미확인은 blocked', () => {
  const ok = F.resolveRate({ entry: M, dataset: PROD, today: T });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.ratePct, 4.1);
  const s = F.resolveRate({ entry: M, dataset: sample, today: T });                       // 시험용 + 이용허락 미확인
  assert.equal(s.status, 'blocked');
  assert.equal(s.ratePct, null);
  assert.equal(s.candidatePct, 4.1);
  assert.ok(s.warnings.includes('sample') && s.warnings.includes('license-not-allowed'));
  assert.ok(F.resolveRate({ entry: { ...M, verification_status: 'unverified' }, dataset: PROD, today: T }).warnings.includes('unverified'));
  assert.equal(F.resolveRate({ entry: { ...M, sample: true }, dataset: PROD, today: T }).status, 'blocked');
  assert.equal(F.resolveRate({ entry: M, today: T }).status, 'blocked');                  // 출처 정보 없음
  assert.equal(F.resolveRate({ entry: { ...M, sourceId: 'none' }, dataset: PROD, today: T }).status, 'blocked');
});

test('자동 금리: 기한 — KST 경계, 키 없음·형식 오류·시작 전은 적용 안 함', () => {
  assert.equal(F.resolveRate({ entry: M, dataset: PROD, today: '2026-12-31' }).status, 'ok');
  const x = F.resolveRate({ entry: M, dataset: PROD, today: '2027-01-01' });
  assert.equal(x.status, 'expired');
  assert.equal(x.ratePct, null);
  const noKey = { ...M }; delete noKey.validUntil;
  assert.ok(F.resolveRate({ entry: noKey, dataset: PROD, today: T }).warnings.includes('validity-unknown'));
  assert.ok(F.resolveRate({ entry: { ...M, validUntil: '2026/12/31' }, dataset: PROD, today: T }).warnings.includes('validity-invalid'));
  assert.ok(F.resolveRate({ entry: { ...M, validUntil: null }, dataset: PROD, today: T }).warnings.includes('validity-no-expiry'));   // 금리는 기한 필수
  assert.ok(F.resolveRate({ entry: { ...M, effectiveFrom: '2026-12-01' }, dataset: PROD, today: T }).warnings.includes('validity-not-yet'));
  assert.equal(F.resolveRate({ entry: { ...M, effectiveFrom: '2026-11-29' }, dataset: PROD, today: T }).status, 'ok');
  // KST 날짜는 기기 시간대와 무관
  assert.equal(F.todayKST(new Date('2026-12-31T14:59:59Z')), '2026-12-31');
  assert.equal(F.todayKST(new Date('2026-12-31T15:00:00Z')), '2027-01-01');
});

test('보수(가상) 금리: 가산 범위 0~5pp, 적용 뒤 30% 넘으면 invalid', () => {
  const c = F.resolveRate({ entry: M, dataset: PROD, mode: 'conservative', today: T });
  assert.equal(c.ratePct, 5.1);
  assert.equal(c.hypothetical, true);
  assert.equal(F.resolveRate({ entry: M, dataset: PROD, mode: 'conservative', scenarioBumpPp: 2, today: T }).ratePct, 6.1);
  for (const bp of [-1, 6, NaN, '1', true]) assert.equal(F.resolveRate({ entry: M, dataset: PROD, mode: 'conservative', scenarioBumpPp: bp, today: T }).status, 'invalid', String(bp));
  assert.equal(F.resolveRate({ entry: { ...M, ratePct: 29 }, dataset: PROD, mode: 'conservative', scenarioBumpPp: 2, today: T }).status, 'invalid');
  assert.equal(F.resolveRate({ entry: { ...M, ratePct: '4.1' }, dataset: PROD, today: T }).status, 'invalid');   // 자료의 금리는 숫자형만 — 문자열은 자료 오류(QA-003, 예전 missing)
  assert.equal(F.resolveRate({ entry: { ...M, ratePct: null }, dataset: PROD, today: T }).ratePct, null);
  const sub = F.resolveRate({ entry: { ...sample.rates[1], verification_status: 'verified' }, dataset: PROD, today: T });
  assert.ok(sub.warnings.some((w) => w.startsWith('substitute')));                                    // 대체(유형 불일치) 표시
});

// ---------- 규제 ----------
test('규제 상태: 키 없음 = unknown(보류), null = 기한 없음 명시, 검증 안 됨 = unverified (QA-002 P1-B)', () => {
  const V = (o) => ({ id: 'r', verification_status: 'verified', ...o });
  assert.equal(F.regulationStatus(V({ validUntil: '2026-12-31' }), '2026-12-31'), 'active');
  assert.equal(F.regulationStatus(V({ validUntil: '2026-12-31' }), '2027-01-01'), 'expired');
  assert.equal(F.regulationStatus(V({ validUntil: null }), T), 'no-expiry');
  assert.equal(F.regulationStatus({ id: 'r', verification_status: 'verified' }, T), 'unknown');           // 한시 규제 기한 누락
  assert.equal(F.regulationStatus({}, T), 'unknown');
  assert.equal(F.regulationStatus(V({ validUntil: '2026-13-01' }), T), 'invalid');
  assert.equal(F.regulationStatus(V({ validUntil: '2026/12/31' }), T), 'invalid');                       // resolveRate와 같은 기준
  assert.equal(F.regulationStatus({ validUntil: '2026-12-31' }, T), 'unverified');
  assert.equal(F.regulationStatus(V({ validUntil: null, effectiveFrom: '2027-01-01' }), T), 'not-yet');
  assert.equal(F.regulationStatus(null, T), 'unknown');
});

const lim = (o) => F.estimateLoanLimit({ priceWon: 700_000_000, annualIncomeWon: 60_000_000, existingAnnualDebtServiceWon: 0, ltvPct: 40, capWon: 600_000_000, dsrLimitPct: 40,
  paymentRatePct: 4.5, dsrStressAddOnPp: 3, months: 360, regulation: REG, today: T, ...o });

test('한도 추정: min(LTV, 상한, DSR)과 묶인 조건', () => {
  const r = lim();
  assert.equal(r.status, 'estimate');
  assert.equal(r.bindingConstraint, 'ltv');
  assert.equal(r.limitWon, 280_000_000);
  assert.equal(lim({ annualIncomeWon: 30_000_000 }).bindingConstraint, 'dsr');
  assert.equal(lim({ priceWon: 2_000_000_000, annualIncomeWon: 200_000_000, capWon: 400_000_000 }).bindingConstraint, 'cap');
  assert.equal(lim({ existingAnnualDebtServiceWon: 30_000_000 }).limitWon, 0);
});

test('한도 추정: 규제 기한 지남·키 없음·형식 오류·미검증은 hold, 기존 부채 미입력도 hold(0원과 구분)', () => {
  assert.equal(lim({ regulation: { ...REG, validUntil: '2026-12-31' }, today: '2026-12-31' }).status, 'estimate');
  const x = lim({ regulation: { ...REG, validUntil: '2026-12-31' }, today: '2027-01-01' });
  assert.equal(x.status, 'hold');
  assert.equal(x.reason, 'regulation-expired');
  assert.equal(x.limitWon, null);
  assert.equal(lim({ regulation: { verification_status: 'verified' } }).reason, 'regulation-unknown');
  assert.equal(lim({ regulation: {} }).status, 'hold');
  assert.equal(lim({ regulation: { ...REG, validUntil: 'soon' } }).reason, 'regulation-invalid');
  assert.equal(lim({ regulation: { validUntil: null } }).reason, 'regulation-unverified');
  assert.equal(lim({ regulation: null }).status, 'hold');
  assert.equal(lim({ existingAnnualDebtServiceWon: undefined }).reason, 'existing-debt-unknown');
  assert.equal(lim({ existingAnnualDebtServiceWon: null }).reason, 'existing-debt-unknown');
  assert.equal(lim({ existingAnnualDebtServiceWon: 0 }).status, 'estimate');
});

test('한도 추정: 잘못된 입력은 invalid(한도 null)', () => {
  for (const bad of [{ priceWon: 0 }, { ltvPct: 120 }, { dsrLimitPct: 0 }, { paymentRatePct: -1 }, { dsrStressAddOnPp: 11 }, { months: 0 }, { capWon: -1 }, { annualIncomeWon: NaN }, { existingAnnualDebtServiceWon: -1 }]) {
    const r = lim(bad);
    assert.equal(r.status, 'invalid', JSON.stringify(bad));
    assert.equal(r.limitWon, null);
  }
});

test('호환성(법적 정확성 검증 아님): index.html 실제 bankLim과 같은 값 (loanrules.json, 만원↔원)', () => {
  // index.html에서 실제 함수를 잘라 와요(공식을 테스트에 복사하지 않음 — QA-002 P2).
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ann = html.match(/function annuity\(rate,years\)\{[^\n]*?\}/)[0];
  const bl = html.match(/function bankLim\(p,inc,debt,u\)\{[\s\S]*?return\{lim[^}]*\}\}/)[0];
  // PR #4 이후 bankLim은 loanAsm()(사용자가 바꾼 금리·기간)을 써요 → 있으면 함께 가져오고, 입력칸은 비어 있다고 봐요(기본 가정).
  const asm = (html.match(/function loanAsm\(\)\{[^\n]*?\}\}/) || [''])[0];
  const bankLim = new Function('D', 'numIn', ann + '\n' + asm + '\n' + bl + '\nreturn bankLim;')({ lr: LR }, () => null);
  const z = LR.zones.regulated, A = LR.assume;
  for (const [p, inc, debt] of [[70000, 6000, 0], [70000, 3000, 0], [200000, 20000, 0], [40000, 5000, 1200]]) {   // 만원
    const exp = bankLim(p, inc, debt, { zone: 'regulated' }).lim;
    const cap = LR.caps.find((c) => c.upTo == null || p <= c.upTo).cap;
    const got = F.estimateLoanLimit({ priceWon: F.manToWon(p), annualIncomeWon: F.manToWon(inc), existingAnnualDebtServiceWon: F.manToWon(debt), ltvPct: z.ltv, capWon: F.manToWon(cap),
      dsrLimitPct: LR.dsr.bank, paymentRatePct: A.rate, dsrStressAddOnPp: z.stress, months: A.years * 12, regulation: REG, today: T });
    assert.ok(Math.abs(got.limitWon - F.manToWon(exp)) <= 1, `${p}/${inc}: ${got.limitWon} vs ${F.manToWon(exp)}`);
  }
});

test('단위 변환: 만원 ↔ 원', () => {
  assert.equal(F.manToWon(70000), 700_000_000);
  assert.equal(F.manToWon(0.5), 5000);
  assert.equal(F.wonToMan(700_000_000), 70000);
  assert.equal(F.manToWon('1'), null);
  assert.equal(F.manToWon(NaN), null);
});

// ---------- DSR ----------
test('스트레스 DSR: 상환 금리 + 규제 가산, 기존 부채 미입력이면 한도 판정 안 함(null)', () => {
  const base = { annualIncomeWon: 60_000_000, principalWon: 200_000_000, months: 360, paymentRatePct: 4.5, dsrStressAddOnPp: 1.5, dsrLimitPct: 40 };
  const d = F.calculateStressDSR({ ...base, existingAnnualDebtServiceWon: 5_000_000 });
  assert.equal(d.stressRatePct, 6);
  const f = 0.06 / 12;
  assert.equal(d.annualDebtServiceWon, Math.round(200_000_000 * f / (1 - Math.pow(1 + f, -360)) * 12));
  assert.equal(d.totalAnnualDebtServiceWon, d.annualDebtServiceWon + 5_000_000);
  assert.equal(d.withinLimit, d.dsrPct <= 40);
  const u = F.calculateStressDSR(base);
  assert.equal(u.existingDebtKnown, false);
  assert.equal(u.withinLimit, null);
  assert.equal(u.totalAnnualDebtServiceWon, null);
  const z = F.calculateStressDSR({ ...base, existingAnnualDebtServiceWon: 0 });
  assert.equal(z.existingDebtKnown, true);
  assert.notEqual(z.withinLimit, null);
  assert.equal(F.calculateStressDSR({ ...base, annualIncomeWon: 0 }).ok, false);
});

test('스트레스 DSR: 원리금균등 외 방식은 공식 기준 확인 전 보류', () => {
  for (const m of ['bullet', 'equal_principal']) {
    const r = F.calculateStressDSR({ annualIncomeWon: 1e8, principalWon: 100_000_000, months: 12, paymentRatePct: 4, dsrStressAddOnPp: 0, dsrLimitPct: 40, method: m });
    assert.equal(r.status, 'hold', m);
    assert.ok(r.err.includes('method-unsupported'));
  }
});

test('세 금리 값은 독립: 시나리오 가산은 DSR 스트레스에 섞이지 않아요', () => {
  const base = { annualIncomeWon: 60_000_000, principalWon: 200_000_000, months: 360, dsrLimitPct: 40, existingAnnualDebtServiceWon: 0 };
  const a = F.calculateStressDSR({ ...base, paymentRatePct: 4.5, dsrStressAddOnPp: 3 });
  const pay = F.resolveRate({ entry: { ...M, ratePct: 4.5 }, dataset: PROD, mode: 'conservative', today: T });
  const b = F.calculateStressDSR({ ...base, paymentRatePct: pay.ratePct, dsrStressAddOnPp: 3 });
  assert.equal(a.stressRatePct, 7.5);
  assert.equal(b.stressRatePct, 8.5);
});

// ---------- 자료 검사 ----------
test('자료 검사: 시험용 예시는 형식 통과(ok)지만 운영 불가(operational false)', () => {
  const v = F.validateFinanceData(sample, T);
  assert.deepEqual(v.errors, []);
  assert.equal(v.ok, true);
  assert.equal(v.operational, false);
  assert.ok(v.warnings.includes('sample-dataset'));
  assert.ok(v.warnings.some((w) => w.includes('jeonse-loan-old') && w.includes('expired')));
  assert.ok(v.warnings.some((w) => w.includes('license-not-confirmed')));
  assert.equal(F.validateFinanceData(PROD, T).operational, true);
});

test('자료 검사: rates가 배열이 아니어도 예외 없이 오류, 기한 키 누락·형식 오류는 오류', () => {
  for (const r of [{}, 'x', 1, null]) {
    let v; assert.doesNotThrow(() => { v = F.validateFinanceData({ ...sample, rates: r }, T); });
    assert.ok(v.errors.includes('rates'), JSON.stringify(r));
  }
  assert.doesNotThrow(() => F.validateFinanceData({ ...sample, sources: [] }, T));
  assert.equal(F.validateFinanceData([], T).ok, false);
  const noKey = { ...sample.rates[0] }; delete noKey.validUntil;
  assert.ok(F.validateFinanceData({ ...sample, rates: [noKey] }, T).errors.some((e) => e.includes('validUntil-missing')));
  assert.ok(F.validateFinanceData({ ...sample, rates: [{ ...sample.rates[0], validUntil: '2026/12/31' }] }, T).errors.some((e) => e.includes('validity-invalid')));
  assert.ok(F.validateFinanceData({ ...sample, rates: [{ ...sample.rates[0], effectiveFrom: '12-01' }] }, T).errors.some((e) => e.includes('validity-invalid')));
  assert.ok(F.validateFinanceData({ ...sample, rates: [{ ...sample.rates[0], ratePct: '4.1' }] }, T).errors.some((e) => e.includes('ratePct')));
});

test('자료 검사: 규제 항목별 기한·검증 상태·출처', () => {
  const regs = [{ id: 'local-stress', validUntil: '2026-12-31', verification_status: 'unverified', sourceId: 'ecos-sample' },
    { id: 'no-key', verification_status: 'verified', sourceId: 'ecos-sample' }, { id: 'perm', validUntil: null, verification_status: 'verified', sourceId: 'none' }];
  const v = F.validateFinanceData({ ...PROD, regulations: regs }, T);
  assert.ok(v.warnings.some((w) => w.includes('local-stress') && w.includes('unverified')));
  assert.ok(v.errors.some((e) => e.includes('no-key') && e.includes('validUntil-missing')));
  assert.ok(v.errors.some((e) => e.includes('perm') && e.includes('sourceId')));
  assert.ok(F.validateFinanceData({ ...PROD, regulations: {} }, T).errors.includes('regulations'));
});

test('자료 검사: 그 밖의 형식 오류', () => {
  const bad = JSON.parse(JSON.stringify(sample));
  bad.rates[0].unit = 'pct'; bad.rates[1].substituteNote = ''; bad.rates[2].sourceId = 'none';
  bad.rates.push({ ...bad.rates[0], id: 'mortgage-new-avg' });
  bad.rates.push({ ...sample.rates[0], id: 'r9', ratePct: 0.5e3 });
  bad.rates.push({ ...sample.rates[0], id: 'r10', baseMonth: '2026-13' });
  bad.sources['ecos-sample'].url = 'http://x';
  const v = F.validateFinanceData(bad, T);
  assert.equal(v.ok, false);
  assert.equal(v.operational, false);
  for (const k of ['unit', 'substituteNote', 'sourceId', ' id', 'ratePct', 'baseMonth', 'url']) assert.ok(v.errors.some((e) => e.includes(k)), k);
  assert.equal(F.validateFinanceData(null).ok, false);
  assert.equal(F.validateFinanceData({ ...sample, schemaVersion: 2 }, T).ok, false);
  assert.ok(F.validateFinanceData({ ...sample, rates: [{ ...sample.rates[0], ratePct: null }] }, T).ok, 'ratePct null(모름)은 허용');
});

// ---------- QA-003 P2 보완 (CT-021) ----------
test('QA-003: 시작일이 종료일보다 늦으면 not-yet이 아니라 invalid', () => {
  const bad = { effectiveFrom: '2027-01-01', validUntil: '2026-06-30' };
  for (const t of ['2026-01-01', '2026-11-30', '2027-06-01']) assert.equal(F.validityStatus(bad, t), 'invalid', t);
  assert.equal(F.validityStatus({ effectiveFrom: '2026-12-01', validUntil: '2026-12-01' }, '2026-11-30'), 'not-yet');   // 같은 날은 정상
  assert.equal(F.validityStatus({ effectiveFrom: '2026-12-01', validUntil: '2026-12-01' }, '2026-12-01'), 'active');
  assert.equal(F.validityStatus({ effectiveFrom: '2026-12-01', validUntil: null }, '2026-11-30'), 'not-yet');       // 종료일 없음은 역전 아님
  assert.equal(F.regulationStatus({ ...bad, verification_status: 'verified' }, '2026-11-30'), 'invalid');
  const ds = JSON.parse(JSON.stringify(sample));
  ds.rates[0] = { ...ds.rates[0], effectiveFrom: '2027-01-01', validUntil: '2026-06-30' };
  const v = F.validateFinanceData(ds, T);
  assert.ok(v.errors.some((e) => e.endsWith('effectiveFrom>validUntil')), v.errors.join());
  assert.equal(v.ok, false);
});

test('QA-003: 금리 validUntil:null 은 resolveRate와 validateFinanceData가 같은 판정(오류)', () => {
  const ds = JSON.parse(JSON.stringify(sample));
  ds.rates[0] = { ...ds.rates[0], validUntil: null };
  const v = F.validateFinanceData(ds, T);
  assert.ok(v.errors.some((e) => e.endsWith('validUntil-null')), v.errors.join());
  assert.equal(v.operational, false);
  assert.notEqual(F.resolveRate({ entry: ds.rates[0], dataset: ds, today: T }).status, 'ok');
  // 규제는 null(기한 없음 명시)을 허용 — 한시 여부·검증은 regulations 검사(PR #19)에서
  const g = JSON.parse(JSON.stringify(sample));
  g.regulations = [{ id: 'r1', validUntil: null, verification_status: 'verified', sourceId: Object.keys(g.sources)[0] }];
  assert.ok(!F.validateFinanceData(g, T).errors.some((e) => e.includes('r1')));
});

test('QA-003: 자료 금리가 문자열이면 missing이 아니라 invalid(자료 오류 진단)', () => {
  const r = F.resolveRate({ entry: { ...M, ratePct: '4.2' }, dataset: PROD, today: T });
  assert.equal(r.status, 'invalid'); assert.equal(r.ratePct, null); assert.deepEqual(r.warnings, ['data-rate-not-number']);
  for (const bad of [true, {}, [4.2]]) assert.equal(F.resolveRate({ entry: { ...M, ratePct: bad }, dataset: PROD, today: T }).status, 'invalid');
  for (const bad of [NaN, -1, 31, Infinity]) assert.deepEqual(F.resolveRate({ entry: { ...M, ratePct: bad }, dataset: PROD, today: T }).warnings, ['data-rate-out-of-range']);
  for (const none of [null, undefined]) assert.equal(F.resolveRate({ entry: { ...M, ratePct: none }, dataset: PROD, today: T }).status, 'missing');
  assert.equal(F.resolveRate({ dataset: PROD, today: T }).status, 'missing');
  assert.equal(F.resolveRate({ entry: { ...M, ratePct: 0 }, dataset: PROD, today: T }).status, 'ok');   // 명시적 0%는 그대로
  // 직접 입력은 지금처럼 문자열 "4.2" 허용(화면 입력칸은 문자열)
  assert.equal(F.resolveRate({ manual: '4.2' }).ratePct, 4.2);
});
