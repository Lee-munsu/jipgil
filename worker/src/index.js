// 집길 실거래가 서버 (Cloudflare Worker)
// 국토교통부 아파트 매매 실거래가 API를 불러와 평형(59·84㎡) × 연식(10년 이내·10~20년·20년 초과)별 평균을 계산해요.
// 사용: GET /stats?lawd=11440&months=6 (매매)  ·  GET /rent?lawd=11440&months=3 (전월세)
// 비밀값: DATA_GO_KR_KEY (공공데이터포털 일반 인증키, Decoding 키)
// 선택: RATE_LIMITER (Cloudflare Rate Limiting 바인딩, 있으면 사용) — 없으면 서버 안 메모리로 대충 막아요.
//
// 호출량 보호 (MAP-DEV-002)
// - 허용 목록에 있는 시군구 코드만 공공데이터포털에 물어요(화면이 쓰는 data/regions.json 기준).
// - 요약은 12시간, 달별 거래 목록은 따로 저장해서 3개월·6개월 요청이 같은 달을 다시 부르지 않아요.
// - 같은 달을 동시에 여러 번 부르면 한 번만 불러요(같은 서버 안).
// - 호출 허용량 초과(22)가 나오면 다음 날까지 공공데이터포털을 부르지 않고 지난 결과(stale)를 줘요.
// - 한 번 요청에 바깥 호출은 최대 SUBREQ_LIMIT번(무료 플랜 50번 한도 아래).
// - 오류 메시지에서 인증키를 지워요.
// - 응답 complete 칸: 한 달 5,000건을 넘어 일부만 받았으면 false. 전월세 incompleteCount: 보증금·월세 칸이 빈 계약 수(평균에서 뺌)
// - 응답 api 칸: basic(매매 기본) · detail(매매 상세) · rent · mixed — 운영에서 어느 API를 썼는지 확인용 (MAP-DEV-003)

const ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
const DEV_ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev'; // 상세 자료 (기본 자료 승인 전 대신 사용)
const RENT_ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent';

const CACHE_HOST = 'https://cache.jipgil/v3'; // v3: 달별 저장에 사용 API(api) 함께 저장
export const TTL = {
  summary: 43200,        // 요약 12시간 (기존과 같음)
  summaryEmpty: 3600,    // 거래 0건 요약 1시간
  monthRecent: 21600,    // 이번 달·지난달 거래 목록 6시간 (신고 기한 30일이라 계속 늘어나요)
  monthOld: 86400,       // 그 전 달 24시간
  monthEmpty: 3600,      // 거래 0건인 달 1시간
  stale: 604800,         // 오류 때 대신 보여 줄 지난 요약 7일
  primaryDenied: 21600,  // 매매 기본 자료가 권한 오류면 6시간 동안 상세 자료로 바로
};
export const SUBREQ_LIMIT = 40;
const PAGE_LIMIT = 5;            // 한 달 최대 5쪽(5,000건)
const FETCH_TIMEOUT_MS = 8000;
export const RATE = { perMinute: 20 }; // 같은 IP의 '새로 불러오기'(캐시 없음) 1분 한도 — 캐시 응답은 세지 않아요

// 공공데이터포털 오류 코드 (공통 오류 코드표)
const QUOTA_CODES = new Set(['22']);                     // 일일 호출 허용량 초과
const AUTH_CODES = new Set(['04', '12', '20', '30', '31']); // HTTP 오류·서비스 없음·권한·미등록·기한 만료 → 상세 자료로 대체 시도

