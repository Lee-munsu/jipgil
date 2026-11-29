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
const FULL = { 'jg-profile': '{"inc":6000}', 'jg-inputs': '{}', 'jg-score': '{}', 'jg-ck': '{"0":true}', 'jg-ck2': '{"schemaVersion":2}', 'jg-aurate': '{}',
  'jg-mode': 'easy', 'jg-theme': 'dark', 'jg-fold': '{}', 'other-site': 'keep', 'jg-test-init': '1' };

test('기본 삭제: 개인 정보·기록만 지우고 화면 설정과 다른 키는 남겨요', () => {
  const st = mem(FULL);
  const r = S.clearKeys(st);
  assert.equal(r.ok, true);
  assert.deepEqual(r.removed.sort(), ['jg-aurate', 'jg-ck', 'jg-ck2', 'jg-inputs', 'jg-profile', 'jg-score']);
  for (const k of ['jg-mode', 'jg-theme', 'jg-fold', 'other-site']) assert.notEqual(st.getItem(k), null, k);
});

test('설정까지 모두 지우기, 알 수 없는 종류는 거부', () => {
  const st = mem(FULL);
  assert.equal(S.clearKeys(st, ['personal', 'record', 'setting']).removed.length, 9);
  assert.equal(st.getItem('other-site'), 'keep');                 // 등록되지 않은 키는 절대 안 지움
  assert.equal(S.clearKeys(mem(FULL), ['all']).ok, false);
});

test('지운 뒤 다시 읽어 확인: 지워지지 않거나 오류가 나면 실패 목록', () => {
  const r = S.clearKeys(mem(FULL, { sticky: ['jg-profile'] }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.failed, ['jg-profile']);
  const t = S.clearKeys(mem(FULL, { removeThrows: true }));
  assert.equal(t.ok, false);
  assert.equal(t.failed.length, 6);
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

test('키 목록이 CODE-OWNERSHIP 문서 표와 같아요', () => {
  let doc = '';
  try { doc = readFileSync(new URL('../docs/CODE-OWNERSHIP.md', import.meta.url), 'utf8'); } catch (e) { return; }   // 문서가 없는 가지에서는 건너뜀
  for (const d of S.KEYS) assert.ok(doc.includes('`' + d.key + '`'), d.key + ' 문서에 없음');
});
