// 지역 상세 카드 (서울 25개 구 시범, CT-018 R1) — MAP-DEV-003
// 순수 모듈이에요: DOM·전역 변수·저장소·네트워크를 쓰지 않아요. index.html 연결은 INT 슬롯(CT-017)에서.
//   buildCardModel(entry, opts) → 화면에 그릴 칸 목록(상태·값·기준일·출처)
//   renderCardHTML(model)       → 이스케이프된 HTML 문자열 (버튼은 data-feature만, 동작은 붙이지 않음)
// 원칙: 모르는 값은 0이 아니라 상태로 보여 줘요. 상위 지역 값·기사 값·테스트 값은 늘 표시해요.
//       금액은 공식 단위 확인 전에는 숫자를 보여 주지 않아요(CT-028).

export const STATUS = {
  verified: '확인됨',
  parent: '상위 지역 값',
  na: '해당 없음',
  insufficient: '자료 부족',
  pending: '준비 중',
};
export const ORIGIN = { official: '공식 통계', article: '기사·민간 자료', compiled: '여러 자료 정리', test: '테스트 자료', derived: '계산값' };
// 기준일에서 며칠 지나면 '지난 자료'로 볼지
export const MAX_AGE_DAYS = { weekly: 14, regulation: 31, zones: 120, auctionRate: 62, court: 365, realtrade: 2 };

const DAY = 86400e3;
export function freshness(ref, maxDays, today) {
  if (!ref || !today) return 'unknown';
  const d = parseRef(ref);
  if (!d) return 'unknown';
  return (toTime(today) - d) / DAY > maxDays ? 'stale' : 'current';
}
function toTime(t) { return t instanceof Date ? t.getTime() : Date.parse(t); }
// '2026-11-23' · '2026-11' · '2026-11-30T05:03:46Z' · '2026년 10월'
function parseRef(ref) {
  const s = String(ref);
  let m = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 28);
  m = s.match(/(\d{4})년\s*(\d{1,2})월/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, 28);
  return null;
}

