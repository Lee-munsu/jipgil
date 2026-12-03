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
  // HOME-DEV-003: HOME-004 공식 근거로 확인 기준이 바뀐 4개만 rev 3, 나머지 바뀐 항목은 rev 2 유지
  const REV = { 'senior-debt': 3, 'ratio-senior': 2, 'seizure-trust': 3, 'tax-arrears': 3, 'return-guarantee': 3, 'movein-fixdate': 2 };
  for (const id of CHANGED) assert.equal(CK.find((c) => c[3] === id)[4], REV[id], id + ' rev');
  for (const id of SAME) assert.equal(CK.find((c) => c[3] === id)[4], 1, id + '는 그대로(rev 1)');
});

test('예전 기록(jg-ck 번호 기반)은 자동으로 "확인함"이 되지 않아요 — 같은 계약인지 모르니까', () => {
  const st = H.ckMigrate(null, ALL_OLD);
  const v = H.ckView(st, CK);
  assert.equal(v.done, 0);
  assert.equal(v.recheck, 7);                                      // 바뀐 6개 + 잔금일 당일 확인 1개는 "다시 확인"
  assert.deepEqual(v.resumable.sort(), SAME.filter((x) => x !== 'balance-day-registry').sort()); // 잔금일 확인은 제외, 3개만 이어 쓰기 후보
  assert.equal(Object.keys(st.legacy.items).length, 10);          // 이력은 보존
});

test('같은 계약이에요 → 안 바뀐 3개만 이어 쓰고, 잔금일 확인·바뀐 6개는 "다시 확인"으로 남아요', () => {
  const st = H.ckResume(H.ckMigrate(null, ALL_OLD), CK, T);
  const v = H.ckView(st, CK);
  assert.equal(v.done, 3);
  for (const id of ['owner', 'illegal-building', 'broker']) assert.ok(v.rows.find((r) => r.id === id).checked, id);
  for (const id of CHANGED) { const r = v.rows.find((x) => x.id === id); assert.ok(!r.checked && r.recheckWhy === 'changed', id); }
  const bd = v.rows.find((r) => r.id === 'balance-day-registry');
  assert.ok(!bd.checked && bd.recheckWhy === 'time', '잔금일 등기부는 승계 제외 → 잔금일 당일 다시 확인');
  assert.deepEqual(v.resumable, []);                              // 다시 묻지 않음
  assert.equal(v.recheck, 7);                                     // 결정 뒤에도 재확인 표시 유지(바뀐 6 + 잔금일 1)
  assert.equal(st.legacy.decision, 'same');
});

test('이어 쓴 항목: 실제 확인일은 모름(at=null), 이어 쓴 날은 migratedAt으로 분리, 다시 읽어도 출처 보존', () => {
  const st = H.ckResume(H.ckMigrate(null, ALL_OLD), CK, T);
  assert.deepEqual(st.items.owner, { checked: true, rev: 1, at: null, from: 'legacy', migratedAt: T });
  const back = H.ckParse(H.ckSerialize(st));
  assert.deepEqual(back.items.owner, st.items.owner);
  assert.equal(back.legacy.decision, 'same');
  assert.ok(H.ckView(back, CK).rows[0].inherited);
  // 사용자가 다시 체크하면 실제 확인일이 생기고 이전 표시는 사라져요
  const again = H.ckToggle(H.ckToggle(back, CK, 'owner', false, T), CK, 'owner', true, '2026-12-01');
  assert.deepEqual(again.items.owner, { checked: true, rev: 1, at: '2026-12-01' });
});

test('다른 계약이에요 → 하나도 이어 쓰지 않고, 이력은 남기되 표시에는 안 써요', () => {
  const st = H.ckDismissLegacy(H.ckMigrate(null, ALL_OLD), T);
  const v = H.ckView(st, CK);
  assert.equal(v.done, 0);
  assert.deepEqual(v.resumable, []);
  assert.equal(v.recheck, 0, '다른 계약의 기록이라 "다시 확인" 대신 그냥 미확인');
  assert.ok(st.legacy && st.legacy.used && st.legacy.decision === 'other');
  assert.equal(Object.keys(st.legacy.items).length, 10);
  assert.equal(H.ckResume(st, CK, T), st, '결정 뒤에는 이어 쓰기 안 됨');
});

