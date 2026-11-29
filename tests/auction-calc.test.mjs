// 경매 순수 계산 함수(AUC) 경계값 테스트
// 실행: node --test tests/auction-calc.test.mjs   (Node 18 이상, 설치할 패키지 없음)
// index.html의 /* ==AUCALC-START== */ ~ /* ==AUCALC-END== */ 구간만 잘라 실행해요.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
const m = html.match(/\/\* ==AUCALC-START==[\s\S]*?\/\* ==AUCALC-END== \*\//);
assert.ok(m, 'index.html에서 AUCALC 구간을 찾지 못했어요');
const AUC = new Function(m[0] + '\nreturn AUC;')();

const base = { appr: '50000', mk: '52000', mv: '300', fix: '500', extra: '0', margin: '10', inc: '6000', bid: '', fail: '1', cut: '20' };
const chk = o => AUC.checkBid({ ...base, ...o });
const allNa = (over = {}) => Object.fromEntries(AUC.RIGHTS.map(([id]) => [id, over[id] || { s: 'na', why: '명세서 기재 없음' }]));

test('숫자 읽기: 빈칸·0·음수·문자·무한대', () => {
  assert.deepEqual(AUC.num(''), { v: null, st: 'empty' });
  assert.deepEqual(AUC.num('   '), { v: null, st: 'empty' });
  assert.deepEqual(AUC.num(undefined), { v: null, st: 'empty' });
  assert.deepEqual(AUC.num('0'), { v: 0, st: 'ok' });
  assert.deepEqual(AUC.num('-1'), { v: -1, st: 'ok' });
  assert.equal(AUC.num('abc').st, 'bad');
  assert.equal(AUC.num('1e400').st, 'bad');       // Infinity
  assert.equal(AUC.num('NaN').st, 'bad');
});

test('최저매각가격: 신건·유찰 횟수·저감률', () => {
  assert.equal(AUC.minPrice(50000, 20, 0), 50000);
  assert.equal(Math.round(AUC.minPrice(50000, 20, 1)), 40000);
  assert.equal(Math.round(AUC.minPrice(50000, 20, 2)), 32000);
  assert.equal(Math.round(AUC.minPrice(50000, 30, 2)), 24500);
});

test('최대 입찰가 공식', () => {
  // (52000*0.9 - 300 - 500 - 0) / 1.011
  assert.equal(Math.round(AUC.maxBid(52000, 10, 300, 500, 0, 0.011)), Math.round(46000 / 1.011));
  assert.ok(AUC.maxBid(1000, 10, 2000, 0, 0, 0.011) < 0); // 비용이 시세보다 크면 음수
});

test('입력 검증: 정상 값은 오류 없음', () => {
  const r = chk({});
  assert.deepEqual(r.err, []);
  assert.equal(r.extraKnown, true);
});

test('입력 검증: 필수값 누락', () => {
  assert.ok(chk({ appr: '' }).err.includes('감정가를 넣어 주세요'));
  assert.ok(chk({ mk: '' }).err.includes('지금 시세를 넣어 주세요'));
  assert.ok(chk({ appr: '0' }).err.includes('감정가를 넣어 주세요'));
  assert.equal(chk({ appr: '0' }).bad.appr, 1);
});

test('입력 검증: 음수·비유한 값은 계산을 막아요', () => {
  for (const k of ['appr', 'mk', 'mv', 'fix', 'extra', 'margin', 'inc', 'bid']) {
    const r = chk({ [k]: '-1' });
    assert.ok(r.err.length > 0, k + ' 음수');
    assert.equal(r.bad[k], 1, k + ' 칸 표시');
    const r2 = chk({ [k]: '1e400' });
    assert.ok(r2.err.length > 0, k + ' 무한대');
  }
});

test('입력 검증: 유찰 횟수·저감률 범위', () => {
  assert.ok(chk({ fail: '-1' }).err.length);
  assert.ok(chk({ fail: '1.5' }).err.length);
  assert.ok(chk({ fail: '11' }).err.length);
  assert.deepEqual(chk({ fail: '10' }).err, []);
  assert.ok(chk({ cut: '0' }).err.length);
  assert.ok(chk({ cut: '100' }).err.length);
});

test('입력 검증: 안전마진 경계', () => {
  assert.ok(chk({ margin: '100' }).err.length);
  assert.deepEqual(chk({ margin: '99.9' }).err, []);
  assert.ok(chk({ margin: '51' }).warn.some(t => t.includes('아주 높아요')));
  assert.ok(!chk({ margin: '50' }).warn.some(t => t.includes('아주 높아요')));
  assert.equal(chk({ margin: '' }).v.margin, 10);   // 비우면 기본 10%
});

test('입력 검증: 시세/감정가 이상치 경고 경계 (0.5배~2배)', () => {
  const w = o => chk(o).warn.some(t => t.startsWith('시세가 감정가의'));
  assert.equal(w({ mk: '100000' }), false);  // 정확히 2배
  assert.equal(w({ mk: '100001' }), true);
  assert.equal(w({ mk: '25000' }), false);   // 정확히 0.5배
  assert.equal(w({ mk: '24999' }), true);
});

test('입력 검증: 떠안을 돈을 비우면 0으로 확정하지 않아요', () => {
  const r = chk({ extra: '' });
  assert.deepEqual(r.err, []);
  assert.equal(r.extraKnown, false);
  assert.equal(r.v.extra, null);
  assert.ok(r.warn.some(t => t.includes('떠안을 돈을 아직')));
  assert.equal(chk({ extra: '0' }).extraKnown, true); // 직접 0을 넣으면 확정
});

test('입력 검증: 입찰가가 최저가보다 낮으면 무효', () => {
  // 감정가 50000, 1회 유찰 20% → 최저가 40000
  assert.ok(chk({ bid: '39999' }).err.some(t => t.includes('무효')));
  assert.deepEqual(chk({ bid: '40000' }).err, []);
  assert.ok(chk({ bid: '60000' }).warn.some(t => t.includes('시세보다 높아요')));
});

test('입찰 판정: 권리 미확인·떠안을 돈 미확정이면 초록 금지', () => {
  assert.equal(AUC.bidVerdict(40000, 45000, 42000, true, true), 'ok');
  assert.equal(AUC.bidVerdict(40000, 45000, 42000, false, true), 'cap');
  assert.equal(AUC.bidVerdict(40000, 45000, 42000, true, false), 'cap');
  assert.equal(AUC.bidVerdict(40000, 45000, 46000, true, true), 'mid');
  assert.equal(AUC.bidVerdict(40000, 39999, 30000, true, true), 'bad');
  assert.equal(AUC.bidVerdict(40000, -1, 30000, true, true), 'bad');
  assert.equal(AUC.bidVerdict(40000, NaN, 30000, true, true), 'bad');
});

test('날짜: 하루 더하기는 시간대와 무관 (월말·윤년·연말)', () => {
  assert.equal(AUC.plus1('2026-03-31'), '2026-04-01');
  assert.equal(AUC.plus1('2024-02-28'), '2024-02-29');
  assert.equal(AUC.plus1('2026-12-31'), '2027-01-01');
  assert.equal(AUC.plus1('2026-11-29'), '2026-11-30');
  assert.ok(AUC.isDate('2024-02-29'));
  assert.ok(!AUC.isDate('2026-02-29'));
  assert.ok(!AUC.isDate('2026-13-01'));
  assert.ok(!AUC.isDate('2026/01/01'));
  assert.ok(!AUC.isDate(''));
});

const T = { base: '2025-05-01', mv: '2025-04-01', fix: '2025-04-01', dep: '20000', ask: true, cap: 5500, pay: 1900, bid: '30000', sen: '0' };
const ten = o => AUC.tenant({ ...T, ...o });

test('세입자: 전입일이 말소기준과 같으면 대항력 없음, 하루 빠르면 있음', () => {
  assert.equal(ten({ mv: '2025-05-01' }).dk, false);
  assert.equal(ten({ mv: '2025-04-30' }).dk, true);
  assert.equal(ten({ mv: '2025-05-02' }).dk, false);
  assert.equal(ten({ mv: '2025-05-01' }).take, 0);
});

test('세입자: 확정일자 효력은 전입 다음 날 0시부터 (시간대 버그 회귀)', () => {
  // 전입·확정일자 4/30, 말소기준 5/1 → 효력 5/1 = 말소기준과 같은 날 → 1순위 아님
  const a = ten({ mv: '2025-04-30', fix: '2025-04-30', base: '2025-05-01', sen: '10000' });
  assert.equal(a.firstRank, false);
  // 전입·확정일자 4/29 → 효력 4/30 < 5/1 → 1순위
  const b = ten({ mv: '2025-04-29', fix: '2025-04-29', base: '2025-05-01' });
  assert.equal(b.firstRank, true);
});

test('세입자: 배당요구 안 하면 대항력 있는 보증금은 전액 인수', () => {
  const r = ten({ ask: false });
  assert.equal(r.dk, true);
  assert.equal(r.take, 20000);
});

test('세입자: 낙찰가가 없으면 떠안을 돈은 미확정(null), 0이 아니에요', () => {
  const r = ten({ bid: '' });
  assert.equal(r.take, null);
  assert.equal(r.got, null);
  assert.ok(r.notes.includes('nobid'));
});

test('세입자: 1순위 배당으로 다 받으면 인수 0', () => {
  const r = ten({});
  assert.equal(r.firstRank, true);
  assert.equal(r.take, 0);
});

test('세입자: 낙찰가가 보증금보다 작으면 일부 인수', () => {
  const r = ten({ bid: '10000' }); // 배당 재원 9900
  assert.equal(Math.round(r.take), 20000 - 9900);
});

test('세입자: 소액임차인 경계 (보증금 = 기준액은 포함, +1은 제외)', () => {
  assert.equal(ten({ dep: '5500' }).small, true);
  assert.equal(ten({ dep: '5501' }).small, false);
  // 최우선변제는 낙찰가의 1/2(배당재원 기준)을 넘지 않아요
  assert.equal(Math.round(ten({ dep: '5000', bid: '2000' }).sp), Math.round(2000 * 0.99 / 2));
});

test('세입자: 잘못된 입력은 오류 목록으로', () => {
  assert.deepEqual(ten({ base: '2025-13-01' }).err, ['base']);
  assert.deepEqual(ten({ dep: '0' }).err, ['dep']);
  assert.deepEqual(ten({ dep: '-5' }).err, ['dep']);
  assert.deepEqual(ten({ bid: '-1' }).err, ['bid']);
  assert.deepEqual(ten({ fix: 'x' }).err, ['fix']);
});

test('권리 종합: 기본은 모두 미확인 → 보류', () => {
  const r = AUC.rightsVerdict({}, null);
  assert.equal(r.level, 'hold');
  assert.equal(r.c.unk.length, AUC.RIGHTS.length);
});

test('권리 종합: 근거 없는 해당 없음·확인 완료는 미확인으로 봐요', () => {
  const r = AUC.rightsVerdict(allNa({ lien: { s: 'na', why: '  ' }, mgmt: { s: 'done', why: '' } }), null);
  assert.equal(r.level, 'hold');
  assert.deepEqual(r.c.unk.sort(), ['lien', 'mgmt']);
});

test('권리 종합: 발견이 하나라도 있으면 추가 검토(미확인보다 우선)', () => {
  assert.equal(AUC.rightsVerdict(allNa({ lien: { s: 'found', why: '' } }), null).level, 'review');
  assert.equal(AUC.rightsVerdict({ lien: { s: 'found' } }, null).level, 'review');
});

test('권리 종합: 확인 완료는 "문제 없음"과 구분', () => {
  assert.equal(AUC.rightsVerdict(allNa({ mgmt: { s: 'done', why: '체납 120만원, 계산기 반영' } }), null).level, 'checked');
});

test('권리 종합: 모두 근거 있는 해당 없음이면 clear', () => {
  assert.equal(AUC.rightsVerdict(allNa(), null).level, 'clear');
  assert.equal(AUC.rightsVerdict(allNa(), { err: ['dep'] }).level, 'clear'); // 세입자 칸 오류는 판정에 영향 없음
});

test('권리 종합: 세입자 계산이 대항력 있음·인수 미확정이면 clear로 올리지 않아요', () => {
  assert.equal(AUC.rightsVerdict(allNa(), ten({})).level, 'checked');           // 대항력 있음, 인수 0
  assert.equal(AUC.rightsVerdict(allNa(), ten({ bid: '' })).level, 'checked');  // 인수 미확정
  assert.equal(AUC.rightsVerdict(allNa(), ten({ mv: '2025-06-01' })).level, 'clear'); // 대항력 없음
});

test('권리 종합: 알 수 없는 상태값은 미확인으로', () => {
  assert.equal(AUC.rightsVerdict(allNa({ share: { s: 'safe', why: 'x' } }), null).level, 'hold');
});

test('체크리스트 항목 12개, id 중복 없음', () => {
  assert.equal(AUC.RIGHTS.length, 12);
  assert.equal(new Set(AUC.RIGHTS.map(r => r[0])).size, 12);
});
