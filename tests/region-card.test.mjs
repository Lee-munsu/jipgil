// 지역 상세 카드 시험 (MAP-DEV-003, CT-018 D 항목). R-ONE 키 없이 fixture로만 돌아요.
// 실행: node --test tests/region-card.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildCardModel, renderCardHTML, freshness, pct, STATUS } from '../lib/region-card.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fx = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures', f), 'utf8'));
const P = fx('region-profile-seoul.json');
const LIVE = fx('map-live-11440-stats-6m.json');
const TODAY = '2026-11-30';
const mapo = () => structuredClone(P.regions.find((r) => r.region.name === '마포구'));
const get = (m, k) => m.rows.find((r) => r.key === k);

test('fixture는 지금 저장소 자료로 다시 만든 것과 같아요 (tools/region_profile_build.py)', () => {
  const out = path.join(ROOT, 'tests/fixtures/.tmp-region-profile.json');
  try {
    execFileSync('python3', [path.join(ROOT, 'tools/region_profile_build.py'), '--out', out], { stdio: 'pipe' });
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), P, '자료가 바뀌었으면 빌드를 다시 돌려 fixture를 갱신하세요');
  } finally { fs.rmSync(out, { force: true }); }
});

test('서울 25개 구 모두 공식 5자리 코드로 연결되고 코드가 겹치지 않아요', () => {
  assert.equal(P.regions.length, 25);
  const codes = P.regions.map((r) => r.region.region_code);
  assert.equal(new Set(codes).size, 25);
  for (const r of P.regions) {
    assert.match(r.region.region_code, /^11\d{3}$/);
    assert.equal(r.region.status, 'verified');
    const m = buildCardModel(r, { today: TODAY });
    assert.equal(m.ok, true, r.region.name);
    assert.equal(m.code, r.region.region_code);
  }
});

