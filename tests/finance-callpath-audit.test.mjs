// CT-120 금융 직접 호출 경로 감사: index.html의 실제 bankLim·taxPct를 꺼내 위험 지점을 '현재 동작 그대로' 고정하고,
// 후보 bankLimSafe(연결 전 참고 구현, 화면 미연결)가 정상값은 같게·모르는 값은 보류하는지 확인해요.
// KNOWN-HAZARD 시험은 '아직 안 고쳐졌다'는 기록이에요. index.html을 고치는 슬롯에서 기대값을 뒤집으세요(그때 이 시험이 실패해서 알려줘요).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const LR = JSON.parse(readFileSync(new URL('../data/loanrules.json', import.meta.url), 'utf8'));
const pick = (re, what) => { const m = html.match(re); assert.ok(m, 'index.html에서 ' + what + '를 찾지 못했어요'); return m[0]; };
const annSrc = pick(/(function annuity\([^]*?\n|const annuity=[^\n]*\n)/, 'annuity');
const blSrc = pick(/function bankLim\(p,inc,debt,u\)\{[\s\S]*?return\{lim[^}]*\}\}/, 'bankLim');
const tpSrc = pick(/^function taxPct\(p,after,reg\)\{.*\}$/m, 'taxPct');
// bankLim은 #4 이후 loanAsm()(사용자가 바꾼 금리·기간)을, 그 전에는 D.lr.assume을 써요 → 두 모양 모두 같은 기본값(자료의 assume)으로 돌려요.
const ASSUME = (lr) => ({ rate: lr.assume.rate, years: lr.assume.years });
const mkBank = (lr) => new Function('D', 'loanAsm', annSrc + '\n' + blSrc + '\nreturn bankLim;')({ lr }, () => ASSUME(lr));
const bankLim = mkBank(LR);
const taxPct = new Function(tpSrc + '; return taxPct;')();
const clone = (x) => JSON.parse(JSON.stringify(x));
const REG = { zone: 'regulated' }, CAPITAL = { zone: 'capital' }, LOCAL = { zone: 'local' };

// ---- 후보(연결 전): 알 수 없는 값을 '제한 없음'으로 두지 않아요. cap:false(자료에 명시된 비적용)만 제한 없음으로 봐요. ----
function bankLimSafe(D, p, inc, debt, u) {
  const L = D.lr, z = L && L.zones && L.zones[(u && u.zone) || 'local'];
  const num = (v) => typeof v === 'number' && isFinite(v);
  const hold = (why) => ({ state: 'hold', lim: null, by: null, parts: [], why });
  if (!z) return hold('zone-unknown');
  if (!num(p) || p <= 0) return hold('price-unknown');
  if (!num(inc) || inc < 0) return hold('income-unknown');
  if (!num(debt) || debt < 0) return hold('debt-unknown');          // 기존 부채 모름 ≠ 0
  if (!num(z.ltv) || z.ltv < 0 || z.ltv > 100) return hold('ltv-unknown');
  if (!L.dsr || !num(L.dsr.bank) || L.dsr.bank <= 0) return hold('dsr-unknown');
  if (!num(z.stress)) return hold('stress-unknown');
  if (typeof z.cap !== 'boolean') return hold('cap-unknown');        // true/false로 명시되지 않으면 모름
  let cap = Infinity;
  if (z.cap) { const c = Array.isArray(L.caps) && L.caps.find((c) => c.upTo == null || p <= c.upTo); if (!c || !num(c.cap)) return hold('cap-table-unknown'); cap = c.cap; }
  const A = ASSUME(L);
  const f = new Function(annSrc + '; return annuity;')()(A.rate + z.stress, A.years);
  const parts = [['LTV 한도', p * z.ltv / 100], ['주담대 상한', cap], ['DSR 한도', Math.max(0, (inc * L.dsr.bank / 100 - debt) / f)]].filter((x) => isFinite(x[1]));
  const by = parts.reduce((a, b) => (b[1] < a[1] ? b : a), parts[0]);
  return { state: 'estimate', lim: Math.max(0, by[1]), by, parts };
}

test('정상 입력: 현재 bankLim과 후보 bankLimSafe가 같은 한도·같은 구속 제약 (격자 비교)', () => {
  let n = 0;
  for (const u of [REG, CAPITAL, LOCAL]) for (const p of [30000, 60000, 100000, 150000, 150001, 200000, 250000, 300000]) for (const inc of [0, 3000, 8000, 20000]) for (const debt of [0, 500, 5000]) {
    const a = bankLim(p, inc, debt, u), b = bankLimSafe({ lr: LR }, p, inc, debt, u);
    assert.equal(b.state, 'estimate');
    assert.equal(b.lim, a.lim, JSON.stringify({ p, inc, debt, u })); assert.equal(b.by[0], a.by[0]); n++;
  }
  assert.equal(n, 3 * 8 * 4 * 3);
});