/* ==LAWD-START== */
// 자동 생성 구간: data/regions.json (asOf 2026-11-27) 시군구 108곳. 직접 고치지 말고 tools/worker_lawd_build.py 실행
const LAWD_CODES = new Set([
  '11110', '11140', '11170', '11200', '11215', '11230', '11260', '11290', '11305', '11320',
  '11350', '11380', '11410', '11440', '11470', '11500', '11530', '11545', '11560', '11590',
  '11620', '11650', '11680', '11710', '11740', '26110', '26140', '26170', '26200', '26230',
  '26260', '26290', '26320', '26350', '26380', '26410', '26440', '26470', '26500', '26530',
  '26710', '27110', '27140', '27170', '27200', '27230', '27260', '27290', '27710', '27720',
  '28177', '28185', '28200', '28237', '28245', '28710', '28720', '30110', '30140', '30170',
  '30200', '30230', '31110', '31140', '31170', '31200', '31710', '36110', '41111', '41113',
  '41115', '41117', '41131', '41133', '41135', '41150', '41171', '41173', '41210', '41220',
  '41250', '41271', '41273', '41281', '41285', '41287', '41290', '41310', '41360', '41370',
  '41390', '41410', '41430', '41450', '41461', '41463', '41465', '41480', '41500', '41550',
  '41570', '41610', '41630', '41650', '41670', '41800', '41820', '41830',
]);
/* ==LAWD-END== */
export { LAWD_CODES };

export default {
  async fetch(request, env, ctx) {
    return handle(request, env, ctx);
  },
};

export async function handle(request, env, ctx, deps = {}) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const allow = allowedOrigin(env.ALLOW_ORIGIN, origin);
  const cors = {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin',
  };
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405, { ...cors, Allow: 'GET, OPTIONS' });
  // 다른 사이트의 화면에서 부르면 거절해요(주소창·스크립트 직접 호출은 Origin이 없어서 아래 호출 한도로 막아요).
  if (origin && allow !== '*' && allow !== origin) return json({ error: 'origin_not_allowed' }, 403, cors);

  const kind = url.pathname === '/stats' ? 'sale' : url.pathname === '/rent' ? 'rent' : null;
  if (!kind) return json({ error: 'not_found' }, 404, cors);

  const lawd = url.searchParams.get('lawd') || '';
  const months = clampMonths(url.searchParams.get('months'));
  if (!/^\d{5}$/.test(lawd)) return json({ error: 'lawd는 5자리 시군구 코드예요' }, 400, cors);
  if (!LAWD_CODES.has(lawd)) return json({ error: '지원하지 않는 시군구 코드예요', lawd }, 400, cors);

  const cache = deps.cache || caches.default;
  const now = deps.now || new Date();
  const sumKey = cacheReq(`sum/${kind}/${lawd}/${months}`);
  const hit = await cache.match(sumKey);
  if (hit) return withHeaders(hit, { ...cors, 'X-Cache': 'HIT' });

  if (!env.DATA_GO_KR_KEY) return json({ error: '서버에 인증키가 설정되지 않았어요' }, 500, cors);

  // 새로 불러와야 할 때만 호출 한도를 세요
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await allowRate(env, ip, deps.limiter || memoryLimiter, now))) {
    return (await staleOr(cache, kind, lawd, months, cors, 'rate_limited'))
      || json({ error: '요청이 많아요. 1분 뒤 다시 열어 주세요.', code: 'rate_limited' }, 429, { ...cors, 'Retry-After': '60' });
  }
  if (await cache.match(cacheReq('flag/quota'))) {
    return (await staleOr(cache, kind, lawd, months, cors, 'quota'))
      || json({ error: '오늘 공공데이터 호출량을 다 썼어요. 내일 다시 열어 주세요.', code: 'quota' }, 503, { ...cors, 'Retry-After': '3600' });
  }

  const ctxw = ctx && ctx.waitUntil ? (p) => ctx.waitUntil(p) : (p) => p;
  const budget = { left: SUBREQ_LIMIT };
  const fetcher = deps.fetch || fetch;
  try {
    const ymds = recentMonths(months, now);
    const meta = { lawd, months, from: ymds[ymds.length - 1], to: ymds[0] };
    const lists = await Promise.all(ymds.map((ymd, i) =>
      monthTrades({ kind, lawd, ymd, recent: i < 2, key: env.DATA_GO_KR_KEY, cache, budget, fetcher, ctxw })));
    const trades = lists.flatMap((m) => m.list);
    const body = { ...(kind === 'sale' ? summarize(trades, meta) : summarizeRent(trades, meta)), api: apiLabel(lists),
      complete: lists.every((m) => m.complete !== false) };
    if (kind === 'rent') body.incompleteCount = trades.filter((t) => t.incomplete).length;
    const ttl = trades.length ? TTL.summary : TTL.summaryEmpty;
    const res = json(body, 200, { ...cors, 'Cache-Control': `public, max-age=${ttl}`, 'X-Cache': 'MISS' });
    ctxw(cache.put(sumKey, json(body, 200, { 'Content-Type': cors['Content-Type'], 'Cache-Control': `public, max-age=${ttl}` })));
    if (trades.length) ctxw(cache.put(cacheReq(`stale/${kind}/${lawd}/${months}`), json(body, 200, { 'Content-Type': cors['Content-Type'], 'Cache-Control': `public, max-age=${TTL.stale}` })));
    return res;
  } catch (e) {
    const msg = scrub(String((e && e.message) || e), env.DATA_GO_KR_KEY);
    const code = e && e.code === 'quota' ? 'quota' : e && e.code === 'budget' ? 'budget' : 'upstream';
    if (code === 'quota') ctxw(cache.put(cacheReq('flag/quota'), json({ at: now.toISOString() }, 200, { 'Cache-Control': `public, max-age=${secondsToKstMidnight(now)}` })));
    return (await staleOr(cache, kind, lawd, months, cors, code))
      || json({ error: '실거래가를 불러오지 못했어요', code, detail: msg }, code === 'quota' ? 503 : 502, cors);
  }
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers });
}
const cacheReq = (path) => new Request(`${CACHE_HOST}/${path}`);
function withHeaders(res, headers) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}

