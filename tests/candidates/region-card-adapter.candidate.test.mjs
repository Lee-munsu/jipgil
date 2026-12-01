// MAP-DEV-005 후보: 지역 카드 순수 어댑터 보완 시험 (lib/region-card.js는 수정하지 않음)
// 실행: node --test tests/candidates/region-card-adapter.candidate.test.mjs
// todo = 지금 코드로는 실패하는, 고쳐야 할 기대 동작. 실패해도 전체 결과는 실패로 세지 않아요.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildCardModel, renderCardHTML } from '../../lib/region-card.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const fx = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures', f), 'utf8'));
const P = fx('region-profile-seoul.json');
const LIVE = fx('map-live-11440-stats-6m.json'); // lawd 11440 (마포구)
const entry = (n) => structuredClone(P.regions.find((r) => r.region.name === n));
const rt = (m) => m.rows.find((r) => r.key === 'realtrade');
const run = (name, live, o = {}) => rt(buildCardModel(entry(name), { today: '2026-11-30', live: { stats: live }, ...o }));

// ── 현재 통과해야 하는 것(회귀 방지) ──
test('live가 없으면 준비 중, 오류면 자료 부족', () => {
  assert.equal(rt(buildCardModel(entry('마포구'), { today: '2026-11-30' })).status, 'pending');
  assert.equal(run('마포구', { error: 'x' }).status, 'insufficient');
});
test('금액은 unitConfirmed가 아니면 어떤 live 값이어도 숨겨요', () => {
  assert.equal(run('마포구', LIVE).amount, null);
  assert.equal(run('마포구', { ...LIVE, grid: { 84: { any: { avg: 1e9, n: 1 } } } }).amount, null);
});
test('avg가 문자열이면 금액을 만들지 않아요', () => {
  assert.equal(run('마포구', { ...LIVE, grid: { 84: { any: { avg: '168000', n: 3 } } } }, { unitConfirmed: true }).amount, null);
});
test('코드가 pending인 지역에는 live가 와도 카드를 만들지 않아요', () => {
  const e = entry('마포구'); e.region.status = 'pending_code';
  assert.equal(buildCardModel(e, { today: '2026-11-30', live: { stats: LIVE } }).ok, false);
});

// ── 고쳐야 할 구멍(현재 코드 실패 예상) ──
test('다른 지역(lawd) 응답은 이 카드에 쓰지 않아요', { todo: '11110 카드에 11440 응답이 verified로 표시됨' }, () => {
  const r = run('종로구', LIVE);
  assert.notEqual(r.status, 'verified');
});
test('count가 NaN·음수·소수면 건수를 보여 주지 않아요', { todo: '"NaN건", "-5건"이 그대로 표시됨' }, () => {
  for (const c of [NaN, -5, 1.5, Infinity]) {
    const r = run('마포구', { ...LIVE, count: c });
    assert.ok(!/NaN|-5건|Infinity|1\.5/.test(String(r.value)), String(r.value));
  }
});
test('months가 없거나 이상하면 "undefined개월"을 쓰지 않아요', { todo: '"최근 undefined개월"' }, () => {
  assert.ok(!/undefined/.test(String(run('마포구', { ...LIVE, months: undefined }).value)));
});
test('avg가 NaN이면 금액을 숨겨요', { todo: '"84㎡ 평균 NaN억"' }, () => {
  const r = run('마포구', { ...LIVE, grid: { 84: { any: { avg: NaN, n: 3 } } } }, { unitConfirmed: true });
  assert.ok(!/NaN/.test(String(r.amount)));
});
test('조회 시각이 깨지면 verified로 두지 않고 조회 시각 없음을 알려요', { todo: 'date=null인데 verified' }, () => {
  const r = run('마포구', { ...LIVE, updated: '어제' });
  assert.ok(r.status !== 'verified' || /조회 시각/.test(String(r.detail)));
});
test('stale 응답이면 지난 자료라는 말이 detail·HTML에 나와요', { todo: 'stale 플래그만 있고 설명 문구 없음' }, () => {
  const m = buildCardModel(entry('마포구'), { today: '2026-11-30', live: { stats: { ...LIVE, stale: true } } });
  assert.match(String(rt(m).detail), /지난|이전|오래/);
});
test('일부만 받은 응답은 건수에 "이상"·"일부" 표시, 0건 단정 금지', { todo: 'complete:false, count:0 이면 "0건"으로만 표시' }, () => {
  const r = run('마포구', { ...LIVE, count: 0, complete: false });
  assert.match(String(r.value), /일부|이상/);
});
test('신고 중인 이번 달이 기간에 들어 있으면 안내해요', { todo: 'to=이번 달(2026-11)인데 안내 없음 (CT-028 계약월 신고 지연)' }, () => {
  assert.match(String(run('마포구', LIVE).detail), /신고|이번 달/);
});
test('렌더 결과 HTML에 NaN·undefined가 나오지 않아요', { todo: 'count NaN 입력에서 NaN 노출' }, () => {
  const html = renderCardHTML(buildCardModel(entry('마포구'), { today: '2026-11-30', live: { stats: { ...LIVE, count: NaN } } }), P.sources);
  assert.ok(!/NaN|undefined/.test(html));
});