test('명시적으로 해제한 항목은 이어 쓰기로 다시 확인되지 않아요', () => {
  let st = H.ckMigrate(null, ALL_OLD);
  st = H.ckToggle(st, CK, 'owner', true, T);
  st = H.ckToggle(st, CK, 'owner', false, T);                     // 사용자가 직접 해제
  st = H.ckToggle(st, CK, 'broker', false, T);                    // 체크 없이 해제 상태만 기록
  assert.deepEqual(H.ckView(st, CK).resumable, ['illegal-building']);
  const r = H.ckResume(st, CK, T);
  const v = H.ckView(r, CK);
  assert.equal(v.rows.find((x) => x.id === 'owner').checked, false);
  assert.equal(v.rows.find((x) => x.id === 'broker').checked, false);
  assert.equal(v.done, 1);
});

test('새 계약 시작: 지금 기록을 이전 계약 기록으로 옮기고 비워요(최근 3개), 예전 jg-ck도 이 계약엔 안 씀', () => {
  let st = H.ckResume(H.ckMigrate(null, ALL_OLD), CK, T);
  st = H.ckToggle(st, CK, 'tax-arrears', true, T);
  const n = H.ckNewContract(st, '2026-12-02');
  const v = H.ckView(n, CK);
  assert.equal(v.done, 0);
  assert.equal(v.recheck, 0);
  assert.deepEqual(v.resumable, []);
  assert.equal(n.archive.length, 1);
  assert.equal(n.archive[0].endedAt, '2026-12-02');
  assert.equal(n.archive[0].items['tax-arrears'].checked, true);
  assert.equal(n.legacy.decision, 'other');
  assert.equal(st.items['tax-arrears'].checked, true, '원본은 그대로');
  let m = n;
  for (let i = 0; i < 4; i++) m = H.ckNewContract(H.ckToggle(m, CK, 'owner', true, T), T);
  assert.equal(m.archive.length, 3);
  const back = H.ckParse(H.ckSerialize(m));
  assert.equal(back.archive.length, 3);
  assert.equal(H.ckView(back, CK).done, 0);
  // 아직 결정 안 한 예전 기록이 있을 때 새 계약 → 이어 쓰기 안내도 사라짐
  const fresh = H.ckNewContract(H.ckMigrate(null, ALL_OLD), T);
  assert.deepEqual(H.ckView(fresh, CK).resumable, []);
});

test('미래 schemaVersion: 읽기 전용, 예전 jg-ck를 다시 옮기지 않고 원본 덮어쓰기 금지', () => {
  const v3 = JSON.stringify({ schemaVersion: 3, items: { broker: { checked: true, rev: 5 } }, extra: 1 });
  assert.equal(H.ckInspect(v3).kind, 'future');
  const st = H.ckMigrate(v3, ALL_OLD);
  assert.equal(st.readOnly, 'future');
  assert.equal(st.legacy, null, 'legacy 재이전 금지');
  assert.equal(H.ckWritable(st), false);
  const t = H.ckToggle(st, CK, 'owner', true, T);                 // 화면에서는 체크 가능(메모리만)
  assert.equal(H.ckWritable(t), false);
  assert.equal(H.ckView(t, CK).readOnly, 'future');
  assert.equal(H.ckView(st, CK).done, 0);
});

test('손상된 v2: 예전 기록을 이력으로만 다시 읽고, 저장 전 백업 표시(recovered)', () => {
  const st = H.ckMigrate('{bad', ALL_OLD);
  assert.equal(st.recovered, 'corrupt');
  assert.equal(H.ckView(st, CK).done, 0);
  assert.ok(H.ckWritable(st));
  assert.ok(!('recovered' in JSON.parse(H.ckSerialize(st))), '표시 필드는 저장하지 않음');
  for (const k of ['{bad', '[]', '"x"', JSON.stringify({ schemaVersion: 1 }), JSON.stringify({ schemaVersion: 0 }), '{"schemaVersion":1e400,"items":{}}', JSON.stringify({ schemaVersion: 'abc' })]) assert.equal(H.ckInspect(k).kind, 'corrupt', k);
  assert.equal(H.ckInspect(null).kind, 'empty');
});

test('이전은 멱등: 여러 번 해도 같고, v2가 있으면 예전 기록을 다시 읽지 않아요', () => {
  const a = H.ckMigrate(null, ALL_OLD);
  const b = H.ckMigrate(JSON.stringify(a), ALL_OLD);
  assert.deepEqual(b, a);
  const used = H.ckResume(a, CK, T);
  const c = H.ckMigrate(JSON.stringify(used), ALL_OLD);           // 다른 탭·재로드: 예전 true가 되살아나지 않음
  assert.equal(H.ckView(c, CK).done, 3);
  assert.deepEqual(H.ckView(c, CK).resumable, []);
  // 체크를 해제한 뒤 다시 불러와도 예전 true로 돌아가지 않음
  const off = H.ckToggle(c, CK, 'owner', false, T);
  assert.equal(H.ckView(H.ckMigrate(JSON.stringify(off), ALL_OLD), CK).rows[0].checked, false);
});