// ALLOW_ORIGIN은 주소 하나 또는 쉼표로 여러 개. 맞는 Origin이면 그 주소를, 아니면 첫 주소를 돌려줘요.
export function allowedOrigin(setting, origin) {
  const list = String(setting || '*').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length || list.includes('*')) return '*';
  return origin && list.includes(origin) ? origin : list[0];
}

export function clampMonths(v) {
  const n = parseInt(v || '6', 10);
  return Number.isFinite(n) ? Math.min(12, Math.max(1, n)) : 6;
}

// 인증키가 오류 메시지에 섞여 나가지 않게 지워요 (원래 키·URL 인코딩된 키·serviceKey= 값 모두)
export function scrub(text, key) {
  let s = String(text || '');
  if (key) for (const k of new Set([key, encodeURIComponent(key)])) if (k) s = s.split(k).join('***');
  return s.replace(/serviceKey=[^&\s]+/gi, 'serviceKey=***').slice(0, 200);
}

// 오류 때: 7일 안의 지난 요약이 있으면 그걸 주고 stale 표시
async function staleOr(cache, kind, lawd, months, cors, reason) {
  const old = await cache.match(cacheReq(`stale/${kind}/${lawd}/${months}`));
  if (!old) return null;
  const body = await old.json();
  return json({ ...body, stale: true, staleReason: reason }, 200, { ...cors, 'X-Cache': 'STALE', 'Cache-Control': 'no-store' });
}

// 공공데이터포털은 한국 시간 자정에 하루 호출량을 다시 채워요 → 그때까지 초 (최소 10분)
export function secondsToKstMidnight(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600e3);
  const next = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + 1) - 9 * 3600e3;
  return Math.max(600, Math.round((next - now.getTime()) / 1000));
}

