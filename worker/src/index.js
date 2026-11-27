// 집길 실거래가 서버 (Cloudflare Worker)
// 국토교통부 아파트 매매 실거래가 API를 불러와 평형(59·84㎡) × 연식(10년 이내·10~20년·20년 초과)별 평균을 계산해요.
// 사용: GET /stats?lawd=11440&months=6 (매매)  ·  GET /rent?lawd=11440&months=3 (전월세)
// 비밀값: DATA_GO_KR_KEY (공공데이터포털 일반 인증키, Decoding 키)

const ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
const DEV_ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev'; // 상세 자료 (기본 자료 승인 전 대신 사용)
const RENT_ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOW_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    const kind = url.pathname === '/stats' ? 'sale' : url.pathname === '/rent' ? 'rent' : null;
    if (!kind) return json({ error: 'not_found' }, 404, cors);

    const lawd = url.searchParams.get('lawd') || '';
    const months = Math.min(12, Math.max(1, parseInt(url.searchParams.get('months') || '6', 10)));
    if (!/^\d{5}$/.test(lawd)) return json({ error: 'lawd는 5자리 시군구 코드예요' }, 400, cors);
    if (!env.DATA_GO_KR_KEY) return json({ error: '서버에 인증키가 설정되지 않았어요' }, 500, cors);

    // 12시간 캐시: 같은 지역은 하루 두 번만 공공데이터포털을 불러요
    const cache = caches.default;
    const cacheKey = new Request(`https://cache.jipgil/${kind}?lawd=${lawd}&months=${months}`);
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { ...cors, 'X-Cache': 'HIT' } });

    try {
      const ymds = recentMonths(months);
      const meta = { lawd, months, from: ymds[ymds.length - 1], to: ymds[0] };
      const ep = kind === 'sale' ? ENDPOINT : RENT_ENDPOINT, parse = kind === 'sale' ? parseItems : parseRentItems;
      const one = kind === 'sale'
        ? (ymd) => fetchMonth(env.DATA_GO_KR_KEY, lawd, ymd, ep, parse).catch(() => fetchMonth(env.DATA_GO_KR_KEY, lawd, ymd, DEV_ENDPOINT, parse))
        : (ymd) => fetchMonth(env.DATA_GO_KR_KEY, lawd, ymd, ep, parse);
      const lists = await Promise.all(ymds.map(one));
      const trades = lists.flat();
      const body = kind === 'sale' ? summarize(trades, meta) : summarizeRent(trades, meta);
      const res = json(body, 200, { ...cors, 'Cache-Control': 'public, max-age=43200' });
      if (trades.length) ctx.waitUntil(cache.put(cacheKey, res.clone())); // 빈 결과는 저장하지 않아요
      return res;
    } catch (e) {
      return json({ error: '실거래가를 불러오지 못했어요', detail: String(e.message || e) }, 502, cors);
    }
  },
};

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers });
}

// 이번 달 포함 최근 N개월 (YYYYMM)
export function recentMonths(n, now = new Date()) {
  const out = [];
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let i = 0; i < n; i++) {
    out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}

async function fetchMonth(key, lawd, ymd, ep = ENDPOINT, parse = parseItems) {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const q = new URLSearchParams({ serviceKey: key, LAWD_CD: lawd, DEAL_YMD: ymd, numOfRows: '1000', pageNo: String(page) });
    const r = await fetch(`${ep}?${q}`);
    const xml = await r.text();
    const api = ep === ENDPOINT ? '매매' : ep === DEV_ENDPOINT ? '매매(상세)' : '전월세';
    if (!r.ok) throw new Error(`${api} API 응답 ${r.status}: ${xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}`);
    const auth = tag(xml, 'returnAuthMsg') || tag(xml, 'errMsg');
    if (auth && !/NORMAL/.test(auth)) throw new Error(`${api} API 인증 오류: ${auth} ${tag(xml, 'returnReasonCode')}`);
    const code = tag(xml, 'resultCode');
    if (code && code !== '00' && code !== '000') throw new Error(`${api} API 오류 ${code} ${tag(xml, 'resultMsg') || ''}`);
    if (!/<items|<item>/.test(xml)) throw new Error(`${api} API 응답 형식이 달라요: ${xml.replace(/\s+/g, ' ').slice(0, 120)}`);
    const items = parse(xml);
    all.push(...items);
    const total = parseInt(tag(xml, 'totalCount') || '0', 10);
    if (all.length >= total || items.length === 0) break;
  }
  return all;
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
    const deposit = parseInt(tag(it, 'deposit').replace(/[,\s]/g, ''), 10);
    const rent = parseInt((tag(it, 'monthlyRent') || '0').replace(/[,\s]/g, ''), 10) || 0;
    const area = parseFloat(tag(it, 'excluUseAr'));
    if (!area || (!deposit && !rent)) continue;
    out.push({ name: tag(it, 'aptNm'), dong: tag(it, 'umdNm'), deposit: deposit || 0, rent, area,
      built: parseInt(tag(it, 'buildYear'), 10), year: parseInt(tag(it, 'dealYear'), 10), renew: tag(it, 'contractType') === '갱신' });
  }
  return out;
}

export function summarizeRent(list, meta) {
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
