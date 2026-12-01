// 경매 순수 계산 함수(AUC) 경계값 테스트
// 실행: node --test tests/auction-calc.test.mjs   (Node 18 이상, 설치할 패키지 없음)
// index.html의 /* ==AUCALC-START== */ ~ /* ==AUCALC-END== */ 구간만 잘라 실행해요.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyPoolPatch } from './pool-patch.mjs';   // 슬롯7 후보 패치 A를 메모리에서만 적용(index.html 불변). 승인 후 이 줄과 applyPoolPatch( ) 호출을 지워요

const html = applyPoolPatch(readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8'));
const m = html.match(/\/\* ==AUCALC-START==[\s\S]*?\/\* ==AUCALC-END== \*\//);
assert.ok(m, 'index.html에서 AUCALC 구간을 찾지 못했어요');
const AUC = new Function(m[0] + '\nreturn AUC;')();

const base = { appr: '50000', mk: '52000', mv: '300', fix: '500', extra: '0', margin: '10', inc: '6000', bid: '', fail: '1', cut: '20', depr: '' };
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
  // CT-022: 빈칸과 0을 다르게 안내해요(빈칸 = 아직 안 넣음, 0 = 잘못된 값)
  assert.ok(chk({ appr: '0' }).err.includes('감정가는 0보다 커야 해요'));
  assert.ok(!chk({ appr: '0' }).err.includes('감정가를 넣어 주세요'));
  assert.equal(chk({ appr: '0' }).bad.appr, 1);
  assert.equal(chk({ appr: '' }).bad.appr, undefined);
  assert.ok(chk({ mk: '0' }).err.includes('지금 시세는 0보다 커야 해요'));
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
  assert.ok(r.warn.some(t => t.includes('[인수금액] 칸이 비어')));
  assert.equal(r.costsKnown, false);
  assert.equal(chk({ extra: '0' }).extraKnown, true); // 직접 0을 넣으면 값은 있음(상태는 '추정' 또는 '확인함')
  assert.equal(chk({ extra: '0' }).cost.extra, 'assumed');
  assert.equal(chk({ extra: '0', extraS: 'verified' }).cost.extra, 'verified');
});

test('입력 검증: 입찰가가 최저가보다 낮으면 무효', () => {
  // 감정가 50000, 1회 유찰 20% → 최저가 40000
  assert.ok(chk({ bid: '39999' }).err.some(t => t.includes('무효')));
  assert.deepEqual(chk({ bid: '40000' }).err, []);
  assert.ok(chk({ bid: '60000' }).warn.some(t => t.includes('시세보다 높아요')));
});

test('입찰 판정: 초록(권유) 판정은 없고, 미확정이면 보류', () => {
  const V = o => AUC.bidVerdict({ min: 40000, maxB: 45000, avg: 42000, bid: null, rights: 'clear', costsKnown: true, ...o });
  assert.equal(V({}), 'range');                       // 모두 정해져도 '가격 범위 안'(중립)일 뿐
  assert.equal(V({ rights: 'hold' }), 'hold');
  assert.equal(V({ rights: 'checked' }), 'hold');     // 확인 완료 ≠ 안전
  assert.equal(V({ rights: 'review' }), 'hold');
  assert.equal(V({ rights: undefined }), 'hold');
  assert.equal(V({ costsKnown: false }), 'hold');
  assert.equal(V({ avg: 46000 }), 'mid');
  assert.equal(V({ maxB: 39999 }), 'bad');
  assert.equal(V({ maxB: -1 }), 'bad');
  assert.equal(V({ maxB: NaN }), 'bad');
  assert.equal(V({ maxB: Infinity }), 'bad');
  for (const k of ['ok', 'green', 'safe']) assert.notEqual(V({}), k);
});

test('입찰 판정: 실제 입찰가가 최대 입찰가를 넘으면 따로 경고(over)', () => {
  const V = o => AUC.bidVerdict({ min: 40000, maxB: 45000, avg: 42000, rights: 'clear', costsKnown: true, ...o });
  assert.equal(V({ bid: 45000 }), 'range');
  assert.equal(V({ bid: 45001 }), 'over');
  assert.equal(V({ bid: 45001, rights: 'hold' }), 'over');   // 권리 미확인이어도 초과 경고가 먼저
});

test('입력 검증: 내 입찰가 0은 오류, 빈칸은 추천값 사용', () => {
  assert.ok(chk({ bid: '0' }).err.some(t => t.includes('0보다 커야')));
  assert.equal(chk({ bid: '0' }).bad.bid, 1);
  assert.deepEqual(chk({ bid: '' }).err, []);
  assert.equal(chk({ bid: '' }).v.bid, null);
});

test('입력 검증: 비용 빈칸은 미확정(0 아님), 0은 직접 입력', () => {
  for (const k of ['mv', 'fix', 'extra']) {
    const r = chk({ [k]: '' });
    assert.deepEqual(r.err, [], k);
    assert.equal(r.v[k], null, k + ' 빈칸은 null');
    assert.equal(r.cost[k], 'unknown', k);
    assert.equal(r.costsKnown, false, k);
    assert.ok(r.unknownCosts.includes(k));
    const z = chk({ [k]: '0' });
    assert.equal(z.v[k], 0);
    assert.notEqual(z.cost[k], 'unknown');
  }
  assert.equal(chk({ mvS: 'verified', fixS: 'verified', extraS: 'verified' }).costsVerified, true);
  assert.equal(chk({}).costsVerified, false); // 기본은 '추정'
});

test('입력 검증: 예전 계산값(stale)인 떠안을 돈은 미확정으로 봐요', () => {
  const r = chk({ extra: '3000', extraStale: true });
  assert.equal(r.cost.extra, 'stale');
  assert.equal(r.costsKnown, false);
  assert.equal(r.extraKnown, false);
  assert.ok(r.warn.some(t => t.includes('예전 조건')));
});

test('입력 검증: 아주 큰 유한값은 넘침 전에 막아요', () => {
  for (const k of ['appr', 'mk', 'mv', 'fix', 'extra', 'bid']) {
    const huge = '9'.repeat(301);                                   // CT-022: 지수 표기는 막으므로 큰 수는 자릿수로 시험
    assert.ok(chk({ [k]: huge }).err.some(t => t.includes('너무 커요')), k);
    assert.equal(chk({ [k]: huge }).bad[k], 1, k);
    assert.ok(chk({ [k]: '1e300' }).err.some(t => t.includes('숫자가 아닌')), k);
  }
  assert.deepEqual(chk({ appr: String(AUC.MAXW), mk: String(AUC.MAXW) }).err, []);   // 경계: 1,000억원은 허용
  assert.ok(chk({ appr: String(AUC.MAXW + 1) }).err.length);
  assert.ok(chk({ inc: '1000001' }).err.some(t => t.includes('연소득')));
  assert.ok(chk({ depr: '0' }).err.length);
  assert.ok(chk({ depr: '100' }).err.length);
  assert.equal(chk({ depr: '' }).v.depr, 10);
  assert.equal(chk({ depr: '20' }).v.depr, 20);
});

