"""집길 기능 회귀 테스트 — 외부 API 없이 실행 (실거래가 서버는 가짜 응답으로 대신).

smoke.py가 "모든 경로가 결과까지 오류 없이 열리는가"를 본다면, 이 파일은
"계산기·지도·저장값·외부 응답 처리가 실제로 맞게 동작하는가"를 봐요.

결과 표시
  ok      : 통과
  FAIL    : 실패 → 종료 코드 1 (병합 막음)
  KNOWN   : 이미 보고된 문제(QA-001 번호)가 아직 남아 있음. 실패로 세지 않음
  FIXED?  : KNOWN으로 적어 둔 문제가 고쳐진 것 같음 → 이 파일에서 KNOWN을 일반 검사로 바꿔 주세요
  PENDING : 아직 기능이 없어 검사할 수 없음(예: 체크리스트 버전). 기능이 들어오면 자동으로 검사

실행: python -m http.server 8765 &  python tests/e2e/features.py   (--only 이름,이름)
"""
import argparse
import asyncio
import json
import math
import os
import re
import sys

from playwright.async_api import async_playwright

HERE = os.path.dirname(__file__)
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
from common import (BY_NAME, BAD_TEXT, new_page, open_home, run_wizard, show_page_with,  # noqa: E402
                    app_text, BASE)

RESULTS = []


def report(status, name, detail=''):
    RESULTS.append(status)
    print(f'{status:7} {name}' + (f'  — {detail}' if detail else ''))


def data(name):
    return json.load(open(os.path.join(ROOT, 'data', name + '.json'), encoding='utf-8'))


def fixture(name):
    return json.load(open(os.path.join(ROOT, 'tests', 'fixtures', name), encoding='utf-8'))


def amounts(text):
    """화면 글자 속 금액을 모두 만원 단위 숫자로. '2.8억원', '4억 5,000만원', '3,500만원' 등."""
    out = []
    t = text.replace(',', '')
    for m in re.finditer(r'(\d+(?:\.\d+)?)\s*억(?:\s*(\d+)\s*만)?|(\d+(?:\.\d+)?)\s*만\s*원', t):
        if m.group(1):
            out.append(float(m.group(1)) * 10000 + (float(m.group(2)) if m.group(2) else 0))
        else:
            out.append(float(m.group(3)))
    return out


def has_amount(text, value, tol):
    return any(abs(a - value) <= tol for a in amounts(text))


# ---------- 기대값을 화면 코드와 따로 계산하는 '정답 계산기' (data/loanrules.json 기준) ----------
def loan_oracle(p, inc, debt, zone):
    L = data('loanrules')
    z = L['zones'][zone]
    ltv = p * z['ltv'] / 100
    cap = math.inf
    if z.get('cap'):
        cap = next(c['cap'] for c in L['caps'] if c['upTo'] is None or p <= c['upTo'])
    r = (L['assume']['rate'] + z['stress']) / 100 / 12
    n = L['assume']['years'] * 12
    f = r / (1 - (1 + r) ** -n) * 12
    dsr = max(0, (inc * L['dsr']['bank'] / 100 - debt) / f)
    return max(0, min(ltv, cap, dsr))


async def fill(page, values, wait=250):
    for k, v in values.items():
        await page.fill('#' + k, str(v))
        await page.dispatch_event('#' + k, 'input')
        await page.dispatch_event('#' + k, 'change')
    await page.wait_for_timeout(wait)


async def start(browser, scen, **kw):
    page = await new_page(browser, **kw)
    await open_home(page)
    n = await run_wizard(page, BY_NAME[scen])
    return page, n


def errs(page):
    return ['JS 오류: ' + e[:100] for e in page.jg_errors]


# ====================================================================== 계산기
async def t_loan_calculator(b):
    cases = [  # 집값, 연소득, 다른 대출 상환액 (만원)
        (70000, 6000, 0), (70000, 3000, 0), (200000, 20000, 0), (300000, 30000, 500), (40000, 5000, 1200),
        (50000, 20000, 0), (30000, 8000, 0)]  # 마지막 둘: 지방에서도 LTV가 한도를 정하는 경우
    for scen, zone in (('buy', 'regulated'), ('other-region', 'local')):
        page, _ = await start(b, scen)
        if not await show_page_with(page, '#lc'):
            report('FAIL', f'대출 계산기 [{scen}]', '계산기를 찾지 못함')
            await page.close()
            continue
        bad = []
        for p, inc, debt in cases:
            await fill(page, {'lc-p': p, 'lc-i': inc, 'lc-d': debt})
            out = await page.locator('#lcout').inner_text()
            exp = loan_oracle(p, inc, debt, zone)
            got = amounts(out)
            # 결과 카드 맨 앞 금액 = 대출 한도. 화면은 0.1억 단위로 반올림
            if not got or abs(got[0] - exp) > 600:
                bad.append(f'{p}/{inc}/{debt} 기대 {exp / 10000:.2f}억, 화면 금액 {[round(a) for a in amounts(out)][:4]}')
        report('FAIL' if bad or page.jg_errors else 'ok', f'대출 한도 = LTV·상한·DSR 중 가장 작은 값 [{scen}, {zone}] {len(cases)}건',
               '; '.join(bad + errs(page)))
        await page.close()


