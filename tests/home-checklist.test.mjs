// HOME-002 계약 전 체크리스트: 고유 id · 항목 rev · 저장 형식 v2 · 예전 기록 이전(마이그레이션)
// 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('../lib/home-core.js');

// index.html의 실제 CK 배열을 읽어요(항목과 테스트가 어긋나지 않게).
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const CK = new Function('return ' + html.match(/const CK=(\[[\s\S]*?\]\]);/)[1])();
const ids = CK.map((c) => c[3]);
const CHANGED = ['senior-debt', 'ratio-senior', 'seizure-trust', 'tax-arrears', 'return-guarantee', 'movein-fixdate']; // 예전 2,3,4,6,8,10번
const SAME = ['owner', 'illegal-building', 'broker', 'balance-day-registry'];                                     // 예전 1,5,7,9번
const ALL_OLD = JSON.stringify(Object.fromEntries([...Array(10).keys()].map((i) => [i, true])));
const T = '2026-11-29';

test('CK 항목: 10개, 고유 id 중복 없음, rev는 1 이상 정수, 예전 번호 순서와 id가 맞아요', () => {
  assert.equal(CK.length, 10);
  assert.equal(new Set(ids).size, 10);
  CK.forEach((c) => assert.ok(Number.isInteger(c[4]) && c[4] >= 1, c[3]));
  assert.deepEqual(H.CK_LEGACY_V1, ids);
  for (const id of CHANGED) assert.equal(CK.find((c) => c[3] === id)[4], 2, id + '는 바뀐 항목(rev 2)');
  for (const id of SAME) assert.equal(CK.find((c) => c[3] === id)[4], 1, id + '는 그대로(rev 1)');
});

test('예전 기록(jg-ck 번호 기반)은 자동으로 "확인함"이 되지 않아요 — 같은 계약인지 모르니까', () => {
  const st = H.ckMigrate(null, ALL_OLD);
  const v = H.ckView(st, CK);
  assert.equal(v.done, 0);
  assert.equal(v.recheck, 6);                                      // 바뀐 6개는 "다시 확인"
  assert.deepEqual(v.resumable.sort(), [...SAME].sort());         // 안 바뀐 4개는 같은 집이면 이어 쓰기 가능
  assert.equal(Object.keys(st.legacy.items).length, 10);          // 이력은 보존
});

test('같은 집이에요 → 안 바뀐 4개만 이어 쓰고, 바뀐 6개는 그대로 미확인', () => {
  const st = H.ckResume(H.ckMigrate(null, ALL_OLD), CK, T);
  const v = H.ckView(st, CK);
  assert.equal(v.done, 4);
  for (const id of SAME) assert.ok(v.rows.find((r) => r.id === id).checked, id);
  for (const id of CHANGED) assert.ok(!v.rows.find((r) => r.id === id).checked, id);
  assert.deepEqual(v.resumable, []);                              // 다시 묻지 않음
  assert.equal(v.recheck, 0);                                     // 이력 사용 뒤에는 "다시 확인" 표시도 끔(미확인으로 남음)
  assert.equal(st.items.owner.at, T);
});

test('다른 집이에요 → 하나도 이어 쓰지 않고, 이력은 남겨요', () => {
  const st = H.ckDismissLegacy(H.ckMigrate(null, ALL_OLD));
  const v = H.ckView(st, CK);
  assert.equal(v.done, 0);
  assert.deepEqual(v.resumable, []);
  assert.ok(st.legacy && st.legacy.used);
});

test('이전은 멱등: 여러 번 해도 같고, v2가 있으면 예전 기록을 다시 읽지 않아요', () => {
  const a = H.ckMigrate(null, ALL_OLD);
  const b = H.ckMigrate(JSON.stringify(a), ALL_OLD);
  assert.deepEqual(b, a);
  const used = H.ckResume(a, CK, T);
  const c = H.ckMigrate(JSON.stringify(used), ALL_OLD);           // 다른 탭·재로드: 예전 true가 되살아나지 않음
  assert.equal(H.ckView(c, CK).done, 4);
  assert.deepEqual(H.ckView(c, CK).resumable, []);
  // 체크를 해제한 뒤 다시 불러와도 예전 true로 돌아가지 않음
  const off = H.ckToggle(c, CK, 'owner', false, T);
  assert.equal(H.ckView(H.ckMigrate(JSON.stringify(off), ALL_OLD), CK).rows[0].checked, false);
});

