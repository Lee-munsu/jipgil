// 운영 응답 ↔ 화면 표시 대조 (MAP-DEV-003). index.html의 liveStats·liveRent를 그대로 꺼내 돌려요(index.html 변경 없음).
// 실행: node --test tests/map-live-display.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { render, cells } from '../tools/live_display_check.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const indexSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures', f), 'utf8'));
const STATS = load('map-live-11440-stats-6m.json');
const RENT = load('map-live-11440-rent-3m.json');
const AR = ['59', '84', 'all'], AG = ['new', 'mid', 'old'];
// 화면 규칙(코드 그대로): 만원 가정 → 억, 0.1억 반올림 / 1억 미만은 '만'
const eok = (v) => `${Math.round(v / 1000) / 10}억`;
const won = (v) => (v >= 10000 ? eok(v) : `${Math.round(v).toLocaleString()}만`);

test('매매: 화면 9칸이 응답 grid와 같아요 (전체·any 칸은 화면에 없음)', async () => {
  const r = await render({ indexSrc, kind: 'buy', body: STATS });
  const c = cells(r.html);
  assert.equal(c.length, 9);
  let i = 0;
  for (const a of AR) for (const g of AG) {
    const x = STATS.grid[a][g];
    assert.equal(c[i].shown, eok(x.avg), `${a}/${g}`);
    assert.equal(c[i].small, `${x.n}건`, `${a}/${g}`);
    i++;
  }
  assert.match(r.text, /국토부 실거래가 668건 · 202606~202611 계약 · 해제 거래 제외/);
  assert.match(r.text, /최근 6개월/);
  assert.match(r.text, /1\. 마포프레스티지자이 28억 \(3건, 2021년 준공\)/);
  assert.doesNotMatch(r.text, /14\.9억/, '전체 평균(all/any)은 화면에 안 나와요');
});

test('전세·월세: 화면 칸이 응답과 같아요', async () => {
  const j = cells((await render({ indexSrc, kind: 'jeonse', body: RENT })).html);
  const m = cells((await render({ indexSrc, kind: 'monthly', body: RENT })).html);
  let i = 0;
  for (const a of AR) for (const g of AG) {
    const J = RENT.jeonse[a][g], M = RENT.monthly[a][g];
    assert.equal(j[i].shown, won(J.dep));
    assert.equal(j[i].small, `${J.n}건`);
    assert.equal(m[i].shown, won(M.rent));
    assert.equal(m[i].small, `보증 ${won(M.dep)} · ${M.n}건`);
    i++;
  }
  const t = (await render({ indexSrc, kind: 'jeonse', body: RENT })).text;
  assert.match(t, /국토부 전월세 실거래 1110건 · 202609~202611 계약 · 이 동네 월세 비중 54\.9%/);
});

test('[현재 동작 기록] 오류는 종류와 상관없이 같은 문구, stale·api·complete 칸은 화면에 안 나와요', async () => {
  for (const st of [400, 429, 502, 503]) {
    const r = await render({ indexSrc, kind: 'buy', body: { error: 'x', code: 'quota' }, status: st });
    assert.equal(r.text, '실거래가 서버에 연결하지 못했어요. 잠시 후 다시 열어 주세요.', String(st));
  }
  const stale = await render({ indexSrc, kind: 'buy', body: { ...STATS, stale: true, staleReason: 'quota', api: 'detail', complete: false } });
  assert.doesNotMatch(stale.text, /지난|stale|상세|일부/, '화면이 표시를 추가하면 이 기대값을 바꿔 주세요(INT 슬롯)');
  assert.doesNotMatch(stale.text, /updated|2026-11-30/, '조회 시각도 안 나와요');
});

test('[현재 동작 기록] 거래 없는 칸은 "-"와 "0건"으로 나와요', async () => {
  const r = await render({ indexSrc, kind: 'buy', body: { ...STATS, count: 0, grid: {}, top: [] } });
  const c = cells(r.html);
  assert.ok(c.every((x) => x.shown === '-' && x.small === '0건'));
});
