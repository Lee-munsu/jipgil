// 실거래가 서버 호출량 보호 시험 (MAP-DEV-002). 공공데이터포털은 부르지 않아요(가짜 fetch·가짜 캐시).
// 실행: node --test tests/worker-guard.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handle, apiLabel, recentMonths, parseRentItems, summarizeRent, LAWD_CODES, clampMonths, scrub, allowedOrigin, secondsToKstMidnight, SUBREQ_LIMIT, RATE, _resetMemoryLimiter } from '../worker/src/index.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const KEY = 'TEST+KEY/abc==';
const ENV = { DATA_GO_KR_KEY: KEY, ALLOW_ORIGIN: 'https://jipgil.pages.dev' };
const NOW = new Date('2026-11-20T03:00:00Z');

// Cache API 흉내: max-age를 지켜요
function fakeCache(clock = () => NOW.getTime()) {
  const m = new Map();
  return {
    m,
    async match(req) {
      const e = m.get(req.url);
      if (!e || e.exp <= clock()) return undefined;
      return new Response(e.body, { status: e.status, headers: e.headers });
    },
    async put(req, res) {
      const cc = res.headers.get('Cache-Control') || '';
      const age = parseInt((cc.match(/max-age=(\d+)/) || [])[1] || '0', 10);
      m.set(req.url, { body: await res.text(), status: res.status, headers: [...res.headers], exp: clock() + age * 1000 });
    },
  };
}

const item = (o) => '<item>' + Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join('') + '</item>';
const okXml = (items) => `<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items.join('')}</items><totalCount>${items.length}</totalCount></body></response>`;
const SALE = [item({ aptNm: '가단지', umdNm: '역삼동', dealAmount: '150,000', excluUseAr: '84.9', buildYear: 2020, dealYear: 2026, dealMonth: 11 }),
  item({ aptNm: '가단지', umdNm: '역삼동', dealAmount: '170,000', excluUseAr: '84.5', buildYear: 2020, dealYear: 2026, dealMonth: 11 })];
const QUOTA_XML = '<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</returnAuthMsg><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>';
const DENIED_XML = '<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_ACCESS_DENIED_ERROR</returnAuthMsg><returnReasonCode>20</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>';

function fakeFetch(fn) {
  const calls = [];
  const f = async (url) => { calls.push(url); const [status, body] = await fn(url, calls.length); return new Response(body, { status }); };
  f.calls = calls;
  return f;
}
const req = (p, h = {}) => new Request('https://w.example' + p, { headers: { 'CF-Connecting-IP': '1.1.1.1', ...h } });
const waits = [];
const ctx = { waitUntil: (p) => waits.push(p) };
const settle = async () => { await Promise.all(waits.splice(0)); };

beforeEach(() => _resetMemoryLimiter());

test('허용 목록은 data/regions.json의 코드와 똑같아요 (tools/worker_lawd_build.py)', () => {
  const r = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/regions.json'), 'utf8'));
  const codes = new Set(Object.values(r.regions).flat().map((g) => g.code).filter(Boolean));
  assert.deepEqual([...LAWD_CODES].sort(), [...codes].sort(), 'regions.json이 바뀌었으면 python3 tools/worker_lawd_build.py');
});

test('목록에 없는 코드·잘못된 값은 공공데이터포털을 부르지 않고 400', async () => {
  const f = fakeFetch(() => [200, okXml(SALE)]);
  for (const q of ['lawd=99999', 'lawd=1168', 'lawd=abcde', 'lawd=']) {
    const r = await handle(req('/stats?' + q), ENV, ctx, { cache: fakeCache(), fetch: f, now: NOW });
    assert.equal(r.status, 400, q);
  }
  assert.equal(f.calls.length, 0);
});

test('months 값이 이상해도 1~12 안으로 (NaN이면 6)', () => {
  assert.equal(clampMonths('abc'), 6);
  assert.equal(clampMonths(null), 6);
  assert.equal(clampMonths('0'), 1);
  assert.equal(clampMonths('99'), 12);
  assert.equal(clampMonths('3'), 3);
});

