// REDEV-DEV-005 · 양도 제한 후보 판정 시험 (독립 redev-core 범위: index.html·공통 금융 미사용)
// 기대값은 GPT 정비사업 담당 댓글(#26 REDEV-007/008)의 R01~R20·H01~H08 '설계 기대값'을 옮긴 것이에요.
// 법률 기대값을 확정하는 시험이 아니에요 — 구현이 그 후보와 같이 움직이는지만 봐요.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const R = require('../lib/redev-core.js');
const FX = JSON.parse(readFileSync(new URL('./fixtures/redev-restriction-cases.json', import.meta.url), 'utf8'));
const S = { U: 'unknown', N: 'restriction_not_applicable', C: 'restriction_candidate', E: 'exception_review' };

const src = { noticeId: 'TEST-NOTICE', effectiveFrom: '2020-01-01', effectiveUntil: null };
const reg = v => ({ value: v, source: src });
const ovEv = rel => ({ relation: rel, overlapAreaM2: 1000, toleranceM2: 10, rights: { status: 'confirmed' },
  zone: { official: true, complete: true, versionFrom: '2019-01-01', versionUntil: null, crs: 'EPSG:5186' },
  regulation: { official: true, listComplete: true, noticeId: 'N-1', effectiveFrom: '2020-01-01', effectiveUntil: null, basis: 'polygon', crs: 'EPSG:5186' } });
