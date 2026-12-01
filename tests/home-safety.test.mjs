// Issue #3 P0-2: 확정 표현 금지, 전세가율 단독 판정 금지, 체크리스트 미확인 표시
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../lib/home-core.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const SAFE_WORDS = /안전한 편|안전해요|안전합니다|보장돼요|확실해요/;

test('policyStatus: 확정이 아닌 상태 이름', () => {
  assert.equal(H.policyStatus(true).k, 'cond');
  assert.match(H.policyStatus(true).label, /심사 전/);
  assert.equal(H.policyStatus(null).k, 'unk');
  assert.equal(H.policyStatus(undefined).k, 'unk');
  assert.equal(H.policyStatus(false).k, 'no');
  for (const v of [true, null, false]) assert.doesNotMatch(H.policyStatus(v).label, /받을 수 있어요/);
});

test('jeonseRatioView: 구간·경계값', () => {
  assert.equal(H.jeonseRatioView(6900, 10000).level, 'info');
  assert.equal(H.jeonseRatioView(7000, 10000).level, 'mid');
  assert.equal(H.jeonseRatioView(7999, 10000).level, 'mid');
  assert.equal(H.jeonseRatioView(8000, 10000).level, 'bad');
  assert.match(H.jeonseRatioView(12000, 10000).text, /깡통전세/);
});

test('jeonseRatioView: 어떤 값에서도 안전하다고 말하지 않음', () => {
  for (const r of [1, 30, 50, 69.9, 70, 79, 80, 95, 120]) {
    const v = H.jeonseRatioView(r * 100, 10000);
    assert.doesNotMatch(v.text, SAFE_WORDS);
  }
  assert.match(H.jeonseRatioView(3000, 10000).text, /이 숫자만으로는 안전한지 알 수 없어요/);
});

test('jeonseRatioView: 0·빈값·음수·무한대는 null', () => {
  for (const [d, h] of [[0, 10000], [5000, 0], [-1, 10000], [5000, -1], [NaN, 1], [1, Infinity], [null, 1]]) {
    assert.equal(H.jeonseRatioView(d, h), null);
  }
});

test('ckSummary: 미확인 항목 이름과 개수', () => {
  const items = [['q1', 'h', '소유자'], ['q2', 'h', '근저당'], ['q3', 'h']];
  const s = H.ckSummary({ 0: true }, items);
  assert.equal(s.done, 1); assert.deepEqual(s.left, ['근저당', 'q3']); assert.match(s.msg, /미확인 2개/);
  const all = H.ckSummary({ 0: true, 1: true, '2': true }, items);
  assert.equal(all.left.length, 0); assert.match(all.note, /보장하지 않아요/);
  assert.equal(H.ckSummary(null, items).left.length, 3);
});

test('index.html: 주거 화면에 확정·안전 단정 표현이 남아 있지 않음', () => {
  const banned = ['비교적 안전한 편', 'b-ok">받을 수 있어요', '어떤 방법이든 충분해요', "'으로 충분해요'", '을 돌려받아요', '지자체 이자 지원도 받을 수 있어요', '조건이 모두 맞아요', '계약이 무효가 될 수 있어요', '임대인 동의를 받아 미납 국세·지방세 열람 가능', '전세가율이 80% 아래인가요?'];
  for (const b of banned) assert.ok(!html.includes(b), '남아 있음: ' + b);
});

test('index.html: 체크리스트 법률 문구에 공식 출처가 붙어 있음 (HOME-004)', () => {
  const ids = ['law-lease-3', 'moj-0717', 'khug-guarantee', 'khug-price', 'law-ntax-109', 'law-ltax-6', 'law-ltax-dec-8', 'law-trust-31'];
  const fr = JSON.parse(readFileSync(new URL('../data/fraud.json', import.meta.url), 'utf8'));
  const m = html.match(/const CK_SRC=\[([^\]]*)\]/);
  assert.ok(m, 'CK_SRC 없음');
  for (const id of ids) {
    assert.ok(m[1].includes("'" + id + "'"), 'CK_SRC에 없음: ' + id);
    assert.ok(fr.sources[id] && /^https:\/\/(www\.)?(law\.go\.kr|khug\.or\.kr|moj\.go\.kr)\//.test(fr.sources[id].url) && fr.sources[id].tier === 1, '공식 출처 아님: ' + id);
  }
});

test('index.html: HOME-004에서 삭제 권고된 일률 단정 문구가 없음', () => {
  for (const b of ['동의 없이 계약하면 집이 팔릴 때 새 주인에게 대항할 수 없어요', '공시가격의 126%를 넘으면 가입이 어려워요', '주택가격의 90% 이내여야 해요']) assert.ok(!html.includes(b), '남아 있음: ' + b);
  assert.ok(html.includes('지방세는 시·군·구청'), '지방세 열람 장소 안내');
  assert.ok(html.includes('선순위 채권을 빼기 전 숫자'), '126%는 선순위 차감 전');
});