EXTREMES = ['0', '-1', '1e12', '99999999999', '0.5', '']


async def t_calculator_extremes(b):
    """계산기마다 극단값을 넣어도 오류·NaN·Infinity가 없어야 해요."""
    targets = [
        ('buy', '#lc', ['lc-p', 'lc-i', 'lc-d'], '#lcout'),
        ('jeonse', '#mnout', ['mn-d', 'mn-h'], '#mnout'),
        ('monthly', '#mnout', ['mn-d', 'mn-r'], '#mnout'),
        ('auction', '#auout', ['au-appr', 'au-mk', 'au-extra', 'au-margin', 'au-inc'], '#auout'),
        ('redev', '#rcout', ['rc-price', 'rc-appr', 'rc-ratio', 'rc-sale', 'rc-after', 'rc-years', 'rc-rate'], '#rcout'),
    ]
    for scen, sel, fields, out_sel in targets:
        page, _ = await start(b, scen)
        if not await show_page_with(page, sel):
            report('FAIL', f'극단값 [{scen}]', f'{sel} 없음')
            await page.close()
            continue
        fields = [f for f in fields if await page.locator('#' + f).count()]
        bad = []
        for f in fields:
            for v in EXTREMES:
                await fill(page, {f: v}, wait=120)
                out = await page.locator(out_sel).inner_text() if await page.locator(out_sel).count() else ''
                m = BAD_TEXT.search(out)
                if m:
                    bad.append(f'{f}={v!r} → "{m.group(0)}"')
        report('FAIL' if bad or page.jg_errors else 'ok', f'극단값 입력 [{scen}] 칸 {len(fields)}개 × {len(EXTREMES)}값',
               '; '.join(bad[:5] + errs(page)[:3]))
        await page.close()


async def t_jeonse_ratio(b):
    page, _ = await start(b, 'jeonse')
    ok = await show_page_with(page, '#mn-h')
    if ok:
        await fill(page, {'mn-d': 30000, 'mn-h': 40000})
        out = await page.locator('#mnout').inner_text()
        ok = '75' in out and '%' in out
    report('ok' if ok and not page.jg_errors else 'FAIL', '전세가율 = 보증금 ÷ 매매가 (3억/4억 → 75%)', '; '.join(errs(page)))
    await page.close()


async def t_auction_calculator(b):
    page, _ = await start(b, 'auction')
    if not await show_page_with(page, '#auf'):
        report('FAIL', '경매 입찰가 계산기', '계산기 없음')
        return await page.close()
    await page.select_option('#au-fail', '1')
    await page.select_option('#au-cut', '20')
    await fill(page, {'au-appr': 50000, 'au-mk': 60000, 'au-extra': 0, 'au-mv': 300, 'au-fix': 500, 'au-margin': 10, 'au-inc': 0})
    out = await page.locator('#auout').inner_text()
    bad = []
    if not has_amount(out, 40000, 1):  # 감정가 5억, 1회 유찰, 저감 20% → 최저가 4억
        bad.append('최저매각가 4억 없음')
    if not has_amount(out, 4000, 1):   # 입찰보증금 = 최저가의 10%
        bad.append('입찰보증금 4,000만 없음')
    report('FAIL' if bad or page.jg_errors else 'ok', '경매 최저가·입찰보증금 (감정 5억·1회 유찰·20%)', '; '.join(bad + errs(page)))
    await page.close()


async def t_known_redev_validation(b):
    """QA-001 P1-3: 재개발 계산기 음수 금리를 받아들여 수익을 부풀림. 고쳐지면 rc-rate에 aria-invalid가 붙어야 해요."""
    page, _ = await start(b, 'redev')
    await show_page_with(page, '#rcout')
    await fill(page, {'rc-price': 70000, 'rc-appr': 50000, 'rc-ratio': 100, 'rc-sale': 60000, 'rc-after': 100000,
                      'rc-years': 5, 'rc-rate': -20})
    invalid = await page.locator('#rc-rate[aria-invalid="true"]').count()
    report('FIXED?' if invalid else 'KNOWN', '재개발 계산기 음수 금리 입력 검사 (QA-001 P1-3)')
    await page.close()