test('비용이 늘면 최대 입찰가는 줄고, 같은 입찰가에서 필요한 돈은 늘어요', () => {
  const tax = 0.011, bid = 40000, loan = 20000;
  const m1 = AUC.maxBid(52000, 10, 300, 500, 0, tax), m2 = AUC.maxBid(52000, 10, 300, 1500, 0, tax), m3 = AUC.maxBid(52000, 10, 300, 1500, 2000, tax);
  assert.ok(m2 < m1 && m3 < m2);
  const cash = (mv, fix, ex) => bid * (1 + tax) + mv + fix + ex - loan;
  assert.ok(cash(300, 1500, 0) > cash(300, 500, 0));
  assert.ok(cash(300, 1500, 2000) > cash(300, 1500, 0));
});

test('대출 상태: 보유 주택이면 불가, 연소득 없으면 미확정, 있으면 추정', () => {
  // CT-022: 금융기관 담보 인정가액을 모르면 대출 가능액을 계산하지 않아요(needval). 연소득 0을 넣으면 zero(빈칸 unknown과 구분)
  assert.equal(AUC.loanState(6000, true, 50000), 'blocked');
  assert.equal(AUC.loanState(null, false, 50000), 'unknown');
  assert.equal(AUC.loanState(0, false, 50000), 'zero');
  assert.equal(AUC.loanState(6000, false, null), 'needval');
  assert.equal(AUC.loanState(6000, false, 0), 'needval');
  assert.equal(AUC.loanState(6000, false, 50000), 'est');
});

test('자금 판단: 권리·비용이 정해졌을 때만, 대출 없이 기준으로', () => {
  const F = o => AUC.funds({ netAssets: 50000, cashNoLoan: 45000, rights: 'clear', costsKnown: true, ...o });
  assert.equal(F({}), 'enough');
  assert.equal(F({ cashNoLoan: 50001 }), 'short');
  assert.equal(F({ rights: 'hold' }), null);
  assert.equal(F({ rights: 'checked' }), null);
  assert.equal(F({ costsKnown: false }), null);
  assert.equal(F({ netAssets: null }), null);
  assert.equal(F({ cashNoLoan: NaN }), null);
});

test('반영값 무효화: 조건이 바뀌면 stale, 칸을 직접 고치면 manual', () => {
  const t = { who: 'one', base: '2025-05-01', mv: '2025-04-01', dep: '20000', bid: '30000' };
  const sig = AUC.tenantSig(t), ap = { v: '5000', sig };
  assert.equal(AUC.applyState(null, sig, '5000'), null);
  assert.equal(AUC.applyState(ap, sig, '5000'), 'fresh');
  assert.equal(AUC.applyState(ap, sig, ' 5000 '), 'fresh');
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...t, bid: '31000' }), '5000'), 'stale');   // 낙찰가 변경
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...t, sen: '1000' }), '5000'), 'stale');    // 채권 변경
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...t, ask: 'n' }), '5000'), 'stale');       // 배당요구 변경
  assert.equal(AUC.applyState(ap, sig, '4000'), 'manual');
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

test('한국 날짜: 기기 시간대와 무관', () => {
  assert.equal(AUC.todayKST(new Date('2026-11-29T14:59:59Z')), '2026-11-29');
  assert.equal(AUC.todayKST(new Date('2026-11-29T15:00:00Z')), '2026-11-30');
  assert.equal(AUC.todayKST(new Date('2026-12-31T15:00:00Z')), '2027-01-01');
});

const NONE = { state: 'none', err: null, hold: [] };
// AUC-DEV-003: 소액 판단에 필요한 답(최초 담보물권일 = 말소기준과 같은 날, 경매개시결정 등기일, 이전 임차권등기 없음)을 기본값으로 넣어요
const T = { who: 'one', base: '2025-05-01', mv: '2025-04-01', occ: 'same', fix: '2025-04-01', dep: '20000', ask: 'y', cap: 5500, pay: 1900, smallFrom: '2023-02-21', bid: '30000', pool: '29700', sen: '0', today: '2026-11-29', secS: 'same', reg: '2025-06-01', prev: 'none' };
const ten = o => AUC.tenant({ ...T, ...o });

test('세입자 상태: 미확인·근거 없는 없음·여러 명은 판단 보류', () => {
  assert.equal(AUC.tenant({}).state, 'unk');
  assert.equal(AUC.tenant({ who: 'unk' }).state, 'unk');
  assert.equal(AUC.tenant({ who: 'none' }).state, 'unk');                       // 근거 없음
  assert.deepEqual(AUC.tenant({ who: 'none' }).hold, ['who-why']);
  assert.equal(AUC.tenant({ who: 'none', whyNone: '현황조사서 점유자 없음' }).state, 'none');
  const m = AUC.tenant({ who: 'many', dep: '20000' });
  assert.equal(m.state, 'many');
  assert.equal(m.take, null);                                                    // 자동 합산 안 함
});

test('세입자: 전입일이 말소기준과 같거나 늦으면 대항력 없음(인도와 무관)', () => {
  assert.equal(ten({ mv: '2025-05-01' }).dk, false);
  assert.equal(ten({ mv: '2025-05-02', occ: 'unk' }).dk, false);
  assert.equal(ten({ mv: '2025-05-01' }).take, 0);
  assert.equal(ten({ mv: '2025-04-30' }).dk, true);
});

test('세입자: 인도(점유)를 확인하지 않으면 대항력 판단 보류', () => {
  const r = ten({ occ: 'unk' });
  assert.equal(r.dk, null);
  assert.equal(r.take, null);
  assert.equal(r.takeMax, 20000);
  assert.ok(r.hold.includes('occ'));
  assert.equal(ten({ occ: 'no' }).dk, false);                                    // 살지 않음 확인
  assert.equal(ten({ occ: 'no' }).got, 0);
  // 입주일이 말소기준보다 늦으면 전입이 빨라도 대항력 없음
  assert.equal(ten({ occ: 'date', occd: '2025-05-01' }).dk, false);
  assert.equal(ten({ occ: 'date', occd: '2025-04-30' }).dk, true);
  assert.deepEqual(ten({ occ: 'date', occd: '' }).need, ['occd']);
});

test('세입자: 확정일자가 전입일 이전·당일이면 효력은 다음 날 0시 → 같은 날 낮 근저당보다 앞서요 (QA-001 P1-1)', () => {
  const a = ten({ mv: '2025-04-30', fix: '2025-04-30', base: '2025-05-01', sen: '10000' });
  assert.equal(a.rank, 'first');
  assert.equal(a.dk, true);
  const b = ten({ mv: '2025-04-29', fix: '2025-04-29', base: '2025-05-01' });
  assert.equal(b.rank, 'first');
  // 확정일자가 전입보다 늦으면 확정일자 당일 낮: 말소기준과 같은 날이면 동순위(보수적으로 늦은 순위)
  assert.equal(ten({ mv: '2025-04-01', fix: '2025-05-01' }).rank, 'same');
  assert.equal(ten({ mv: '2025-04-01', fix: '2025-04-30' }).rank, 'first');
  assert.equal(ten({ mv: '2025-04-01', fix: '2025-05-02' }).rank, 'late');
});

test('세입자: 배당요구 기본은 미확인 → 떠안을 돈 미확정', () => {
  const r = ten({ ask: undefined });
  assert.equal(r.ask, 'unk');
  assert.equal(r.take, null);
  assert.ok(r.hold.includes('ask'));
});