test('체크·해제는 id와 현재 rev로 저장돼요', () => {
  let st = H.ckMigrate(null, null);
  st = H.ckToggle(st, CK, 'tax-arrears', true, T);
  assert.deepEqual(st.items['tax-arrears'], { checked: true, rev: 3, at: T });
  assert.equal(H.ckToggle(st, CK, 'owner', true, 'bad-date').items.owner.at, null, '날짜 형식이 아니면 at=null');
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
  for (const bad of ['{bad', 'null', '123', '[]', '"x"', JSON.stringify({ schemaVersion: 3, items: { owner: { checked: true, rev: 1 } } }), JSON.stringify({ schemaVersion: 2, items: { owner: { checked: true, rev: 1, at: 5, from: 'x' } }, legacy: { items: 1 } }).replace('"checked":true', '"checked":"y"'),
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

// ---------- HOME-DEV-003 ----------
test('새·변경·갱신 계약: 종류를 기록하고 모든 항목을 비워요(같은 집·집주인이어도 승계 없음)', () => {
  for (const kind of ['new', 'change', 'renewal']) {
    let st = H.ckResume(H.ckMigrate(null, ALL_OLD), CK, T);
    for (const c of CK) st = H.ckToggle(st, CK, c[3], true, T);
    assert.equal(H.ckView(st, CK).done, 10);
    const n = H.ckNewContract(st, '2026-12-03', kind);
    const v = H.ckView(n, CK);
    assert.equal(v.done, 0, kind); assert.equal(v.recheck, 0); assert.deepEqual(v.resumable, []);
    assert.deepEqual(v.contract, { kind, startedAt: '2026-12-03' });
    assert.deepEqual(H.ckParse(H.ckSerialize(n)).contract, n.contract);
  }
  assert.equal(H.ckContractLabel({ kind: 'renewal', startedAt: '2026-12-03' }), '지금 기록: 갱신(재계약) · 2026-12-03 시작');
  assert.equal(H.ckContractLabel(null), '');
  const x = H.ckNewContract(H.ckMigrate(null, null), T, 'bogus');
  assert.equal(x.contract.kind, 'new', '모르는 종류는 새 계약으로');
  const y = H.ckNewContract(H.ckToggle(x, CK, 'owner', true, T), T, 'renewal');
  assert.equal(y.archive.at(-1).kind, 'new', '보관 기록에 이전 계약 종류');
});

test('cb08c62 형식(decision 없음): 이어 쓴 날짜를 실제 확인일로 쓰지 않고 null, 잔금일 확인은 다시 확인', () => {
  const old = { schemaVersion: 2, legacy: { from: 'jg-ck', used: true, items: Object.fromEntries(CK.map((c) => [c[3], { checked: true, rev: 1 }])) },
    items: { owner: { checked: true, rev: 1, at: '2026-11-29' }, 'balance-day-registry': { checked: true, rev: 1, at: '2026-11-29' },
      'tax-arrears': { checked: true, rev: 2, at: '2026-11-28' } } };
  const st = H.ckParse(JSON.stringify(old));
  assert.deepEqual(st.items.owner, { checked: true, rev: 1, at: null, from: 'legacy-unverified' }, '임의 날짜 만들지 않음');
  assert.equal(st.items['tax-arrears'].at, '2026-11-28', '예전 기록과 rev가 다르면 사용자가 직접 체크한 것 → 날짜 유지');
  const v = H.ckView(st, CK);
  const bd = v.rows.find((r) => r.id === 'balance-day-registry');
  assert.ok(!bd.checked && bd.recheckWhy === 'time');
  const ow = v.rows.find((r) => r.id === 'owner');
  assert.ok(ow.checked && ow.inherited && ow.dateUnknown);
  // 직접 다시 체크하면 실제 날짜가 생겨요
  const again = H.ckToggle(st, CK, 'balance-day-registry', true, '2026-12-05');
  assert.ok(H.ckView(again, CK).rows.find((r) => r.id === 'balance-day-registry').checked);
});

test('HOME-004 rev 3: rev 2로 체크한 기록은 "다시 확인", rev 2 그대로인 항목은 유지', () => {
  const v2 = { schemaVersion: 2, legacy: null, items: { 'senior-debt': { checked: true, rev: 2, at: T }, 'ratio-senior': { checked: true, rev: 2, at: T }, 'movein-fixdate': { checked: true, rev: 2, at: T } } };
  const v = H.ckView(H.ckParse(JSON.stringify(v2)), CK);
  const r = (id) => v.rows.find((x) => x.id === id);
  assert.ok(!r('senior-debt').checked && r('senior-debt').recheckWhy === 'changed');
  assert.ok(r('ratio-senior').checked && r('movein-fixdate').checked);
  assert.equal(v.done, 2);
});

function memStore(init = {}, opts = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (opts.failSet) throw new Error('quota'); m.set(k, String(v)); },
    removeItem: (k) => { if (opts.failRemove) return; m.delete(k); }, keys: () => [...m.keys()] };
}

test('homeClear: 계약 초기화만 해요. 전체 삭제는 INT(공통 삭제 모듈) 몫이라 거부하고 저장소를 건드리지 않아요', () => {
  const st = H.ckToggle(H.ckMigrate(null, null), CK, 'owner', true, T);
  const init = { 'jg-ck2': H.ckSerialize(st), 'jg-ck2.bak': '{bad', 'jg-ck': ALL_OLD, 'jg-inputs': '{"buy":{}}', 'jg-score': '{}', 'jg-profile': '{"goal":"jeonse"}', 'jg-theme': 'dark', other: 'x' };
  const s1 = memStore(init);
  const c = H.homeClear(s1, 'contract', T);
  assert.ok(c.ok);
  const after = H.ckParse(s1.getItem('jg-ck2'));
  assert.equal(H.ckView(after, CK).done, 0);
  assert.equal(after.archive.length, 1);
  for (const k of ['jg-ck2.bak', 'jg-ck', 'jg-inputs', 'jg-score', 'jg-profile']) assert.equal(s1.getItem(k), init[k], '계약 초기화는 ' + k + ' 유지');
  const before = JSON.stringify(s1.keys().sort().map((k) => [k, s1.getItem(k)]));
  const a = H.homeClear(s1, 'all');
  assert.equal(a.ok, false); assert.equal(a.error, 'deletion-is-int'); assert.deepEqual(a.removed, []);
  assert.equal(JSON.stringify(s1.keys().sort().map((k) => [k, s1.getItem(k)])), before, "'all'은 아무것도 지우지 않음");
  assert.equal(H.homeClear(s1, 'x').error, 'unknown-scope');
});

test('homeClear: 미래 버전은 계약 초기화 거부(원본 보호) · 저장 실패는 목록으로', () => {
  const V3 = JSON.stringify({ schemaVersion: 3, items: {} });
  const s = memStore({ 'jg-ck2': V3 });
  const c = H.homeClear(s, 'contract', T);
  assert.equal(c.ok, false); assert.equal(c.error, 'future-schema'); assert.equal(s.getItem('jg-ck2'), V3);
  const w = memStore({}, { failSet: true });
  assert.equal(H.homeClear(w, 'contract', T).ok, false);
  const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(H.homeClear(blocked, 'contract', T).ok, false, '저장소가 막혀 있으면 실패로 보고, 예외는 밖으로 안 던짐');
});

test('HOME_KEYS: HOME 소유 키 목록(storage-core 등록과 대조용)', () => {
  assert.deepEqual(H.HOME_KEYS.map((d) => d.key), ['jg-ck2', 'jg-ck2.bak', 'jg-ck', 'jg-inputs', 'jg-score']);
  for (const d of H.HOME_KEYS) assert.ok(['personal', 'record'].includes(d.kind) && d.label);
});

// ---------- HOME-DEV-005 ----------
test('cb08c62 "다른 집이에요" 기록 → 새 코드에서 사용자가 한 체크는 새로고침을 몇 번 해도 그대로(이어 쓴 기록으로 바뀌지 않음)', () => {
  const legacyItems = Object.fromEntries(CK.map((c) => [c[3], { checked: true, rev: 1 }]));
  const dismissed = { schemaVersion: 2, legacy: { from: 'jg-ck', used: true, items: legacyItems }, items: {} };
  let st = H.ckParse(JSON.stringify(dismissed));
  assert.equal(st.legacy.decision, 'other', '이어 쓴 항목이 없으면 다른 계약으로 판정');
  st = H.ckToggle(st, CK, 'owner', true, '2026-12-01');
  st = H.ckToggle(st, CK, 'balance-day-registry', true, '2026-12-05');
  for (let i = 0; i < 3; i++) st = H.ckParse(H.ckSerialize(st));       // 새로고침 3번
  assert.deepEqual(st.items.owner, { checked: true, rev: 1, at: '2026-12-01' });
  assert.deepEqual(st.items['balance-day-registry'], { checked: true, rev: 1, at: '2026-12-05' });
  const v = H.ckView(st, CK);
  const bd = v.rows.find((r) => r.id === 'balance-day-registry');
  assert.ok(bd.checked && !bd.recheck && !bd.inherited, '잔금일 당일 직접 확인은 유지');
  assert.ok(!v.rows.find((r) => r.id === 'owner').inherited && !v.rows.find((r) => r.id === 'owner').dateUnknown);
});

test('cb08c62 "이어 쓰기" 기록 → 한 번만 이어 쓴 기록으로 판정하고(decision same), 그 뒤 직접 한 체크는 안 건드려요', () => {
  const legacyItems = Object.fromEntries(CK.map((c) => [c[3], { checked: true, rev: 1 }]));
  const resumed = { schemaVersion: 2, legacy: { from: 'jg-ck', used: true, items: legacyItems },
    items: { owner: { checked: true, rev: 1, at: '2026-11-29' }, broker: { checked: true, rev: 1, at: '2026-11-29' } } };
  let st = H.ckParse(JSON.stringify(resumed));
  assert.equal(st.legacy.decision, 'same');
  assert.deepEqual(st.items.owner, { checked: true, rev: 1, at: null, from: 'legacy-unverified' });
  st = H.ckToggle(st, CK, 'illegal-building', true, '2026-12-02');      // 이어 쓰기와 같은 rev의 항목을 새로 직접 체크
  for (let i = 0; i < 3; i++) st = H.ckParse(H.ckSerialize(st));
  assert.deepEqual(st.items['illegal-building'], { checked: true, rev: 1, at: '2026-12-02' }, '직접 한 체크는 이어 쓴 기록으로 바뀌지 않음');
  assert.equal(st.items.owner.from, 'legacy-unverified');
  assert.equal(H.ckParse(H.ckSerialize(st)).legacy.decision, 'same', '판정 결과가 저장돼 다시 추정하지 않음');
});

test('계약이 이미 시작된 기록은 예전 기록을 이어 쓰기 후보로도 표시용으로도 빌려 쓰지 않아요', () => {
  const crafted = { schemaVersion: 2, items: {}, contract: { kind: 'renewal', startedAt: '2026-12-03' },
    legacy: { from: 'jg-ck', used: false, decision: null, items: Object.fromEntries(CK.map((c) => [c[3], { checked: true, rev: 1 }])) } };
  const v = H.ckView(H.ckParse(JSON.stringify(crafted)), CK);
  assert.deepEqual(v.resumable, []);
  assert.equal(v.recheck, 0);
  assert.equal(v.done, 0);
});

test('같은 계약 이어 쓰기는 사용자가 버튼을 눌러야만: 불러오기·체크·새 계약으로는 절대 자동 승계되지 않아요', () => {
  const st0 = H.ckMigrate(null, ALL_OLD);
  assert.equal(H.ckView(st0, CK).done, 0);
  let s = H.ckToggle(st0, CK, 'owner', true, T); s = H.ckToggle(s, CK, 'owner', false, T);
  assert.equal(H.ckView(H.ckParse(H.ckSerialize(s)), CK).done, 0);
  const n = H.ckNewContract(st0, T, 'change');
  assert.equal(H.ckView(H.ckParse(H.ckSerialize(n)), CK).done, 0);
  assert.equal(H.ckResume(n, CK, T), n, '새 계약 뒤에는 이어 쓰기 안 됨');
  assert.equal(Object.keys(H.ckResume(st0, CK, T).items).length, 3, '버튼(ckResume)을 불러야만 3개');
});

test('미래 schemaVersion: 3·"3"·3.5·2.0000001 모두 읽기 전용(덮어쓰기 금지), 무한대·문자·음수·0은 손상', () => {
  for (const sv of [3, '3', 3.5, 2.0000001, 99, '2.5']) {
    const raw = JSON.stringify({ schemaVersion: sv, items: { broker: { checked: true, rev: 9 } } });
    assert.equal(H.ckInspect(raw).kind, 'future', String(sv));
    const st = H.ckMigrate(raw, ALL_OLD);
    assert.equal(st.readOnly, 'future'); assert.equal(st.legacy, null); assert.equal(H.ckWritable(st), false);
    assert.equal(H.ckWritable(H.ckToggle(H.ckNewContract(st, T, 'new'), CK, 'owner', true, T)), false, '어떤 조작을 해도 읽기 전용 유지');
  }
  for (const raw of ['{"schemaVersion":1e400}', '{"schemaVersion":"abc"}', '{"schemaVersion":-1}', '{"schemaVersion":0}', '{"schemaVersion":"2"}', '{"schemaVersion":null}', '{}']) assert.equal(H.ckInspect(raw).kind, 'corrupt', raw);
});
