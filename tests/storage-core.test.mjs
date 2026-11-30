// CT-013 개인정보 삭제 공통 기능 — 순수 모듈 시험. 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../lib/storage-core.js');

// localStorage 흉내(실패 상황도 만들 수 있게)
function mem(init = {}, opts = {}) {
  const m = new Map(Object.entries(init));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (opts.readFail ? (() => { throw new Error('denied'); })() : (m.has(k) ? m.get(k) : null)),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => { if (opts.sticky && opts.sticky.includes(k)) return; if (opts.removeThrows) throw new Error('quota'); m.delete(k); },
    _m: m };
}
const FULL = { 'jg-profile': '{"inc":6000}', 'jg-inputs': '{}', 'jg-score': '{}', 'jg-ck': '{"0":true}', 'jg-ck2': '{"schemaVersion":2}', 'jg-ck2.bak': '{}', 'jg-aurate': '{}',
  'jg-mode': 'easy', 'jg-theme': 'dark', 'jg-fold': '{}', 'other-site': 'keep', 'jg-test-init': '1' };

test('기본 삭제: 개인 정보·기록만 지우고 화면 설정과 다른 키는 남겨요', () => {
  const st = mem(FULL);
  const r = S.clearKeys(st);
  assert.equal(r.ok, true);
  assert.deepEqual(r.removed.sort(), ['jg-aurate', 'jg-ck', 'jg-ck2', 'jg-ck2.bak', 'jg-inputs', 'jg-profile', 'jg-score']);
  for (const k of ['jg-mode', 'jg-theme', 'jg-fold', 'other-site']) assert.notEqual(st.getItem(k), null, k);
});

test('설정까지 모두 지우기, 알 수 없는 종류는 거부', () => {
  const st = mem(FULL);
  assert.equal(S.clearKeys(st, ['personal', 'record', 'setting']).removed.length, 10);
  assert.equal(st.getItem('other-site'), 'keep');                 // 등록되지 않은 키는 절대 안 지움
  assert.equal(S.clearKeys(mem(FULL), ['all']).ok, false);
});

