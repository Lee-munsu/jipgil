// 코드 소유권 검사 (CT-017 6번 S1 준비 · CT-021, INT)
// index.html 최상위 이름이 tools/ownership-map.json의 한 분야에 등록돼 있는지 봐요.
// 지금은 '경고 단계': 누락·중복은 진단으로만 보여요. JG_OWNERSHIP_STRICT=1 이면 실패(안정화 후 필수 검사 승인 시).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mainScript, topNames } from '../tools/top-names.mjs';

const MAP = JSON.parse(readFileSync(new URL('../tools/ownership-map.json', import.meta.url), 'utf8'));
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const AREAS = ['INT', 'HOME', 'AUC', 'REDEV', 'MAP'];

export function checkOwnership(names, map) {
  const owner = {}, multi = [];
  for (const [a, list] of Object.entries(map.areas)) for (const n of list) { if (owner[n]) multi.push(n + ':' + owner[n] + '+' + a); else owner[n] = a; }
  const seen = {}, dup = [];
  for (const n of names) { if (seen[n]) dup.push(n); seen[n] = 1; }
  return { missing: names.filter((n) => !owner[n]), declaredTwice: [...new Set(dup)], mappedTwice: multi, unused: Object.keys(owner).filter((n) => !seen[n]), owner };
}

test('이름 추출기: 문자열·템플릿·정규식·주석·중첩 블록을 건너뛰고 최상위만', () => {
  const js = `{
const a=1,b={x:'}',y:[1,2]},c=\`t \${'{'} \${ {k:1}.k }\`;
// function fake(){}
/* const fake2=1 */
const re=/[{}'"\`]+\\//g, d=x=>{const inner=1;return inner};
function f(){ const deep=1; function g(){} }
async function af(){}
let e
const h=typeof x/2;
if(a){ const inIf=1 }
document.addEventListener('click',e=>{ const ev=1 });
const s="function no(){}";
}`;
  assert.deepEqual(topNames(js), ['a', 'b', 'c', 're', 'd', 'f', 'af', 'e', 'h', 's']);
  assert.deepEqual(topNames('const x=1;function y(){}'), ['x', 'y']);                 // 블록 없이도
});

test('소유권 표 형식: 다섯 분야, 이름은 한 분야에만', () => {
  assert.deepEqual(Object.keys(MAP.areas).sort(), [...AREAS].sort());
  const r = checkOwnership([], MAP);
  assert.deepEqual(r.mappedTwice, []);
  for (const n of Object.keys(MAP.notes || {})) assert.ok(r.owner[n], n + ' 메모만 있고 분야 없음');
});

test('index.html 최상위 이름 소유권 (경고 단계)', (t) => {
  const names = topNames(mainScript(HTML));
  assert.ok(names.length > 100, '이름 추출 실패: ' + names.length);
  const r = checkOwnership(names, MAP);
  const counts = Object.fromEntries(AREAS.map((a) => [a, names.filter((n) => r.owner[n] === a).length]));
  t.diagnostic(`최상위 이름 ${names.length}개 · 분야별 ${JSON.stringify(counts)} · 미등록 ${r.missing.length} · 두 번 선언 ${r.declaredTwice.length}`);
  if (r.missing.length) t.diagnostic('미등록(tools/ownership-map.json에 추가하세요): ' + r.missing.join(' '));
  if (r.declaredTwice.length) t.diagnostic('두 번 선언: ' + r.declaredTwice.join(' '));
  if (process.env.JG_OWNERSHIP_STRICT === '1') {
    assert.deepEqual(r.missing, [], '미등록 이름');
    assert.deepEqual(r.declaredTwice, [], '두 번 선언된 이름');
  }
});

test('검사기가 실제로 잡는지(고의 누락·중복)', () => {
  const names = topNames(mainScript(HTML));
  const m = JSON.parse(JSON.stringify(MAP));
  const victim = names[0];
  for (const a of AREAS) m.areas[a] = m.areas[a].filter((n) => n !== victim);
  assert.deepEqual(checkOwnership(names, m).missing, [victim]);
  assert.deepEqual(checkOwnership([...names, names[1]], MAP).declaredTwice, [names[1]]);
  m.areas.MAP.push(names[2]); m.areas.INT.push(names[2]);
  assert.ok(checkOwnership(names, m).mappedTwice.length >= 1);
});
