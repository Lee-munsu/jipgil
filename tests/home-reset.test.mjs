// HOME-DEV-005 (CT-094): 공통 삭제 뒤 HOME 메모리·화면 정리 훅. 저장소를 쓰지 않는다는 것과 공통 삭제 모듈(#22)과의 맞물림을 확인해요.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const H = require('../lib/home-core.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const SC_PATH = new URL('../lib/storage-core.js', import.meta.url);
const hasSC = existsSync(SC_PATH);

function fakeEnv(log = [], fail = {}) {
  const f = (name) => (arg) => { log.push([name, arg]); if (fail[name]) throw new Error(fail[name]); };
  return { dropChecklist: f('dropChecklist'), blankFields: f('blankFields'), markResultsStale: f('markResultsStale'), repaintChecklist: f('repaintChecklist') };
}

test('homeResetPlan: 지워진 키에 따라 비울 메모리·입력칸을 정해요(HOME 키만, 모르는 키 무시)', () => {
  const all = H.homeResetPlan({ removed: ['jg-ck2', 'jg-ck2.bak', 'jg-ck', 'jg-inputs', 'jg-score', 'jg-profile', 'jg-theme'], kinds: ['personal', 'record'], source: 'this-tab' });
  assert.ok(all.checklist && all.inputs && all.score && all.staleResults && all.needed);
  assert.deepEqual(all.scoreFields, ['s-hy', 's-dep', 's-acc']);
  const ids = new Set(Object.values(H.INPUT_KEYS).flat());
  assert.deepEqual([...new Set(all.inputFields)].sort(), [...ids].sort(), '모든 목표의 계산기 칸');
  assert.equal(all.inputFields.length, ids.size, '중복 없음');
  const none = H.homeResetPlan({ removed: ['jg-profile', 'jg-aurate', 'jg-mode'], kinds: [], source: 'other-tab' });
  assert.equal(none.needed, false); assert.equal(none.source, 'other-tab'); assert.deepEqual(none.inputFields, []);
  for (const ctx of [undefined, null, {}, { removed: null }, { removed: 'jg-ck2' }]) assert.equal(H.homeResetPlan(ctx).needed, false, JSON.stringify(ctx));
  // 백업만 지워지면 화면 안 체크 상태는 그대로 둬요(백업은 화면에 안 쓰임)
  const bak = H.homeResetPlan({ removed: ['jg-ck2.bak'] });
  assert.ok(!bak.checklist && !bak.needed);
  // 예전 jg-ck만 지워져도 메모리의 이력(legacy)이 jg-ck2로 되살아나지 않게 체크 상태를 버려요
  assert.ok(H.homeResetPlan({ removed: ['jg-ck'] }).checklist);
  assert.deepEqual(H.homeResetPlan({ removed: ['jg-ck2'] }), H.homeResetPlan({ removed: ['jg-ck2'] }), '같은 입력 → 같은 계획');
});

test('homeApplyReset: 단계 순서(체크 버림 → 입력칸 비움 → 결과 오래됨 표시 → 읽기 전용 다시 그리기), 멱등', () => {
  const log = [];
  const r = H.homeApplyReset({ removed: ['jg-ck2', 'jg-inputs', 'jg-score'], source: 'this-tab' }, fakeEnv(log));
  assert.deepEqual(r.done, ['dropChecklist', 'blankFields', 'markResultsStale', 'repaintChecklist']);
  assert.deepEqual(log.map((x) => x[0]), r.done);
  assert.deepEqual(log[1][1].slice(-3), ['s-hy', 's-dep', 's-acc']);
  const log2 = [];
  const r2 = H.homeApplyReset({ removed: ['jg-ck2', 'jg-inputs', 'jg-score'], source: 'this-tab' }, fakeEnv(log2));
  assert.deepEqual(r2.done, r.done); assert.deepEqual(log2, log);
  const onlyCk = [];
  assert.deepEqual(H.homeApplyReset({ removed: ['jg-ck2'] }, fakeEnv(onlyCk)).done, ['dropChecklist', 'repaintChecklist']);
  const nothing = [];
  assert.deepEqual(H.homeApplyReset({ removed: ['jg-profile'] }, fakeEnv(nothing)).done, []);
  assert.equal(nothing.length, 0, '관련 없는 키면 아무것도 안 함');
});