test('체크·해제는 id와 현재 rev로 저장돼요', () => {
  let st = H.ckMigrate(null, null);
  st = H.ckToggle(st, CK, 'tax-arrears', true, T);
  assert.deepEqual(st.items['tax-arrears'], { checked: true, rev: 2, at: T });
  assert.equal(H.ckView(st, CK).done, 1);
  const st2 = H.ckToggle(st, CK, 'tax-arrears', false, T);
  assert.equal(H.ckView(st2, CK).done, 0);
  assert.equal(H.ckView(st, CK).done, 1, '원본 상태는 바뀌지 않아요');
  assert.equal(H.ckToggle(st, CK, 'no-such-id', true, T), st, '없는 id는 무시');
});

test('항목 순서 바꾸기·끼워 넣기·빼기에도 체크가 다른 항목으로 옮겨가지 않아요', () => {
  let st = H.ckMigrate(null, null);
  for (const id of ['owner', 'broker']) st = H.ckToggle(st, CK, id, true, T);
  const rev = [...CK].reverse();
  const v1 = H.ckView(st, rev);
  assert.deepEqual(v1.rows.filter((r) => r.checked).map((r) => r.id).sort(), ['broker', 'owner']);
  const ins = [['새 항목?', '설명', '새 항목', 'new-item', 1], ...CK];
  const v2 = H.ckView(st, ins);
  assert.equal(v2.rows[0].checked, false);
  assert.equal(v2.done, 2);
  const del = CK.filter((c) => c[3] !== 'broker');
  assert.equal(H.ckView(st, del).done, 1);
  assert.ok(st.items.broker, '뺀 항목 기록은 남아 있음(다시 넣으면 그대로)');
});

test('문구만 바뀌어 rev가 오르면 예전 체크는 "다시 확인"', () => {
  let st = H.ckMigrate(null, null);
  st = H.ckToggle(st, CK, 'broker', true, T);
  const bumped = CK.map((c) => (c[3] === 'broker' ? [c[0] + ' (수정)', c[1], c[2], c[3], c[4] + 1] : c));
  const r = H.ckView(st, bumped).rows.find((x) => x.id === 'broker');
  assert.equal(r.checked, false);
  assert.equal(r.recheck, true);
  // 다시 체크하면 새 rev로 저장
  const st2 = H.ckToggle(st, bumped, 'broker', true, T);
  assert.equal(H.ckView(st2, bumped).rows.find((x) => x.id === 'broker').checked, true);
});

test('손상·알 수 없는 버전·이상한 값은 모두 미확인', () => {
  for (const bad of ['{bad', 'null', '123', '[]', '"x"', JSON.stringify({ schemaVersion: 3, items: { owner: { checked: true, rev: 1 } } }),
    JSON.stringify({ schemaVersion: 2, items: { owner: { checked: 'yes', rev: 1 } } }), JSON.stringify({ schemaVersion: 2, items: { owner: { checked: true, rev: '1' } } }),
    JSON.stringify({ schemaVersion: 2, items: [true, true] })]) {
    const v = H.ckView(H.ckMigrate(bad, null), CK);
    assert.equal(v.done, 0, bad);
  }
  for (const badOld of ['{bad', '[true,true]', '"x"', '{"0":"true","1":1}']) {
    const st = H.ckMigrate(null, badOld);
    assert.equal(H.ckView(st, CK).done, 0, badOld);
    assert.deepEqual(H.ckView(st, CK).resumable, [], badOld);
  }
});

test('저장 실패에 대비: 상태 계산은 저장소와 분리돼 있어요(실패해도 화면 상태는 유지, 예전 기록 복구 없음)', () => {
  // 저장이 실패하면 화면은 메모리 상태를 그대로 쓰고, 다음 로드에서 보이는 건 마지막으로 저장된 v2 또는 이력뿐이에요.
  const st = H.ckToggle(H.ckMigrate(null, ALL_OLD), CK, 'owner', true, T);
  assert.equal(H.ckView(st, CK).done, 1);
  const afterReloadWithoutSave = H.ckMigrate(null, ALL_OLD);
  assert.equal(H.ckView(afterReloadWithoutSave, CK).done, 0);
});

test('ckSummary: id가 있는 항목은 id로 셉니다', () => {
  const s = H.ckSummary({ owner: true, broker: true }, CK);
  assert.equal(s.done, 2);
  assert.equal(s.left.length, 8);
  assert.equal(H.ckSummary({ 0: true }, CK).done, 0, '번호로는 세지 않아요');
});
