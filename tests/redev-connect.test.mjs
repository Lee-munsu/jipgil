// 정비사업 화면 연결 준비·투자 분석 인터페이스 테스트 (REDEV-DEV-003, CT-022). 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const RD = require('../lib/redev-core.js');
const ROOT = new URL('..', import.meta.url);
const html = readFileSync(new URL('index.html', ROOT), 'utf8');
const taxPct = new Function(html.match(/^function taxPct\(p,after,reg\)\{.*\}$/m)[0] + '; return taxPct;')();
const DEPS = { taxPct };
const STAGES = JSON.parse(readFileSync(new URL('data/invest.json', ROOT), 'utf8')).stages;
const FX = JSON.parse(readFileSync(new URL('tests/fixtures/redev-cases.json', ROOT), 'utf8'));
const st = (id, o = {}) => RD.stageState(STAGES, { stageId: id, ...o });

// ---------- 사례표(fixture): 화면 연결 확인과 같은 사례 ----------
for (const c of FX.cases) {
  test('사례: ' + c.name, () => {
    const raw = { ...FX.base, ...c.raw };
    if (c.raw._rateNaN) raw.rate = NaN;
    delete raw._rateNaN;
    const r = RD.analyze({ raw, houses: 0, regulated: false, state: c.stageId ? st(c.stageId) : st(null), yearsFromUser: c.yearsFromUser }, DEPS);
    const e = c.expect;
    assert.equal(r.status, e.status);
    if (e.rights != null) assert.equal(r.core.rights, e.rights);
    if (e.share != null) assert.equal(r.core.share, e.share);
    if (e.gainRounded != null) assert.equal(Math.round(r.gain.value), e.gainRounded);
    if (e.lateRounded != null) assert.equal(Math.round(r.scenarios[1].gain), e.lateRounded);
    if (e.carry != null) assert.equal(r.gain.carry, e.carry);
    if (e.missing) assert.deepEqual(r.missing, e.missing);
    if (e.errorKeys) assert.deepEqual(Object.keys(r.errors).sort(), e.errorKeys);
  });
}

// ---------- 사업 기간 자동 입력 금지 ----------
test('기간: 단계를 골라도 사용자가 넣지 않은 기간으로는 차익을 계산하지 않음', () => {
  const r = RD.analyze({ raw: FX.base, state: st('union'), yearsFromUser: false }, DEPS);
  assert.equal(r.status, 'core-only');
  assert.deepEqual(r.missing, ['years']);
  assert.ok(r.notes.some(n => /직접 넣으면/.test(n)));
});

test('기간 안내: 단계 평균은 문구만, 미확인이면 없음', () => {
  assert.equal(RD.stageYearsHint(st(null)), null);
  const h = RD.stageYearsHint(st('union'));
  assert.equal(h.years, 11);
  assert.match(h.text, /약 10~12년/);
  assert.match(h.text, /예시 가정/);
});

// ---------- 투기과열지구 여부 모름 (CT-021 P0) ----------
test('규제 여부: true·false 외 값은 모두 모름', () => {
  for (const v of [null, undefined, 'regulated', 1, 0, '']) assert.equal(RD.regState(v), null, String(v));
  assert.equal(RD.regState(true), true);
  assert.equal(RD.regState(false), false);
});

test('규제 여부 모름 → 단계를 알아도 지위 양도 판정 보류, 청약홈 확인 안내가 먼저', () => {
  for (const id of ['pre', 'union', 'mgmt', 'done']) for (const type of ['redev', 'recon']) {
    const j = RD.judgeTransfer({ state: st(id), type, regulated: null, region: '경기' });
    assert.equal(j.status, 'regulation-unknown');
    assert.equal(j.certainty, 'hold');
    assert.match(j.actions[0].what, /청약홈/);
  }
  const u = RD.judgeTransfer({ state: st(null), regulated: undefined, region: '경기' });
  assert.equal(u.status, 'unknown');
  assert.match(u.actions[0].what, /청약홈/);
  assert.match(u.body, /투기과열지구 여부/);
});

test('비규제: 제한 비적용만 표시, 입주권 보장 아님 (초록 확정 표시 안 함)', () => {
  const j = RD.judgeTransfer({ state: st('mgmt'), type: 'redev', regulated: false });
  assert.equal(j.status, 'not-regulated');
  assert.notEqual(j.level, 'ok');
  assert.match(j.title, /양도 제한 대상이 아니에요/);
  assert.match(j.body, /보장하지는 않아요/);
});

test('규제 여부 모름 + 2주택 이상 → 취득세는 높은 쪽(규제지역)으로, 가정 표시', () => {
  const r = RD.analyze({ raw: FX.base, houses: 1, regulated: null, yearsFromUser: true }, DEPS);
  assert.equal(r.core.taxRatePct, 8.4);
  assert.ok(r.assumptions.some(a => a.key === 'tax-reg'));
  const r1 = RD.analyze({ raw: FX.base, houses: 0, regulated: null, yearsFromUser: true }, DEPS);
  assert.equal(r1.core.taxRatePct, taxPct(70000, 1, false));
  assert.ok(!r1.assumptions.some(a => a.key === 'tax-reg'));
});