test('homeApplyReset: 한 단계가 실패해도 나머지는 끝까지 하고, 마지막에 예외로 알려요(공통 삭제 모듈이 오류로 기록). 빠진 단계도 오류', () => {
  const log = [];
  assert.throws(() => H.homeApplyReset({ removed: ['jg-ck2', 'jg-inputs'] }, fakeEnv(log, { blankFields: 'boom' })), (e) => {
    assert.match(e.message, /blankFields:boom/); assert.deepEqual(e.done, ['dropChecklist', 'markResultsStale', 'repaintChecklist']); assert.ok(e.plan.checklist); return true;
  });
  assert.deepEqual(log.map((x) => x[0]), ['dropChecklist', 'blankFields', 'markResultsStale', 'repaintChecklist'], '실패 뒤에도 계속');
  assert.throws(() => H.homeApplyReset({ removed: ['jg-ck2'] }, { repaintChecklist() {} }), /dropChecklist:missing/);
  assert.throws(() => H.homeApplyReset({ removed: ['jg-ck2'] }), /dropChecklist:missing.*repaintChecklist:missing/);
  assert.doesNotThrow(() => H.homeApplyReset({ removed: [] }), '할 일이 없으면 환경 없이도 통과');
});

test('homeApplyReset은 저장소에 접근하지 않아요(localStorage 어떤 접근도 예외)', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const trap = new Proxy({}, { get() { throw new Error('localStorage 접근 금지'); }, set() { throw new Error('localStorage 쓰기 금지'); } });
  Object.defineProperty(globalThis, 'localStorage', { value: trap, configurable: true, writable: true });
  try {
    const r = H.homeApplyReset({ removed: ['jg-ck2', 'jg-ck', 'jg-inputs', 'jg-score'], source: 'other-tab' }, fakeEnv());
    assert.equal(r.done.length, 4);
    assert.equal(H.homeClear(trap, 'all').error, 'deletion-is-int', "homeClear('all')도 저장소를 건드리지 않음");
  } finally { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; }
});

test('HOME_KEYS와 계획이 같은 키 집합을 써요', () => {
  const keys = H.HOME_KEYS.map((d) => d.key);
  const plan = H.homeResetPlan({ removed: keys });
  assert.ok(plan.checklist && plan.inputs && plan.score);
  for (const f of H.HOME_FORBIDDEN_IN_RESET) assert.equal(typeof f, 'string');
  for (const must of ['saveInputs', 'calcLoan', 'calcMoney', 'calcScore', 'ckSave']) assert.ok(H.HOME_FORBIDDEN_IN_RESET.includes(must), must);
});