test('지운 뒤 다시 읽어 확인: 지워지지 않거나 오류가 나면 실패 목록', () => {
  const r = S.clearKeys(mem(FULL, { sticky: ['jg-profile'] }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.failed, ['jg-profile']);
  const t = S.clearKeys(mem(FULL, { removeThrows: true }));
  assert.equal(t.ok, false);
  assert.equal(t.failed.length, 7);
  assert.equal(S.clearKeys(mem({})).removed.length, 0);           // 없으면 할 일 없음
});

test('목록은 값 없이 있음/크기만 돌려줘요(개인정보를 다시 보여주지 않음)', () => {
  const inv = S.inventory(mem(FULL));
  assert.equal(inv.length, S.KEYS.length);
  assert.ok(inv.every((x) => !('value' in x)));
  assert.equal(inv.find((x) => x.key === 'jg-profile').bytes, 12);
  assert.equal(S.inventory(mem({}, { readFail: true })).filter((x) => x.present).length, 0);   // 읽기 막힘(사생활 보호 모드)도 오류 없이
});

test('등록 안 된 jg- 키 찾기(새 저장 키는 목록에 먼저 올려야 해요)', () => {
  assert.deepEqual(S.unregistered(mem(FULL)), ['jg-test-init']);
  assert.deepEqual(S.unregistered(mem({ a: 1 })), []);
});

// 키 목록 ↔ 이 PR의 문서(docs/DEV-ENV-CT013.md 3-1 표) 양방향 대조. 문서는 이 PR에 있으므로 건너뛰지 않아요(QA-004 P2: 예전 시험은 문서가 없어 아무것도 확인 못 하고 통과).
test('키 목록과 DEV-ENV 문서 표가 양방향으로 같아요(종류까지)', () => {
  const doc = readFileSync(new URL('../docs/DEV-ENV-CT013.md', import.meta.url), 'utf8');
  const sec = doc.slice(doc.indexOf('### 3-1.'), doc.indexOf('### 3-2.'));
  const kindOf = { '개인(personal)': 'personal', '기록(record)': 'record', '설정(setting)': 'setting' };
  const fromDoc = {};
  for (const line of sec.split('\n')) {
    const m = line.match(/^\|\s*(개인\(personal\)|기록\(record\)|설정\(setting\))\s*\|(.*?)\|/);
    if (m) for (const k of m[2].match(/`jg-[a-z0-9.]+`/g) || []) fromDoc[k.slice(1, -1)] = kindOf[m[1]];
  }
  assert.ok(Object.keys(fromDoc).length >= 10, '문서 표를 읽지 못함: ' + Object.keys(fromDoc).length);
  const fromCode = Object.fromEntries(S.KEYS.map((d) => [d.key, d.kind]));
  assert.deepEqual(fromDoc, fromCode);
});

// ---------- CT-045-R1 (QA-004 P1·P3): 읽기/삭제/재확인 실패는 성공이 아니에요 ----------
test('읽기 예외: 값이 남아 있어도 ok:true가 되지 않아요(unreadable)', () => {
  const st = mem(FULL, { readFail: true });
  const r = S.clearKeys(st);
  assert.equal(r.ok, false);
  assert.deepEqual(r.removed, []);
  // 읽기가 막히면 어떤 키도 '지웠다'고 하지 않고, 처음부터 없는 키로 보고 건너뛰지도 않아요(기록 7개 전부 unreadable)
  assert.equal(r.unreadable.length, 7);
  // 지우기까지 막힌 저장소(값이 그대로 남음)에서도 같은 결과
  const stuck = mem(FULL, { readFail: true, sticky: S.KEYS.map((d) => d.key) });
  const r2 = S.clearKeys(stuck);
  assert.equal(r2.ok, false); assert.equal(r2.unreadable.length, 7);
  assert.ok(stuck._m.has('jg-profile') && stuck._m.has('jg-ck2'));
});

test('읽기는 되는데 지운 뒤 확인만 실패/지우기 예외: failed·unreadable 구분', () => {
  let n = 0;
  const flaky = mem(FULL); const orig = flaky.getItem;
  flaky.getItem = (k) => { if (k === 'jg-profile' && ++n >= 2) throw new Error('denied'); return orig(k); };   // 첫 읽기 성공, 확인 읽기 실패
  const r = S.clearKeys(flaky);
  assert.equal(r.ok, false);
  assert.deepEqual(r.unreadable, ['jg-profile']);
  assert.ok(!r.removed.includes('jg-profile'));
  assert.equal(S.clearKeys(mem(FULL, { removeThrows: true })).failed.length, 7);
});

test('저장소 없음·이상한 인자는 ok:false, 빈 종류 목록은 거부(P3)', () => {
  for (const bad of [null, undefined, {}, { getItem() {} }, 'x']) assert.deepEqual(S.clearKeys(bad), { ok: false, removed: [], failed: [], unreadable: [], error: 'no-store' });
  const st = mem(FULL);
  assert.equal(S.clearKeys(st, []).error, 'empty-kinds');
  assert.equal(S.clearKeys(st, 'personal').error, 'empty-kinds');   // 배열이 아님
  assert.equal(st.getItem('jg-profile'), '{"inc":6000}');           // 아무것도 안 지움
  assert.equal(S.clearKeys(st, undefined).ok, true);                // 인자 없음 = 기본(개인+기록)
});

test('resetAll·recheck·inventory도 읽기 실패를 성공으로 보지 않아요', () => {
  const st = mem(FULL, { readFail: true });
  const r = S.resetAll(st, null, { hooks: {} });
  assert.equal(r.ok, false); assert.equal(r.unreadable.length >= 7, true);
  assert.deepEqual(S.recheck(st, ['jg-ck2']), { ok: false, regenerated: [], unreadable: ['jg-ck2'], owners: [] });
  assert.equal(S.recheck(null, ['jg-ck2']).ok, false);
  const inv = S.inventory(st);
  assert.ok(inv.every((x) => x.readable === false && x.present === false));
  assert.ok(S.inventory(mem(FULL)).every((x) => x.readable === true));
  assert.equal(S.resetAll(mem(FULL), []).ok, false);                 // 빈 목록은 resetAll도 거부
});

// ---------- CT-021: 분야별 초기화 훅 ----------
const mkHooks = (log) => ({ HOME: (c) => log.push('HOME:' + c.removed.sort().join(',') + ':' + c.source), AUC: (c) => log.push('AUC:' + c.removed.join(',')), INT: (c) => log.push('INT:' + c.removed.join(',')) });

test('resetAll: 키 삭제 → 해당 분야 훅만, INT는 마지막', () => {
  const log = [], st = mem(FULL);
  const r = S.resetAll(st, null, { hooks: mkHooks(log) });
  assert.equal(r.ok, true);
  assert.deepEqual(log, ['HOME:jg-ck,jg-ck2,jg-ck2.bak,jg-inputs,jg-score:this-tab', 'AUC:jg-aurate', 'INT:jg-profile']);
  assert.deepEqual(r.hooks.missing, []);
  const log2 = []; S.resetAll(mem({ 'jg-aurate': '{}' }), null, { hooks: mkHooks(log2) });
  assert.deepEqual(log2, ['AUC:jg-aurate']);                          // 지운 키가 없는 분야는 부르지 않음
});

test('resetAll: 훅 예외는 다른 분야를 막지 않고 ok=false, 훅 없음은 missing으로 알림', () => {
  const log = [];
  const r = S.resetAll(mem(FULL), null, { hooks: { HOME: () => { throw new Error('x'); }, INT: () => log.push('INT') } });
  assert.equal(r.ok, false);
  assert.deepEqual(r.hooks.errors, ['HOME:x']);
  assert.deepEqual(r.hooks.missing, ['AUC']);
  assert.deepEqual(log, ['INT']);
});

test('resetAll: 훅이 지운 키를 다시 쓰면 regenerated로 잡아요', () => {
  const st = mem(FULL);
  const r = S.resetAll(st, null, { hooks: { HOME: () => st.setItem('jg-ck2', '{"schemaVersion":2}') } });
  assert.equal(r.ok, false);
  assert.deepEqual(r.regenerated, ['jg-ck2']);
});

test('다른 탭 삭제(storage 이벤트): 지워진 키의 분야 훅만, clear()면 전부, 값 변경·남의 키는 무시', () => {
  const log = [], h = mkHooks(log);
  S.onStorageEvent({ key: 'jg-ck2', newValue: null }, h);
  S.onStorageEvent({ key: 'jg-ck2', newValue: '{}' }, h);            // 값 변경은 삭제가 아님
  S.onStorageEvent({ key: 'other', newValue: null }, h);
  assert.deepEqual(log, ['HOME:jg-ck2:other-tab']);
  log.length = 0; S.onStorageEvent({ key: null }, h);
  assert.deepEqual(log.map((x) => x.split(':')[0]), ['HOME', 'AUC', 'INT']);
});

test('훅 등록 규칙과 키 목록 버전', () => {
  assert.equal(S.registerReset('HOME', () => {}).ok, true);
  assert.equal(S.registerReset('NOPE', () => {}).ok, false);
  assert.equal(S.registerReset('AUC', 'x').ok, false);
  assert.equal(S.REGISTRY_VERSION, 2);
  assert.equal(S.ownerOf('jg-ck2.bak'), 'HOME');
  for (const d of S.KEYS) assert.ok(S.AREAS.includes(d.owner) && S.KINDS.includes(d.kind), d.key);
  assert.equal(new Set(S.KEYS.map((d) => d.key)).size, S.KEYS.length);
});

test('구버전 탭 재생성 재확인(recheck): 값은 돌려주지 않고 키·분야만', () => {
  const st = mem(FULL);
  const r = S.resetAll(st);
  assert.equal(S.recheck(st, r.removed).ok, true);
  st.setItem('jg-ck2', '{"secret":"집주인 이름"}');                 // 예전 코드 탭이 다시 저장
  const c = S.recheck(st, r.removed);
  assert.deepEqual(c, { ok: false, regenerated: ['jg-ck2'], unreadable: [], owners: ['HOME'] });
  assert.ok(!JSON.stringify(c).includes('집주인'));
});

test('관심 저장(saved) 범주는 기본 삭제에서 빠져요', () => {
  assert.ok(S.KINDS.includes('saved'));
  assert.equal(S.clearKeys(mem(FULL), ['saved']).ok, true);         // 지금 등록 키 없음 → 지울 것 없음
  assert.ok(!S.KEYS.some((d) => d.kind === 'saved'));
});