test('세입자: 배당요구 안 하면 배당 0원·소액 최우선변제 0원, 대항력 있으면 전액 인수 (QA-001 P1-2)', () => {
  const r = ten({ ask: 'n', dep: '5000' });
  assert.equal(r.dk, true);
  assert.equal(r.got, 0);
  assert.equal(r.sp, 0);
  assert.equal(r.take, 5000);
  assert.ok(!r.notes.includes('small'));
});

test('세입자: 앞선 채권 빈칸은 0이 아니에요(늦은 순위면 미확정)', () => {
  const late = { fix: '2025-05-02' };
  const r = ten({ ...late, sen: '' });
  assert.equal(r.take, null);
  assert.ok(r.hold.includes('sen'));
  assert.notEqual(ten({ ...late, sen: '0' }).take, null);
  assert.notEqual(ten({ sen: '' }).take, null);   // 1순위로 보이면 앞선 채권과 무관
});

test('세입자: 실제 배당할 금액이 없으면 떠안을 돈은 미확정(null), 0이 아니에요', () => {
  const r = ten({ pool: '' });
  assert.equal(r.take, null);
  assert.equal(r.got, null);
  assert.ok(r.notes.includes('nopool'));
});

test('세입자: 앞선 순위로 다 받으면 인수 0(추정)', () => {
  const r = ten({});
  assert.equal(r.rank, 'first');
  assert.equal(r.take, 0);
});

test('세입자: 낙찰가가 보증금보다 작으면 일부 인수', () => {
  const r = ten({ pool: '9900' }); // 실제 배당할 금액 9900
  assert.equal(Math.round(r.take), 20000 - 9900);
});

test('세입자: 소액임차인 경계 (보증금 = 기준액은 포함, +1은 제외)', () => {
  assert.equal(ten({ dep: '5500' }).small, true);
  assert.equal(ten({ dep: '5501' }).small, false);
  // AUC-005: 주택가액 = 실제 배당할 금액(2001다8974). 배당 재원 추정(낙찰가×0.99)의 절반 = 990 — 추정값이지 법리 확정이 아니에요
  assert.equal(Math.round(ten({ dep: '5000', pool: '1980' }).sp), 990);
  assert.ok(ten({ dep: '5000', pool: '1980' }).notes.includes('half'));
});

test('세입자: 말소기준권리가 현행 소액 기준(2023.2.21)보다 앞서면 최우선변제를 빼고 보수 계산 (QA-001 P0-1)', () => {
  const opt = { base: '2015-03-01', mv: '2015-01-01', occ: 'same', fixS: 'none', fix: '', dep: '9000', bid: '30000', pool: '29700', ask: 'y' };
  const r = ten(opt);
  assert.equal(r.smallKnown, false);
  assert.equal(r.small, null);
  assert.ok(r.notes.includes('small-old'));
  assert.equal(r.take, 9000);            // 현행 기준이면 5500만큼 줄어든 3500으로 잘못 보였던 경우
  assert.equal(r.conservative, true);
  assert.equal(ten({ ...opt, base: '2023-02-21', mv: '2023-01-01' }).smallKnown, true);   // 경계: 시행일 당일은 현행 기준
  assert.equal(ten({ ...opt, base: '2023-02-20', mv: '2023-01-01' }).smallKnown, false);
  assert.equal(ten({ ...opt, smallFrom: null }).smallKnown, false);
});

test('AUC-003: 확정일자 빈칸은 "모름"(보류), "없음 확인"과 구분', () => {
  const unk = ten({ fix: '' });                        // 상태를 고르지 않은 빈칸 → 모름
  assert.equal(unk.fixS, 'unk');
  assert.equal(unk.take, null);
  assert.ok(unk.hold.includes('fix'));
  const none = ten({ fixS: 'none', fix: '' });
  assert.equal(none.rank, 'nofix');
  assert.notEqual(none.take, null);
  // 숨긴 칸 값은 판정에 섞지 않아요: '없음'을 골랐으면 남아 있는 날짜를 쓰지 않음
  assert.equal(ten({ fixS: 'none', fix: '2025-04-01' }).rank, 'nofix');
  assert.equal(ten({ fixS: 'unk', fix: '2025-04-01' }).rank, 'unk');
  assert.equal(ten({ fixS: 'date', fix: '2025-04-01' }).rank, 'first');
  assert.deepEqual(ten({ fixS: 'date', fix: '' }).need, ['fix']);
  assert.equal(ten({ fixS: 'none', fix: '2099-01-01' }).err, null);   // 숨긴 미래 날짜도 오류로 세지 않음
  assert.equal(ten({ occ: 'same', occd: '2099-01-01' }).err, null);   // 입주일 칸은 'date'일 때만
});

test('AUC-003: 아직 안 넣은 칸(빈칸)은 오류가 아니라 입력 대기(보류), 형식 오류만 오류', () => {
  const r = AUC.tenant({ who: 'one', today: '2026-11-29' });
  assert.equal(r.err, null);
  assert.deepEqual(r.need, ['base', 'mv', 'dep']);
  assert.equal(r.take, null);
  assert.equal(r.dk, null);
  assert.equal(AUC.rightsVerdict(allNa(), r).level, 'hold');
  assert.deepEqual(AUC.nextSteps(r, null).slice(0, 3), ['need-base', 'need-mv', 'need-dep']);
  const part = ten({ dep: '' });
  assert.deepEqual(part.need, ['dep']);
  assert.equal(part.takeMax, null);
  assert.deepEqual(ten({ dep: '', base: '2025-13-01' }).err, ['base', 'dep']);   // 형식 오류가 섞이면 오류로 보여줌
  assert.deepEqual(ten({ dep: 'abc' }).err, ['dep']);
  assert.deepEqual(ten({ occ: 'date', occd: '', fixS: 'date', fix: '' }).need, ['occd', 'fix']);   // 고른 뒤 날짜를 아직 안 넣음
  assert.deepEqual(ten({ fixS: 'date', fix: '2025-02-30' }).err, ['fix']);                           // 없는 날짜는 오류
});

test('AUC-003: 소액임차인 지역 기준을 모르면(cap·pay null) 보수 계산 + 보류', () => {
  const r = ten({ cap: null, pay: null, dep: '5000' });
  assert.equal(r.smallKnown, false);
  assert.equal(r.small, null);
  assert.ok(r.hold.includes('small-tier'));
  assert.ok(r.notes.includes('small-tier-unk'));
  assert.equal(r.sp, null);
});

test('AUC-003: 반영 뒤 분기를 바꾸면(1명→없음→1명, 1명→여러 명→1명) 반영값은 stale', () => {
  const t = { ...T, pool: '9900' }, sig = AUC.tenantSig(t), ap = { v: '10100', sig };
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...t, who: 'none', whyNone: 'x' }), '10100'), 'stale');
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...t, who: 'many' }), '10100'), 'stale');
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...t, fixS: 'unk' }), '10100'), 'stale');
  assert.equal(AUC.applyState(ap, AUC.tenantSig(t), '10100'), 'fresh');   // 원래대로 돌아오면 다시 같음
});

