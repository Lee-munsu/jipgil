// DEV-004 규제 항목별 유효기간 관리 시험 (data/loanrules.json regulations[] + lib/finance-core.js)
// 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../lib/finance-core.js');
const LR = JSON.parse(readFileSync(new URL('../data/loanrules.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const byId = (lr, id) => lr.regulations.find((g) => g.id === id);
const T = '2026-11-29';
const T2 = '2026-11-30';
// 미검증 항목을 '검증됨'으로 바꾼 시험용 자료(판정 경로 확인용)
const VER = (() => { const x = clone(LR); x.regulations.forEach((g) => { if (g.verification_status !== 'verified') { g.verification_status = 'verified'; g.verifiedAt = T; } }); return x; })();

test('실제 loanrules.json 규제 목록은 형식 검사 통과, 기존 칸은 그대로', () => {
  assert.deepEqual(F.validateRegulations(LR), { ok: true, errors: [] });
  assert.equal(LR.zones.local.stress, 0.75);                  // 기존 화면이 쓰는 값은 변경 없음
  assert.equal(LR.zones.regulated.ltv, 40);
  assert.equal(LR.caps.length, 3);
  assert.equal(LR.assume.rate, 4.5);
  for (const g of LR.regulations) assert.ok(LR.sources[g.sourceId], g.id + ' 출처');
});

test('토허구역 지정기간과 실거주 유예 신청기간은 별개 항목', () => {
  const zone = byId(LR, 'land-permit-1015'), def = byId(LR, 'land-permit-residency-deferral');
  assert.equal(zone.validUntil, '2026-12-31');
  assert.equal(def.validUntil, '2027-12-31');
  assert.notDeepEqual(zone.appliesTo, def.appliesTo);
  // 2027-01-01: 지정기간은 끝났지만(보류) 실거주 유예 신청기간은 계속
  assert.equal(F.regulationsFor(VER, 'landPermit', '2027-01-01').usable, false);
  assert.ok(F.regulationsFor(VER, 'landPermit', '2027-01-01').blocking.includes('land-permit-1015'));
  assert.equal(F.regulationsFor(VER, 'landPermitResidencyDeferral', '2027-01-01').usable, true);
  assert.equal(F.regulationsFor(VER, 'landPermitResidencyDeferral', '2028-01-01').usable, false);
});

test('항목 검사: KST 날짜 경계, 시작 전, 미검증', () => {
  const g = byId(VER, 'local-stress-stage2');
  assert.equal(F.regulationCheck(g, '2026-12-31').usable, true);
  assert.equal(F.regulationCheck(g, '2027-01-01').status, 'expired');
  assert.equal(F.regulationCheck(g, '2026-06-30').status, 'not-yet');      // effectiveFrom 2026-07-01
  assert.equal(F.regulationCheck(g, '2026-12-31').daysLeft, 0);
  assert.equal(F.regulationCheck(g, T).daysLeft, 32);
  const u = F.regulationCheck(byId(LR, 'land-permit-0705'), T);       // HOME-004 범위 밖 → 미검증
  assert.equal(u.usable, false);
  assert.equal(u.status, 'unverified');
  // 한국 날짜는 기기 시간대와 무관
  assert.equal(F.todayKST(new Date('2026-12-31T15:00:00Z')), '2027-01-01');
});

test('항목 검사: 키 누락·형식 오류·한시 규제의 null은 보류', () => {
  const base = { id: 'x', title: 'x', temporary: true, validUntil: '2026-12-31', verification_status: 'verified', verifiedAt: T, sourceId: 'fsc-1015-2025', appliesTo: ['zones.local'] };
  const noKey = { ...base }; delete noKey.validUntil;
  assert.equal(F.regulationCheck(noKey, T).status, 'unknown');
  assert.equal(F.regulationCheck({ ...base, validUntil: '2026/12/31' }, T).status, 'invalid');
  assert.equal(F.regulationCheck({ ...base, validUntil: null }, T).status, 'invalid');                 // 한시인데 기한 없음
  assert.ok(F.regulationCheck({ ...base, validUntil: null }, T).problems.includes('temporary-needs-validUntil'));
  assert.equal(F.regulationCheck({ ...base, temporary: false, validUntil: null }, T).usable, true);   // 검증된 비한시 → 기한 없음 허용
  assert.equal(F.regulationCheck({ ...base, temporary: false, validUntil: null, verification_status: 'unverified' }, T).usable, false);
  assert.equal(F.regulationCheck({ ...base, temporary: undefined }, T).usable, false);
  assert.equal(F.regulationCheck(null, T).usable, false);
});

test('형식 검사: 규칙 위반을 모두 찾아요', () => {
  const bad = clone(LR);
  bad.regulations.push(
    { id: 'a', title: 'a', temporary: true, validUntil: null, verification_status: 'verified', verifiedAt: T, sourceId: 'fsc-1015-2025', appliesTo: ['x'] },
    { id: 'b', title: 'b', temporary: false, validUntil: null, verification_status: 'unverified', sourceId: 'fsc-1015-2025', appliesTo: ['x'] },
    { id: 'c', title: 'c', temporary: true, verification_status: 'verified', verifiedAt: T, sourceId: 'fsc-1015-2025', appliesTo: ['x'] },
    { id: 'd', title: 'd', temporary: true, validUntil: '2026-13-01', verification_status: 'verified', verifiedAt: T, sourceId: 'none', appliesTo: [] },
    { id: 'e', title: 'e', temporary: true, effectiveFrom: '2027-01-02', validUntil: '2027-01-01', verification_status: 'verified', sourceId: 'fsc-1015-2025', appliesTo: ['x'] },
    { id: 'a', title: 'dup', temporary: 'yes', validUntil: '2027-01-01', verification_status: 'ok', sourceId: 'fsc-1015-2025', appliesTo: ['x'], validUntilKind: 'soon' });
  const e = F.validateRegulations(bad).errors.join(' | ');
  for (const k of ['(a) temporary-needs-validUntil', '(b) null-needs-verified', '(c) validUntil-missing', '(d) validUntil-format', '(d) sourceId', '(d) appliesTo',
    '(e) effectiveFrom>validUntil', '(e) verifiedAt', '(a) id', 'temporary', 'verification_status', 'validUntilKind']) assert.ok(e.includes(k), k);
  assert.equal(F.validateRegulations({}).ok, false);
  assert.equal(F.validateRegulations({ regulations: {} }).ok, false);
});

test('대출 한도 판정: 걸린 규제가 모두 사용 가능할 때만 계산, 아니면 해당 판정만 보류', () => {
  // 실제 자료: DSR 한도가 미검증(점검 기한) → 모든 구역 보류. 지방 유예 항목은 HOME-004로 검증됨
  for (const z of ['regulated', 'capital', 'local']) {
    assert.equal(F.loanLimitRegulation(LR, z, T).usable, false, z);
    assert.deepEqual(F.loanLimitRegulation(LR, z, T).blocking, ['dsr-limit'], z);
  }
  // 검증됐다고 가정하면 계산되고, 지방은 유예 기한 다음 날부터 보류
  for (const z of ['regulated', 'capital', 'local']) assert.equal(F.loanLimitRegulation(VER, z, T).usable, true, z);
  assert.equal(F.loanLimitRegulation(VER, 'local', '2027-01-01').usable, false);
  assert.equal(F.loanLimitRegulation(VER, 'local', '2027-01-01').status, 'expired');
  assert.equal(F.loanLimitRegulation(VER, 'regulated', '2027-01-01').usable, false);   // DSR 점검 기한도 12-31
  assert.equal(F.loanLimitRegulation(VER, 'nowhere', T).usable, false);               // 기록이 없으면 보류
});

test('보류는 한도 판정만: 월 상환액·이자 계산은 그대로', () => {
  const reg = F.loanLimitRegulation(VER, 'local', '2027-01-01').regulation;
  const lim = F.estimateLoanLimit({ priceWon: 500_000_000, annualIncomeWon: 60_000_000, existingAnnualDebtServiceWon: 0, ltvPct: 70, capWon: null, dsrLimitPct: 40,
    paymentRatePct: 4.5, dsrStressAddOnPp: 0.75, months: 360, regulation: reg, today: '2027-01-01' });
  assert.equal(lim.status, 'hold');
  assert.equal(lim.limitWon, null);
  const ok = F.estimateLoanLimit({ priceWon: 500_000_000, annualIncomeWon: 60_000_000, existingAnnualDebtServiceWon: 0, ltvPct: 70, capWon: null, dsrLimitPct: 40,
    paymentRatePct: 4.5, dsrStressAddOnPp: 0.75, months: 360, regulation: F.loanLimitRegulation(VER, 'local', T).regulation, today: T });
  assert.equal(ok.status, 'estimate');
  const pay = F.calculateRepayment({ principalWon: 300_000_000, annualRatePct: 4.5, months: 360 });
  assert.equal(pay.firstPaymentWon, 1_520_056);                                          // 규제 상태와 무관
});

test('만료·갱신 안내: 순서(보류 → 갱신 확인), 45일 기준, 만료 뒤 문구', () => {
  const n = F.regulationNotices(VER, T);
  assert.deepEqual(n.map((x) => x.level), [...n.map((x) => x.level)].sort((a, b) => ['hold', 'renew', 'info'].indexOf(a) - ['hold', 'renew', 'info'].indexOf(b)));
  const ids = (arr, code) => arr.filter((x) => x.code === code).map((x) => x.id).sort();
  assert.deepEqual(ids(n, 'expiring'), ['land-permit-1015', 'local-stress-stage2']);   // 32일 남음
  assert.deepEqual(ids(n, 'review-due'), ['dsr-limit']);
  assert.ok(!ids(n, 'expiring').includes('land-permit-residency-deferral'));          // 2027-12-31은 아직 멀어요
  assert.deepEqual(ids(F.regulationNotices(VER, '2026-11-15'), 'expiring'), []);         // 46일 남음 → 아직 안내 안 함
  assert.equal(ids(F.regulationNotices(VER, '2026-11-16'), 'expiring').length, 2);      // 45일 남음
  assert.equal(ids(F.regulationNotices(VER, T, { soonDays: 10 }), 'expiring').length, 0);
  const after = F.regulationNotices(VER, '2027-01-01');
  assert.deepEqual(ids(after, 'expired'), ['land-permit-1015', 'local-stress-stage2']);
  assert.ok(after.find((x) => x.id === 'local-stress-stage2').text.includes('금융위 발표 확인 전'));
  assert.deepEqual(ids(after, 'review-overdue'), ['dsr-limit']);
  // 실제 자료(미검증 포함): 미검증 항목은 '보류' 안내
  assert.ok(F.regulationNotices(LR, T).some((x) => x.id === 'land-permit-0705' && x.code === 'unverified' && x.level === 'hold'));
  assert.ok(!F.regulationNotices(LR, T).some((x) => x.id === 'local-stress-stage2' && x.code === 'unverified'));
  assert.ok(F.regulationNotices(LR, T).every((x) => typeof x.text === 'string' && x.text.length > 10));
});

test('HOME-004 반영: 검증 상태·근거·범위', () => {
  for (const id of ['local-stress-stage2', 'land-permit-1015', 'land-permit-residency-deferral']) {
    const g = byId(LR, id);
    assert.equal(g.verification_status, 'verified', id);
    assert.match(g.verifiedBy, /HOME-004/, id);
    assert.equal(LR.sources[g.sourceId].tier, 1, id + ' 1차 출처');
  }
  assert.equal(byId(LR, 'land-permit-0705').verification_status, 'unverified');   // HOME-004 범위 밖
  assert.equal(byId(LR, 'dsr-limit').verification_status, 'unverified');
  assert.equal(byId(LR, 'dsr-limit').validUntilKind, 'review');
  assert.match(byId(LR, 'land-permit-1015').scope, /아파트/);
  assert.equal(byId(LR, 'local-stress-stage2').effectiveFrom, '2026-07-01');
  assert.equal(byId(LR, 'land-permit-residency-deferral').effectiveFrom, '2026-10-01');
});

test('스트레스 금리는 변동형 기준 — 다른 상품 유형은 일괄 적용하지 않고 보류 (HOME-004 "0.75pp 일괄 적용 금지")', () => {
  for (const z of ['regulated', 'capital', 'local']) {
    assert.equal(F.loanLimitRegulation(VER, z, T2).usable, true, z);                       // 기본 = 변동형
    assert.equal(F.loanLimitRegulation(VER, z, T2, { product: 'variable' }).usable, true, z);
    for (const p of ['mixed', 'periodic', 'fixed']) {
      const r = F.loanLimitRegulation(VER, z, T2, { product: p });
      assert.equal(r.usable, false, z + ' ' + p);
      assert.equal(r.status, 'product-not-covered');
    }
  }
  assert.ok(F.loanLimitRegulation(VER, 'local', T2, { product: 'mixed' }).blocking.includes('local-stress-stage2'));
  assert.equal(LR.zones.local.stress, 0.75);
  assert.match(byId(LR, 'local-stress-stage2').scopeNote, /1\.5%p × 기본 적용비율 50% × 변동형 100% = 0\.75%p/);
});