# ====================================================================== 지도
async def t_price_map(b):
    page, _ = await start(b, 'buy')
    bad = []
    if not await show_page_with(page, '#pmap'):
        report('FAIL', '시세 지도', '#pmap 없음')
        return await page.close()
    await page.wait_for_selector('#pmsvg svg', timeout=5000)
    n_seoul = await page.locator('#pmsvg [data-pma]').count()
    if n_seoul < 25:
        bad.append(f'서울 구 {n_seoul}개')
    before = await page.locator('#pminfo').inner_text()
    gu = await page.locator('#pmsvg [data-pma]').nth(3).get_attribute('data-pma')
    await page.locator('#pmsvg [data-pma]').nth(3).dispatch_event('click')
    await page.wait_for_timeout(200)
    after = await page.locator('#pminfo').inner_text()
    if gu not in after or after == before:
        bad.append(f'{gu} 누른 뒤 설명이 안 바뀜')
    for btn in ('[data-pmk="jeonse"]', '[data-pmv="sido"]'):
        await page.click(btn)
        await page.wait_for_timeout(200)
    n_sido = await page.locator('#pmsvg [data-pma]').count()
    if n_sido < 15:
        bad.append(f'전국 시도 {n_sido}개')
    pressed = await page.locator('[data-pmk="jeonse"]').get_attribute('aria-pressed')
    if pressed != 'true':
        bad.append('전세 버튼 aria-pressed 아님')
    report('FAIL' if bad or page.jg_errors else 'ok', '시세 지도: 서울 구 → 누르기 → 전세·전국 전환', '; '.join(bad + errs(page)))
    await page.close()


async def t_price_map_missing(b):
    page = await new_page(b)
    await page.route('**/data/pricemap.json', lambda r: r.fulfill(status=404, body='x'))
    await open_home(page)
    await run_wizard(page, BY_NAME['buy'])
    await show_page_with(page, '#pmap')
    await page.wait_for_timeout(500)
    txt = await app_text(page)
    m = BAD_TEXT.search(txt)
    report('FAIL' if page.jg_errors or m else 'ok', '시세 지도 파일이 없을 때도 화면이 깨지지 않음', '; '.join(errs(page)))
    await page.close()


async def t_zone_map(b):
    page = await new_page(b)
    loaded = []
    page.on('request', lambda r: loaded.append(r.url) if '/data/zones/' in r.url else None)
    await open_home(page)
    await run_wizard(page, BY_NAME['redev'])
    bad = []
    if not await show_page_with(page, '#zmap'):
        report('FAIL', '구역 지도', '#zmap 없음')
        return await page.close()
    await page.wait_for_selector('#zmap svg', timeout=8000)
    idx = data('zones/index')
    busan = next(s for s in idx['sido'] if s['n'] == '부산')
    await page.click('#zsido button[data-sido="부산"]')
    await page.wait_for_selector('#zmap svg', timeout=8000)
    await page.wait_for_timeout(300)
    if not any(u.endswith('/data/zones/' + busan['f'] + '.json') for u in loaded):
        bad.append('부산 파일을 불러오지 않음')
    chips = await page.locator('#zchips button').count()
    if chips != len(busan['gus']):
        bad.append(f'시군구 칩 {chips}개 (자료 {len(busan["gus"])}개)')
    z = page.locator('#s-rd-map [data-z]')
    if await z.count():
        await z.first.dispatch_event('click')
        await page.wait_for_timeout(300)
        if not (await page.locator('#zdet').inner_text()).strip():
            bad.append('구역을 눌러도 상세가 비어 있음')
    else:
        bad.append('누를 수 있는 구역 없음')
    report('FAIL' if bad or page.jg_errors else 'ok', '구역 지도: 시도 전환 시 그 시도 파일만 불러오기 → 칩 수 → 구역 상세',
           '; '.join(bad + errs(page)))
    await page.close()