test('AUC-003: 다음 확인 행동 목록', () => {
  const rv = (ten) => AUC.rightsVerdict(allNa(), ten);
  assert.deepEqual(AUC.nextSteps(AUC.tenant({}), rv(AUC.tenant({}))).slice(0, 1), ['who']);
  assert.equal(AUC.nextSteps(AUC.tenant({ who: 'none' }), null)[0], 'who-why');
  assert.equal(AUC.nextSteps(AUC.tenant({ who: 'many' }), null)[0], 'many-expert');
  const t1 = ten({ occ: 'unk', ask: 'unk', fix: '' });
  const n1 = AUC.nextSteps(t1, rv(t1));
  assert.deepEqual(n1.slice(0, 2), ['occ', 'ask']);            // 배당요구를 모르면 확정일자는 아직 묻지 않음
  const t2 = ten({ occ: 'same', ask: 'y', fix: '' });
  assert.equal(AUC.nextSteps(t2, null)[0], 'fix');               // 배당요구를 했으면 확정일자 확인
  assert.ok(n1.includes('conflict'));
  assert.equal(AUC.nextSteps(ten({ dep: '0' }), null)[0], 'tenant-input');
  assert.ok(AUC.nextSteps(NONE, AUC.rightsVerdict({}, NONE)).includes('rights'));
  assert.deepEqual(AUC.nextSteps(NONE, AUC.rightsVerdict(allNa(), NONE)), ['final']);
  assert.ok(!AUC.nextSteps(NONE, AUC.rightsVerdict(allNa(), NONE)).includes('safe'));
});

test('세입자: 잘못된 입력·미래 날짜는 오류 목록으로', () => {
  assert.deepEqual(ten({ base: '2025-13-01' }).err, ['base']);
  assert.deepEqual(ten({ dep: '0' }).err, ['dep']);
  assert.deepEqual(ten({ dep: '-5' }).err, ['dep']);
  assert.deepEqual(ten({ dep: '1e300' }).err, ['dep']);
  assert.deepEqual(ten({ bid: '-1' }).err, ['bid']);
  assert.deepEqual(ten({ bid: '0' }).err, ['bid']);
  assert.deepEqual(ten({ fix: 'x' }).err, ['fix']);
  assert.deepEqual(ten({ base: '2030-01-01' }).err, ['future-base']);
  assert.deepEqual(ten({ mv: '2026-11-30' }).err, ['future-mv']);   // 오늘(KST) 다음 날
  assert.deepEqual(ten({ mv: '2026-11-29', base: '2026-11-29' }).err, null); // 오늘은 허용
});

test('권리 종합: 기본은 모두 미확인 → 보류', () => {
  const r = AUC.rightsVerdict({}, null);
  assert.equal(r.level, 'hold');
  assert.equal(r.c.unk.length, AUC.RIGHTS.length);
});

test('권리 종합: 근거 없는 해당 없음·확인 완료는 미확인으로 봐요', () => {
  const r = AUC.rightsVerdict(allNa({ lien: { s: 'na', why: '  ' }, mgmt: { s: 'done', why: '' } }), NONE);
  assert.equal(r.level, 'hold');
  assert.deepEqual(r.c.unk.sort(), ['lien', 'mgmt']);
});

test('권리 종합: 발견이 하나라도 있으면 추가 검토(미확인보다 우선)', () => {
  assert.equal(AUC.rightsVerdict(allNa({ lien: { s: 'found', why: '' } }), NONE).level, 'review');
  assert.equal(AUC.rightsVerdict({ lien: { s: 'found' } }, null).level, 'review');   // 세입자 미확인이어도 발견이 우선
});

test('권리 종합: 확인 완료는 "문제 없음"과 구분', () => {
  assert.equal(AUC.rightsVerdict(allNa({ mgmt: { s: 'done', why: '체납 120만원, 계산기 반영' } }), NONE).level, 'checked');
});

test('권리 종합: 세입자 상태가 명시돼야 clear — null·오류는 보류 (AUC-002)', () => {
  assert.equal(AUC.rightsVerdict(allNa(), NONE).level, 'clear');
  assert.equal(AUC.rightsVerdict(allNa(), null).level, 'hold');
  assert.equal(AUC.rightsVerdict(allNa(), undefined).level, 'hold');
  assert.equal(AUC.rightsVerdict(allNa(), { state: 'one', err: ['dep'] }).level, 'hold');
  assert.equal(AUC.rightsVerdict(allNa(), AUC.tenant({ who: 'none' })).level, 'hold');           // 근거 없는 '없음'
  assert.equal(AUC.rightsVerdict(allNa(), AUC.tenant({ who: 'none', whyNone: '현황조사서' })).level, 'clear');
  assert.equal(AUC.rightsVerdict(allNa(), AUC.tenant({ who: 'unk' })).tenant, 'tenant-unk');
});

test('권리 종합: 세입자 계산이 대항력 있음이면 checked, 미확정이면 hold', () => {
  const tn = o => ten({ ...o });
  const items = allNa({ tenant: { s: 'done', why: '전입세대열람 확인' } });
  assert.equal(AUC.rightsVerdict(items, tn({})).level, 'checked');            // 대항력 있음, 인수 0(추정)
  assert.equal(AUC.rightsVerdict(items, tn({ pool: '' })).level, 'hold');      // 인수 미확정
  assert.equal(AUC.rightsVerdict(items, tn({ occ: 'unk' })).level, 'hold');   // 대항력 미확정
  assert.equal(AUC.rightsVerdict(items, tn({ mv: '2025-06-01' })).level, 'checked');  // 확인 완료 항목이 있으면 checked
  assert.equal(AUC.rightsVerdict(allNa(), tn({ mv: '2025-06-01' })).level, 'clear');  // 대항력 없는 세입자 + 선순위 임차인 '해당 없음'은 상충 아님
  assert.equal(AUC.rightsVerdict(items, AUC.tenant({ who: 'many' })).level, 'hold');
});

test('권리 종합: 체크리스트와 세입자 계산이 서로 다르면(상충) 보류', () => {
  const one = ten({});
  const r1 = AUC.rightsVerdict(allNa(), one);                                  // 선순위 임차인 '해당 없음'인데 대항력 있어 보이는 세입자
  assert.equal(r1.level, 'hold');
  assert.ok(r1.conflicts.includes('tenant-na'));
  const r2 = AUC.rightsVerdict(allNa({ multi: { s: 'done', why: '1명' } }), AUC.tenant({ who: 'many' }));
  assert.ok(!r2.conflicts.includes('multi-na'));
  const r3 = AUC.rightsVerdict(allNa({ tenant: { s: 'done', why: 'x' } }), AUC.tenant({ who: 'many' }));
  assert.ok(r3.conflicts.includes('multi-na'));
  const r4 = AUC.rightsVerdict(allNa({ tenant: { s: 'found', why: '' } }), NONE);
  assert.equal(r4.level, 'review');                                            // 발견이 우선
  assert.ok(r4.conflicts.includes('tenant-found'));
  const r5 = AUC.rightsVerdict(allNa({ multi: { s: 'found' } }), NONE);
  assert.ok(r5.conflicts.includes('multi-found'));
  assert.ok(AUC.rightsVerdict(allNa(), ten({ occ: 'unk' })).conflicts.includes('tenant-na'));  // 대항력 미확정도 상충으로 봐요
});

test('권리 종합: 알 수 없는 상태값은 미확인으로', () => {
  assert.equal(AUC.rightsVerdict(allNa({ share: { s: 'safe', why: 'x' } }), NONE).level, 'hold');
});

test('체크리스트 항목 12개, id 중복 없음', () => {
  assert.equal(AUC.RIGHTS.length, 12);
  assert.equal(new Set(AUC.RIGHTS.map(r => r[0])).size, 12);
});

