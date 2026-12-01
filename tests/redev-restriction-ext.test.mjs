// REDEV-DEV-006 (CT-120) 보완 시험 — 기존 R/H 사례와 중복하지 않아요. 법률 기대값은 확정 아님(legalConfirmed:false).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../lib/redev-core.js');
const reg = v => ({ value: v, source: { noticeId: 'T', effectiveFrom: '2020-01-01', effectiveUntil: null } });
const base = (o = {}) => ({ type: 'recon', legalHistory: { confirmed: true }, regulation: { overheated: reg(true) }, project: {},
  dates: Object.assign({ acquisition: '2026-11-30', unionApproval: '2018-01-01', completion: '2024-01-01', transferNotice: '2024-03-01' }, o.dates || {}),
  context: o.context || {}, claims: o.claims || [] });
const ev = (f) => { const e = { relation: 'positive-overlap', overlapAreaM2: 1000, toleranceM2: 10, rights: { status: 'confirmed' },
  zone: { official: true, complete: true, versionFrom: '2019-01-01', versionUntil: null, crs: 'EPSG:5186' },
  regulation: { official: true, listComplete: true, noticeId: 'N', effectiveFrom: '2020-01-01', effectiveUntil: null, basis: 'polygon', crs: 'EPSG:5186' } }; if (f) f(e); return e; };

test('이전고시 이후 거래: 전제가 모두 확인돼도 지위 승계를 판정하지 않고 보류', () => {
  const r = R.judgeRestriction(base({ context: { postNotice: { residualRights: true, bylawsChecked: true, specialTermsChecked: true } } }));
  assert.equal(r.status, 'unknown'); assert.ok(r.holds.includes('post-transfer-notice'));
  assert.ok(!r.notes.some(n => n.startsWith('post-notice-')));            // 전제가 확인되면 미확인 메모 없음
  assert.ok(r.rights.reasons.includes('post-notice-succession-not-judged')); assert.equal(r.rights.status, 'hold');
});
test('이전고시 이후 거래: 잔존 권리·정관·특약 미확인 메모를 각각 알려줘요', () => {
  const r = R.judgeRestriction(base());
  ['post-notice-residual-rights-unconfirmed', 'post-notice-bylaws-unconfirmed', 'post-notice-special-terms-unconfirmed'].forEach(n => assert.ok(r.notes.includes(n), n));
  const p = R.judgeRestriction(base({ context: { postNotice: { residualRights: false, bylawsChecked: true } } }));
  assert.ok(!p.notes.includes('post-notice-residual-rights-unconfirmed')); assert.ok(p.notes.includes('post-notice-special-terms-unconfirmed'));
});
test('이전고시 전날 양수는 이 경로가 아니에요', () => {
  const r = R.judgeRestriction(base({ dates: { acquisition: '2024-02-28' } })); assert.ok(!r.holds.includes('post-transfer-notice'));
});
test('철거·이주 사실만으로 실거주 면제 아님 — 승인 true 입력도 상태를 바꾸지 않아요', () => {
  const mk = ctx => R.judgeRestriction({ type: 'redev', legalHistory: { confirmed: true }, regulation: { overheated: reg(true), landPermit: reg(true) },
    dates: { acquisition: '2026-11-30', firstBizApply: '2019-01-01', mgmtApproval: '2022-01-01', demolition: '2025-01-01' }, context: ctx });
  const a = mk({}), b = mk({ residencyDeferralApproved: true });
  assert.ok(a.notes.includes('residency-exemption-not-auto')); assert.equal(a.status, b.status); assert.equal(b.status, 'restriction_candidate');
  assert.equal(b.approval, false);
});
test('특수 입주권 과세는 일반화하지 않아요', () => {
  const r = R.judgeRestriction(Object.assign(base(), { dates: { acquisition: '2026-11-30', unionApproval: '2018-01-01' } , context: { specialRight: true } }));
  assert.ok(r.notes.includes('special-right-tax-not-generalized')); assert.equal(r.roi, null);
});
test('중첩 증거: 오차 필수·유한·양수, 면적 음수/NaN, 좌표계 불일치, 오차 없는 no-overlap은 모두 null', () => {
  const ref = '2026-11-30', v = f => R.overlapVerdict(ev(f), ref);
  assert.equal(v().verdict, true);
  for (const t of [undefined, 0, -1, NaN, Infinity, '10']) assert.equal(v(e => { e.toleranceM2 = t; }).verdict, null, String(t));
  for (const a of [-1, NaN, Infinity, '1000']) assert.equal(v(e => { e.overlapAreaM2 = a; }).verdict, null, String(a));
  assert.ok(v(e => { e.regulation.crs = 'EPSG:4326'; }).reasons.includes('crs-mismatch'));
  assert.equal(v(e => { e.regulation.crs = ' epsg:5186'; }).verdict, true);                 // 표기 공백·대소문자 차이는 같은 좌표계
  assert.equal(R.overlapVerdict(ev(e => { e.relation = 'no-overlap'; delete e.toleranceM2; }), ref).verdict, null);
  assert.equal(R.overlapVerdict(ev(), '2026-02-30').verdict, null);                          // 잘못된 기준일
  assert.equal(R.overlapVerdict(ev(e => { e.zone.versionUntil = undefined; }), ref).verdict, null);  // 열린 기간은 null을 직접 써야 해요
});
test('입력 불변 · 결과 고정 필드', () => {
  const i = base(); const s = JSON.stringify(i); const r = R.judgeRestriction(i);
  assert.equal(JSON.stringify(i), s); assert.equal(r.legalConfirmed, false); assert.equal(r.roi, null); assert.equal(r.legalBasisStatus, 'design-candidate');
});
