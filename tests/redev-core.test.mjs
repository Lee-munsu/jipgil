// 정비사업 순수 계산 함수 테스트 (REDEV-DEV-002). 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const RD = require('../lib/redev-core.js');
const ROOT = new URL('..', import.meta.url);

// 취득세 함수는 복사하지 않고 index.html의 실제 taxPct를 꺼내 써요(공통 함수 중복 금지).
const html = readFileSync(new URL('index.html', ROOT), 'utf8');
const src = html.match(/^function taxPct\(p,after,reg\)\{.*\}$/m);
assert.ok(src, 'index.html에서 taxPct를 찾지 못했어요');
const taxPct = new Function(src[0] + '; return taxPct;')();
const DEPS = { taxPct };
const STAGES = JSON.parse(readFileSync(new URL('data/invest.json', ROOT), 'utf8')).stages;

const BASE = { price: '70000', appr: '50000', ratio: '100', sale: '60000', after: '100000', years: '5', rate: '4.5' };
const run = (raw, o = {}) => RD.analyze({ raw, houses: 0, regulated: false, yearsFromUser: true, ...o }, DEPS);
const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

// ---------- 회귀: main 05bbdf6 rdCalcRun과 같은 값 (값은 main 계산식을 실행해 얻은 고정값) ----------
test('회귀: 기본 입력 — 권리가액·분담금·취득세·총투자금·차익', () => {
  const r = run(BASE);
  assert.equal(r.status, 'full');
  assert.equal(r.core.rights, 50000);
  assert.equal(r.core.premium, 20000);
  assert.equal(r.core.premiumPctOfRights, 40);
  assert.equal(r.core.share, 10000);
  near(r.core.tax, 1283.333);
  near(r.core.total, 81283.333);
  near(r.core.cashNow, 71283.333);
  assert.equal(r.core.cashAtMoveIn, 10000);
  near(r.gain.carry, 16038.75);
  near(r.gain.value, 2677.92);
  assert.equal(Math.round(r.scenarios[1].gain), -3738);
  assert.equal(Math.round(r.scenarios[2].gain), -3322);
  assert.equal(r.scenarios[0].hypothetical, false);
  assert.ok(r.scenarios.slice(1).every(s => s.hypothetical));
});

test('회귀: 분양가 < 권리가액 → 돌려받는 돈(음수 분담금), 입주 때 필요한 돈 0', () => {
  const r = run({ ...BASE, sale: '40000' });
  assert.equal(r.core.share, -10000);
  assert.equal(r.core.cashAtMoveIn, 0);
  assert.equal(Math.round(r.gain.value), 22678);
});

test('회귀: 비례율 90 → 권리가액 45,000, 분담금 15,000', () => {
  const r = run({ ...BASE, ratio: '90' });
  assert.equal(r.core.rights, 45000);
  assert.equal(r.core.share, 15000);
});

test('회귀: 규제지역 2주택 → 중과 8.4% (index.html taxPct 그대로)', () => {
  const r = run(BASE, { houses: 1, regulated: true });
  assert.equal(r.core.taxRatePct, 8.4);
  assert.equal(Math.round(r.core.tax), 5880);
  assert.equal(Math.round(r.gain.value), -2953);
});

test('회귀: 매수가 < 권리가액 → 프리미엄 음수, 비율 표시 안 함', () => {
  const r = run({ ...BASE, price: '45000' });
  assert.equal(r.core.premium, -5000);
  assert.equal(r.core.premiumPctOfRights, null);
});

// ---------- 입력 검증 (QA-001 P1-3) ----------
test('P1-3 재현값은 모두 계산하지 않음', () => {
  for (const [k, v] of [['rate', '-20'], ['years', '-5'], ['price', '-70000'], ['appr', '-50000'], ['ratio', '0']]) {
    const r = run({ ...BASE, [k]: v });
    assert.equal(r.status, 'invalid', k + '=' + v);
    assert.equal(r.core, null); assert.equal(r.gain, null);
    assert.ok(r.errors[k]);
    assert.equal(r.ids[k], 'rc-' + k);
  }
});

test('형식: 16진수·2진수·8진수·지수·Infinity·NaN·문자 섞임·+부호 차단', () => {
  for (const s of ['0x10', '0X1F', '0b101', '0o17', '1e5', '1E3', 'Infinity', '-Infinity', 'NaN', '12abc', '1 2', '+5', '−5', '1.2.3', '.', '-', '١٢', '７０']) {
    const v = RD.validateField('price', s);
    assert.equal(v.code, 'format', s);
    assert.equal(v.value, null);
  }
});