async def t_zone_map_missing(b):
    page = await new_page(b)
    await page.route('**/data/zones/busan.json', lambda r: r.fulfill(status=404, body='x'))
    await open_home(page)
    await run_wizard(page, BY_NAME['redev'])
    await show_page_with(page, '#zmap')
    await page.wait_for_timeout(500)
    await page.click('#zsido button[data-sido="부산"]')
    await page.wait_for_timeout(1200)
    stuck = '불러오는 중' in await page.locator('#zmap').inner_text()
    status = 'FAIL' if page.jg_errors else ('KNOWN' if stuck else 'ok')
    report(status, '구역 지도 시도 파일이 없을 때', '"불러오는 중"에서 멈춤(안내 문구 필요)' if stuck else '; '.join(errs(page)))
    await page.close()


# ====================================================================== 실거래가 서버(가짜 응답)
def worker_mock(status=200, missing=False):
    async def handle(route):
        url = route.request.url
        if status != 200:
            return await route.fulfill(status=status, content_type='application/json', body='{"error":"x"}')
        name = 'worker-stats.json' if '/stats' in url else 'worker-rent.json'
        body = fixture(name)
        if missing:  # 거래가 거의 없는 동네: 칸이 빠진 응답
            body = {k: v for k, v in body.items() if k not in ('grid', 'top', 'jeonse', 'monthly')}
            body.update({'count': 0, 'grid': {}, 'top': [], 'jeonse': {}, 'monthly': {}, 'jeonseCount': 0, 'monthlyCount': 0})
        await route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'},
                            body=json.dumps(body, ensure_ascii=False))
    return handle


async def t_worker_mock(b):
    for scen, sel, want in (('buy', '#live', ['123건', '시험단지가']), ('jeonse', '#live', ['40건']), ('monthly', '#live', ['20건'])):
        page = await new_page(b, worker=worker_mock())
        await open_home(page)
        await run_wizard(page, BY_NAME[scen])
        await show_page_with(page, sel)
        await page.wait_for_timeout(600)
        txt = await page.locator(sel).first.inner_text()
        miss = [w for w in want if w not in txt]
        m = BAD_TEXT.search(txt)
        report('FAIL' if miss or m or page.jg_errors else 'ok', f'실거래 평균 카드가 서버 응답을 그대로 보여줌 [{scen}]',
               '; '.join([f'"{w}" 없음' for w in miss] + ([f'"{m.group(0)}"'] if m else []) + errs(page)))
        await page.close()
    for label, mock in (('서버 오류(502)', worker_mock(502)), ('거래 0건', worker_mock(missing=True))):
        for scen in ('buy', 'jeonse'):
            page = await new_page(b, worker=mock)
            await open_home(page)
            await run_wizard(page, BY_NAME[scen])
            await show_page_with(page, '#live')
            await page.wait_for_timeout(600)
            m = BAD_TEXT.search(await app_text(page))
            report('FAIL' if m or page.jg_errors else 'ok', f'실거래 서버 {label}일 때 화면 유지 [{scen}]',
                   '; '.join(([f'"{m.group(0)}"'] if m else []) + errs(page)))
            await page.close()


# ====================================================================== 저장값
async def t_restore(b):
    bad = []
    # 1) 테마
    page = await new_page(b, theme='dark')
    await open_home(page)
    await page.reload()
    await page.wait_for_selector('[data-s]')
    if await page.evaluate('document.documentElement.dataset.theme') != 'dark':
        bad.append('다크 모드가 새로고침 뒤 유지 안 됨')
    await page.close()
    # 2) 지난 결과 다시 보기 + 체크리스트 체크 유지
    page, n = await start(b, 'jeonse')
    if await show_page_with(page, '#ck'):
        boxes = page.locator('#ck input[type=checkbox]')
        for i in (0, 2):
            await boxes.nth(i).check()
        await page.wait_for_timeout(150)
    else:
        bad.append('체크리스트 없음')
    await page.reload()
    await page.wait_for_selector('[data-s]')
    if not await page.locator('#resume').count():
        bad.append('"지난번 결과 다시 보기" 버튼 없음')
    else:
        await page.click('#resume')
        await page.wait_for_selector('#app section.blk')
        n2 = await page.locator('#app section.blk').count()
        if n2 != n:
            bad.append(f'다시 보기 페이지 수 {n2} (처음 {n})')
        if await show_page_with(page, '#ck'):
            st = await page.locator('#ck input[type=checkbox]').evaluate_all('els=>els.map(e=>e.checked)')
            if not (st[0] and st[2] and not st[1]):
                bad.append(f'체크 상태 복원 안 됨 {st[:4]}')
    bad += errs(page)
    await page.close()
    report('FAIL' if bad else 'ok', '저장값 복원: 테마 · 지난 결과 · 체크리스트', '; '.join(bad))