// ===== AUC-DEV-002: 법리 보완(AUC-004 공식 근거) · 입력 안전성 =====
test('숫자 읽기: 16·8·2진수, 지수 표기, Infinity, +부호, 쉼표, 공백 섞인 값은 오류 (10진수만, CT-022)', () => {
  for (const s of ['0x10', '0X1F', '0b101', '0o17', '1e3', '1E3', '2e-1', 'Infinity', '-Infinity', 'NaN', '+5', '1,000', '1 000', '5.', '..5', '1e', '#bad', '١٢', '--5', '5-']) assert.equal(AUC.num(s).st, 'bad', s);
  assert.deepEqual(AUC.num('0.5'), { v: 0.5, st: 'ok' });
  assert.deepEqual(AUC.num('.5'), { v: 0.5, st: 'ok' });
  assert.deepEqual(AUC.num('-3'), { v: -3, st: 'ok' });       // 음수는 형식상 숫자 → 칸별 범위 검사에서 막아요
  assert.deepEqual(AUC.num('0'), { v: 0, st: 'ok' });         // 0은 '입력함' (빈칸과 다름)
  assert.deepEqual(AUC.num(''), { v: null, st: 'empty' });
  assert.deepEqual(AUC.num('   '), { v: null, st: 'empty' });
  assert.deepEqual(AUC.num(' 20000 '), { v: 20000, st: 'ok' });
  assert.equal(chk({ appr: '0x10' }).bad.appr, 1);
  assert.ok(chk({ appr: '1e5' }).err.some(t => t.includes('지수 표기')));
  assert.deepEqual(ten({ dep: '0x4E20' }).err, ['dep']);
  assert.deepEqual(ten({ dep: '2e4' }).err, ['dep']);
});
const HIST = [
  { from: '2023-02-21', to: null, status: 'verified', tiers: { 서울: { cap: 16500, pay: 5500 } } },
  { from: '2014-01-01', to: '2016-03-30', status: 'provisional', tiers: { 서울: { cap: 9500, pay: 3200 } } },
  { from: '2010-07-26', to: '2013-12-31', status: 'provisional', tiers: { 서울: { cap: 7500, pay: 2500 } } },
];
test('소액임차인 시기별 표: 경계일(2010-07-25/26) · 표 없는 날 · 참고값만, 계산에는 안 씀', () => {
  assert.equal(AUC.smallAt(HIST, '서울', '2010-07-25').none, true);                 // 7.26 시행(7.21 공포) — AUC-004 정정
  assert.equal(AUC.smallAt(HIST, '서울', '2010-07-26').cap, 7500);
  assert.equal(AUC.smallAt(HIST, '서울', '2013-12-31').pay, 2500);
  assert.equal(AUC.smallAt(HIST, '서울', '2015-03-01').pay, 3200);
  assert.equal(AUC.smallAt(HIST, '서울', 'x'), null);
  assert.equal(AUC.smallAt(null, '서울', '2015-03-01'), null);
  // QA-001 재현 사례: 2015 서울, 보증금 9000 → 그때 기준(9500)이면 해당 가능하지만 확정하지 않고 보수 계산
  const r = ten({ base: '2015-03-01', mv: '2015-01-01', fixS: 'none', fix: '', dep: '9000', bid: '30000', pool: '29700', cap: 16500, pay: 5500, tier: '서울', hist: HIST });
  assert.equal(r.smallRef.pay, 3200);
  assert.equal(r.smallRef.hit, true);
  assert.equal(r.sp, null);
  assert.equal(r.take, 9000);
  assert.ok(r.hold.includes('small-basis'));
  assert.equal(r.conservative, true);
});

test('우선변제 효력 시점: 확정일자 ≤ 대항요건일 → 다음 날 0시, 더 늦으면 확정일자 날 낮 (97다22393)', () => {
  const a = ten({ mv: '2025-04-10', fix: '2025-04-01' });
  assert.equal(a.oppDate, '2025-04-11'); assert.equal(a.prioDate, '2025-04-11'); assert.equal(a.prioAt, '0h');
  const b = ten({ mv: '2025-04-10', fix: '2025-04-20' });
  assert.equal(b.prioDate, '2025-04-20'); assert.equal(b.prioAt, 'day');
  const c = ten({ mv: '2025-04-01', occ: 'date', occd: '2025-04-15', fix: '2025-04-10' });   // 점유가 늦으면 점유일 기준
  assert.equal(c.kday, '2025-04-15'); assert.equal(c.prioDate, '2025-04-16');
});

test('같은 날 권리 순위: 전입 다음 날 0시 = 근저당 접수일 → 선순위 / 확정일자 = 근저당일 → 보류', () => {
  const a = ten({ base: '2025-05-01', mv: '2025-04-30', fix: '2025-04-30' });
  assert.equal(a.dk, true); assert.equal(a.rank, 'first');
  const s = ten({ base: '2025-05-01', mv: '2025-04-01', fix: '2025-05-01', ask: 'y', sen: '10000' });
  assert.equal(s.rank, 'same');
  assert.ok(s.hold.includes('rank-same'));                                             // 직접 판례 미확보 → 보류
  assert.equal(s.dk, true);
  const late = ten({ base: '2025-05-01', mv: '2025-05-01' });
  assert.equal(late.dk, false);                                                         // 같은 날 전입 → 다음 날 0시라 근저당이 앞서요
});

// 후순위(말소기준 뒤 전입) 소액임차인 기본값
const L = { base: '2024-01-10', mv: '2024-03-01', occ: 'same', fixS: 'date', fix: '2024-03-01', dep: '5000', ask: 'y', cap: 16500, pay: 5500, smallFrom: '2023-02-21', bid: '30000', pool: '29700', sen: '20000', secS: 'same', reg: '2025-06-01', prev: 'none' };
test('경매개시결정 등기 전 대항요건: 선순위여도 자동 충족 안 함(AUC-005), 같은 날 보류, 늦으면 최우선변제 없음', () => {
  const u = ten({ ...L, reg: '' });                          // 등기일 모름
  assert.equal(u.small, true); assert.equal(u.regOk, null); assert.equal(u.sp, null);
  assert.ok(u.hold.includes('reg')); assert.ok(u.notes.includes('reg-unk'));
  assert.equal(u.dk, false); assert.equal(u.take, 0);        // 대항력이 없으면 인수 0은 그대로
  const ok = ten({ ...L });
  assert.equal(ok.regOk, true); assert.equal(ok.sp, 5000);   // min(5500, 5000, 재원 29700의 절반 14850)
  assert.ok(ok.notes.includes('keep'));
  const same = ten({ ...L, reg: '2024-03-01' });
  assert.equal(same.regOk, null); assert.ok(same.hold.includes('reg-same')); assert.equal(same.sp, null);
  const lt = ten({ ...L, mv: '2025-07-01', fix: '2025-07-01', reg: '2025-06-01' });
  assert.equal(lt.regOk, false); assert.equal(lt.sp, 0); assert.ok(lt.notes.includes('reg-late'));
  const first = ten({ base: '2025-05-01', mv: '2025-04-01', dep: '5000', reg: '' });   // 선순위라도 등기일이 없으면 보류
  assert.equal(first.regOk, null); assert.ok(first.hold.includes('reg')); assert.equal(first.sp, null);
  assert.deepEqual(ten({ ...L, reg: '2025-13-01' }).err, ['reg']);
  assert.deepEqual(ten({ ...L, reg: '2099-01-01' }).err, ['future-reg']);
});
test('배당요구 예외: 경매개시결정 전 임차권등기는 배당요구 없이 배당(auto) · 안 함은 0 · 모름은 보류', () => {
  const a = ten({ ask: 'auto' });
  assert.ok(a.notes.includes('ask-auto'));
  assert.equal(a.got, ten({ ask: 'y' }).got);
  const n = ten({ ask: 'n' });
  assert.equal(n.got, 0); assert.equal(n.take, 20000);
  assert.ok(ten({ ask: 'unk' }).hold.includes('ask'));
  const moved = ten({ ask: 'auto', occ: 'no' });             // 임차권등기 뒤 이사 → 자동 판단 안 함
  assert.equal(moved.dk, null); assert.equal(moved.take, null); assert.ok(moved.hold.includes('regist'));
  assert.equal(ten({ ask: 'y', occ: 'no' }).dk, false);      // 임차권등기 없이 점유 안 함 → 대항력 없음(기존 유지)
});

