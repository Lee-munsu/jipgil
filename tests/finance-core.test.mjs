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

test('원리금균등: 3억·연 4.5%·30년 → 월 1,520,056원(계수 공식과 일치), 매달 같은 금액', () => {
  const r = F.calculateRepayment(L());
  const f = 0.045 / 12, exp = Math.round(300_000_000 * f / (1 - Math.pow(1 + f, -360)));
  assert.equal(r.firstPaymentWon, exp);
  assert.equal(r.firstPaymentWon, 1_520_056);
  const s = F.calculateSchedule(L());
  assert.equal(new Set(s.rows.slice(0, -1).map((x) => x.paymentWon)).size, 1);
  assert.equal(s.rows.at(-1).balanceWon, 0);
  assert.equal(s.rows.reduce((a, x) => a + x.principalWon, 0), 300_000_000);   // 원금 합 = 대출금(원 단위 오차 없음)
  assert.equal(r.totalPaymentWon, 300_000_000 + r.totalInterestWon);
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

test('금리 0%: 원금을 나눠 갚고 이자 0', () => {
  const r = F.calculateRepayment(L({ annualRatePct: 0, months: 12, principalWon: 1_200_000 }));
  assert.equal(r.totalInterestWon, 0);
  assert.equal(r.firstPaymentWon, 100_000);
});

test('입력 검사: 0·음수·소수 기간·한도 초과·숫자 아님은 계산하지 않아요', () => {
  for (const bad of [{ principalWon: 0 }, { principalWon: -1 }, { principalWon: 1e14 }, { principalWon: NaN }, { annualRatePct: -0.1 }, { annualRatePct: 31 },
    { annualRatePct: '4.5' }, { months: 0 }, { months: 12.5 }, { months: 601 }, { method: 'weird' }]) {
    const r = F.calculateRepayment(L(bad));
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(r.err.length);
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
  assert.equal(b.annualRatePct, 5.5);
  assert.ok(b.result.firstPaymentWon > a.result.firstPaymentWon);
});

test('금리 고르기: 직접 입력은 자동값으로 덮어쓰지 않아요', () => {
  const e = sample.rates[0];
  assert.deepEqual(F.resolveRate({ entry: e, manual: 3.2, mode: 'auto', today: T }).ratePct, 3.2);
  assert.equal(F.resolveRate({ entry: e, manual: '3.2', today: T }).source, 'manual');
  assert.equal(F.resolveRate({ entry: e, manual: 40, today: T }).status, 'invalid');
  assert.equal(F.resolveRate({ entry: e, manual: '', today: T }).source, 'auto');   // 빈칸은 직접 입력 아님
});

test('금리 고르기: 자동·보수(가상 +1pp)·기한 지남·미검증·대체', () => {
  const [m, sub, old] = sample.rates;
  const a = F.resolveRate({ entry: m, today: T });
  assert.equal(a.ratePct, 4.1);
  assert.equal(a.hypothetical, false);
  const c = F.resolveRate({ entry: m, mode: 'conservative', today: T });
  assert.equal(c.ratePct, 5.1);
  assert.equal(c.hypothetical, true);
  assert.equal(F.resolveRate({ entry: m, mode: 'conservative', scenarioBumpPp: 2, today: T }).ratePct, 6.1);
  const x = F.resolveRate({ entry: old, today: T });
  assert.equal(x.status, 'expired');
  assert.equal(x.ratePct, null);                                                  // 만료 금리를 조용히 쓰지 않음
  assert.equal(F.resolveRate({ entry: m, today: '2027-01-01' }).status, 'expired');
  assert.equal(F.resolveRate({ entry: m, today: '2026-12-31' }).status, 'ok');   // 기한 당일은 사용 가능
  const s = F.resolveRate({ entry: sub, today: T });
  assert.ok(s.warnings.some((w) => w.startsWith('substitute')));
  assert.ok(s.warnings.includes('unverified'));
  assert.equal(F.resolveRate({ entry: null, today: T }).status, 'missing');
  assert.equal(F.resolveRate({ entry: { ...m, ratePct: null }, today: T }).ratePct, null);
});

test('규제 기한: 지나면 expired, 기한 없으면 no-expiry, 형식 오류는 unknown', () => {
  assert.equal(F.regulationStatus({ validUntil: '2026-12-31' }, '2026-12-31'), 'active');
  assert.equal(F.regulationStatus({ validUntil: '2026-12-31' }, '2027-01-01'), 'expired');
  assert.equal(F.regulationStatus({ validUntil: null }, T), 'no-expiry');
  assert.equal(F.regulationStatus({ validUntil: '2026-13-01' }, T), 'unknown');
  assert.equal(F.regulationStatus(null, T), 'unknown');
});

test('한국 날짜: 기기 시간대와 무관하게 자정(KST)에 바뀌어요', () => {
  assert.equal(F.todayKST(new Date('2026-12-31T14:59:59Z')), '2026-12-31');
  assert.equal(F.todayKST(new Date('2026-12-31T15:00:00Z')), '2027-01-01');
});

const lim = (o) => F.estimateLoanLimit({ priceWon: 700_000_000, annualIncomeWon: 60_000_000, ltvPct: 40, capWon: 600_000_000, dsrLimitPct: 40,
  paymentRatePct: 4.5, dsrStressAddOnPp: 3, months: 360, regulation: { validUntil: null }, today: T, ...o });

test('한도 추정: min(LTV, 상한, DSR)과 묶인 조건', () => {
  const r = lim();
  assert.equal(r.status, 'estimate');
  assert.equal(r.bindingConstraint, 'ltv');
  assert.equal(r.limitWon, 280_000_000);
  assert.equal(lim({ annualIncomeWon: 30_000_000 }).bindingConstraint, 'dsr');
  assert.equal(lim({ priceWon: 2_000_000_000, annualIncomeWon: 200_000_000, capWon: 400_000_000 }).bindingConstraint, 'cap');
  assert.equal(lim({ capWon: null, ltvPct: 70, priceWon: 500_000_000, annualIncomeWon: 200_000_000 }).limitWon, 350_000_000);
  assert.equal(lim({ existingAnnualDebtServiceWon: 30_000_000, annualIncomeWon: 60_000_000 }).limitWon, 0);   // DSR 여유 없음 → 0
});

test('한도 추정: 기존 화면 bankLim 공식과 같은 값 (loanrules.json 규제지역 기준, 만원↔원)', () => {
  const z = LR.zones.regulated, A = LR.assume;
  for (const [p, inc] of [[70000, 6000], [70000, 3000], [200000, 20000], [40000, 5000]]) {   // 만원
    const r = 1 / 100 / 12 * (A.rate + z.stress), n = A.years * 12, f = r / (1 - Math.pow(1 + r, -n)) * 12;
    const cap = LR.caps.find((c) => c.upTo == null || p <= c.upTo).cap;
    const exp = Math.max(0, Math.min(p * z.ltv / 100, cap, inc * LR.dsr.bank / 100 / f));     // index.html bankLim과 같은 식
    const got = F.estimateLoanLimit({ priceWon: p * 1e4, annualIncomeWon: inc * 1e4, ltvPct: z.ltv, capWon: cap * 1e4, dsrLimitPct: LR.dsr.bank,
      paymentRatePct: A.rate, dsrStressAddOnPp: z.stress, months: n, regulation: { validUntil: null }, today: T });
    assert.ok(Math.abs(got.limitWon - exp * 1e4) <= 1, `${p}/${inc}: ${got.limitWon} vs ${exp * 1e4}`);
  }
});

test('한도 추정: 규제 기한이 지나면 자동 연장하지 않고 판정 보류 (P0)', () => {
  const r = lim({ regulation: { validUntil: '2026-12-31' }, today: '2027-01-01' });
  assert.equal(r.status, 'hold');
  assert.equal(r.reason, 'regulation-expired');
  assert.equal(r.limitWon, null);
  assert.equal(lim({ regulation: { validUntil: '2026-12-31' }, today: '2026-12-31' }).status, 'estimate');
  assert.equal(lim({ regulation: { validUntil: 'soon' } }).status, 'hold');
  assert.equal(lim({ regulation: null }).status, 'hold');
});

test('한도 추정: 잘못된 입력은 invalid(한도 null)', () => {
  for (const bad of [{ priceWon: 0 }, { ltvPct: 120 }, { dsrLimitPct: 0 }, { paymentRatePct: -1 }, { dsrStressAddOnPp: 11 }, { months: 0 }, { capWon: -1 }, { annualIncomeWon: NaN }]) {
    const r = lim(bad);
    assert.equal(r.status, 'invalid', JSON.stringify(bad));
    assert.equal(r.limitWon, null);
  }
});

test('스트레스 DSR: 상환 금리 + 규제 가산, 기존 대출 포함, 한도 비교', () => {
  const d = F.calculateStressDSR({ annualIncomeWon: 60_000_000, existingAnnualDebtServiceWon: 5_000_000, principalWon: 200_000_000, months: 360,
    paymentRatePct: 4.5, dsrStressAddOnPp: 1.5, dsrLimitPct: 40 });
  assert.equal(d.ok, true);
  assert.equal(d.stressRatePct, 6);
  const f = 0.06 / 12;
  assert.equal(d.annualDebtServiceWon, Math.round(200_000_000 * f / (1 - Math.pow(1 + f, -360)) * 12));
  assert.equal(d.totalAnnualDebtServiceWon, d.annualDebtServiceWon + 5_000_000);
  assert.equal(d.withinLimit, d.dsrPct <= 40);
  assert.equal(F.calculateStressDSR({ annualIncomeWon: 0, principalWon: 1, months: 12, paymentRatePct: 4, dsrStressAddOnPp: 0, dsrLimitPct: 40 }).ok, false);
  assert.ok(F.calculateStressDSR({ annualIncomeWon: 1e8, principalWon: 1e8, months: 12, paymentRatePct: 4, dsrStressAddOnPp: 0, dsrLimitPct: 40, method: 'bullet' }).err.includes('method-unsupported'));
});

test('세 금리 값은 독립: 시나리오 가산은 DSR 스트레스에 섞이지 않아요', () => {
  const base = { annualIncomeWon: 60_000_000, principalWon: 200_000_000, months: 360, dsrLimitPct: 40 };
  const a = F.calculateStressDSR({ ...base, paymentRatePct: 4.5, dsrStressAddOnPp: 3 });
  const pay = F.resolveRate({ entry: { ...sample.rates[0], ratePct: 4.5 }, mode: 'conservative', today: T });   // 5.5 (가상)
  const b = F.calculateStressDSR({ ...base, paymentRatePct: pay.ratePct, dsrStressAddOnPp: 3 });
  assert.equal(a.stressRatePct, 7.5);
  assert.equal(b.stressRatePct, 8.5);   // 가상 시나리오를 고른 경우에만, 명시적으로 더해짐
});

test('자료 검사: 시험용 예시는 형식 통과, 기한 지난 항목·이용허락 미확인은 경고', () => {
  const v = F.validateFinanceData(sample, T);
  assert.deepEqual(v.errors, []);
  assert.ok(v.warnings.some((w) => w.includes('jeonse-loan-old') && w.includes('expired')));
  assert.ok(v.warnings.some((w) => w.includes('license-not-confirmed')));
});

test('자료 검사: 형식 오류는 사용 금지(errors)', () => {
  const bad = JSON.parse(JSON.stringify(sample));
  bad.rates[0].unit = 'pct'; bad.rates[1].substituteNote = ''; bad.rates[2].sourceId = 'none';
  bad.rates.push({ ...bad.rates[0], id: 'mortgage-new-avg' });                 // id 중복
  bad.rates.push({ ...sample.rates[0], id: 'r9', ratePct: 0.5e3 });              // 범위 밖
  bad.rates.push({ ...sample.rates[0], id: 'r10', baseMonth: '2026-13' });
  bad.sources['ecos-sample'].url = 'http://x';
  const v = F.validateFinanceData(bad, T);
  assert.equal(v.ok, false);
  for (const k of ['unit', 'substituteNote', 'sourceId', ' id', 'ratePct', 'baseMonth', 'url']) assert.ok(v.errors.some((e) => e.includes(k)), k);
  assert.equal(F.validateFinanceData(null).ok, false);
  assert.equal(F.validateFinanceData({ ...sample, schemaVersion: 2 }, T).ok, false);
  assert.ok(F.validateFinanceData({ ...sample, rates: [{ ...sample.rates[0], ratePct: null }] }, T).ok, 'ratePct null(모름)은 허용');
});