// ---- 호출 한도 ----
const RL = new Map();
export function memoryLimiter(ip, now = new Date()) {
  const min = Math.floor(now.getTime() / 60000);
  const cur = RL.get(ip);
  const c = cur && cur.min === min ? cur : { min, n: 0 };
  c.n++;
  RL.set(ip, c);
  if (RL.size > 5000) for (const [k, v] of RL) if (v.min !== min) RL.delete(k);
  return c.n <= RATE.perMinute;
}
export function _resetMemoryLimiter() { RL.clear(); INFLIGHT.clear(); }
async function allowRate(env, ip, fallback, now) {
  if (env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === 'function') {
    try { const r = await env.RATE_LIMITER.limit({ key: ip }); return !!(r && r.success); } catch { /* 바인딩 오류면 메모리 방식으로 */ }
  }
  return fallback(ip, now);
}

// ---- 달별 거래 목록 (저장·동시 요청 합치기) ----
const INFLIGHT = new Map();
// 어느 공공 API로 받았는지: basic(매매 기본) · detail(매매 상세) · rent(전월세) · 달마다 다르면 mixed
export function apiLabel(months) {
  const s = [...new Set(months.map((m) => m.api))];
  return s.length === 1 ? s[0] : s.length ? 'mixed' : null;
}