test('주택가액 1/2 한도: 실제 배당할 금액(재원 추정)의 절반, 추정 표시, 여러 명은 자동 계산 안 함 (2001다8974)', () => {
  const r = ten({ ...L, pool: '7920' });                      // 재원 7920 → 절반 3960 < min(5500,5000)
  assert.equal(r.sp, 3960); assert.ok(r.notes.includes('half'));
  const big = ten({ ...L, pool: '29700' });
  assert.ok(!big.notes.includes('half'));
  assert.equal(AUC.tenant({ who: 'many', dep: '5000' }).take, null);
  assert.ok(AUC.tenant({ who: 'many', dep: '5000' }).hold.includes('many'));
});
test('경매 취득세: 과세표준 = 낙찰가 + 인수금액, 세율 구간도 과세표준으로 (시세 기준 아님)', () => {
  const rate = p => (p <= 60000 ? 1 : p <= 90000 ? (p / 10000 * 2 / 3 - 3) : 3) * 1.1 / 100;   // 1주택 표준 + 지방교육세 근사
  const t = AUC.acqTax(55000, 8000, rate);
  assert.equal(t.base, 63000);
  assert.ok(Math.abs(t.rate - rate(63000)) < 1e-12);         // 6억 초과 구간
  assert.ok(Math.abs(AUC.acqTax(55000, 0, rate).rate - 0.011) < 1e-12);
  // 최대 입찰가: b + (b+ex)·t(b+ex) + mv + fix + ex = mk(1−m)
  const mk = 100000, r = AUC.maxBidT(mk, 10, 300, 500, 2000, rate), b = r.maxB;
  assert.ok(Math.abs(b + (b + 2000) * rate(b + 2000) + 300 + 500 + 2000 - mk * 0.9) < 0.01);
  assert.equal(AUC.maxBidT(mk, 10, 300, 500, 0, () => 0.011).maxB.toFixed(4), AUC.maxBid(mk, 10, 300, 500, 0, 0.011).toFixed(4)); // 세율 고정이면 기존 공식과 같음
  assert.ok(AUC.maxBidT(1000, 10, 2000, 0, 0, rate).maxB < 0);   // 비용이 시세보다 크면 음수(계산 불가)
  // 시세 8억·입찰 5.9억: 예전(시세 기준)이면 6억 초과 구간, 과세표준(5.9억) 기준이면 1% 구간
  assert.ok(rate(80000) > 0.011 && Math.abs(AUC.acqTax(59000, 0, rate).rate - 0.011) < 1e-12);
});

// ===== AUC-DEV-003 (CT-022 · AUC-005) =====
test('최초 담보물권 취득일: 말소기준권리와 별도 판정, 모르면 소액 기준 자동 확정 안 함', () => {
  const unk = ten({ ...L, secS: 'unk' });
  assert.equal(unk.small, null); assert.equal(unk.sp, null);
  assert.ok(unk.hold.includes('sec')); assert.ok(unk.notes.includes('sec-unk'));
  assert.equal(ten({ ...L, secS: undefined }).small, null);                  // 값이 없으면 모름(말소기준으로 대신하지 않음)
  // 말소기준(가압류 등)은 2024년이지만 최초 담보물권은 2015년 → 2015년 기준(참고값), 계산은 보수
  const old = ten({ ...L, secS: 'date', sec: '2015-03-01', hist: [{ from: '2014-01-01', to: '2016-03-30', tiers: { 서울: { cap: 9500, pay: 3200 } } }], tier: '서울' });
  assert.equal(old.secDay, '2015-03-01'); assert.equal(old.smallKnown, false); assert.equal(old.sp, null);
  assert.equal(old.smallRef.pay, 3200); assert.ok(old.hold.includes('small-basis'));
  // 반대: 말소기준은 2015년(가압류)인데 최초 담보물권은 2024년 → 현행 기준
  const nw = ten({ ...L, base: '2015-03-01', mv: '2016-01-01', fix: '2016-01-01', secS: 'date', sec: '2024-01-10' });
  assert.equal(nw.smallKnown, true); assert.equal(nw.small, true);
  // 경계: 2023-02-21 당일은 현행, 전날은 예전 기준
  assert.equal(ten({ ...L, secS: 'date', sec: '2023-02-21' }).smallKnown, true);
  assert.equal(ten({ ...L, secS: 'date', sec: '2023-02-20' }).smallKnown, false);
  // 담보물권 없음 · 복잡한 경우 → 보류
  for (const k of ['none', 'complex']) { const r = ten({ ...L, secS: k }); assert.equal(r.sp, null); assert.ok(r.hold.includes('sec-' + k), k); }
  // 날짜 칸: 빈칸 = 모름(보류), 형식 오류·미래 = 오류
  assert.ok(ten({ ...L, secS: 'date', sec: '' }).hold.includes('sec'));
  assert.deepEqual(ten({ ...L, secS: 'date', sec: '2024-02-30' }).err, ['sec']);
  assert.deepEqual(ten({ ...L, secS: 'date', sec: '2099-01-01' }).err, ['future-sec']);
  // 숨긴 칸: '같은 날'을 고르면 날짜 칸에 남은 값은 무시
  assert.equal(ten({ ...L, secS: 'same', sec: '2015-03-01' }).secDay, L.base);
  assert.equal(ten({ ...L, secS: 'unk', sec: '2015-03-01' }).secDay, null);
});

test('임차권등기 뒤 임차(법 제3조의3⑥): 있으면 최우선변제 없음, 모르면 미확정', () => {
  const y = ten({ ...L, prev: 'yes' });
  assert.equal(y.prevOk, false); assert.equal(y.sp, 0); assert.ok(y.notes.includes('prev-yes'));
  const u = ten({ ...L, prev: 'unk' });
  assert.equal(u.sp, null); assert.ok(u.hold.includes('prev'));
  assert.equal(ten({ ...L, prev: 'none' }).sp, 5000);
});

test('같은 날 권리: 등기일 = 점유·전입일 보류, 확정일자 = 말소기준 보류, 전입 = 말소기준이면 대항력 없음', () => {
  assert.ok(ten({ ...L, reg: '2024-03-01' }).hold.includes('reg-same'));
  assert.ok(ten({ base: '2025-05-01', mv: '2025-04-01', fix: '2025-05-01', ask: 'y', sen: '10000' }).hold.includes('rank-same'));
  assert.equal(ten({ base: '2025-05-01', mv: '2025-05-01' }).dk, false);
});

