// CI 작업 흐름 자체 시험 (CT-021, QA-002 P1 · QA-003 P2 회귀 방지)
// .github/workflows/jipgil-tests.yml 의 'Area DOM tests' 단계 run: 내용을 그대로 꺼내
// Actions와 같은 셸(bash -o pipefail)로 가짜 _dom.py 묶음에 실행해 종료 코드를 확인해요.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const yml = readFileSync(new URL('../.github/workflows/jipgil-tests.yml', import.meta.url), 'utf8');

function stepRun(name) {
  const lines = yml.split('\n');
  const i = lines.findIndex((l) => l.includes('- name: ' + name));
  assert.ok(i >= 0, name + ' 단계 없음');
  const r = lines.findIndex((l, k) => k > i && /^\s+run: \|\s*$/.test(l));
  assert.ok(r > i, name + ' run 블록 없음');
  const ind = lines[r + 1].match(/^\s*/)[0].length;
  const out = [];
  for (let k = r + 1; k < lines.length; k++) {
    const l = lines[k];
    if (l.trim() && l.match(/^\s*/)[0].length < ind) break;
    out.push(l.slice(ind));
  }
  return out.join('\n');
}

const PY = spawnSync('python3', ['--version']).status === 0 ? 'python3' : 'python';
const DOM = stepRun('Area DOM tests');

function runWith(files) {
  const d = mkdtempSync(join(tmpdir(), 'jgci-'));
  mkdirSync(join(d, 'tests/e2e'), { recursive: true });
  mkdirSync(join(d, 'bin'));
  // 작업 흐름은 python 으로 부르므로 이 시험 안에서만 python → python3 로 이어 줘요
  writeFileSync(join(d, 'bin/python'), `#!/bin/sh\nexec ${PY} "$@"\n`, { mode: 0o755 });
  for (const [n, body] of Object.entries(files)) writeFileSync(join(d, 'tests/e2e', n), body);
  const r = spawnSync('bash', ['-o', 'pipefail', '-c', DOM], { cwd: d, encoding: 'utf8', env: { ...process.env, PATH: join(d, 'bin') + ':' + process.env.PATH } });
  rmSync(d, { recursive: true, force: true });
  return r.status;
}
const PASS = 'print("ok")\n', FAIL = 'import sys\nprint("FAIL x")\nsys.exit(1)\n', BOOM = 'raise RuntimeError("boom")\n';

test('영역 화면 테스트 단계: 앞 파일 실패를 놓치지 않아요', { skip: spawnSync('bash', ['--version']).status !== 0 }, () => {
  assert.equal(runWith({ 'a_dom.py': FAIL, 'b_dom.py': PASS }), 1, '앞 실패·뒤 통과');
  assert.equal(runWith({ 'a_dom.py': PASS, 'b_dom.py': FAIL }), 1, '앞 통과·뒤 실패');
  assert.equal(runWith({ 'a_dom.py': BOOM, 'b_dom.py': PASS }), 1, '앞 예외·뒤 통과');
  assert.equal(runWith({ 'a_dom.py': PASS, 'b_dom.py': PASS }), 0, '모두 통과');
});

test('영역 화면 테스트 단계: 0개면 실패(조용한 통과 금지)', { skip: spawnSync('bash', ['--version']).status !== 0 }, () => {
  assert.equal(runWith({}), 1);
  assert.equal(runWith({ 'smoke.py': PASS, 'dom_helper.py': PASS }), 1, '_dom.py 이름이 아닌 파일만 있음');
});

test('필수 검사 묶음 all 은 unit·e2e 둘 다 success 여야 통과', () => {
  const all = stepRun('Require every job to pass');
  assert.match(all, /needs\.unit\.result \}\}" = success/);
  assert.match(all, /needs\.e2e\.result \}\}" = success/);
  assert.match(yml, /name: jipgil-tests \(all\)\n\s+needs: \[unit, e2e\]\n\s+if: always\(\)/);
});

test('스모크·기능 단계는 pipefail 로 실패를 그대로 넘겨요', () => {
  for (const n of ['Smoke', 'Feature regression']) {
    const i = yml.indexOf('- name: ' + n);
    const blk = yml.slice(i, yml.indexOf('- name:', i + 10));
    assert.match(blk, /shell: bash -o pipefail \{0\}/, n);
  }
});