// ---------- 계산 가정 표시 ----------
test('가정: 기본값 그대로인 비례율·금리, 직접 넣은 기간, 주택 세율, 시나리오를 알려줌', () => {
  const r = RD.analyze({ raw: FX.base, yearsFromUser: true, assumed: { ratio: true, rate: true } }, DEPS);
  const keys = r.assumptions.map(a => a.key);
  for (const k of ['tax', 'ratio', 'years', 'rate', 'scenario']) assert.ok(keys.includes(k), k);
  assert.match(r.assumptions.find(a => a.key === 'ratio').text, /기본값\(가정\)/);
  const r2 = RD.analyze({ raw: FX.base, yearsFromUser: true }, DEPS);
  assert.ok(!r2.assumptions.some(a => a.key === 'ratio'));
  assert.doesNotMatch(r2.assumptions.find(a => a.key === 'rate').text, /기본값/);
});

// ---------- 접근성용 칸 상태 ----------
test('fieldStates: 오류 칸 invalid + 문구 id, 경고·빈칸 구분', () => {
  const r = RD.analyze({ raw: { ...FX.base, rate: '-1', price: '7', after: '' }, yearsFromUser: true }, DEPS);
  const f = Object.fromEntries(RD.fieldStates(r).map(x => [x.key, x]));
  assert.equal(f.rate.invalid, true); assert.equal(f.rate.kind, 'error'); assert.equal(f.rate.msgId, 'rc-rate-msg'); assert.ok(f.rate.message);
  assert.equal(f.price.invalid, false); assert.equal(f.price.kind, 'warn');
  assert.equal(f.appr.kind, null);
  const r2 = RD.analyze({ raw: { ...FX.base, after: '' }, yearsFromUser: true }, DEPS);
  assert.equal(RD.fieldStates(r2).find(x => x.key === 'after').kind, 'missing');
  assert.equal(RD.fieldStates(null).length, RD.KEYS.length);
});

// ---------- 투자 분석 준비 (업무 3) ----------
test('investPrep: 계산 못 하면 hold, 실제 수익률은 늘 계산하지 않음', () => {
  const bad = RD.investPrep(RD.analyze({ raw: { ...FX.base, rate: '-1' } }, DEPS), {});
  assert.equal(bad.status, 'hold'); assert.equal(bad.cash, null);
  assert.equal(bad.realReturn.value, null); assert.equal(bad.realReturn.status, 'not-defined');
});

test('investPrep: 기존 계산 결과를 그대로 다시 씀 (새 공식 없음)', () => {
  const res = RD.analyze({ raw: FX.base, yearsFromUser: true }, DEPS);
  const p = RD.investPrep(res, { stages: STAGES, type: 'redev', regulated: true });
  assert.equal(p.status, 'ready');
  assert.equal(p.cash.now, res.core.cashNow);
  assert.equal(p.cash.atMoveIn, res.core.cashAtMoveIn);
  assert.equal(p.cash.total, res.core.total);
  assert.ok(p.cash.excludes.length >= 3);
  assert.equal(p.contribution.value, res.core.share); assert.equal(p.contribution.kind, 'pay');
  assert.equal(p.lockup.years, 5); assert.equal(p.lockup.source, 'user');
  assert.deepEqual(p.delay.map(d => d.key), ['late', 'both']);
  assert.equal(p.delay[0].gain, res.scenarios[1].gain);
  assert.equal(p.gain.expected, res.gain.value); assert.equal(p.gain.label, '세금·부담금 전 추정');
  assert.equal(p.realReturn.value, null);
});

test('investPrep: 기간 없으면 partial, 묶이는 기간 null, 환급이면 refund', () => {
  const res = RD.analyze({ raw: { ...FX.base, sale: '40000' }, yearsFromUser: false, state: st(null) }, DEPS);
  const p = RD.investPrep(res, { stages: STAGES });
  assert.equal(p.status, 'partial');
  assert.equal(p.lockup.years, null);
  assert.deepEqual(p.delay, []);
  assert.equal(p.contribution.kind, 'refund');
  assert.equal(p.gain, null);
});

test('investPrep: 되돌리기 어려운 시점은 자료 이름만, 자동 판정 안 함 (법률 검증 대기)', () => {
  const res = RD.analyze({ raw: FX.base, yearsFromUser: true }, DEPS);
  const rd = RD.investPrep(res, { stages: STAGES, type: 'redev', regulated: null }).irreversible;
  assert.equal(rd.autoJudged, false); assert.equal(rd.pendingLegal, true);
  assert.equal(rd.items[0].stageId, 'mgmt');   // invest.json rd 첫 block
  assert.equal(rd.items[0].applies, null);     // 규제 여부 모름
  const rc = RD.investPrep(res, { stages: STAGES, type: 'recon', regulated: true }).irreversible;
  assert.equal(rc.items[0].stageId, 'union');  // invest.json rc 첫 block
  assert.equal(rc.items[0].applies, true);
  assert.ok(rd.items.every(i => i.applies === null || i === rd.items[0]));
});
