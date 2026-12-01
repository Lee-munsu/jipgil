// CT-120 슬롯7 후보(경매 패치안 A'): 경락대출 참고값의 '상한 구간'을 시세(mk)로 고르는 보수 보정.
// index.html은 바꾸지 않아요. 후보 코드는 아래 candidate()에 그대로 있고(명세 docs/CT-120-INT-SPEC.md 3절), 실제 bankLim을 꺼내 써서 비교해요.
// 슬롯7이 열리면 candidate와 똑같은 줄을 index.html auBidRun에 넣고, 이 시험의 SLOT7_APPLIED 검사가 켜져요.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const LR = JSON.parse(readFileSync(new URL('../data/loanrules.json', import.meta.url), 'utf8'));
const hasAuctionLoan = /au-bankv/.test(html) && /AUC\.loanState/.test(html);       // PR #20(AUC-DEV-003) 이후 모양
const pick = (re) => { const m = html.match(re); assert.ok(m); return m[0]; };
const annSrc = pick(/(function annuity\([^]*?\n|const annuity=[^\n]*\n)/);
const blSrc = pick(/function bankLim\(p,inc,debt,u\)\{[\s\S]*?return\{lim[^}]*\}\}/);
const D = { lr: LR };
const bankLim = new Function('D', 'loanAsm', annSrc + '\n' + blSrc + '\nreturn bankLim;')(D, () => ({ rate: LR.assume.rate, years: LR.assume.years }));
const REG = { zone: 'regulated' }, CAPITAL = { zone: 'capital' }, LOCAL = { zone: 'local' };

// 현재 코드(auBidRun)의 대출 줄과 같은 동작
const current = (u, bankv, inc, ls) => (ls === 'est' ? bankLim(bankv, inc, 0, u).lim : 0);
// 후보: 한도 계산은 그대로(LTV 기준 = 금융기관 인정가액 bankv), 상한 구간만 시세 mk로 다시 골라 min.
function candidate(u, bankv, inc, ls, mk) {
  const z0 = D.lr.zones[u.zone || 'local'];
  if (!z0) return 0;                                                   // 알 수 없는 지역 구분이면 계산 안 함(bankLim 예외 전에 막아요)
  const bl = ls === 'est' ? bankLim(bankv, inc, 0, u) : null;
  const capMk = !z0 ? null : z0.cap ? ((D.lr.caps.find((c) => c.upTo == null || mk <= c.upTo) || { cap: 0 }).cap) : Infinity;   // Infinity는 자료가 cap:false로 '상한 없음'을 명시한 지방만
  return bl && capMk !== null && mk > 0 && isFinite(mk) ? Math.min(bl.lim, capMk) : 0;
}

test('후보는 어떤 경우에도 현재 값보다 커지지 않아요(보수) · 상한 구간이 같으면 같아요', () => {
  let diff = 0, same = 0;
  for (const u of [REG, CAPITAL, LOCAL]) for (const bankv of [40000, 90000, 140000, 160000, 200000, 260000]) for (const mk of [50000, 120000, 150000, 160000, 220000, 260000, 400000]) for (const inc of [5000, 20000, 60000]) {
    const a = current(u, bankv, inc, 'est'), b = candidate(u, bankv, inc, 'est', mk);
    assert.ok(b <= a + 1e-9, JSON.stringify({ u, bankv, mk, inc, a, b }));
    if (b < a) diff++; else same++;
  }
  assert.ok(diff > 0 && same > 0, '일부는 줄고 일부는 같아야 해요: ' + diff + '/' + same);
});

test('QA P1-4 사례: 규제지역 시세 16억·인정가액 14억 → 상한 6억 구간(현재)이 아니라 4억 구간', () => {
  const a = current(REG, 140000, 60000, 'est'), b = candidate(REG, 140000, 60000, 'est', 160000);
  assert.equal(a, 56000);                 // LTV 40% = 5.6억, 상한 6억 구간 → 5.6억
  assert.equal(b, 40000);                 // 시세 16억 → 15~25억 구간 상한 4억
  const c = candidate(CAPITAL, 140000, 60000, 'est', 160000);
  assert.equal(c, 40000); assert.equal(current(CAPITAL, 140000, 60000, 'est'), 60000);   // 수도권 비규제 70% → 현재 6억(상한), 후보 4억
});

test('지방(상한 없음 명시)·상태 보류·알 수 없는 값은 그대로/보류', () => {
  assert.equal(candidate(LOCAL, 140000, 60000, 'est', 400000), current(LOCAL, 140000, 60000, 'est'));   // cap:false → Infinity 유지(자료가 명시)
  for (const ls of ['needval', 'unknown', 'zero', 'blocked']) assert.equal(candidate(REG, 140000, 60000, ls, 160000), 0);
  assert.equal(candidate({ zone: 'typo' }, 140000, 60000, 'est', 160000), 0);
  // 시세가 비정상이면 숫자를 만들지 않아요(0 = 계산 안 함 → 화면은 '미확정'으로 보여야 해요)
  for (const mk of [NaN, 0, -1, Infinity, undefined]) assert.equal(candidate(REG, 140000, 60000, 'est', mk), 0, String(mk));
});

test('현재 index.html 상태 기록: 슬롯7 적용 전이면 대출 줄이 bankLim 한 번 호출, 적용되면 시세 상한을 쓴다', (t) => {
  if (!hasAuctionLoan) return t.skip('PR #20 이전 모양(au-bankv 없음) — 합친 상태에서만 확인');
  const applied = /capMk/.test(html);
  const line = html.match(/const bankv=v\.bankv[^\n]*/)[0];
  if (!applied) {
    assert.ok(/bankLim\(bankv,inc,0,u\)\.lim/.test(line), '현재 줄: ' + line);   // 기존 부채 0 고정 = 아래 CT 확인 사항
  } else {
    assert.ok(/Math\.min\(bl\.lim,capMk\)/.test(html));
  }
});

test('KNOWN-HAZARD: 경락대출 참고값은 기존 부채를 0으로 고정해요(경매 화면에 기존 부채 칸 없음)', () => {
  const noDebt = bankLim(140000, 20000, 0, REG).lim, withDebt = bankLim(140000, 20000, 6000, REG).lim;
  assert.ok(withDebt < noDebt, '기존 부채가 있으면 DSR이 더 빡빡해요 → 0 가정은 한도를 크게 보여줄 수 있어요(손해 방향)');
});