test('KNOWN-HAZARD H1: 값이 비면(NaN·undefined) 그 제약을 조용히 버리고 남은 제약으로 한도를 내요', () => {
  const ok = bankLim(100000, 8000, 0, REG);
  assert.deepEqual(ok.parts.map((x) => x[0]), ['LTV 한도', '주담대 상한', 'DSR 한도']);
  for (const [name, args, dropped] of [['기존 부채 undefined', [100000, 8000, undefined, REG], 'DSR 한도'], ['기존 부채 NaN', [100000, 8000, NaN, REG], 'DSR 한도'], ['소득 NaN', [100000, 8000 * NaN, 0, REG], 'DSR 한도'], ['지방 소득 NaN', [100000, NaN, 0, LOCAL], 'DSR 한도']]) {
    const r = bankLim(...args);
    assert.ok(!r.parts.some((x) => x[0] === dropped), name + ': DSR가 조용히 빠졌어요');
    assert.ok(Number.isFinite(r.lim) && r.lim > 0, name + ': 그래도 한도 숫자를 내요');
    const s = bankLimSafe({ lr: LR }, ...args); assert.equal(s.state, 'hold', name); assert.equal(s.lim, null, name);
  }
  // 집값 NaN이면 LTV가 빠지고 상한 구간이 '가장 작은' 쪽으로 가서 2억이라는 근거 없는 숫자가 나와요
  const pn = bankLim(NaN, 8000, 0, REG); assert.equal(pn.lim, 20000);
  assert.equal(bankLimSafe({ lr: LR }, NaN, 8000, 0, REG).state, 'hold');
});

test('KNOWN-HAZARD H2: 자료(loanrules.json)가 비면 조용히 틀린 숫자 또는 예외', () => {
  const noDsr = clone(LR); delete noDsr.dsr.bank;
  assert.ok(Number.isFinite(mkBank(noDsr)(100000, 8000, 0, REG).lim), 'DSR 기준이 없어도 한도 숫자를 내요');
  assert.equal(bankLimSafe({ lr: noDsr }, 100000, 8000, 0, REG).state, 'hold');
  const noLtv = clone(LR); noLtv.zones.regulated.ltv = undefined;
  const r = mkBank(noLtv)(100000, 8000, 0, REG); assert.ok(!r.parts.some((x) => x[0] === 'LTV 한도'), 'LTV가 빠진 채 DSR·상한만으로 계산');
  assert.equal(bankLimSafe({ lr: noLtv }, 100000, 8000, 0, REG).state, 'hold');
  const noCapFlag = clone(LR); delete noCapFlag.zones.regulated.cap;
  assert.equal(mkBank(noCapFlag)(300000, 8000, 0, REG).by[0] !== '주담대 상한', true, 'cap 표시가 없으면 상한 없음(Infinity)으로 보고 상한을 건너뛰어요');
  assert.equal(bankLimSafe({ lr: noCapFlag }, 300000, 8000, 0, REG).state, 'hold');
  assert.throws(() => bankLim(100000, 8000, 0, { zone: 'typo' }), /ltv/);
  assert.equal(bankLimSafe({ lr: LR }, 100000, 8000, 0, { zone: 'typo' }).why, 'zone-unknown');
  const noCaps = clone(LR); noCaps.caps = [];
  assert.throws(() => mkBank(noCaps)(100000, 8000, 0, REG));
  assert.equal(bankLimSafe({ lr: noCaps }, 100000, 8000, 0, REG).state, 'hold');
});

test('KNOWN-HAZARD H3: 음수 기존 부채가 DSR 여력을 부풀려요(화면 입력 검사가 막지만 함수는 막지 않음)', () => {
  assert.ok(bankLim(100000, 8000, -5000, REG).parts.find((x) => x[0] === 'DSR 한도')[1] > bankLim(100000, 8000, 0, REG).parts.find((x) => x[0] === 'DSR 한도')[1]);
  assert.equal(bankLimSafe({ lr: LR }, 100000, 8000, -5000, REG).state, 'hold');
  assert.equal(bankLim(-100000, 8000, 0, REG).lim, 0);   // 음수 집값은 0으로 둔갑
  assert.equal(bankLimSafe({ lr: LR }, -100000, 8000, 0, REG).state, 'hold');
});

test('KNOWN-HAZARD H4: taxPct는 NaN 집값을 최고 구간(3.3%)으로, 주택 수 undefined를 다주택 쪽으로 계산해요', () => {
  assert.equal(taxPct(50000, 1, false), 1.1);                       // 정상
  assert.ok(Math.abs(taxPct(NaN, 1, false) - 3.3) < 1e-9);          // 알 수 없는 집값 → 고가 세율
  assert.equal(taxPct(50000, undefined, true), 12.4);               // 주택 수 모름 → 규제 중과(비용을 높게: 보수)
  assert.equal(taxPct(-1, 1, false), 1.1);
  // 호출처 중 ‘/100’으로 쓰는 곳(경매 rateFn)에 null을 넘기면 0이 되므로, 후보 taxPct는 null이 아니라 호출처가 보류 처리해야 해요
  assert.equal(null / 100, 0);
});

test('호출 경로 목록: 실제 index.html의 bankLim·taxPct 호출처 수를 기록(바뀌면 감사를 다시)', () => {
  const calls = (name) => (html.match(new RegExp('\\b' + name + '\\(', 'g')) || []).length;
  const info = { 'bankLim 호출(정의 포함)': calls('bankLim'), 'taxPct 호출(정의 포함)': calls('taxPct'), 'JGFinance 사용': (html.match(/JGFinance|JGLoanLimit/g) || []).length };
  assert.equal(info['JGFinance 사용'], 0, '화면은 아직 lib/finance-core·loan-limit-core를 쓰지 않아요');
  assert.ok(info['bankLim 호출(정의 포함)'] >= 3 && info['taxPct 호출(정의 포함)'] >= 6, JSON.stringify(info));
  // calcLoan은 bankLim을 부르지 않고 같은 식을 인라인으로 한 번 더 가지고 있어요(중복 경로)
  assert.ok(/function calcLoan\(\)[\s\S]{0,900}let cap=Infinity/.test(html), 'calcLoan 인라인 중복 식');
});