// ---- index.html 정적 지킴이: 훅이 화면에 연결되면(슬롯 승인 뒤) 이 두 가지를 어기지 못해요. 지금은 연결 전이라 통과해요. ----
function fnBody(src, name) {
  const i = src.search(new RegExp('function\\s+' + name + '\\s*\\('));
  if (i < 0) return null;
  const open = src.indexOf('{', i);
  let d = 0;
  for (let k = open; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(open, k + 1); }
  return null;
}
test('정적: 초기화 훅 본문은 계산·저장 함수를 부르지 않아요(연결 전이면 건너뜀)', () => {
  const body = fnBody(html, 'homeResetHook');
  if (body === null) return;   // 아직 연결 전
  for (const bad of H.HOME_FORBIDDEN_IN_RESET) assert.ok(!new RegExp('\\b' + bad.replace('.', '\\.') + '\\b').test(body), 'homeResetHook이 ' + bad + '를 부름');
  assert.ok(/homeApplyReset/.test(body), 'HC.homeApplyReset을 써야 함');
});
test('정적: 저장소에 쓰는 homeResetState는 공통 삭제 모듈에 등록하지 않아요', () => {
  assert.ok(!/registerReset\(\s*['"]HOME['"]\s*,\s*homeResetState/.test(html), 'homeResetState를 registerReset에 등록하면 저장소를 다시 써요');
});

// ---- 공통 삭제 모듈(#22 lib/storage-core.js)과의 맞물림: 모듈이 있을 때만(병합 뒤) ----
function recStore(init = {}) {
  const m = new Map(Object.entries(init)); const log = [];
  return { log, m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { log.push(['set', k]); m.set(k, String(v)); }, removeItem: (k) => { log.push(['remove', k]); m.delete(k); },
    get length() { return m.size; }, key: (i) => [...m.keys()][i] };
}
const SC = hasSC ? require('../lib/storage-core.js') : null;
const sc = hasSC ? test : test.skip;

sc('storage-core: HOME 소유 키 목록이 HOME_KEYS와 같아요', () => {
  const mine = SC.KEYS.filter((d) => d.owner === 'HOME').map((d) => d.key).sort();
  assert.deepEqual(H.HOME_KEYS.map((d) => d.key).sort(), mine);
});
sc('storage-core: resetAll + HOME 훅 → 훅은 저장소에 쓰지 않고, 지운 키가 되살아나지 않아요', () => {
  const init = { 'jg-ck2': '{"schemaVersion":2}', 'jg-ck2.bak': 'x', 'jg-ck': '{}', 'jg-inputs': '{"buy":{}}', 'jg-score': '{}', 'jg-profile': '{"a":1}' };
  const st = recStore(init); const log = [];
  const hook = (ctx) => H.homeApplyReset(ctx, fakeEnv(log));
  const r = SC.resetAll(st, ['personal', 'record'], { hooks: { HOME: hook, INT() {} } });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.regenerated, []); assert.deepEqual(r.hooks.errors, []); assert.ok(r.hooks.called.includes('HOME'));
  assert.deepEqual(log.map((x) => x[0]), ['dropChecklist', 'blankFields', 'markResultsStale', 'repaintChecklist']);
  const hookWrites = st.log.filter((x) => x[0] === 'set');
  assert.deepEqual(hookWrites, [], '훅(과 삭제 전체)이 저장소에 쓴 것 없음');
  for (const k of ['jg-ck2', 'jg-ck2.bak', 'jg-ck', 'jg-inputs', 'jg-score']) assert.equal(st.getItem(k), null, k);
});
sc('storage-core: 저장소에 다시 쓰는 훅은 regenerated로 잡혀요(공통 검사가 실제로 동작)', () => {
  const st = recStore({ 'jg-ck2': '{"schemaVersion":2}', 'jg-inputs': '{}' });
  const bad = () => { st.setItem('jg-ck2', '{"schemaVersion":2}'); };
  const r = SC.resetAll(st, ['personal', 'record'], { hooks: { HOME: bad } });
  assert.equal(r.ok, false); assert.deepEqual(r.regenerated, ['jg-ck2']);
});
sc('storage-core: 훅이 예외를 던지면 오류로 기록돼요(HOME 단계 실패가 조용히 묻히지 않음)', () => {
  const st = recStore({ 'jg-ck2': '{}' });
  const r = SC.resetAll(st, ['record'], { hooks: { HOME: (ctx) => H.homeApplyReset(ctx, fakeEnv([], { repaintChecklist: 'paint' })) } });
  assert.equal(r.ok, false); assert.match(r.hooks.errors.join(), /HOME:.*repaintChecklist:paint/);
});
sc('storage-core: 다른 탭 삭제(storage 이벤트)도 같은 훅이 불려요(source other-tab)', () => {
  const seen = [];
  const hooks = { HOME: (ctx) => { seen.push(ctx); H.homeApplyReset(ctx, fakeEnv()); } };
  SC.onStorageEvent({ key: 'jg-ck2', newValue: null }, hooks);
  SC.onStorageEvent({ key: 'jg-inputs', newValue: null }, hooks);
  SC.onStorageEvent({ key: 'jg-ck2', newValue: '{"x":1}' }, hooks);      // 쓰기 이벤트는 무시
  SC.onStorageEvent({ key: 'jg-profile', newValue: null }, hooks);        // INT 키는 HOME 훅 아님
  assert.deepEqual(seen.map((c) => [c.removed.join(), c.source]), [['jg-ck2', 'other-tab'], ['jg-inputs', 'other-tab']]);
  const all = []; SC.onStorageEvent({ key: null }, { HOME: (c) => { all.push(c.removed.slice().sort().join()); } });
  assert.deepEqual(all, [H.HOME_KEYS.map((d) => d.key).sort().join()]);
});