export function pct(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
}
// ISO 시각 → 한국 시간 'YYYY-MM-DD HH:MM 조회'
export function kstStamp(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t + 9 * 3600e3).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)} 조회`;
}
const ym = (s) => (/^\d{6}$/.test(String(s)) ? `${String(s).slice(0, 4)}.${String(s).slice(4)}` : null);

function row(key, label, layer, value, extra = {}) {
  const st = layer && STATUS[layer.status] ? layer.status : 'insufficient';
  return {
    key, label, status: st, statusLabel: STATUS[st],
    value: st === 'verified' || st === 'parent' ? value : null,
    origin: layer && layer.origin || null, originLabel: layer && ORIGIN[layer.origin] || null,
    date: layer && (layer.period_label || layer.reference_date) || null,
    sourceIds: layer && layer.source_ids || [],
    stale: false, note: layer && layer.note || null,
    ...extra,
  };
}

function regulationRow(L, today) {
  const v = L && L.value;
  const r = row('regulation', '규제', L,
    v && typeof v.regulated === 'boolean' ? (v.regulated ? '규제지역으로 기록돼 있어요' : '규제지역 아님으로 기록돼 있어요') : null);
  if (L && L.validity && L.validity.status !== 'verified') {
    r.hold = true;
    r.detail = '지정 기간·대상을 확인하는 중이라 대출·세금 판정은 보류해요';
  }
  r.stale = freshness(L && L.reference_date, MAX_AGE_DAYS.regulation, today) === 'stale';
  return r;
}

function weeklyRow(key, label, L, today) {
  const r = row(key, label, L, L ? pct(L.value) : null);
  if (r.value === null && (r.status === 'verified' || r.status === 'parent')) { r.status = 'insufficient'; r.statusLabel = STATUS.insufficient; }
  if (L && L.status === 'parent') r.detail = '서울 전체 값이에요(구별 값 없음)';
  r.stale = freshness(L && L.reference_date, MAX_AGE_DAYS.weekly, today) === 'stale';
  return r;
}

function zonesRow(L, today) {
  const n = L && Number.isInteger(L.count) ? L.count : null;
  const r = row('zones', '등록 정비구역', L, n === null ? null : `${n}곳`);
  if (r.value === null && r.status === 'verified') { r.status = 'insufficient'; r.statusLabel = STATUS.insufficient; }
  // 등록분만 센 숫자는 '전체'가 아니에요. coverage가 complete일 때만 0을 '없음'으로 말할 수 있어요
  if (L && L.coverage !== 'complete') r.detail = '등록 자료 기준(전체 구역 수 아님)';
  if (n === 0 && L.coverage !== 'complete') { r.status = 'insufficient'; r.statusLabel = STATUS.insufficient; r.value = null; }
  if (L && L.by_stage) r.breakdown = L.by_stage;
  if (L && L.stale_count) r.detail += ` · 최근 소식 확인 필요 ${L.stale_count}곳`;
  r.stale = freshness(L && L.reference_date, MAX_AGE_DAYS.zones, today) === 'stale';
  return r;
}

function auctionRows(L, today) {
  const R = L && L.rate, C = L && L.court;
  const rate = row('auctionRate', '경매 낙찰가율', R, R && typeof R.value === 'number' ? `${R.value}%` : null);
  if (R && R.status === 'parent') rate.detail = '서울 아파트 전체 값이에요(구별 값 없음)';
  rate.stale = freshness(R && R.period_label, MAX_AGE_DAYS.auctionRate, today) === 'stale';
  const court = row('court', '관할 법원', C, C && C.value ? C.value : null);
  court.link = C && C.check_url || null;
  court.detail = '입찰 전 동 이름으로 공식 관할을 한 번 더 확인하세요';
  return [rate, court];
}

// live: Worker /stats 응답(선택). 금액은 unitConfirmed일 때만 숫자로.
// 받은 값을 믿기 전에 검사해요: 같은 지역(lawd)인지, 건수·개월·평균이 올바른 숫자인지, 조회 시각이 있는지.
const isCount = (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const isMonths = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 36;
const bad = (why) => ({ ...row('realtrade', '실거래 요약', { status: 'insufficient' }, null), detail: why });

export function validateLive(live, code) {
  if (!live || typeof live !== 'object') return '실거래를 불러오지 못했어요';
  if (live.error) return '실거래를 불러오지 못했어요';
  if (!code || String(live.lawd) !== String(code)) return '다른 지역의 응답이라 쓰지 않았어요';
  if (!isCount(live.count)) return '실거래 건수가 올바르지 않아 보여 드리지 않아요';
  if (!isMonths(live.months)) return '조회 기간이 올바르지 않아 보여 드리지 않아요';
  return null;
}

function realtradeRow(L, live, opts, code) {
  const base = { ...L, status: 'pending', note: null };
  if (!live) return { ...row('realtrade', '실거래 요약', base, null), detail: '불러오기 전이에요' };
  const why = validateLive(live, code);
  if (why) return bad(why);
  const from = ym(live.from), to = ym(live.to);
  const partial = live.complete === false;
  const head = partial
    ? (live.count > 0 ? `최근 ${live.months}개월 일부만 받아 ${live.count.toLocaleString()}건 이상` : `최근 ${live.months}개월 일부만 받아 건수를 확인하지 못했어요`)
    : `최근 ${live.months}개월 ${live.count.toLocaleString()}건`;
  const parts = [head, from && to ? `${from}~${to} 계약` : null].filter(Boolean);
  const stamp = kstStamp(live.updated);
  const r = row('realtrade', '실거래 요약', { status: 'verified', origin: 'official', source_ids: ['molit-rtms'], reference_date: stamp }, parts.join(' · '));
  const a84 = live.grid && live.grid['84'] && live.grid['84'].any;
  const avgOk = a84 && typeof a84.avg === 'number' && Number.isFinite(a84.avg) && a84.avg > 0 && isCount(a84.n);
  if (opts.unitConfirmed && avgOk) r.amount = `84㎡ 평균 ${Math.round(a84.avg / 1000) / 10}억 (${a84.n}건)`;
  else r.amount = null;
  // 신고 진행 중: 기간 끝이 이번 달(한국 시간)이면 아직 신고가 더 들어올 수 있어요
  const nowYm = opts.today ? String(opts.today).slice(0, 7).replace('-', '') : (stamp ? stamp.slice(0, 7).replace('-', '') : null);
  const open = to && nowYm && String(live.to) >= nowYm;
  r.stale = !!live.stale;
  r.detail = [opts.unitConfirmed ? null : '금액은 공식 단위 확인 뒤 보여 드려요',
    partial ? '일부만 받았어요' : null,
    live.stale ? '지난 자료예요 (서버가 이전 응답을 다시 보여 줘요)' : null,
    stamp ? null : '조회 시각을 알 수 없어요',
    open ? '이번 달 계약은 신고가 계속 들어와 건수가 늘 수 있어요' : null,
    L && L.methodology].filter(Boolean).join(' · ');
  if (live.count === 0 && !partial) r.value = `최근 ${live.months}개월 거래 0건`;
  return r;
}

export function entryPoints(region) {
  const prefill = { sido: region.sido, district: region.name, lawd: region.region_code };
  return [
    { feature: 'buy', label: '이 지역 매매 보기', prefill },
    { feature: 'rent', label: '이 지역 전·월세 보기', prefill },
    { feature: 'redev', label: '이 지역 정비사업 보기', prefill },
    { feature: 'auction', label: '이 지역 경매 보기', prefill },
  ];
}

export function buildCardModel(entry, opts = {}) {
  const reg = entry && entry.region || {};
  const today = opts.today || null;
  if (reg.status !== 'verified' || !/^\d{5}$/.test(String(reg.region_code || ''))) {
    return { ok: false, title: reg.name || '이 지역', code: null, reason: '지역 코드를 확인하는 중이라 자료를 연결하지 않았어요', rows: [], entries: [], pending: [] };
  }
  const L = entry.layers || {};
  const W = L.weekly || {};
  const rows = [
    regulationRow(L.regulation, today),
    weeklyRow('weeklySale', '매매 주간 변동', W.sale, today),
    weeklyRow('weeklyJeonse', '전세 주간 변동', W.jeonse, today),
    zonesRow(L.zones, today),
    ...auctionRows(L.auction, today),
    realtradeRow(L.realtrade, opts.live && opts.live.stats, opts, reg.region_code),
  ];
  const pending = [['supply', '공급'], ['transport', '교통'], ['school', '교육'], ['life', '생활']]
    .filter(([k]) => !L[k] || L[k].status === 'pending').map(([, n]) => n);
  return { ok: true, title: `${reg.sido} ${reg.name}`, code: reg.region_code, rows, entries: entryPoints(reg), pending,
    test: rows.some((r) => r.origin === 'test') };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderCardHTML(m, sources = {}) {
  if (!m.ok) return `<section class="rgc" aria-label="${esc(m.title)} 지역 요약"><h3>${esc(m.title)}</h3><p class="rgc-hold">${esc(m.reason)}</p></section>`;
  const src = (ids) => ids.map((id) => sources[id] ? (sources[id].publisher || id) : id).filter(Boolean).slice(0, 2).join(', ');
  const li = (r) => `<li class="rgc-row" data-key="${esc(r.key)}" data-status="${esc(r.status)}">`
    + `<span class="rgc-k">${esc(r.label)}</span>`
    + `<span class="rgc-v">${r.value != null ? esc(r.value) : '—'}</span>`
    + `<span class="rgc-st">${esc(r.statusLabel)}${r.originLabel ? ' · ' + esc(r.originLabel) : ''}${r.stale ? ' · 지난 자료' : ''}${r.hold ? ' · 판정 보류' : ''}</span>`
    + (r.amount ? `<span class="rgc-amt">${esc(r.amount)}</span>` : '')
    + (r.detail ? `<small class="rgc-d">${esc(r.detail)}</small>` : '')
    + (r.date || r.sourceIds.length ? `<small class="rgc-src">${r.date ? '기준 ' + esc(r.date) : ''}${r.sourceIds.length ? ' · 출처 ' + esc(src(r.sourceIds)) : ''}</small>` : '')
    + (r.link ? `<a class="rgc-lnk" href="${esc(r.link)}" target="_blank" rel="noopener">공식 관할 확인</a>` : '')
    + '</li>';
  return `<section class="rgc" aria-label="${esc(m.title)} 지역 요약">`
    + `<h3>${esc(m.title)}</h3>`
    + (m.test ? '<p class="rgc-test" role="note">테스트 자료가 섞여 있어요. 실제 판단에 쓰지 마세요.</p>' : '')
    + `<ul class="rgc-list">${m.rows.map(li).join('')}</ul>`
    + (m.pending.length ? `<p class="rgc-pend">${esc(m.pending.join('·'))} 정보는 준비 중이에요</p>` : '')
    + `<div class="rgc-go">${m.entries.map((e) => `<button type="button" data-feature="${esc(e.feature)}" data-lawd="${esc(e.prefill.lawd)}">${esc(e.label)}</button>`).join('')}</div>`
    + '</section>';
}