async function monthTrades(o) {
  const k = `month/${o.kind}/${o.lawd}/${o.ymd}`;
  const saved = await o.cache.match(cacheReq(k));
  if (saved) return saved.json();
  if (INFLIGHT.has(k)) return INFLIGHT.get(k);
  const p = (async () => {
    const got = await loadMonth(o);
    const ttl = !got.list.length ? TTL.monthEmpty : o.recent ? TTL.monthRecent : TTL.monthOld;
    o.ctxw(o.cache.put(cacheReq(k), json(got, 200, { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` })));
    return got;
  })();
  INFLIGHT.set(k, p);
  try { return await p; } finally { INFLIGHT.delete(k); }
}

async function loadMonth(o) {
  const as = (api) => (r) => ({ api, list: r.list, complete: r.complete });
  if (o.kind === 'rent') return fetchMonth(o.key, o.lawd, o.ymd, RENT_ENDPOINT, parseRentItems, o).then(as('rent'));
  const deniedKey = cacheReq('flag/primary-denied');
  if (await o.cache.match(deniedKey)) return fetchMonth(o.key, o.lawd, o.ymd, DEV_ENDPOINT, parseItems, o).then(as('detail'));
  try {
    return await fetchMonth(o.key, o.lawd, o.ymd, ENDPOINT, parseItems, o).then(as('basic'));
  } catch (e) {
    // 권한·승인 문제일 때만 상세 자료로 바꿔요. 호출량 초과·예산 초과·연결 실패는 같은 결과라 다시 부르지 않아요.
    if (!(e && e.code === 'auth')) throw e;
    o.ctxw(o.cache.put(deniedKey, json({ reason: e.apiCode || '' }, 200, { 'Cache-Control': `public, max-age=${TTL.primaryDenied}` })));
    return fetchMonth(o.key, o.lawd, o.ymd, DEV_ENDPOINT, parseItems, o).then(as('detail'));
  }
}

// 이번 달 포함 최근 N개월 (YYYYMM). 계약월은 한국 시간 기준(CT-028) — 한국 1일 0~9시도 새 달로 봐요(QA-001 P2-7 수정)
export function recentMonths(n, now = new Date()) {
  const out = [];
  const kst = new Date(now.getTime() + 9 * 3600e3);
  const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1));
  for (let i = 0; i < n; i++) {
    out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}

function err(message, code, apiCode) {
  const e = new Error(message);
  e.code = code; e.apiCode = apiCode;
  return e;
}

async function fetchMonth(key, lawd, ymd, ep = ENDPOINT, parse = parseItems, o = {}) {
  const all = [];
  let total = 0, done = false;
  const fetcher = o.fetcher || fetch;
  const budget = o.budget || { left: SUBREQ_LIMIT };
  const api = ep === ENDPOINT ? '매매' : ep === DEV_ENDPOINT ? '매매(상세)' : '전월세';
  for (let page = 1; page <= PAGE_LIMIT; page++) {
    if (budget.left <= 0) throw err('한 번에 부를 수 있는 양을 넘었어요', 'budget');
    budget.left--;
    const q = new URLSearchParams({ serviceKey: key, LAWD_CD: lawd, DEAL_YMD: ymd, numOfRows: '1000', pageNo: String(page) });
    const init = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) } : {};
    let r, xml;
    try {
      r = await fetcher(`${ep}?${q}`, init);
      xml = await r.text();
    } catch (e) {
      throw err(`${api} API 연결 실패: ${(e && e.name) || 'error'}`, 'network');
    }
    const flat = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const reason = tag(xml, 'returnReasonCode') || tag(xml, 'resultCode');
    if (QUOTA_CODES.has(reason) || /LIMITED_NUMBER_OF_SERVICE_REQUESTS/.test(xml)) throw err(`${api} API 일일 호출량 초과`, 'quota', reason);
    if (!r.ok) throw err(`${api} API 응답 ${r.status}: ${flat.slice(0, 120)}`, r.status === 429 ? 'quota' : r.status >= 500 ? 'upstream' : 'auth', String(r.status));
    const auth = tag(xml, 'returnAuthMsg') || tag(xml, 'errMsg');
    if (auth && !/NORMAL/.test(auth)) throw err(`${api} API 인증 오류: ${auth} ${reason}`, AUTH_CODES.has(reason) || /DENIED|NOT_REGISTERED|EXPIRED|HTTP_ERROR/.test(auth) ? 'auth' : 'upstream', reason);
    const code = tag(xml, 'resultCode');
    if (code && code !== '00' && code !== '000') throw err(`${api} API 오류 ${code} ${tag(xml, 'resultMsg') || ''}`, AUTH_CODES.has(code) ? 'auth' : 'upstream', code);
    if (!/<items|<item>/.test(xml)) throw err(`${api} API 응답 형식이 달라요: ${flat.slice(0, 120)}`, 'upstream');
    const items = parse(xml);
    all.push(...items);
    total = parseInt(tag(xml, 'totalCount') || '0', 10);
    if (all.length >= total || items.length === 0) { done = true; break; }
  }
  // 5쪽(5,000건)을 넘는 달은 앞부분만 받았다는 뜻 → complete:false 로 알려요(CT-028 부분 결과 명시)
  return { list: all, complete: done || all.length >= total };
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : '';
}

// XML <item>을 거래 목록으로 (가격 단위: 만원)
export function parseItems(xml) {
  const out = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml))) {
    const it = m[1];
    const price = parseInt(tag(it, 'dealAmount').replace(/[,\s]/g, ''), 10);
    const area = parseFloat(tag(it, 'excluUseAr'));
    const built = parseInt(tag(it, 'buildYear'), 10);
    const year = parseInt(tag(it, 'dealYear'), 10);
    const canceled = tag(it, 'cdealType') === 'O';
    if (canceled || !price || !area) continue;
    out.push({ name: tag(it, 'aptNm'), dong: tag(it, 'umdNm'), price, area, built, year,
      ymd: `${year}${String(tag(it, 'dealMonth')).padStart(2, '0')}` });
  }
  return out;
}

const areaKey = (a) => (a >= 59 && a < 61 ? '59' : a >= 84 && a < 86 ? '84' : null);
const ageKey = (t) => {
  if (!t.built || !t.year) return null;
  const age = t.year - t.built;
  return age <= 10 ? 'new' : age <= 20 ? 'mid' : 'old';
};

export function summarize(trades, meta) {
  const grid = {};
  const add = (a, g, p) => {
    grid[a] = grid[a] || {};
    const c = (grid[a][g] = grid[a][g] || { sum: 0, n: 0 });
    c.sum += p; c.n++;
  };
  const byApt = {};
  for (const t of trades) {
    const a = areaKey(t.area), g = ageKey(t);
    for (const ak of [a, 'all']) {
      if (!ak) continue;
      for (const gk of [g, 'any']) if (gk) add(ak, gk, t.price);
    }
    if (a === '84') {
      const k = t.name + '|' + t.dong;
      const b = (byApt[k] = byApt[k] || { name: t.name, dong: t.dong, built: t.built, sum: 0, n: 0 });
      b.sum += t.price; b.n++;
    }
  }
  for (const a in grid) for (const g in grid[a]) {
    const c = grid[a][g];
    grid[a][g] = { avg: Math.round(c.sum / c.n), n: c.n };
  }
  const top = Object.values(byApt).filter((b) => b.n >= 2)
    .map((b) => ({ name: b.name, dong: b.dong, built: b.built, avg: Math.round(b.sum / b.n), n: b.n }))
    .sort((x, y) => y.avg - x.avg).slice(0, 5);
  return { ...meta, count: trades.length, grid, top, updated: new Date().toISOString(),
    source: '국토교통부 아파트 매매 실거래가 (공공데이터포털)' };
}

// 전월세 <item> → 계약 목록 (보증금·월세 단위: 만원, 월세 0이면 전세)
export function parseRentItems(xml) {
  const out = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml))) {
    const it = m[1];
    // 보증금·월세 칸이 없거나 비면 0이 아니라 '모름'이에요(CT-028). 모르는 계약은 전세·월세로 나누지 않고 평균에서 빼요.
    const num = (v) => { const t = v.replace(/[,\s]/g, ''); return t === '' ? null : parseInt(t, 10); };
    const deposit = num(tag(it, 'deposit'));
    const rent = num(tag(it, 'monthlyRent'));
    const area = parseFloat(tag(it, 'excluUseAr'));
    if (!area || (deposit === 0 && rent === 0)) continue;
    const row = { name: tag(it, 'aptNm'), dong: tag(it, 'umdNm'), deposit: Number.isFinite(deposit) ? deposit : null,
      rent: Number.isFinite(rent) ? rent : null, area,
      built: parseInt(tag(it, 'buildYear'), 10), year: parseInt(tag(it, 'dealYear'), 10), renew: tag(it, 'contractType') === '갱신' };
    if (row.deposit === null || row.rent === null) row.incomplete = true;
    out.push(row);
  }
  return out;
}

export function summarizeRent(all, meta) {
  const list = all.filter((t) => !t.incomplete);
  const j = {}, w = {};
  const add = (G, a, g, t) => {
    G[a] = G[a] || {};
    const c = (G[a][g] = G[a][g] || { dep: 0, rent: 0, n: 0 });
    c.dep += t.deposit; c.rent += t.rent; c.n++;
  };
  let nj = 0, nw = 0;
  for (const t of list) {
    const G = t.rent > 0 ? w : j;
    if (t.rent > 0) nw++; else nj++;
    const a = areaKey(t.area), g = ageKey(t);
    for (const ak of [a, 'all']) {
      if (!ak) continue;
      for (const gk of [g, 'any']) if (gk) add(G, ak, gk, t);
    }
  }
  const fin = (G) => { for (const a in G) for (const g in G[a]) { const c = G[a][g]; G[a][g] = { dep: Math.round(c.dep / c.n), rent: Math.round(c.rent / c.n), n: c.n }; } return G; };
  return { ...meta, count: list.length, jeonseCount: nj, monthlyCount: nw, monthlyShare: list.length ? Math.round(nw / list.length * 1000) / 10 : null,
    jeonse: fin(j), monthly: fin(w), updated: new Date().toISOString(), source: '국토교통부 아파트 전월세 실거래가 (공공데이터포털)' };
}