test('GET·OPTIONS 말고는 405, 다른 사이트 화면에서 부르면 403', async () => {
  const c = fakeCache(), f = fakeFetch(() => [200, okXml(SALE)]);
  const post = new Request('https://w.example/stats?lawd=11680', { method: 'POST' });
  assert.equal((await handle(post, ENV, ctx, { cache: c, fetch: f, now: NOW })).status, 405);
  const evil = await handle(req('/stats?lawd=11680', { Origin: 'https://evil.example' }), ENV, ctx, { cache: c, fetch: f, now: NOW });
  assert.equal(evil.status, 403);
  const ok = await handle(req('/stats?lawd=11680&months=1', { Origin: 'https://jipgil.pages.dev' }), ENV, ctx, { cache: c, fetch: f, now: NOW });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://jipgil.pages.dev');
  assert.equal(allowedOrigin('*', 'https://a'), '*');
  assert.equal(allowedOrigin('https://a, https://b', 'https://b'), 'https://b');
});

test('달별 저장: 6개월을 부른 뒤 3개월은 바깥 호출 0번, 요약 다시 부르면 HIT', async () => {
  const c = fakeCache(), f = fakeFetch(() => [200, okXml(SALE)]);
  const a = await handle(req('/stats?lawd=11680&months=6'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  await settle();
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('X-Cache'), 'MISS');
  assert.equal(f.calls.length, 6);
  const b = await handle(req('/stats?lawd=11680&months=3'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  await settle();
  assert.equal(b.status, 200);
  assert.equal(f.calls.length, 6, '이미 저장한 달은 다시 부르지 않아요');
  const h = await handle(req('/stats?lawd=11680&months=6'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  assert.equal(h.headers.get('X-Cache'), 'HIT');
  const body = await h.json();
  assert.equal(body.count, 12);
  assert.deepEqual(body.grid['84'].new, { avg: 160000, n: 12 });
});

test('같은 달을 동시에 부르면 한 번만 불러요', async () => {
  const c = fakeCache();
  const f = fakeFetch(async () => { await new Promise((r) => setTimeout(r, 20)); return [200, okXml(SALE)]; });
  const rs = await Promise.all([1, 2, 3].map(() => handle(req('/stats?lawd=11680&months=1'), ENV, ctx, { cache: c, fetch: f, now: NOW })));
  await settle();
  assert.deepEqual(rs.map((r) => r.status), [200, 200, 200]);
  assert.equal(f.calls.length, 1);
});

test('호출량 초과(22): 상세 자료로 다시 부르지 않고, 다음 요청부터는 한국 자정까지 부르지 않아요', async () => {
  const c = fakeCache(), f = fakeFetch(() => [200, QUOTA_XML]);
  const r = await handle(req('/stats?lawd=11680&months=1'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  await settle();
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, 'quota');
  assert.equal(f.calls.length, 1, '상세 자료로 한 번 더 부르면 호출량만 더 써요');
  const r2 = await handle(req('/rent?lawd=11110&months=1'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  assert.equal(r2.status, 503);
  assert.equal(f.calls.length, 1, '초과 표시가 있으면 바깥 호출 0번');
  assert.equal(secondsToKstMidnight(new Date('2026-11-20T14:00:00Z')), 3600); // 23:00 KST → 1시간
});

test('오류 때 7일 안의 지난 요약이 있으면 stale 표시와 함께 200', async () => {
  let t = NOW.getTime();
  const c = fakeCache(() => t);
  let mode = 'ok';
  const f = fakeFetch(() => (mode === 'ok' ? [200, okXml(SALE)] : [503, '<html>busy</html>']));
  await handle(req('/stats?lawd=11680&months=1'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  await settle();
  t += 2 * 86400e3; // 이틀 뒤: 요약·달 저장은 지났고 stale만 남음
  mode = 'down';
  const r = await handle(req('/stats?lawd=11680&months=1'), ENV, ctx, { cache: c, fetch: f, now: new Date(t) });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('X-Cache'), 'STALE');
  const b = await r.json();
  assert.equal(b.stale, true);
  assert.equal(b.staleReason, 'upstream');
  assert.equal(b.count, 2);
});

test('권한 오류면 상세 자료로 바꾸고, 6시간 동안은 기본 자료를 건너뛰어요', async () => {
  const c = fakeCache();
  const f = fakeFetch((url) => [200, url.includes('TradeDev') ? okXml(SALE) : DENIED_XML]);
  const r = await handle(req('/stats?lawd=11680&months=2'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  await settle();
  assert.equal(r.status, 200);
  const primary = f.calls.filter((u) => !u.includes('TradeDev')).length;
  assert.ok(primary <= 2, '동시에 시작한 달만 기본 자료를 한 번씩 시도');
  f.calls.length = 0;
  await handle(req('/stats?lawd=11110&months=1'), ENV, ctx, { cache: c, fetch: f, now: NOW });
  assert.equal(f.calls.filter((u) => !u.includes('TradeDev')).length, 0);
});

test('오류 메시지에 인증키가 나가지 않아요', async () => {
  const leak = `<html>bad request serviceKey=${encodeURIComponent(KEY)}&x=1 ${KEY}</html>`;
  const f = fakeFetch(() => [400, leak]);
  const r = await handle(req('/rent?lawd=11680&months=1'), ENV, ctx, { cache: fakeCache(), fetch: f, now: NOW });
  const text = await r.text();
  assert.equal(r.status, 502);
  assert.ok(!text.includes(KEY) && !text.includes(encodeURIComponent(KEY)), text);
  assert.equal(scrub('a serviceKey=zzz&b', ''), 'a serviceKey=***&b');
});

test('한 번 요청의 바깥 호출은 최대 SUBREQ_LIMIT번 (무료 플랜 50번 한도 아래)', async () => {
  // 매 쪽 1,000건 중 1건만 오고 totalCount가 커서 계속 다음 쪽을 부르려는 최악의 경우
  const xml = okXml([SALE[0]]).replace(/<totalCount>\d+</, '<totalCount>99999<');
  const f = fakeFetch(() => [200, xml]);
  const r = await handle(req('/stats?lawd=11680&months=12'), ENV, ctx, { cache: fakeCache(), fetch: f, now: NOW });
  assert.ok(f.calls.length <= SUBREQ_LIMIT, String(f.calls.length));
  assert.ok(SUBREQ_LIMIT < 50);
  assert.ok([200, 502].includes(r.status));
});

test('캐시 없는 요청만 IP별 1분 한도를 세요 (캐시 응답은 무제한)', async () => {
  const c = fakeCache(), f = fakeFetch(() => [200, okXml(SALE)]);
  const codes = [...LAWD_CODES].slice(0, RATE.perMinute + 1);
  const st = [];
  for (const l of codes) st.push((await handle(req(`/rent?lawd=${l}&months=1`), ENV, ctx, { cache: c, fetch: f, now: NOW })).status);
  await settle();
  assert.equal(st.filter((s) => s === 200).length, RATE.perMinute);
  assert.equal(st[st.length - 1], 429);
  const hit = await handle(req(`/rent?lawd=${codes[0]}&months=1`), ENV, ctx, { cache: c, fetch: f, now: NOW });
  assert.equal(hit.status, 200);
  assert.equal(hit.headers.get('X-Cache'), 'HIT');
});

test('Rate Limiting 바인딩이 있으면 그걸 써요', async () => {
  const env = { ...ENV, RATE_LIMITER: { limit: async () => ({ success: false }) } };
  const r = await handle(req('/stats?lawd=11680&months=1'), env, ctx, { cache: fakeCache(), fetch: fakeFetch(() => [200, okXml(SALE)]), now: NOW });
  assert.equal(r.status, 429);
});

test('응답 api 칸으로 어느 공공 API를 썼는지 알 수 있어요 (MAP-DEV-003)', async () => {
  const c = fakeCache();
  const ok = fakeFetch(() => [200, okXml(SALE)]);
  const a = await (await handle(req('/stats?lawd=11680&months=1'), ENV, ctx, { cache: c, fetch: ok, now: NOW })).json();
  assert.equal(a.api, 'basic');
  const r = await (await handle(req('/rent?lawd=11680&months=1'), ENV, ctx, { cache: c, fetch: ok, now: NOW })).json();
  assert.equal(r.api, 'rent');
  await settle();
  const c2 = fakeCache();
  const dn = fakeFetch((url) => [200, url.includes('TradeDev') ? okXml(SALE) : DENIED_XML]);
  const d = await (await handle(req('/stats?lawd=11110&months=1'), ENV, ctx, { cache: c2, fetch: dn, now: NOW })).json();
  assert.equal(d.api, 'detail');
  assert.equal(apiLabel([{ api: 'basic' }, { api: 'detail' }]), 'mixed');
  // 저장된 달을 다시 써도 api가 남아요
  const h = await (await handle(req('/stats?lawd=11680&months=1&x'), ENV, ctx, { cache: c, fetch: ok, now: NOW })).json();
  assert.equal(h.api, 'basic');
});

test('계약월은 한국 시간 기준이에요 (CT-028, QA-001 P2-7)', () => {
  assert.deepEqual(recentMonths(1, new Date('2026-11-30T23:00:00Z')), ['202612']); // 12-01 08:00 KST
  assert.deepEqual(recentMonths(1, new Date('2026-11-30T14:59:00Z')), ['202611']); // 11-30 23:59 KST
  assert.deepEqual(recentMonths(3, new Date(Date.UTC(2026, 0, 15))), ['202601', '202512', '202511']);
});

test('보증금·월세 칸이 비면 0이 아니라 모름 — 전세로 잘못 나누지 않아요 (CT-028)', async () => {
  const xml = '<items>' + [
    item({ aptNm: 'A', umdNm: '동', deposit: '30,000', monthlyRent: '0', excluUseAr: '84.1', buildYear: 2018, dealYear: 2026 }),
    item({ aptNm: 'B', umdNm: '동', deposit: '30,000', excluUseAr: '84.1', buildYear: 2018, dealYear: 2026 }),          // 월세 칸 없음
    item({ aptNm: 'C', umdNm: '동', deposit: ' ', monthlyRent: '50', excluUseAr: '59.1', buildYear: 2000, dealYear: 2026 }), // 보증금 빈칸
  ].join('') + '</items>';
  const list = parseRentItems(xml);
  assert.equal(list.length, 3);
  assert.equal(list[1].rent, null);
  assert.equal(list[1].incomplete, true);
  assert.equal(list[2].deposit, null);
  assert.equal(list[0].incomplete, undefined, '완전한 계약은 칸을 붙이지 않아요(기존 모양 유지)');
  const s = summarizeRent(list, { lawd: '11680', months: 1, from: '202611', to: '202611' });
  assert.equal(s.count, 1);
  assert.equal(s.jeonseCount, 1);
  assert.equal(s.monthlyCount, 0);
  const f = fakeFetch(() => [200, `<response><header><resultCode>000</resultCode></header><body>${xml.replace('</items>', '</items><totalCount>3</totalCount>')}</body></response>`]);
  const r = await (await handle(req('/rent?lawd=11680&months=1'), ENV, ctx, { cache: fakeCache(), fetch: f, now: NOW })).json();
  assert.equal(r.incompleteCount, 2);
  assert.equal(r.jeonseCount, 1);
  assert.equal(r.complete, true);
});

test('한 달이 5,000건을 넘어 일부만 받으면 complete:false (CT-028 부분 결과)', async () => {
  const xml = okXml([SALE[0]]).replace(/<totalCount>\d+</, '<totalCount>99999<');
  const r = await (await handle(req('/stats?lawd=11680&months=1'), ENV, ctx, { cache: fakeCache(), fetch: fakeFetch(() => [200, xml]), now: NOW })).json();
  assert.equal(r.complete, false);
  const ok = await (await handle(req('/stats?lawd=11110&months=1'), ENV, ctx, { cache: fakeCache(), fetch: fakeFetch(() => [200, okXml(SALE)]), now: NOW })).json();
  assert.equal(ok.complete, true);
});
