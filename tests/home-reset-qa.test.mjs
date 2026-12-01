// HOME-DEV-006 (CT-120) 독립 QA: 선택 삭제 범위(kinds)·다른 탭 이벤트 순서·jg-ck2.bak 잔존을 공통 삭제 모듈(#22)과 함께 확인해요.
// 화면 모델(체크·입력칸)은 가짜지만, 삭제·훅 호출·재생성 검사는 실제 lib/storage-core.js 예요. 모듈이 없으면 건너뛰어요(병합 스택에서 실행).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

const require = createRequire(import.meta.url);
const H = require('../lib/home-core.js');
const has = existsSync(new URL('../lib/storage-core.js', import.meta.url));
const SC = has ? require('../lib/storage-core.js') : null;
const sc = has ? test : test.skip;

function memStore(init = {}) {
  const m = new Map(Object.entries(init)); const writes = [];
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { writes.push(k); m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, _m: m, writes };
}
// 화면 모델: 체크 메모리(CKS)와 입력칸. env 는 저장소를 모르고, 훅이 저장소를 건드리면 writes 에 찍혀요.
function screen() {
  const s = { cks: new Set(['a', 'b', 'c']), fields: { 'mn-d': '5000', 'mn-h': '30000', 's-hy': '3' }, stale: 0, repaint: 0, calls: 0 };
  s.hook = (ctx) => { s.calls++; H.homeApplyReset(ctx, { dropChecklist() { s.cks = new Set(); }, blankFields(ids) { ids.forEach((id) => { if (id in s.fields) s.fields[id] = ''; }); }, markResultsStale() { s.stale++; }, repaintChecklist() { s.repaint++; } }); };
  return s;
}
const HOME_ALL = { 'jg-ck2': '{}', 'jg-ck2.bak': '{bad', 'jg-ck': '{}', 'jg-inputs': '{}', 'jg-score': '{}' };
const other = { 'jg-profile': '{}', 'jg-aurate': '{}', 'jg-mode': 'easy', 'jg-theme': 'dark' };
const blank = (s) => Object.values(s.fields).every((v) => v === '');

sc('선택 삭제 범위: personal만 → 입력·점수만 정리, 체크(기록)와 jg-ck2·jg-ck2.bak 는 그대로', () => {
  const st = memStore({ ...HOME_ALL, ...other }), s = screen(); SC.registerReset('HOME', s.hook);
  const r = SC.resetAll(st, ['personal']);
  assert.deepEqual(r.removed.filter((k) => /^jg-(inputs|score)$/.test(k)).sort(), ['jg-inputs', 'jg-score']);
  assert.ok(blank(s)); assert.equal(s.cks.size, 3, '체크 메모리 유지'); assert.equal(s.repaint, 0, '체크 다시 그리기 안 함');
  for (const k of ['jg-ck2', 'jg-ck2.bak', 'jg-ck']) assert.ok(st.getItem(k) !== null, k + ' 남음(기록 종류)');
  assert.deepEqual(st.writes, []); assert.deepEqual(r.regenerated, []);
});

sc('선택 삭제 범위: record만 → 체크만 정리, 입력칸·jg-inputs·jg-score 는 그대로', () => {
  const st = memStore({ ...HOME_ALL, ...other }), s = screen(); SC.registerReset('HOME', s.hook);
  const r = SC.resetAll(st, ['record']);
  assert.equal(s.cks.size, 0); assert.equal(s.repaint, 1); assert.equal(s.stale, 0, '결과 오래됨 표시 안 함(입력은 그대로)');
  assert.equal(s.fields['mn-d'], '5000'); assert.ok(st.getItem('jg-inputs') !== null && st.getItem('jg-score') !== null);
  for (const k of ['jg-ck2', 'jg-ck2.bak', 'jg-ck']) assert.equal(st.getItem(k), null, k + ' 삭제');
  assert.deepEqual(st.writes, []); assert.deepEqual(r.regenerated, []);
});

sc('선택 삭제 범위: setting·saved·빈 목록·모르는 종류 → HOME 훅 호출 안 함, 상태 그대로', () => {
  for (const kinds of [['setting'], ['saved'], [], ['nope']]) {
    const st = memStore({ ...HOME_ALL, ...other }), s = screen(); SC.registerReset('HOME', s.hook);
    const r = SC.resetAll(st, kinds);
    assert.equal(s.calls, 0, JSON.stringify(kinds)); assert.equal(s.cks.size, 3); assert.equal(s.fields['mn-d'], '5000');
    for (const k of Object.keys(HOME_ALL)) assert.ok(st.getItem(k) !== null, k);
    if (!kinds.length || kinds[0] === 'nope') assert.ok(r.error, '거부');
  }
});