test('세입자 칸: 빈칸(보류) · 0(입력) · 오류 구분', () => {
  assert.ok(ten({ ...L, sen: '' }).hold.includes('sen'));                    // 빈칸 = 모름
  assert.equal(ten({ ...L, sen: '0' }).got != null, true);                    // 0 = 먼저 받을 돈 없음(입력)
  assert.deepEqual(ten({ ...L, sen: 'abc' }).err, ['sen']);                   // 오류
  assert.ok(ten({ ...L, dep: '' }).hold.includes('need-dep'));                // 보증금 빈칸 = 입력 대기
  assert.deepEqual(ten({ ...L, dep: '0' }).err, ['dep']);                     // 보증금 0 = 오류
  assert.deepEqual(ten({ ...L, bid: '0' }).err, ['bid']);
  assert.ok(ten({ ...L, pool: '' }).hold.includes('pool'));
  assert.ok(!ten({ ...L, pool: '' }).hold.includes('bid'));   // 낙찰가가 비어도 재원과 별개
});

test('비용 구조: 인수금액은 현금 비용 1번 + 과세표준 1번, 명도·수리비는 과세표준에서 제외', () => {
  const rate = p => (p <= 60000 ? 0.011 : 0.022);
  const c = AUC.costBreak({ bid: 50000, extra: 8000, mv: 300, fix: 500, rateFn: rate, costsKnown: true });
  assert.equal(c.taxBase, 58000);
  assert.equal(c.tax, 58000 * 0.011);
  assert.equal(c.total, 50000 + 58000 * 0.011 + 300 + 500 + 8000);
  assert.equal(c.parts.filter(p => p[0] === 'extra').length, 1);              // 인수금액은 비용 목록에 한 번만
  assert.equal(c.conditional, false);
  assert.equal(AUC.costBreak({ bid: 50000, rateFn: rate }).conditional, true); // 비용 미확정이면 조건부
  // 최대 입찰가에서 총비용 = 시세×(1−마진)
  const r = AUC.maxBidT(100000, 10, 300, 500, 8000, rate);
  assert.ok(Math.abs(AUC.costBreak({ bid: r.maxB, extra: 8000, mv: 300, fix: 500, rateFn: rate }).total - 90000) < 0.01);
});

test('경계값: 1,000억원·연소득 상한·입찰보증금 비율', () => {
  assert.deepEqual(chk({ appr: String(AUC.MAXW), mk: String(AUC.MAXW) }).err, []);      // 단위 만원: 1,000억원 = 10,000,000
  assert.ok(chk({ appr: String(AUC.MAXW + 1) }).err.some(t => t.includes('너무 커요')));
  assert.ok(chk({ appr: String(AUC.MAXW) + '.5' }).err.some(t => t.includes('너무 커요')));
  assert.deepEqual(chk({ bankv: '' }).bad.bankv, undefined);                  // 인정가액 빈칸 = 모름
  assert.equal(chk({ bankv: '0' }).bad.bankv, 1);                            // 0 = 오류
  assert.equal(chk({ bankv: '0x10' }).bad.bankv, 1);
  assert.deepEqual(chk({ depr: '1' }).err, []);
  assert.deepEqual(chk({ depr: '99' }).err, []);
});

// ───────────────── CT-094 / AUC-DEV-005: 독립 QA 잔여 사례(Q01·Q02·Q08·Q09·Q10·Q14) 구조 ─────────────────
// 원칙: 법원 단수처리·재원 근거가 없는 값은 확정하지 않아요(HOLD). 화면·index.html 변경 없이 테스트만 추가.
// todo = 지금 코드가 아직 CT-094 기준에 못 미치는 곳. index 슬롯 승인 뒤 패치(docs/AUCTION-CT094-REVIEW.md)로 해결.
const CT = { who: 'one', base: '2025-06-01', mv: '2025-07-10', occ: 'same', fixS: 'date', fix: '2025-07-10', dep: '1500', ask: 'y', reg: '2025-12-01',
  secS: 'same', prev: 'none', cap: '5500', pay: '2000', smallFrom: '2023-02-21', bid: '2000', sen: '0', today: '2026-12-01' };
const ct94 = o => AUC.tenant({ ...CT, ...o });

test('CT-094 Q01: 낙찰가만 알고 실제 배당재원(비용·이자·몰수금)을 모르면 최우선변제·인수금액을 확정하지 않아요', () => {
  const r = ct94({ mv: '2025-05-01', fix: '2025-05-31' });   // 대항력 있는 선순위 세입자 → 인수금액이 재원에 달려 있음
  assert.equal(r.dk, true);
  assert.equal(r.sp, null);
  assert.ok(r.hold.includes('pool'));
  assert.equal(r.take, null);
});

test('CT-094 Q02: 실제 배당재원을 직접 넣으면(1980) 한도 990, 낙찰가만으로는 확정 안 함 (2001다8974)', () => {
  assert.equal(ct94({ pool: '1980' }).sp, 990);
  assert.equal(ct94({ pool: '2000' }).sp, 1000);
});

test('CT-094: 계산 구간에 낙찰가×0.99 같은 자동 차감 상수가 없어야 해요', () => {
  assert.ok(!/\*\s*0\.99\b/.test(m[0]));
});

test('CT-094 Q08: 담보 없음 확인·복수·재설정은 서로 다른 보류 코드, 최우선변제는 미확정(null)', () => {
  const none = ct94({ secS: 'none' }), cplx = ct94({ secS: 'complex' }), unk = ct94({ secS: 'unk' });
  assert.ok(none.hold.includes('sec-none') && !none.hold.includes('sec-complex'));
  assert.ok(cplx.hold.includes('sec-complex') && !cplx.hold.includes('sec-none'));
  assert.ok(unk.hold.includes('sec'));
  for (const r of [none, cplx, unk]) { assert.equal(r.sp, null); assert.equal(r.smallKnown, false); assert.equal(r.small, null) }
});

test('CT-094 Q08: 날짜를 모르면 말소기준일을 최초 담보물권일로 대신 쓰지 않아요', () => {
  const r = ct94({ secS: 'date', sec: '' });
  assert.equal(r.secDay, null); assert.equal(r.sp, null); assert.ok(r.hold.includes('sec'));
});

test('CT-094 Q09: 2018 개정 경계 — 2018-09-17까지 이전 표, 09-18부터 새 표(서울 11000/3700·과밀 10000/3400·광역 6000/2000·기타 5000/1700)', () => {
  const hist = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/invest.json', import.meta.url)), 'utf8')).auction.smallHist;
  const at = (tier, day) => AUC.smallAt(hist, tier, day);
  assert.deepEqual([at('서울', '2018-09-18').cap, at('서울', '2018-09-18').pay], [11000, 3700]);
  assert.deepEqual([at('과밀', '2018-09-18').cap, at('과밀', '2018-09-18').pay], [10000, 3400]);
  assert.deepEqual([at('광역', '2018-09-18').cap, at('광역', '2018-09-18').pay], [6000, 2000]);
  assert.deepEqual([at('기타', '2018-09-18').cap, at('기타', '2018-09-18').pay], [5000, 1700]);
  assert.deepEqual([at('서울', '2018-09-17').cap, at('서울', '2018-09-17').pay], [10000, 3400]);
});

