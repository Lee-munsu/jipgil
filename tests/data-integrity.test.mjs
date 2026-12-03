// 자료 파일(data/*.json)과 index.html 스크립트의 기본 무결성 검사.
// 외부 네트워크를 쓰지 않아요. 실행: node --test tests/*.test.mjs
// 목적: "파일 하나가 깨져서 사이트 전체가 안 열리는" 종류의 사고를 병합 전에 막기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const html = read('index.html');

test('data/ 아래 모든 JSON 파일이 올바른 JSON이에요', () => {
  const files = [];
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.json')) files.push(p);
  });
  walk('data');
  assert.ok(files.length >= 10, 'JSON 파일 수가 너무 적어요: ' + files.length);
  for (const f of files) assert.doesNotThrow(() => json(f), f + ' JSON 오류');
});

test('index.html 안의 스크립트가 문법 오류 없이 읽혀요', () => {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 1);
  // 실행하지 않고 컴파일만 해요(문법 검사).
  scripts.forEach((s, i) => assert.doesNotThrow(() => new vm.Script(s, { filename: 'index.html#script' + i })));
});

test('index.html이 불러오는 로컬 스크립트·자료 파일이 모두 있어요', () => {
  for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
    if (/^https?:/.test(m[1])) continue;
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), '없는 스크립트: ' + m[1]);
  }
  // 시작할 때 Promise.all로 한꺼번에 불러오는 목록: 하나라도 없으면 첫 화면이 멈춰요.
  const list = html.match(/Promise\.all\(\[([^\]]+)\]\.map\(n=>fetch\('data\/'/);
  assert.ok(list, '자료 불러오기 목록(Promise.all)을 찾지 못했어요');
  const names = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 5);
  for (const n of names) assert.ok(fs.existsSync(path.join(ROOT, 'data', n + '.json')), '없는 자료: data/' + n + '.json');
  // 필요할 때 따로 불러오는 파일
  for (const m of html.matchAll(/fetch\('(data\/[a-z0-9_/-]+\.json)'\)/g)) {
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), '없는 자료: ' + m[1]);
  }
});

test('출처 id: 자료와 화면이 가리키는 출처가 모두 있어요', () => {
  const ids = new Set(json('data/sources.json').sources.map((s) => s.id));
  const dupCheck = json('data/sources.json').sources.map((s) => s.id);
  assert.equal(dupCheck.length, ids.size, 'sources.json에 같은 id가 두 번 있어요');
  // 화면 시작 코드가 sources를 합치는 파일들(객체 형식이어야 해요)
  for (const f of ['prices', 'fraud', 'regions', 'loanrules', 'invest', 'zones/index']) {
    const s = json('data/' + f + '.json').sources;
    assert.ok(s && typeof s === 'object' && !Array.isArray(s), 'data/' + f + '.json sources는 {id: {...}} 형식이어야 해요');
    for (const [k, v] of Object.entries(s)) {
      ids.add(k);
      assert.ok(v.url && /^https?:\/\//.test(v.url), f + ' 출처 ' + k + ' 주소 없음');
      assert.ok(v.tier === 1 || v.tier === 2, f + ' 출처 ' + k + ' tier는 1 또는 2');
    }
  }
  const missing = [];
  const walk = (f, o) => {
    if (Array.isArray(o)) return o.forEach((v) => walk(f, v));
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'src' || k === 'srcs') [].concat(v).forEach((r) => { if (typeof r === 'string' && !ids.has(r)) missing.push(f + ':' + r); });
      if (k !== 'sources') walk(f, v);
    }
  };
  for (const f of fs.readdirSync(path.join(ROOT, 'data')).filter((x) => x.endsWith('.json'))) walk(f, json('data/' + f));
  // 화면 코드에 직접 적은 출처 목록: srcHtml(['a','b'])
  for (const m of html.matchAll(/srcHtml\(\[\s*('[^']+'(?:\s*,\s*'[^']+')*)\s*\]\)/g)) {
    for (const r of m[1].matchAll(/'([^']+)'/g)) if (!ids.has(r[1])) missing.push('index.html:' + r[1]);
  }
  assert.deepEqual(missing, [], '없는 출처 id (화면에서 출처가 조용히 빠져요)');
});

test('지역: 시군구 코드는 5자리 숫자 또는 null이에요', () => {
  const R = json('data/regions.json').regions;
  for (const [sido, list] of Object.entries(R)) {
    assert.ok(Array.isArray(list) && list.length, sido);
    for (const d of list) {
      assert.ok(d.name, sido + ' 이름 없음');
      assert.ok(d.code === null || /^\d{5}$/.test(d.code), sido + ' ' + d.name + ' 코드 ' + d.code);
      assert.equal(typeof d.regulated, 'boolean', sido + ' ' + d.name + ' regulated');
    }
  }
});

test('주간 시세: 변동률은 숫자 또는 null, 범위 -10%~10%', () => {
  const P = json('data/prices.json');
  for (const part of [P.sido, P.seoulGu]) {
    for (const k of ['sale', 'jeonse']) {
      for (const [name, v] of Object.entries(part[k] || {})) {
        assert.ok(v === null || (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10), k + ' ' + name + ' = ' + v);
      }
    }
  }
});

test('시세 지도: 지도 모양이 있고 시세 자료의 지역 이름과 맞아요', () => {
  const M = json('data/pricemap.json');
  const P = json('data/prices.json');
  for (const key of ['sido', 'seoul']) {
    assert.match(M[key].vb, /^0 0 \d+ \d+$/);
    const areas = Object.entries(M[key].areas);
    assert.ok(areas.length >= (key === 'sido' ? 15 : 25), key + ' 지역 수 ' + areas.length);
    for (const [n, a] of areas) {
      assert.match(a.d, /^M[\d.]+ [\d.]+L/, key + ' ' + n + ' 경로');
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y), key + ' ' + n + ' 이름 위치');
    }
  }
  const unknown = (vals, map) => Object.keys(vals || {}).filter((n) => !(n in map.areas));
  assert.deepEqual(unknown(P.sido.sale, M.sido), [], '지도에 없는 시도 이름(매매)');
  assert.deepEqual(unknown(P.sido.jeonse, M.sido), [], '지도에 없는 시도 이름(전세)');
  assert.deepEqual(unknown(P.seoulGu.sale, M.seoul), [], '지도에 없는 서울 구 이름(매매)');
  assert.deepEqual(unknown(P.seoulGu.jeonse, M.seoul), [], '지도에 없는 서울 구 이름(전세)');
});

test('구역 지도: 목록의 시도 파일이 모두 있고 구역 수가 맞아요', () => {
  const I = json('data/zones/index.json');
  assert.ok(I.asOf, '기준일(asOf) 없음');
  assert.ok(I.sido.length >= 10);
  for (const s of I.sido) {
    const f = 'data/zones/' + s.f + '.json';
    assert.ok(fs.existsSync(path.join(ROOT, f)), '없는 파일 ' + f);
    const Z = json(f);
    assert.ok(Array.isArray(Z.zones), f + ' zones');
    assert.ok(Z.gus && typeof Z.gus === 'object', f + ' gus');
    for (const [g, n] of s.gus) assert.ok(Number.isInteger(n) && n >= 0, s.n + ' ' + g + ' 구역 수 ' + n);
  }
});

test('실거래가 서버 주소는 https이고 키가 들어 있지 않아요', () => {
  const C = json('data/config.json');
  assert.match(C.apiBase, /^https:\/\/[a-z0-9.-]+\/?$/);
  assert.doesNotMatch(read('data/config.json'), /serviceKey|KakaoAK|api[_-]?key/i);
});