test('모르는 값은 0이 아니라 자료 부족 — 화면에 0이나 0%가 나오지 않아요', () => {
  const e = mapo();
  e.layers.weekly.sale = { status: 'insufficient', value: null };
  e.layers.weekly.jeonse = { status: 'verified', value: null }; // 상태가 잘못 와도 값이 없으면 자료 부족
  e.layers.zones = { status: 'insufficient', count: null, coverage: 'partial' };
  e.layers.auction.rate = { status: 'insufficient', value: null };
  const m = buildCardModel(e, { today: TODAY });
  for (const k of ['weeklySale', 'weeklyJeonse', 'zones', 'auctionRate']) {
    assert.equal(get(m, k).status, 'insufficient', k);
    assert.equal(get(m, k).value, null, k);
  }
  const html = renderCardHTML(m, P.sources);
  assert.doesNotMatch(html, /rgc-v">0(%|곳)?</);
  assert.match(html, /자료 부족/);
});

test('진짜 0은 0으로: 주간 변동 0.00%는 그대로, 등록 구역 0은 coverage complete일 때만', () => {
  const e = mapo();
  e.layers.weekly.sale = { ...e.layers.weekly.sale, status: 'verified', scope: 'sigungu', value: 0 };
  e.layers.zones = { ...e.layers.zones, status: 'verified', count: 0, coverage: 'partial' };
  let m = buildCardModel(e, { today: TODAY });
  assert.equal(get(m, 'weeklySale').value, '0.00%');
  assert.equal(get(m, 'zones').status, 'insufficient', '부분 등록에서 0은 없음이 아님');
  e.layers.zones.coverage = 'complete';
  m = buildCardModel(e, { today: TODAY });
  assert.equal(get(m, 'zones').value, '0곳');
  assert.equal(pct(-0.5), '-0.50%');
  assert.equal(pct(null), null);
});

test('상위 지역 값은 늘 표시돼요 (구 값이 없어 서울 전체 값)', () => {
  const m = buildCardModel(mapo(), { today: TODAY });
  const s = get(m, 'weeklySale');
  assert.equal(s.status, 'parent');
  assert.equal(s.statusLabel, STATUS.parent);
  assert.match(s.detail, /서울 전체/);
  assert.equal(get(m, 'auctionRate').status, 'parent');
  const songpa = buildCardModel(P.regions.find((r) => r.region.name === '송파구'), { today: TODAY });
  assert.equal(get(songpa, 'weeklySale').status, 'verified');
  assert.equal(get(songpa, 'weeklySale').value, '-0.50%');
});

test('기사 값·테스트 값은 출처 종류가 보여요', () => {
  const m = buildCardModel(mapo(), { today: TODAY });
  assert.equal(get(m, 'weeklySale').originLabel, '기사·민간 자료');
  const e = mapo();
  e.layers.weekly.sale = { ...e.layers.weekly.sale, origin: 'test' };
  const t = buildCardModel(e, { today: TODAY });
  assert.equal(t.test, true);
  assert.match(renderCardHTML(t), /테스트 자료가 섞여 있어요/);
});

test('지난 자료는 따로 표시해요 (주간 14일, 낙찰가율 62일 넘음)', () => {
  const m = buildCardModel(mapo(), { today: '2027-01-20' });
  assert.equal(get(m, 'weeklySale').stale, true);
  assert.equal(get(m, 'auctionRate').stale, true);
  assert.match(renderCardHTML(m), /지난 자료/);
  assert.equal(get(buildCardModel(mapo(), { today: TODAY }), 'weeklySale').stale, false);
  assert.equal(freshness(null, 14, TODAY), 'unknown');
  assert.equal(freshness('2026년 10월', 62, TODAY), 'current');
});

test('규제는 기간 확인 전 판정 보류, 값이 없으면 자료 부족', () => {
  const m = buildCardModel(mapo(), { today: TODAY });
  assert.equal(get(m, 'regulation').hold, true);
  assert.match(renderCardHTML(m), /판정 보류/);
  const e = mapo();
  e.layers.regulation = { status: 'insufficient', value: null };
  assert.equal(get(buildCardModel(e, { today: TODAY }), 'regulation').status, 'insufficient');
});

test('코드가 없거나 시도와 안 맞으면 자료를 잇지 않아요 (pending_code)', () => {
  const e = mapo();
  e.region.status = 'pending_code';
  e.region.region_code = null;
  const m = buildCardModel(e, { today: TODAY });
  assert.equal(m.ok, false);
  assert.equal(m.rows.length, 0);
  assert.match(renderCardHTML(m), /지역 코드를 확인하는 중/);
});

test('실거래: 건수·기간은 보여 주고 금액은 공식 단위 확인 전엔 숨겨요', () => {
  const m = buildCardModel(mapo(), { today: TODAY, live: { stats: LIVE } });
  const r = get(m, 'realtrade');
  assert.equal(r.value, '최근 6개월 668건 · 2026.06~2026.11 계약');
  assert.equal(r.amount, null);
  assert.match(r.detail, /공식 단위 확인 뒤/);
  assert.equal(r.date, '2026-11-30 14:03 조회');
  const ok = buildCardModel(mapo(), { today: TODAY, live: { stats: LIVE }, unitConfirmed: true });
  assert.equal(get(ok, 'realtrade').amount, '84㎡ 평균 16.8억 (247건)');
  const none = buildCardModel(mapo(), { today: TODAY });
  assert.equal(get(none, 'realtrade').status, 'pending');
  const err = buildCardModel(mapo(), { today: TODAY, live: { stats: { error: 'x' } } });
  assert.equal(get(err, 'realtrade').status, 'insufficient');
  const st = buildCardModel(mapo(), { today: TODAY, live: { stats: { ...LIVE, stale: true, complete: false } } });
  assert.equal(get(st, 'realtrade').stale, true);
  assert.match(get(st, 'realtrade').detail, /일부만/);
});

test('준비 중 항목은 한 줄, 관심 저장 버튼은 없어요, 4개 기능 진입은 코드와 함께', () => {
  const m = buildCardModel(mapo(), { today: TODAY });
  assert.deepEqual(m.pending, ['공급', '교통', '교육', '생활']);
  assert.deepEqual(m.entries.map((x) => x.feature), ['buy', 'rent', 'redev', 'auction']);
  assert.deepEqual(m.entries[0].prefill, { sido: '서울', district: '마포구', lawd: '11440' });
  const html = renderCardHTML(m, P.sources);
  assert.doesNotMatch(html, /관심|저장/);
  assert.equal((html.match(/data-feature=/g) || []).length, 4);
});

test('이름·출처에 들어온 글자는 이스케이프해요', () => {
  const e = mapo();
  e.region.name = '<img src=x onerror=alert(1)>';
  e.layers.auction.court.value = '"><script>x</script>';
  const html = renderCardHTML(buildCardModel(e, { today: TODAY }), { evil: { publisher: '<b>' } });
  assert.doesNotMatch(html, /<img|<script/);
});

test('R-ONE 키 없이 테스트용 R-ONE 결과로 공식 경로를 시험해요 (origin=test로 늘 표시)', () => {
  const out = path.join(ROOT, 'tests/fixtures/.tmp-region-rone.json');
  try {
    execFileSync('python3', [path.join(ROOT, 'tools/region_profile_build.py'), '--weekly-rone', path.join(ROOT, 'tests/fixtures/rone-weekly-TEST.json'), '--out', out], { stdio: 'pipe' });
    const R = JSON.parse(fs.readFileSync(out, 'utf8'));
    const e = R.regions.find((r) => r.region.name === '마포구');
    assert.equal(e.layers.weekly.sale.status, 'verified');
    assert.equal(e.layers.weekly.sale.value, 0.33);
    assert.equal(e.layers.weekly.jeonse.status, 'parent', '구 값이 없으면 서울 값, 기사로 조용히 채우지 않음');
    assert.equal(e.layers.weekly.jeonse.value, 0.22);
    const m = buildCardModel(e, { today: TODAY });
    assert.equal(m.test, true);
    assert.equal(get(m, 'weeklySale').originLabel, '테스트 자료');
  } finally { fs.rmSync(out, { force: true }); }
});
