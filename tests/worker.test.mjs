// 실거래가 서버(worker/src/index.js)의 계산 함수 시험. 공공데이터포털은 부르지 않아요(가짜 XML 사용).
// 화면이 쓰는 응답 모양(tests/fixtures/worker-*.json)과 서버가 실제로 만드는 모양이 같은지도 확인해요.
// 실행: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recentMonths, parseItems, summarize, parseRentItems, summarizeRent } from '../worker/src/index.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fixture = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures', n), 'utf8'));

const item = (o) => '<item>' + Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join('') + '</item>';
const SALE_XML = '<response><body><items>' + [
  item({ aptNm: '가단지', umdNm: '역삼동', dealAmount: ' 150,000', excluUseAr: '84.97', buildYear: 2020, dealYear: 2026, dealMonth: 10 }),
  item({ aptNm: '가단지', umdNm: '역삼동', dealAmount: '170,000', excluUseAr: '84.5', buildYear: 2020, dealYear: 2026, dealMonth: 11 }),
  item({ aptNm: '나단지', umdNm: '역삼동', dealAmount: '90,000', excluUseAr: '59.9', buildYear: 1995, dealYear: 2026, dealMonth: 11 }),
  item({ aptNm: '취소단지', umdNm: '역삼동', dealAmount: '999,999', excluUseAr: '84.0', buildYear: 2020, dealYear: 2026, dealMonth: 11, cdealType: 'O' }),
  item({ aptNm: '면적없음', umdNm: '역삼동', dealAmount: '50,000', excluUseAr: '', buildYear: 2020, dealYear: 2026, dealMonth: 11 }),
].join('') + '</items><totalCount>5</totalCount></body></response>';

test('매매 XML: 쉼표·공백이 있는 금액을 읽고, 해제 거래와 면적 없는 거래는 빼요', () => {
  const t = parseItems(SALE_XML);
  assert.equal(t.length, 3);
  assert.deepEqual(t.map((x) => x.price), [150000, 170000, 90000]);
  assert.equal(t[0].ymd, '202610');
});

test('매매 요약: 평형·연식별 평균과 84㎡ 상위 단지(2건 이상)', () => {
  const s = summarize(parseItems(SALE_XML), { lawd: '11680', months: 2, from: '202610', to: '202611' });
  assert.deepEqual(s.grid['84'].new, { avg: 160000, n: 2 });
  assert.deepEqual(s.grid['59'].old, { avg: 90000, n: 1 });
  assert.equal(s.grid.all.any.n, 3);
  assert.equal(s.count, 3);
  assert.equal(s.top.length, 1, '1건뿐인 단지는 상위 목록에 넣지 않아요');
  assert.equal(s.top[0].name, '가단지');
  assert.equal(s.top[0].avg, 160000);
});

test('전월세 요약: 월세 0은 전세로, 월세 비중은 소수 첫째 자리', () => {
  const xml = '<items>' + [
    item({ aptNm: 'A', umdNm: '동', deposit: '30,000', monthlyRent: '0', excluUseAr: '84.1', buildYear: 2018, dealYear: 2026 }),
    item({ aptNm: 'B', umdNm: '동', deposit: '5,000', monthlyRent: '120', excluUseAr: '59.5', buildYear: 2000, dealYear: 2026 }),
    item({ aptNm: 'C', umdNm: '동', deposit: '1,000', monthlyRent: '80', excluUseAr: '59.1', buildYear: 2000, dealYear: 2026, contractType: '갱신' }),
  ].join('') + '</items>';
  const list = parseRentItems(xml);
  assert.equal(list.length, 3);
  assert.equal(list[2].renew, true);
  const s = summarizeRent(list, { lawd: '11680', months: 1, from: '202611', to: '202611' });
  assert.equal(s.jeonseCount, 1);
  assert.equal(s.monthlyCount, 2);
  assert.equal(s.monthlyShare, 66.7);
  assert.deepEqual(s.monthly['59'].old, { dep: 3000, rent: 100, n: 2 });
  assert.deepEqual(s.jeonse['84'].new, { dep: 30000, rent: 0, n: 1 });
});

test('거래가 0건이어도 화면이 쓰는 칸은 모두 있어요', () => {
  const s = summarize([], { lawd: '11680', months: 1, from: '202611', to: '202611' });
  assert.equal(s.count, 0);
  assert.deepEqual(s.grid, {});
  assert.deepEqual(s.top, []);
  const r = summarizeRent([], { lawd: '11680', months: 1, from: '202611', to: '202611' });
  assert.equal(r.monthlyShare, null);
});

test('최근 N개월: 연도가 바뀌는 달도 맞게 거슬러 올라가요', () => {
  assert.deepEqual(recentMonths(3, new Date(Date.UTC(2026, 0, 15))), ['202601', '202512', '202511']);
  assert.deepEqual(recentMonths(1, new Date(Date.UTC(2026, 10, 30))), ['202611']);
});

// QA-001 P2-7: 한국 1일 0~9시에도 이번 달을 한국 달력으로 봐야 해요.
// main의 worker는 UTC 기준(알려진 한계), PR #17(MAP-DEV-003 071cd6c)이 고쳐요. 어느 PR이 먼저 병합돼도 CI가 깨지지 않게
// 올바른 기대값을 두고 todo로 표시해요(실패해도 전체 실패로 세지 않음). #17 병합 뒤 todo를 지워 주세요(INT).
test('QA-001 P2-7: 최근 N개월은 한국 날짜 기준(2026-12-01 08:00 KST → 202612)', { todo: 'PR #17 병합 전까지 알려진 한계' }, () => {
  assert.deepEqual(recentMonths(1, new Date('2026-11-30T23:00:00Z')), ['202612']);
});

test('화면용 가짜 응답(fixtures)이 서버가 만드는 모양과 같아요', () => {
  const keys = (o) => Object.keys(o).filter((k) => k !== 'updated').sort();
  const sale = summarize(parseItems(SALE_XML), { lawd: '11680', months: 6, from: '202606', to: '202611' });
  assert.deepEqual(keys(fixture('worker-stats.json')), keys(sale), 'worker-stats.json 칸이 서버 응답과 달라요');
  const rent = summarizeRent([], { lawd: '11680', months: 3, from: '202609', to: '202611' });
  assert.deepEqual(keys(fixture('worker-rent.json')), keys(rent), 'worker-rent.json 칸이 서버 응답과 달라요');
});
