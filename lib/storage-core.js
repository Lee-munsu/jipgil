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
    { key: 'jg-ck2', owner: 'HOME', kind: 'record', label: '계약 전 체크' },
    { key: 'jg-aurate', owner: 'AUC', kind: 'record', label: '내가 저장한 낙찰가율' },
    { key: 'jg-mode', owner: 'INT', kind: 'setting', label: '쉽게/자세히 보기' },
    { key: 'jg-theme', owner: 'INT', kind: 'setting', label: '밝은/어두운 화면' },
    { key: 'jg-fold', owner: 'INT', kind: 'setting', label: '접기 상태' }
  ];
  var KINDS = ['personal', 'record', 'setting'];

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

  var api = { KEYS: KEYS, KINDS: KINDS, inventory: inventory, clearKeys: clearKeys, unregistered: unregistered };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.JGStorage = api;
})(typeof self !== 'undefined' ? self : this);