test('형식: 허용 — 정수·소수·.5·세 자리 쉼표·앞뒤 공백', () => {
  assert.equal(RD.validateField('price', ' 70000 ').value, 70000);
  assert.equal(RD.validateField('price', '70,000').value, 70000);
  assert.equal(RD.validateField('after', '123,456.5').value, 123456.5);
  assert.equal(RD.validateField('years', '4.5').value, 4.5);
  assert.equal(RD.validateField('rate', '.5').value, 0.5);
  assert.equal(RD.validateField('price', '7,0000').code, 'format'); // 잘못된 쉼표 자리
});

test('빈칸과 0 구분: 금리 빈칸 = 미입력(차익 계산 안 함), 금리 0 = 0%로 계산', () => {
  const blank = run({ ...BASE, rate: '' });
  assert.equal(blank.status, 'core-only');
  assert.deepEqual(blank.missing, ['rate']);
  assert.equal(blank.gain, null);
  assert.equal(blank.core.rights, 50000); // 권리가액·분담금은 계산
  const zero = run({ ...BASE, rate: '0' });
  assert.equal(zero.status, 'full');
  assert.equal(zero.gain.carry, 0);
  for (const v of [null, undefined, '   ']) assert.equal(RD.validateField('rate', v).empty, true);
});

test('빈칸: 비례율 빈칸은 100으로 바꾸지 않음 → 필수 빈칸 안내', () => {
  const r = run({ ...BASE, ratio: '' });
  assert.equal(r.status, 'need-core');
  assert.deepEqual(r.missing, ['ratio']);
  assert.equal(r.core, null);
});

test('0 허용/불가: 기간 0·금리 0은 허용, 금액·비례율 0은 오류', () => {
  assert.equal(RD.validateField('years', '0').value, 0);
  assert.equal(RD.validateField('rate', '0').value, 0);
  for (const k of ['price', 'appr', 'ratio', 'sale', 'after']) assert.equal(RD.validateField(k, '0').code, 'zero', k);
  assert.equal(RD.validateField('rate', '-0').value, 0);
  assert.ok(Object.is(RD.validateField('rate', '-0').value, 0));
});

test('극단값: 범위 끝은 통과, 넘으면 오류', () => {
  assert.equal(RD.validateField('price', '500000').value, 500000);
  assert.equal(RD.validateField('price', '500001').code, 'max');
  assert.equal(RD.validateField('price', '1' + '0'.repeat(400)).code, 'max');
  assert.equal(RD.validateField('ratio', '300').value, 300);
  assert.equal(RD.validateField('ratio', '300.01').code, 'max');
  assert.equal(RD.validateField('years', '30').value, 30);
  assert.equal(RD.validateField('years', '31').code, 'max');
  assert.equal(RD.validateField('rate', '20').value, 20);
  assert.equal(RD.validateField('rate', '20.5').code, 'max');
  const r = run({ price: '500000', appr: '500000', ratio: '300', sale: '500000', after: '500000', years: '30', rate: '20' });
  assert.equal(r.status, 'full');
  assert.ok(r.scenarios.every(s => Number.isFinite(s.gain)));
});

test('숫자 타입 입력: NaN·Infinity 차단, 정상 숫자 허용', () => {
  assert.equal(RD.validateField('price', NaN).code, 'format');
  assert.equal(RD.validateField('price', Infinity).code, 'format');
  assert.equal(RD.validateField('price', 70000).value, 70000);
});

test('단위 의심(100만원 미만)은 오류가 아니라 경고', () => {
  const r = run({ ...BASE, price: '7' });
  assert.equal(r.ok, true);
  assert.ok(r.warns.price);
});

test('여러 칸이 틀리면 모두 알려줌', () => {
  const r = run({ ...BASE, rate: '-1', years: 'abc', price: '0x10' });
  assert.deepEqual(Object.keys(r.errors).sort(), ['price', 'rate', 'years']);
});

test('취득세 함수가 없으면 계산하지 않음 (공통 함수 복사 금지)', () => {
  const r = RD.analyze({ raw: BASE, yearsFromUser: true }, {});
  assert.equal(r.status, 'invalid');
  assert.ok(r.errors._deps);
});

