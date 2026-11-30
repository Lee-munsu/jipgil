/* 집길 이 기기 저장값 관리 (CT-013 개인정보 삭제 공통 기능 설계 — 순수 모듈, 화면 연결 전)
 * 브라우저: window.JGStorage, Node: require('./lib/storage-core.js'). 저장소(localStorage 등)는 인자로 받아요.
 * 원칙: 등록된 키만 다뤄요(다른 사이트·다른 키는 건드리지 않음, localStorage.clear() 금지).
 */
(function (root) {
  'use strict';
  // 키 목록(docs/CODE-OWNERSHIP.md 2-3절과 같아야 해요). kind: personal(개인 재무·답변) · record(체크·기록) · setting(화면 설정)
  var KEYS = [
    { key: 'jg-profile', owner: 'INT', kind: 'personal', label: '답한 조건(지역·소득·자산·가족 등)' },
    { key: 'jg-inputs', owner: 'HOME', kind: 'personal', label: '계산기에 넣은 금액' },
    { key: 'jg-score', owner: 'HOME', kind: 'personal', label: '청약 가점 입력' },
    { key: 'jg-ck', owner: 'HOME', kind: 'record', label: '계약 전 체크(예전 형식)' },
    { key: 'jg-ck2', owner: 'HOME', kind: 'record', label: '계약 전 체크(지난 계약 보관 포함)' },
    { key: 'jg-ck2.bak', owner: 'HOME', kind: 'record', label: '계약 전 체크 백업(손상된 원본 1회 보관, PR #21)' },
    { key: 'jg-aurate', owner: 'AUC', kind: 'record', label: '내가 저장한 낙찰가율' },
    { key: 'jg-mode', owner: 'INT', kind: 'setting', label: '쉽게/자세히 보기' },
    { key: 'jg-theme', owner: 'INT', kind: 'setting', label: '밝은/어두운 화면' },
    { key: 'jg-fold', owner: 'INT', kind: 'setting', label: '접기 상태' }
  ];
  // saved(관심 물건·지역, R2·R6 예정)는 기본 삭제에서 빼고 따로 고르게 해요(DESIGN_SYSTEM). 지금 키 없음.
  var KINDS = ['personal', 'record', 'setting', 'saved'];
  var REGISTRY_VERSION = 2;   // 키 목록이 바뀌면 올려요(1: CT-013, 2: CT-021 jg-ck2.bak·초기화 훅)
  var AREAS = ['INT', 'HOME', 'AUC', 'REDEV', 'MAP'];
  var HOOKS = {};
  function ownerOf(k) { for (var i = 0; i < KEYS.length; i++) if (KEYS[i].key === k) return KEYS[i].owner; return null; }

  function get(store, k) { try { return store.getItem(k); } catch (e) { return null; } }

  // 지금 이 기기에 남아 있는 집길 저장값 목록(값은 돌려주지 않고 크기만 — 화면에 개인정보를 다시 보여주지 않게)
  function inventory(store) {
    return KEYS.map(function (d) { var v = get(store, d.key); return { key: d.key, kind: d.kind, label: d.label, present: v !== null, bytes: v === null ? 0 : String(v).length }; });
  }

  // kinds에 속한 키를 지워요. 기본은 personal+record(설정은 남김). 지운 뒤 다시 읽어 확인하고 실패 목록을 돌려줘요.
  function clearKeys(store, kinds) {
    kinds = kinds && kinds.length ? kinds : ['personal', 'record'];
    var bad = kinds.filter(function (k) { return KINDS.indexOf(k) < 0; });
    if (bad.length) return { ok: false, removed: [], failed: [], error: 'unknown-kind:' + bad.join(',') };
    var removed = [], failed = [];
    KEYS.filter(function (d) { return kinds.indexOf(d.kind) >= 0; }).forEach(function (d) {
      if (get(store, d.key) === null) return;
      try { store.removeItem(d.key); } catch (e) { /* 아래에서 확인 */ }
      if (get(store, d.key) === null) removed.push(d.key); else failed.push(d.key);
    });
    return { ok: failed.length === 0, removed: removed, failed: failed };
  }

  // 등록되지 않은 jg- 키(새 기능이 목록에 안 올린 키)를 찾아요 — 테스트·점검용.
  function unregistered(store) {
    var out = [], n = 0;
    try { n = store.length; } catch (e) { return out; }
    for (var i = 0; i < n; i++) { var k = null; try { k = store.key(i); } catch (e) { /* 무시 */ }
      if (k && /^jg-/.test(k) && !KEYS.some(function (d) { return d.key === k; })) out.push(k); }
    return out;
  }

  // ---------- 분야별 초기화 훅 (CT-021) ----------
  // 각 개발실은 자기 화면의 '메모리 안 상태'(변수·입력칸·체크 표시)를 비우는 함수 하나를 등록해요.
  // 규칙: 동기 함수, 여러 번 불러도 같은 결과, 지워진 키를 다시 쓰지 않음(재생성 금지), 예외를 던져도 다른 분야는 계속.
  // ctx = { removed:[이 분야 키], kinds:[...], source:'this-tab'|'other-tab' }
  function registerReset(area, fn) {
    if (AREAS.indexOf(area) < 0) return { ok: false, error: 'unknown-area:' + area };
    if (typeof fn !== 'function') return { ok: false, error: 'not-function' };
    HOOKS[area] = fn; return { ok: true };
  }
  function runHooks(removed, kinds, source, hooks) {
    hooks = hooks || HOOKS;
    var by = {}, called = [], errors = [];
    removed.forEach(function (k) { var o = ownerOf(k); if (o) (by[o] = by[o] || []).push(k); });
    // INT 훅은 항상 마지막(공통 화면을 첫 화면으로 돌리는 일)
    Object.keys(by).sort(function (a, b) { return (a === 'INT') - (b === 'INT'); }).forEach(function (area) {
      var fn = hooks[area]; if (typeof fn !== 'function') return;
      try { fn({ removed: by[area], kinds: kinds, source: source }); called.push(area); } catch (e) { errors.push(area + ':' + (e && e.message || e)); }
    });
    var missing = Object.keys(by).filter(function (a) { return typeof hooks[a] !== 'function'; });
    return { called: called, missing: missing, errors: errors };
  }

  // 지우기 + 훅 + 재생성 확인을 한 번에. 반환 ok는 키 삭제·훅 오류·재생성이 모두 없을 때만 true.
  function resetAll(store, kinds, opts) {
    opts = opts || {};
    var c = clearKeys(store, kinds);
    if (c.error) return { ok: false, error: c.error, removed: [], failed: [], hooks: { called: [], missing: [], errors: [] }, regenerated: [] };
    var h = runHooks(c.removed, kinds && kinds.length ? kinds : ['personal', 'record'], 'this-tab', opts.hooks);
    var regen = c.removed.filter(function (k) { return get(store, k) !== null; });   // 훅이 다시 써 버렸는지
    return { ok: c.ok && !h.errors.length && !regen.length, removed: c.removed, failed: c.failed, hooks: h, regenerated: regen };
  }

  // 다른 탭에서 지웠을 때: window 'storage' 이벤트(e.key, e.newValue)를 받아 해당 분야 훅만 불러요.
  // key===null 은 다른 코드가 localStorage.clear()를 부른 경우 → 모든 분야 훅.
  function onStorageEvent(e, hooks) {
    if (!e) return { called: [], missing: [], errors: [] };
    if (e.key === null) return runHooks(KEYS.map(function (d) { return d.key; }), KINDS.slice(), 'other-tab', hooks);
    if (e.newValue !== null || !ownerOf(e.key)) return { called: [], missing: [], errors: [] };
    return runHooks([e.key], [], 'other-tab', hooks);
  }

  // 구버전 탭(초기화 훅이 없는 예전 코드가 열린 탭)이 지운 키를 다시 쓰는지 나중에 다시 봐요.
  // 화면은 지운 직후·몇 초 뒤·다른 탭 storage 이벤트 때 불러요. 값은 돌려주지 않아요(로그에 개인정보 노출 금지).
  function recheck(store, removed) {
    var back = (removed || []).filter(function (k) { return get(store, k) !== null; });
    return { ok: back.length === 0, regenerated: back, owners: back.map(ownerOf) };
  }

  var api = { recheck: recheck, KEYS: KEYS, KINDS: KINDS, AREAS: AREAS, REGISTRY_VERSION: REGISTRY_VERSION, ownerOf: ownerOf, inventory: inventory, clearKeys: clearKeys, unregistered: unregistered,
    registerReset: registerReset, runHooks: runHooks, resetAll: resetAll, onStorageEvent: onStorageEvent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.JGStorage = api;
})(typeof self !== 'undefined' ? self : this);
