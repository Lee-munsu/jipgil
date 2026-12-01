"""정비사업 화면 연결 확인 (REDEV-DEV-003, CT-022).

index.html에 lib/redev-core.js가 연결된 뒤에 쓰는 화면 테스트예요.
- 연결 전에는 PENDING만 내고 실패로 세지 않아요(연결 전 main에서 CI를 깨지 않게).
- 연결 PR에서 이름을 redev_dom.py로 바꾸면 #11 CI의 *_dom.py 자동 실행에 들어가요.
- 기존 결과 유지: JG_BASE_ORIG(연결 전 화면 주소)를 주면 같은 입력에서 결과 목록·시나리오 글자가 같은지 비교해요.

실행: JG_BASE=http://localhost:8765 [JG_BASE_ORIG=http://localhost:8766] python3 tests/e2e/redev_connect_check.py
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402
from common import BY_NAME, new_page, open_home, run_wizard, show_page_with, BAD_TEXT  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402

RESULTS = []
BASE_INPUT = {'rc-price': 70000, 'rc-appr': 50000, 'rc-ratio': 100, 'rc-sale': 60000, 'rc-after': 100000, 'rc-years': 5, 'rc-rate': 4.5}


def report(status, name, detail=''):
    RESULTS.append(status)
    print(f'{status:7} {name}' + (f' — {detail}' if detail else ''))


async def fill(page, values, wait=250):
    for k, v in values.items():
        await page.fill('#' + k, str(v))
        await page.dispatch_event('#' + k, 'input')
    await page.wait_for_timeout(wait)


async def type_raw(page, fid, text):
    """number 칸에 글자를 직접 쳐요(fill은 숫자가 아니면 거부해서 badInput을 못 만들어요)."""
    await page.fill('#' + fid, '')
    await page.click('#' + fid)
    await page.keyboard.type(text)
    await page.dispatch_event('#' + fid, 'input')
    await page.wait_for_timeout(250)


async def open_redev(b, base=None, **kw):
    if base:
        common.BASE = base
    page = await new_page(b, **kw)
    await open_home(page)
    await run_wizard(page, BY_NAME['redev'])
    return page


async def to(page, sel):
    await show_page_with(page, sel)


async def txt(page, sel):
    loc = page.locator(sel).first
    return (await loc.inner_text()) if await loc.count() else ''


async def connected(page):
    return await page.evaluate("typeof JGRedev==='object'&&typeof rdState==='function'")


async def t_initial(b):
    page = await open_redev(b, os.environ.get('JG_BASE', common.BASE))
    if not await connected(page):
        report('PENDING', '정비사업 화면 연결 전(JGRedev·rdState 없음) — 연결 PR에서 다시 실행')
        await page.close()
        return False
    bad = []
    await to(page, '#rdf')
    if await page.eval_on_selector('#rd-stage', 'e=>e.value') != '':
        bad.append('단계 기본값이 아직 모름이 아님')
    first = await txt(page, '#rdout details.vf summary')
    if '사업 단계를 확인해야' not in first:
        bad.append('첫 판정 카드: ' + first[:40])
    await to(page, '#rdc')
    if await page.eval_on_selector('#rc-years', 'e=>e.value') != '':
        bad.append('기간이 자동으로 채워짐')
    if not (await txt(page, '#rc-years-hint')).strip():
        bad.append('기간 안내 없음')
    await fill(page, {k: v for k, v in BASE_INPUT.items() if k != 'rc-years'})
    head = await txt(page, '#rcout .mrange b')
    if '기간' not in head:
        bad.append('기간 없이 차익 표시: ' + head)
    if '권리가액' not in await txt(page, '#rcout .mlist'):
        bad.append('권리가액 목록 없음')
    report('FAIL' if bad else 'ok', '초기값: 단계 미확인·판정 보류·기간 자동 입력 없음', '; '.join(bad))

    # 단계를 골라도 기간은 안 채움, 가정 표시
    bad = []
    await to(page, '#rdf')
    await page.select_option('#rd-stage', 'union')
    await page.dispatch_event('#rd-stage', 'input')
    await page.wait_for_timeout(300)
    if '가정' not in await txt(page, '#rdout details.vf summary'):
        bad.append('판정 카드에 가정 표시 없음')
    if await page.eval_on_selector('#rc-years', 'e=>e.value') != '':
        bad.append('단계 선택 후 기간 자동 입력')
    if '10~12년' not in await txt(page, '#rc-years-hint'):
        bad.append('단계 평균 안내 없음')
    if not await page.locator('#stout li[aria-current="step"]').count():
        bad.append('현재 단계 aria-current 없음')
    report('FAIL' if bad else 'ok', '단계 선택: 가정 표시·평균은 안내만', '; '.join(bad))
    await page.close()
    return True


async def t_validation(b):
    page = await open_redev(b, os.environ.get('JG_BASE', common.BASE))
    await to(page, '#rdc')
    cases = [('rc-rate', '-20', 'fill'), ('rc-years', '-5', 'fill'), ('rc-price', '-70000', 'fill'), ('rc-ratio', '0', 'fill'),
             ('rc-price', '1e5', 'type'), ('rc-rate', '1e', 'type'), ('rc-price', '999999999', 'fill')]
    for fid, val, how in cases:
        await fill(page, BASE_INPUT, wait=50)
        if how == 'fill':
            await fill(page, {fid: val})
        else:
            await type_raw(page, fid, val)
        inv = await page.locator(f'#{fid}[aria-invalid="true"]').count()
        desc = await page.eval_on_selector('#' + fid, 'e=>e.getAttribute("aria-describedby")||""')
        msg = await txt(page, f'#{fid}-msg')
        alert = await txt(page, '#rcout [role=alert]')
        gain = await page.locator('#rcout .scn').count()
        bad = []
        if not inv: bad.append('aria-invalid 없음')
        if f'{fid}-msg' not in desc: bad.append('aria-describedby 없음')
        if not msg.strip(): bad.append('오류 문구 없음')
        if '계산하지 않았어요' not in alert: bad.append('결과 안내 없음')
        if gain: bad.append('차익을 계산함')
        report('FAIL' if bad else 'ok', f'입력 검증 {fid}={val!r}', '; '.join(bad))
    # 고치면 오류가 사라져요
    await fill(page, BASE_INPUT)
    left = await page.locator('#rdc [aria-invalid="true"]').count()
    vis = await page.locator('#rdc p[id$="-msg"]:not([hidden])').count()
    report('FAIL' if left or vis else 'ok', '고친 뒤 오류 표시 지움', f'aria-invalid {left}, 문구 {vis}' if left or vis else '')
    # 금리 0은 계산, 빈칸은 미입력
    await fill(page, {'rc-rate': 0})
    z = await txt(page, '#rcout .mrange b')
    await fill(page, {'rc-rate': ''})
    e = await txt(page, '#rcout .mrange b')
    report('ok' if ('+' in z or '−' in z) and '금리' in e else 'FAIL', '금리 0 = 0% 계산, 빈칸 = 미입력', f'0 → {z} / 빈칸 → {e}')
    # 가정·빠진 비용 표시
    await fill(page, BASE_INPUT)
    t = await txt(page, '#rcout')
    miss = [w for w in ['세금·부담금 전 추정', '계산 가정', '빠진 비용', '양도소득세', '기본값(가정)'] if w not in t]
    report('FAIL' if miss else 'ok', '계산 가정·빠진 비용 표시', ', '.join(miss))
    errs = page.jg_errors + (['화면에 ' + BAD_TEXT.search(t).group(0)] if BAD_TEXT.search(t) else [])
    report('FAIL' if errs else 'ok', 'JS 오류·NaN 없음', '; '.join(errs)[:200])
    await page.close()


async def calc_text(b, base):
    page = await open_redev(b, base)
    await to(page, '#rdf')
    await page.select_option('#rd-stage', 'union')
    await page.dispatch_event('#rd-stage', 'input')
    await to(page, '#rdc')
    out = {}
    for name, extra in [('기본', {}), ('환급', {'rc-sale': 40000}), ('비례율90', {'rc-ratio': 90}), ('프리미엄 음수', {'rc-price': 45000}), ('0년', {'rc-years': 0})]:
        await fill(page, {**BASE_INPUT, **extra})
        out[name] = (await txt(page, '#rcout .mlist'), await txt(page, '#rcout .scn'))
    await page.close()
    return out


async def t_regression(b):
    orig = os.environ.get('JG_BASE_ORIG')
    if not orig:
        report('SKIP', '기존 결과 유지 비교 (JG_BASE_ORIG 없음)')
        return
    new = await calc_text(b, os.environ.get('JG_BASE', 'http://localhost:8765'))
    old = await calc_text(b, orig)
    common.BASE = os.environ.get('JG_BASE', 'http://localhost:8765')
    for k in new:
        nl, ns = new[k]
        ol, os_ = old[k]
        nl2 = nl.replace('이자·기회비용\n', '이자·기회비용 ')  # 이자 줄 제목 위치만 다름 → 숫자로 비교
        bad = []
        if ns != os_: bad.append(f'시나리오 다름: {os_!r} → {ns!r}')
        nums_n = [x for x in nl2.split() if any(ch.isdigit() for ch in x)]
        nums_o = [x for x in ol.replace('이자·기회비용', '').split() if any(ch.isdigit() for ch in x)]
        if sorted(nums_n) != sorted(nums_o): bad.append(f'목록 숫자 다름: {nums_o} → {nums_n}')
        report('FAIL' if bad else 'ok', f'기존 결과 유지: {k}', '; '.join(bad)[:300])


async def t_layout(b):
    for w, theme in [(360, 'light'), (360, 'dark'), (1280, 'dark')]:
        page = await open_redev(b, os.environ.get('JG_BASE', common.BASE), width=w, theme=theme)
        await to(page, '#rdc')
        await fill(page, {**BASE_INPUT, 'rc-rate': -1})
        await page.wait_for_timeout(900)
        ov = await page.evaluate('document.documentElement.scrollWidth>innerWidth+1')
        report('FAIL' if ov or page.jg_errors else 'ok', f'{w}px {theme}: 가로 넘침·오류', ('넘침 ' if ov else '') + '; '.join(page.jg_errors)[:150])
        await page.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('JG_CHROME') or None)
        if await t_initial(b):
            await t_validation(b)
            await t_regression(b)
            await t_layout(b)
        await b.close()
    fails = RESULTS.count('FAIL')
    print(f'\nok {RESULTS.count("ok")} · FAIL {fails} · PENDING {RESULTS.count("PENDING")} · SKIP {RESULTS.count("SKIP")}')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    asyncio.run(main())