// ---------- 사업 단계 미확인 (UX-001 U3) ----------
test('U3: 단계 입력 없음 → 미확인 (조합설립인가로 채우지 않음)', () => {
  for (const id of [undefined, null, '', 'nope']) {
    const s = RD.stageState(STAGES, { stageId: id });
    assert.equal(s.known, false); assert.equal(s.basis, 'unknown'); assert.equal(s.stageId, null);
    assert.equal(RD.stageYears(s), null);
  }
});

test('U3: 미확인이면 지위 양도 판정 보류 + 확인할 자료 안내', () => {
  const s = RD.stageState(STAGES, {});
  for (const type of ['redev', 'recon']) for (const regulated of [true, false]) {
    const j = RD.judgeTransfer({ state: s, type, regulated, region: '서울' });
    assert.equal(j.status, 'unknown'); assert.equal(j.certainty, 'hold');
    assert.notEqual(j.level, 'ok'); assert.notEqual(j.level, 'bad');
    assert.ok(j.actions.length >= 3);
    assert.match(j.actions[0].what, /정비사업 정보몽땅/);
  }
  assert.match(RD.judgeTransfer({ state: s, regulated: true, region: '부산' }).actions[0].what, /시·구청/);
});

test('U3: 미확인 + 기간 직접 입력 안 함 → 기대 차익 계산 안 함 (권리가액·분담금은 표시)', () => {
  const s = RD.stageState(STAGES, {});
  const r = run(BASE, { state: s, yearsFromUser: false });
  assert.equal(r.status, 'core-only');
  assert.ok(r.missing.includes('stage'));
  assert.equal(r.gain, null); assert.equal(r.scenarios, null);
  assert.equal(r.core.share, 10000);
});

test('U3: 미확인이어도 기간을 직접 넣으면 계산하고 근거를 user-years로 표시', () => {
  const r = run(BASE, { state: RD.stageState(STAGES, {}), yearsFromUser: true });
  assert.equal(r.status, 'full');
  assert.equal(r.gain.stageBasis, 'user-years');
});

test('가정과 실제 구분: 사용자가 고른 단계 = assumed, 자료 단계(기준일 있음) = data', () => {
  const u = RD.stageState(STAGES, { stageId: 'union' });
  assert.equal(u.basis, 'user'); assert.match(u.label, /가정/);
  assert.equal(RD.stageYears(u), 11);
  const d = RD.stageState(STAGES, { stageId: 'mgmt', basis: 'data', asOf: '2026-06-30', src: 'seoul-cleanup' });
  assert.equal(d.basis, 'data'); assert.match(d.label, /2026-06-30/);
  const noDate = RD.stageState(STAGES, { stageId: 'mgmt', basis: 'data' });
  assert.equal(noDate.basis, 'user', '기준일 없는 자료 단계는 가정으로 내림');

  const ju = RD.judgeTransfer({ state: u, type: 'recon', regulated: true });
  assert.equal(ju.status, 'block'); assert.equal(ju.certainty, 'assumed'); assert.match(ju.title, /가정/);
  assert.ok(ju.actions.length > 0);
  const jd = RD.judgeTransfer({ state: d, type: 'redev', regulated: true });
  assert.equal(jd.status, 'block'); assert.equal(jd.certainty, 'data'); assert.doesNotMatch(jd.title, /가정/);
});

test('지위 양도 판정은 invest.json stages의 rd/rc를 그대로 따름 (규제지역)', () => {
  for (const st of STAGES) for (const [type, k] of [['redev', 'rd'], ['recon', 'rc']]) {
    const j = RD.judgeTransfer({ state: RD.stageState(STAGES, { stageId: st.id }), type, regulated: true });
    assert.equal(j.status, st[k] === 'block' ? 'block' : 'ok', st.id + ' ' + type);
  }
  const nr = RD.judgeTransfer({ state: RD.stageState(STAGES, { stageId: 'done' }), type: 'redev', regulated: false });
  assert.equal(nr.status, 'not-regulated');
});

test('결과에는 항상 세금·부담금 전 추정 표시와 빠진 항목 목록', () => {
  const r = run(BASE);
  assert.equal(r.gain.label, '세금·부담금 전 추정');
  assert.equal(r.gain.estimate, true);
  assert.ok(r.excluded.includes('양도소득세'));
  assert.ok(r.notes.some(n => /보장하지 않아요/.test(n)));
});