CORRUPT = ['{bad json', '123', '[]', 'null', '"text"', '{"x":{"y":[1,{"z":null}]}}', '{"서울":{"v":"abc"}}']
KEYS = ['jg-profile', 'jg-fold', 'jg-ck', 'jg-ck2', 'jg-score', 'jg-aurate', 'jg-mode', 'jg-inputs', 'jg-theme']


async def t_corrupt_storage(b):
    """예전 형식·깨진 값이 남아 있어도 첫 화면·결과·다시 보기가 열려야 해요(업데이트 후 기존 사용자 보호)."""
    bad = []
    for v in CORRUPT:
        for scen in ('buy', 'jeonse', 'auction'):
            page = await new_page(b, storage={k: v for k, v in zip(KEYS, [v] * len(KEYS))})
            await open_home(page)
            if await page.locator('#resume').count():
                await page.click('#resume')
                await page.wait_for_timeout(400)
                await page.click('#restart') if await page.locator('#restart:visible').count() else None
                await open_home(page)
            n = await run_wizard(page, BY_NAME[scen])
            for i in range(n):
                await page.evaluate(f'showPage({i})')
            if n == 0 or page.jg_errors:
                bad.append(f'{v!r} [{scen}] ' + ('결과 없음' if n == 0 else page.jg_errors[0][:80]))
            await page.close()
    report('FAIL' if bad else 'ok', f'깨진·예전 저장값 {len(CORRUPT)}종 × 키 {len(KEYS)}개 × 3경로', '; '.join(bad[:4]))


async def t_checklist_version(b):
    """체크리스트 문구가 바뀌면 예전 체크를 지워야 해요(PR #6 문제점 3). 버전 표시가 생기면 자동으로 검사해요."""
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    versioned = re.search(r"jg-ck\d|jg-ck-v\d|CK_VER|ckVer", html)
    if not versioned:
        report('PENDING', '체크리스트 버전 변경 시 예전 체크 초기화', 'index.html에 체크리스트 버전 표시 없음(jg-ck2·CK_VER 등)')
        return
    legacy = json.dumps({str(i): True for i in range(12)})
    page = await new_page(b, storage={'jg-ck': legacy})
    await open_home(page)
    await run_wizard(page, BY_NAME['jeonse'])
    await show_page_with(page, '#ck')
    st = await page.locator('#ck input[type=checkbox]').evaluate_all('els=>els.map(e=>e.checked)')
    report('FAIL' if any(st) or page.jg_errors else 'ok', '체크리스트 버전 변경 시 예전 체크 초기화',
           f'예전 체크가 남음 {st}' if any(st) else '; '.join(errs(page)))
    await page.close()


async def t_dock_navigation(b):
    bad = []
    for scen in ('buy', 'redev', 'auction'):
        page, n = await start(b, scen)
        links = await page.locator('#dock [data-go]').evaluate_all('els=>els.map(e=>e.dataset.go)')
        for go in links:
            await page.click(f'#dock [data-go="{go}"]')
            await page.wait_for_timeout(250)
            vis = await page.evaluate(f"(()=>{{const e=document.getElementById({go!r});return !!e&&!e.closest('section.blk').hidden}})()")
            if not vis:
                bad.append(f'{scen}:{go}')
        bad += errs(page)
        await page.close()
    report('FAIL' if bad else 'ok', '하단 메뉴를 누르면 그 페이지로 이동 (매매·재개발·경매)', '; '.join(bad))


TESTS = [t_loan_calculator, t_jeonse_ratio, t_auction_calculator, t_calculator_extremes, t_known_redev_validation,
         t_price_map, t_price_map_missing, t_zone_map, t_zone_map_missing, t_worker_mock,
         t_restore, t_corrupt_storage, t_checklist_version, t_dock_navigation]


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only')
    a = ap.parse_args()
    tests = [t for t in TESTS if not a.only or t.__name__[2:] in a.only.split(',')]
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for t in tests:
            try:
                await t(b)
            except Exception as e:  # 테스트 자체 오류도 실패로
                report('FAIL', t.__name__, 'Exception: ' + str(e).splitlines()[0][:150])
        await b.close()
    f = RESULTS.count('FAIL')
    print(f"\nok {RESULTS.count('ok')} · FAIL {f} · KNOWN {RESULTS.count('KNOWN')} · FIXED? {RESULTS.count('FIXED?')} · PENDING {RESULTS.count('PENDING')}")
    sys.exit(1 if f else 0)


if __name__ == '__main__':
    asyncio.run(main())
