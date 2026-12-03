"""공통 화면 회귀 (통합개발실 INT 소유, CT-021). 외부 API 없이 실행.

영역(주거·경매·재개발·지도)과 상관없는 공통 부분만 확인해요.
- 밝은/어두운 화면 전환과 저장(jg-theme), 새로고침 뒤 유지
- '용어' 버튼 → 시트 열림, Esc로 닫힘, 초점이 버튼으로 돌아옴
- 결과 페이지 나누기: 한 번에 한 쪽만 보임, 쪽마다 이동 버튼, 하단 메뉴
- 360px 가로 넘침 없음, 화면에 NaN·undefined 없음, 스크립트 오류 없음

UX-001 U1·U2는 아직 main에서 기준 미달이라 여기에 넣지 않았어요(tests/e2e/repro_u1_u2.py, PR #22 측정).
수정 슬롯(CT-017 1·4번)에서 통과/실패 검사로 옮겨요.
실행: python -m http.server 8765 &  python tests/e2e/common_ui_dom.py
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

sys.path.insert(0, os.path.dirname(__file__))
from common import BAD_TEXT, BY_NAME, app_text, new_page, open_home, overflow, run_wizard  # noqa: E402

RES = []


def rep(ok, name, detail=''):
    RES.append(bool(ok))
    print(('ok   ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail and not ok else ''))


async def theme_and_sheet(b):
    page = await new_page(b, width=390, theme='light')
    await open_home(page)
    rep(await page.evaluate('document.documentElement.dataset.theme') == 'light', '처음 화면 밝은 모드')
    await page.click('#theme')
    rep(await page.evaluate('document.documentElement.dataset.theme') == 'dark', '테마 버튼 → 어두운 모드')
    rep(await page.evaluate("localStorage.getItem('jg-theme')") == 'dark', '테마 저장(jg-theme)')
    await page.reload(); await page.wait_for_selector('[data-s]')
    rep(await page.evaluate('document.documentElement.dataset.theme') == 'dark', '새로고침 뒤 테마 유지')

    await page.click('#dictbtn'); await page.wait_for_timeout(300)
    rep(await page.evaluate("document.querySelector('#sheet').classList.contains('on') && document.body.classList.contains('sheet-open')"), '용어 버튼 → 시트 열림')
    await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
    rep(not await page.evaluate("document.querySelector('#sheet').classList.contains('on')"), 'Esc → 시트 닫힘')
    rep(await page.evaluate("document.activeElement && document.activeElement.id") == 'dictbtn', '닫은 뒤 초점이 용어 버튼으로')
    rep(not page.jg_errors, '스크립트 오류 없음(첫 화면)', '; '.join(page.jg_errors[:3]))
    await page.close()


async def paging(b, name, width):
    page = await new_page(b, width=width)
    await open_home(page)
    n = await run_wizard(page, BY_NAME[name])
    rep(n >= 2, f'{name} {width}px 결과 여러 쪽', f'{n}쪽')
    if n < 2:
        await page.close(); return
    await page.evaluate('showPage(1)'); await page.wait_for_timeout(900)
    vis = await page.evaluate("[...document.querySelectorAll('#app section.blk')].filter(s=>!s.hidden).length")
    rep(vis == 1, f'{name} {width}px 한 번에 한 쪽만', f'보이는 쪽 {vis}')
    pagers = await page.evaluate("[...document.querySelectorAll('#app section.blk')].filter(s=>s.querySelector('nav.pager')).length")
    rep(pagers == n, f'{name} {width}px 쪽마다 이동 버튼', f'{pagers}/{n}')
    rep(await page.locator('#dock a').count() > 0, f'{name} {width}px 하단 메뉴 있음')
    txt = await app_text(page)
    m = BAD_TEXT.search(txt)
    rep(not m, f'{name} {width}px 화면에 NaN·undefined 없음', m.group(0) if m else '')
    if width <= 390:
        await page.evaluate('showPage(0)'); await page.wait_for_timeout(900)
        rep(not await overflow(page), f'{name} {width}px 가로 넘침 없음')
    rep(not page.jg_errors, f'{name} {width}px 스크립트 오류 없음', '; '.join(page.jg_errors[:3]))
    await page.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        await theme_and_sheet(b)
        for name in ('buy', 'monthly', 'auction'):
            for w in (360, 1280):
                await paging(b, name, w)
        await b.close()
    print(f'\n공통 화면: {sum(RES)}/{len(RES)} 통과')
    sys.exit(0 if all(RES) else 1)

asyncio.run(main())