sc('선택 삭제 범위: 기본(undefined)=개인+기록 → HOME 전체 정리, 설정 키는 남음', () => {
  const st = memStore({ ...HOME_ALL, ...other }), s = screen(); SC.registerReset('HOME', s.hook);
  const r = SC.resetAll(st);
  assert.ok(blank(s) && s.cks.size === 0);
  for (const k of Object.keys(HOME_ALL)) assert.equal(st.getItem(k), null, k);
  assert.equal(st.getItem('jg-theme'), 'dark'); assert.equal(st.getItem('jg-mode'), 'easy');
  assert.deepEqual(st.writes, []); assert.deepEqual(r.regenerated, []); assert.equal(r.hooks.errors.length, 0);
});

sc('같은 HOME 훅을 여러 번 불러도 같은 결과(멱등), 쓰기 0건', () => {
  const s = screen();
  const ctx = { removed: Object.keys(HOME_ALL), kinds: ['personal', 'record'], source: 'this-tab' };
  s.hook(ctx); const snap = JSON.stringify([[...s.cks], s.fields]); s.hook(ctx); s.hook(ctx);
  assert.equal(JSON.stringify([[...s.cks], s.fields]), snap);
});

sc('한 탭 삭제가 다른 탭에는 키마다 storage 이벤트로 따로 도착해도(순서 무관) 결과가 같아요', () => {
  const keys = ['jg-ck2', 'jg-ck2.bak', 'jg-ck', 'jg-inputs', 'jg-score'];
  const orders = [keys, [...keys].reverse(), ['jg-inputs', 'jg-ck2', 'jg-score', 'jg-ck', 'jg-ck2.bak']];
  for (const order of orders) {
    const s = screen(); const hooks = { HOME: s.hook }; const errors = [];
    for (const k of order) { const r = SC.onStorageEvent({ key: k, newValue: null }, hooks); errors.push(...r.errors); assert.equal(r.called.includes('HOME'), true, k); }
    assert.ok(blank(s) && s.cks.size === 0, order.join(','));
    assert.deepEqual(errors, []);
  }
});

sc('다른 탭의 값 "변경"(newValue 있음)이나 모르는 키는 HOME 정리를 하지 않아요', () => {
  const s = screen(); const hooks = { HOME: s.hook };
  SC.onStorageEvent({ key: 'jg-ck2', newValue: '{"x":1}' }, hooks);
  SC.onStorageEvent({ key: 'jg-unknown', newValue: null }, hooks);
  SC.onStorageEvent({ key: 'jg-inputs', oldValue: '{}', newValue: '{}' }, hooks);
  assert.equal(s.calls, 0); assert.equal(s.cks.size, 3);
});

sc('다른 탭이 localStorage.clear() 를 부르면(key=null) HOME 훅 한 번으로 전부 정리', () => {
  const s = screen(); const r = SC.onStorageEvent({ key: null, newValue: null }, { HOME: s.hook });
  assert.deepEqual(r.errors, []); assert.equal(s.calls, 1); assert.ok(blank(s) && s.cks.size === 0);
});

// ---- 특성 시험(characterization): 현재 동작을 고정해서 갭을 눈에 보이게 해요. 고치는 건 INT(공통 삭제)·SEC 판단이에요. ----
sc('갭 R2: HOME 키가 하나도 없으면(저장 실패 기기) personal 삭제에서도 HOME 훅이 안 불려요 — 화면 칸 값이 남아요', () => {
  const st = memStore({ 'jg-profile': '{}' }), s = screen(); SC.registerReset('HOME', s.hook);
  const r = SC.resetAll(st, ['personal']);
  assert.equal(s.calls, 0, '현재 동작: removed 에 HOME 키가 없으면 훅 호출 없음');
  assert.equal(s.fields['mn-d'], '5000', '칸 값이 화면에 남음(INT 훅·첫 화면 복귀가 가리지 않으면)');
  assert.ok(r.hooks.missing.includes('INT') || r.removed.includes('jg-profile'));
});

sc('갭 R3: jg-ck2.bak 만 남은 상태에서 record 아닌 삭제를 하면 그대로 남아요(설계대로, 안내 필요)', () => {
  const st = memStore({ 'jg-ck2.bak': '{bad', 'jg-inputs': '{}' }), s = screen(); SC.registerReset('HOME', s.hook);
  SC.resetAll(st, ['personal']);
  assert.equal(st.getItem('jg-ck2.bak'), '{bad');
  const inv = SC.inventory(st).find((x) => x.key === 'jg-ck2.bak');
  assert.ok(inv.present && inv.label.includes('백업'), '삭제 화면 목록(inventory)에는 올라옴 — 라벨 문구로 사용자가 알아볼 수 있는지는 INT 화면 몫');
});

test('homeResetPlan 부분 삭제 조합: 백업만/예전 키만/입력+백업', () => {
  assert.equal(H.homeResetPlan({ removed: ['jg-ck'] }).checklist, true, '예전 jg-ck 만 지워져도 체크 메모리 정리');
  assert.equal(H.homeResetPlan({ removed: ['jg-ck2.bak'] }).needed, false);
  const p = H.homeResetPlan({ removed: ['jg-ck2.bak', 'jg-inputs'] });
  assert.ok(p.inputs && !p.checklist && !p.score && p.staleResults);
  assert.deepEqual(p.scoreFields, []);
});