test('CT-094 Q09: 2023-02-21 이전 담보물권은 지역을 골라도 표는 참고값, 계산(sp)은 미확정 + small-basis 보류 (당시 시·군 경계 미확인)', () => {
  const r = ct94({ secS: 'date', sec: '2018-10-01', base: '2018-10-01', mv: '2018-06-01', fix: '2018-06-01', reg: '2019-01-01', cap: '10000', pay: '3400',
    hist: JSON.parse(readFileSync(fileURLToPath(new URL('../../data/invest.json', import.meta.url)), 'utf8')).auction.smallHist, tier: '과밀' });
  assert.equal(r.smallKnown, false); assert.equal(r.sp, null); assert.ok(r.hold.includes('small-basis'));
  assert.ok(r.smallRef && !r.smallRef.none);   // 참고용 표시만
});

test('CT-094 Q10: 이미 대항력이 있는 세입자의 확정일자가 근저당(말소기준)과 같은 날이면 순위 보류(same)', () => {
  const r = ct94({ mv: '2025-05-01', fix: '2025-06-01' });
  assert.equal(r.dk, true); assert.equal(r.rank, 'same'); assert.ok(r.hold.includes('rank-same'));
});

test('CT-094 Q10: 확정일자가 말소기준보다 하루 앞서면 first, 하루 뒤면 late — 보류 아님', () => {
  const a = ct94({ mv: '2025-05-01', fix: '2025-05-31' }), b = ct94({ mv: '2025-05-01', fix: '2025-06-02' });
  assert.equal(a.rank, 'first'); assert.ok(!a.hold.includes('rank-same'));
  assert.equal(b.rank, 'late'); assert.ok(!b.hold.includes('rank-same'));
});

test('CT-094 Q14: 같은 주택 소액임차인 여러 명은 자동 배분하지 않고 보류, 배분 함수도 공개하지 않아요(단수처리 근거 미확보)', () => {
  const r = AUC.tenant({ who: 'many' });
  assert.equal(r.state, 'many'); assert.deepEqual(r.hold, ['many']); assert.equal(r.take, null);
  assert.ok(!Object.keys(AUC).some(k => /alloc|distrib|prorat/i.test(k)));
});

test('CT-094 Q14 기대값 고정(명세 시험, 구현 아님): 재원 1억·대상액 30/20/10백만 → 한도 5천만, 정확 비율 합계 = 한도, 정수 절사 합 49,999,999원 → 잔여 1원은 확정 지급액 보류', () => {
  // 유리수(BigInt 분수)로 계산. 법원 단수처리 규칙을 정한 것이 아니라 QA가 기대하는 불변식만 확인해요.
  const limit = 100_000_000n / 2n, dem = [30_000_000n, 20_000_000n, 10_000_000n], tot = dem.reduce((a, b) => a + b);
  const exact = dem.map(d => ({ n: limit * d, d: tot }));             // 한도×대상액/합계
  const floors = exact.map(x => x.n / x.d);
  assert.deepEqual(floors, [25_000_000n, 16_666_666n, 8_333_333n]);
  assert.equal(floors.reduce((a, b) => a + b), 49_999_999n);
  assert.equal(limit - floors.reduce((a, b) => a + b), 1n);            // 잔여 1원 — 배분 규칙 미확정
  assert.equal(exact.reduce((s, x) => s + x.n * tot / x.d, 0n) / tot, limit);   // 정확 합 = 한도
  const rev = [...dem].reverse().map(d => limit * d / tot).reverse();   // 입력 순서가 달라도 같은 값
  assert.deepEqual(rev, floors);
});

// ───────────────── CT-120 / AUC-DEV-006: 슬롯7 패치안 A 상세 시험 ─────────────────
const P = o => AUC.tenant({ ...CT, mv: '2025-05-01', fix: '2025-05-31', ...o });   // 대항력 있는 선순위(인수금액이 재원에 달림)

test('CT-120: 배당재원 빈칸(null·HOLD)과 명시적 0은 다르다 — 0은 배당할 돈이 없다는 입력', () => {
  const blank = P({ pool: '' }), zero = P({ pool: '0' });
  assert.equal(blank.take, null); assert.equal(blank.got, null); assert.ok(blank.hold.includes('pool'));
  assert.equal(zero.err, null); assert.equal(zero.got, 0); assert.equal(zero.sp, 0);
  assert.equal(zero.take, 1500);                                   // 보증금 전액 인수(대항력 있음)
  assert.ok(!zero.hold.includes('pool'));
});

test('CT-120: 낙찰가(bid)를 넣어도 재원이 비어 있으면 확정하지 않는다(자동 차감·자동 대입 없음)', () => {
  for (const bid of ['2000', '30000', '']) { const r = P({ bid, pool: '' }); assert.equal(r.take, null); assert.equal(r.sp, null); assert.ok(r.hold.includes('pool')) }
});

test('CT-120: pool 형식 오류·음수·상한 초과는 오류, 빈칸은 오류 아님', () => {
  assert.deepEqual(P({ pool: '-1' }).err, ['pool']);
  assert.deepEqual(P({ pool: '1e3' }).err, ['pool']);
  assert.deepEqual(P({ pool: '0x10' }).err, ['pool']);
  assert.deepEqual(P({ pool: String(AUC.MAXW + 1) }).err, ['pool']);
  assert.equal(P({ pool: '' }).err, null);
});

test('CT-120: pool이 달라지면 서명이 달라져 반영값이 stale (종속 입찰가·필요자금 재확인)', () => {
  const a = { ...CT, pool: '1980' }, ap = { v: '5000', sig: AUC.tenantSig(a) };
  assert.equal(AUC.applyState(ap, AUC.tenantSig(a), '5000'), 'fresh');
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...a, pool: '2000' }), '5000'), 'stale');
  assert.equal(AUC.applyState(ap, AUC.tenantSig({ ...a, pool: '' }), '5000'), 'stale');
});

test('CT-120: 재원 미확인이면 종속 값(권리 종합·다음 행동·인수금액)이 모두 보류로 전파', () => {
  const tn = P({ pool: '' }), rv = AUC.rightsVerdict(allNa(), tn);
  assert.equal(tn.take, null); assert.equal(rv.level, 'hold'); assert.equal(rv.tenant, 'tenant-open');
  assert.ok(AUC.nextSteps(tn, rv).includes('pool'));
  assert.ok(!AUC.nextSteps(tn, rv).includes('bid'));
});

test('CT-120: 재원 1980/2000 → 한도 990/1000, 그 아래 재원이면 한도가 낮아짐, 위 재원이면 지급 상한이 우선', () => {
  const q = pool => ct94({ pool }).sp;
  assert.equal(q('1980'), 990); assert.equal(q('2000'), 1000); assert.equal(q('1000'), 500); assert.equal(q('30000'), 1500);   // min(pay 2000, dep 1500, half)
});

test('CT-120: 토지·건물 재원 분리, 복수 임차인 단수처리는 계산 모듈이 확정하지 않는다(안내만, HOLD)', () => {
  assert.equal(AUC.tenant({ who: 'many' }).take, null);
  assert.ok(!Object.keys(AUC).some(k => /land|building|alloc|distrib|prorat/i.test(k)));
});