function build(c) {
  const i = { type: c.type === undefined ? 'redev' : c.type, legalHistory: { confirmed: true, transitionConfirmed: !!c.transitionConfirmed },
    regulation: {}, project: {}, dates: Object.assign({ acquisition: '2026-11-30', firstBizApply: '2019-01-01', mgmtApproval: '2022-01-01', unionApproval: '2018-01-01' }, c.dates || {}),
    claims: c.claims || [], evidence: c.evidence || {}, context: c.context || {} };
  if (c.type === 'recon') { delete i.dates.firstBizApply; }
  const r = c.reg || {};
  ['overheated', 'adjustment', 'landPermit'].forEach(k => { if (k in r) i.regulation[k] = r[k] === 'nosrc' ? r.value : reg(r[k]); });
  if (c.reg && c.reg.overheated === 'nosrc') i.regulation.overheated = true;
  if (c.overlap) { i.project.overlap = { overheated: ovEv(c.overlap) }; i.project.singleAssociation = c.single !== false; i.project.jointResaleNotice = c.joint === true; }
  if (c.noLegalHistory) i.legalHistory = {};
  return i;
}
for (const c of FX.cases) {
  test(`${c.id} ${c.title}`, () => {
    const r = R.judgeRestriction(build(c));
    assert.equal(r.status, S[c.expect], JSON.stringify({ why: r.why, holds: r.holds }));
    (c.notes || []).forEach(n => assert.ok(r.notes.includes(n), 'note ' + n + ' / ' + r.notes));
    (c.holds || []).forEach(h => assert.ok(r.holds.some(x => x.startsWith(h)), 'hold ' + h + ' / ' + r.holds));
    (c.why || []).forEach(w => assert.ok(r.why.includes(w), 'why ' + w + ' / ' + r.why));
    (c.screens || []).forEach(s => assert.ok(r.exceptionScreens.some(x => x.id === s), 'screen ' + s));
    (c.rightsReasons || []).forEach(w => assert.ok(r.rights.reasons.includes(w), 'rights ' + w + ' / ' + r.rights.reasons));
  });
}
test('모든 결과: 입주권 hold · 승인 아님 · ROI null · 법률 확정 아님', () => {
  for (const c of FX.cases) {
    const r = R.judgeRestriction(build(c));
    assert.equal(r.rights.status, 'hold'); assert.equal(r.approval, false); assert.equal(r.roi, null); assert.equal(r.legalConfirmed, false);
    assert.ok(Object.values(S).includes(r.status));
  }
});
test('규제 3종은 서로 추정하지 않아요 (조정지역 true가 투기과열 모름을 채우지 않음)', () => {
  const r = R.judgeRestriction(build({ reg: { adjustment: true, landPermit: true } }));
  assert.equal(r.status, S.U); assert.ok(r.holds.includes('overheated-not-provided'));
});
test('출처 없는 true/false, 기간 밖 출처는 모름으로 내려요', () => {
  const mk = s => R.judgeRestriction(Object.assign(build({}), { regulation: { overheated: { value: true, source: s } } }));
  assert.ok(mk({ noticeId: 'x' }).holds.includes('overheated-period-missing'));
  assert.ok(mk({ noticeId: 'x', effectiveFrom: '2027-01-01', effectiveUntil: null }).holds.includes('overheated-period-not-covering'));
  assert.ok(mk({ noticeId: 'x', effectiveFrom: '2020-01-01', effectiveUntil: '2025-01-01' }).holds.includes('overheated-period-not-covering'));
  assert.ok(mk({ effectiveFrom: '2020-01-01', effectiveUntil: null }).holds.includes('overheated-source-missing'));
});
test('날짜 형식: 존재하지 않는 날짜·시각 붙은 값은 거부(보류)', () => {
  for (const bad of ['2026-02-30', '2026/11/30', '2026-11-30T00:00:00Z', '20261130', 'abc']) {
    assert.equal(R.parseDate(bad), null, bad);
    const r = R.judgeRestriction(build({ dates: { acquisition: bad } }));
    assert.equal(r.status, S.U);
  }
  assert.equal(R.parseDate('2024-02-29'), '2024-02-29'); assert.equal(R.parseDate('2023-02-29'), null);
});
test('사업시행인가일로 최초 신청일을 추정하지 않아요', () => {
  const r = R.judgeRestriction(build({ dates: { firstBizApply: null, bizApproval: '2019-06-01' }, reg: { overheated: true } }));
  assert.equal(r.status, S.U); assert.ok(r.notes.includes('biz-approval-not-used-for-first-apply'));
});
test('지정일 60일 경계: 59일 이내, 60일은 보류, 61일은 이내 아님', () => {
  const base = d => build({ reg: { overheated: true }, dates: { designation: '2025-10-16', contract: '2025-10-15', report: d } });
  assert.equal(R.judgeRestriction(base('2025-12-14')).status, S.E);     // 59일
  const b60 = R.judgeRestriction(base('2025-12-15')); assert.equal(b60.status, S.U); assert.ok(b60.holds.includes('report-deadline-day-boundary'));
  assert.equal(R.judgeRestriction(base('2025-12-16')).status, S.C);     // 61일 → 예외 후보 없음
});
test('확인 안 된 예외 주장·알 수 없는 주장은 자동 판정하지 않아요', () => {
  const r = R.judgeRestriction(build({ reg: { overheated: true }, claims: ['made-up-exception'] }));
  assert.equal(r.status, S.U); assert.ok(r.holds.some(h => h.startsWith('exception-claim-unsupported')));
  const k = R.judgeRestriction(build({ reg: { overheated: true }, context: { acquisitionKind: 'gift' } }));
  assert.equal(k.status, S.U);
});
test('양수 날짜가 인가일을 가로지르면 보류', () => {
  const r = R.judgeRestriction(build({ reg: { overheated: true }, dates: { contract: '2021-01-01', mgmtApproval: '2022-01-01', balance: '2026-11-30' } }));
  assert.equal(r.status, S.U); assert.ok(r.holds.includes('acquisition-timing-straddles-authorization'));
});
test('전체 구역 중첩 증거 규격', () => {
  const ref = '2026-11-30', mod = f => { const e = ovEv('positive-overlap'); f(e); return R.overlapVerdict(e, ref); };
  assert.equal(R.overlapVerdict(ovEv('positive-overlap'), ref).verdict, true);
  assert.equal(R.overlapVerdict(ovEv('positive-overlap'), ref).candidateOnly, true);
  assert.equal(R.overlapVerdict(ovEv('no-overlap'), ref).verdict, false);
  for (const rel of ['boundary-touch', 'within-tolerance', 'point-only', 'missing', 'weird']) assert.equal(R.overlapVerdict(ovEv(rel), ref).verdict, null, rel);
  assert.equal(R.overlapVerdict(null, ref).verdict, null);
  assert.equal(mod(e => { e.overlapAreaM2 = 5; }).verdict, null);                      // 오차 이내
  assert.equal(mod(e => { delete e.toleranceM2; }).verdict, null);
  assert.equal(mod(e => { e.rights.status = 'unknown'; }).verdict, null);              // 이용권 미확인
  assert.equal(mod(e => { e.zone.official = false; }).verdict, null);
  assert.equal(mod(e => { delete e.regulation.noticeId; }).verdict, null);
  assert.equal(mod(e => { e.regulation.crs = ''; }).verdict, null);
  assert.equal(mod(e => { e.regulation.effectiveFrom = '2027-01-01'; }).verdict, null); // 기준일에 미시행
  assert.equal(mod(e => { e.zone.versionUntil = '2025-01-01'; }).verdict, null);        // 구역 버전 종료
  assert.equal(mod(e => { e.regulation.basis = 'admin-district'; e.regulation.adminBoundaryAsOf = '2013-01-01'; }).verdict, null); // 2013 경계
  assert.equal(mod(e => { e.regulation.basis = 'admin-district'; e.regulation.adminBoundaryAsOf = '2020-06-01'; }).verdict, true);
  const nf = ovEv('no-overlap'); nf.regulation.listComplete = false; assert.equal(R.overlapVerdict(nf, ref).verdict, null);  // 목록 불완전 → false 금지
  const nz = ovEv('no-overlap'); nz.zone.complete = false; assert.equal(R.overlapVerdict(nz, ref).verdict, null);
  assert.equal(R.overlapVerdict(ovEv('positive-overlap'), undefined).verdict, null);
});
test('전체 구역 중첩은 재개발 단일 조합에서만 투기과열 후보로 써요', () => {
  const ok = R.judgeRestriction(build({ reg: { overheated: false }, overlap: 'positive-overlap' }));
  assert.equal(ok.status, S.C); assert.ok(ok.notes.includes('mixed-project-22-0018'));
  const multi = R.judgeRestriction(build({ reg: { overheated: false }, overlap: 'positive-overlap', single: false }));
  assert.equal(multi.status, S.U);
  const none = R.judgeRestriction(build({ reg: { overheated: false } }));
  assert.equal(none.status, S.U); assert.ok(none.holds.includes('project-overlap-unconfirmed'));
});
test('기존 export 유지 + 입력 객체를 바꾸지 않아요', () => {
  ['analyze', 'judgeTransfer', 'stageState', 'investPrep', 'parseNumber', 'validateInputs'].forEach(k => assert.equal(typeof R[k], 'function', k));
  const i = build({ reg: { overheated: true } }), snap = JSON.stringify(i); R.judgeRestriction(i); assert.equal(JSON.stringify(i), snap);
});
