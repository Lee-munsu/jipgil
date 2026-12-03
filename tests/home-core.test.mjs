// 실행: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../lib/home-core.js');

test('validate: 빈칸은 오류 없이 null', () => {
  assert.deepEqual(H.validate('lc-p', ''), { value: null, error: null });
  assert.deepEqual(H.validate('lc-p', null), { value: null, error: null });
  assert.deepEqual(H.validate('lc-p', '   '), { value: null, error: null });
});

test('validate: 0과 정상값', () => {
  assert.equal(H.validate('lc-d', '0').value, 0);
  assert.equal(H.validate('lc-p', '70000').value, 70000);
  assert.equal(H.validate('lc-p', '70,000').value, 70000);
});

test('validate: 음수·문자·극단값은 오류', () => {
  assert.match(H.validate('lc-p', '-1').error, /0보다 작을/);
  assert.match(H.validate('mn-d', 'abc').error, /숫자/);
  assert.match(H.validate('lc-p', '1e9').error, /너무 커요/);
  assert.match(H.validate('mn-r', '1001').error, /너무 커요/);
  assert.equal(H.validate('mn-r', '1000').error, null);
  assert.match(H.validate('lc-p', 'Infinity').error, /숫자/);
});

test('josa: 받침에 맞는 조사', () => {
  assert.equal(H.josa('집값', '은/는'), '집값은');
  assert.equal(H.josa('금리', '은/는'), '금리는');
  assert.equal(H.josa('매매가', '이/가'), '매매가가');
  assert.equal(H.josa('보증금', '이/가'), '보증금이');
  assert.match(H.validate('lc-r', '-1').error, /^금리는 /);
  assert.match(H.validate('lc-p', '-1').error, /^집값은 /);
});

test('validate: 금리·기간 범위', () => {
  assert.match(H.validate('lc-r', '0').error, /0.1%/);
  assert.equal(H.validate('lc-r', '4.5').value, 4.5);
  assert.match(H.validate('lc-r', '25').error, /너무 커요/);
  assert.match(H.validate('lc-y', '30.5').error, /정수/);
  assert.match(H.validate('lc-y', '0').error, /1년/);
});

test('pickSaved: 목적별 칸만, 기본값이 바뀐 칸은 버림', () => {
  const saved = { vals: { 'lc-p': '80000', 'lc-i': '6000', 'lc-d': '300', 'mn-d': '20000' }, base: { 'lc-p': 70000, 'lc-i': 6000 } };
  assert.deepEqual(H.pickSaved(saved, 'buy', { 'lc-p': 70000, 'lc-i': 6000 }), { 'lc-p': '80000', 'lc-i': '6000', 'lc-d': '300' });
  // 조건을 다시 입력해 집값 기본값이 9억으로 바뀌면 저장된 집값은 쓰지 않음
  assert.deepEqual(H.pickSaved(saved, 'buy', { 'lc-p': 90000, 'lc-i': 6000 }), { 'lc-i': '6000', 'lc-d': '300' });
  assert.deepEqual(H.pickSaved(saved, 'jeonse', {}), { 'mn-d': '20000' });
  assert.deepEqual(H.pickSaved(null, 'buy', {}), {});
  // 잘못 저장된 값은 버림
  assert.deepEqual(H.pickSaved({ vals: { 'mn-d': '-5' } }, 'jeonse', {}), {});
});

test('nextActions: 항상 3개, 이동할 칸 포함', () => {
  for (const g of ['buy', 'jeonse', 'monthly']) {
    for (const st of [{}, { hasPrice: 1, hasIncome: 1, yes: 2, may: 1, ckDone: 3, ckTotal: 10 }, { hasDeposit: 1, ckDone: 10, ckTotal: 10 }]) {
      const a = H.nextActions(g, st);
      assert.equal(a.length, 3);
      a.forEach(x => { assert.ok(x.t && x.d && x.go); });
    }
  }
  assert.match(H.nextActions('jeonse', { ckDone: 3, ckTotal: 10 })[2].t, /7개 남음/);
  assert.equal(H.nextActions('buy', { hasPrice: 1 })[0].go, 's-rule');
  assert.equal(H.nextActions('monthly', {})[0].go, 's-money');
});

test('nextActions: 확정 표현을 쓰지 않음', () => {
  const all = ['buy', 'jeonse', 'monthly'].flatMap(g => H.nextActions(g, { hasPrice: 1, hasIncome: 1, hasDeposit: 1, yes: 3 }));
  const txt = all.map(x => x.t + x.d).join(' ');
  assert.doesNotMatch(txt, /받을 수 있어요|빌릴 수 있어요|안전해요|확정/);
});

test('basisLines: 목적별 가정과 기준일', () => {
  const d = { policiesVersion: '2026-11-27', loanAsOf: '2026-11-27', loanAssume: { rate: 4.5, years: 30 }, stress: 1.5, pricesWeek: '2026년 11월 넷째 주', pricesAsOf: '2026-11-23', jeonseRate: 4 };
  const b = H.basisLines('buy', d).map(x => x.join(':')).join('|');
  assert.match(b, /4.5%/); assert.match(b, /스트레스 1.5%p/); assert.match(b, /2026-11-27/); assert.match(b, /넷째 주/);
  const j = H.basisLines('jeonse', d).map(x => x.join(':')).join('|');
  assert.match(j, /전세대출 금리 연 4%/); assert.doesNotMatch(j, /원리금균등/);
  assert.ok(H.basisLines('buy', {}).length >= 1);
});
