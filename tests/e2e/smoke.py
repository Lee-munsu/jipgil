"""집길 화면 회귀 점검(스모크 테스트).

모든 상황 버튼(매매·전세·결혼·출산·재개발·경매·잘 모르겠어요)을 눌러 질문에 자동으로 답하고,
결과 페이지를 한 장씩 넘기며 다음을 확인해요.
  - 자바스크립트 오류(pageerror)
  - 가로 넘침(360px 등 좁은 화면)
  - 화면 글자에 NaN·undefined가 보이는지
  - 결과 페이지 수(PR 전후 비교용)

외부 주소(글꼴·Worker)는 막고 저장소 파일만으로 확인해요. 실제 기기·Safari·스크린리더는 대신하지 못해요.

준비: pip install playwright && python -m playwright install chromium
실행: 저장소 맨 위 폴더에서
  python -m http.server 8765 &
  python tests/e2e/smoke.py                 # 7상황 × 라이트·다크 × 360·1280px
  python tests/e2e/smoke.py --quick         # 7상황 × 라이트 × 360px
결과 줄 맨 앞이 FAIL이면 문제가 있는 거예요. 하나라도 FAIL이면 종료 코드 1.
"""
import argparse
import asyncio
import sys

from playwright.async_api import async_playwright

SITUATIONS = ['buy', 'jeonse', 'marry', 'baby', 'redev', 'auction', 'none']


async def run_one(browser, base, sit, theme, width):
    page = await browser.new_page(viewport={'width': width, 'height': 800})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
    await page.add_init_script(f"try{{localStorage.clear();localStorage.setItem('jg-theme','{theme}')}}catch(e){{}}")
    await page.goto(base + '/')
    await page.wait_for_selector(f'[data-s="{sit}"]')
    await page.click(f'[data-s="{sit}"]')

    # 질문 마법사: 선택지는 첫 번째, 금액은 두 번째 예시값(없으면 3억 입력)
    for _ in range(40):
        if await page.locator('#app section.blk').count():
            break
        if await page.locator('.opt').count():
            await page.locator('.opt').first.click()
            await page.wait_for_timeout(350)
        elif await page.locator('[data-pv]').count():
            await page.locator('[data-pv]').nth(1).click()
            await page.wait_for_timeout(250)
        elif await page.locator('#wv').count():
            await page.fill('#wv', '300000000')
            await page.click('#wnum button[type=submit]')
            await page.wait_for_timeout(250)
        else:
            await page.wait_for_timeout(250)

    pages = await page.locator('#app section.blk').count()
    problems = []
    if pages == 0:
        problems.append('결과 화면에 도착하지 못함')
    for i in range(pages):
        await page.evaluate(f"typeof showPage==='function'&&showPage({i})")
        await page.wait_for_timeout(900)  # 페이지 넘김 애니메이션이 끝난 뒤 잼
        if await page.evaluate('document.documentElement.scrollWidth>innerWidth+1'):
            problems.append(f'{i + 1}쪽 가로 넘침')
        if await page.evaluate(r"/\bNaN\b|\bundefined\b/.test(document.querySelector('#app').innerText)"):
            problems.append(f'{i + 1}쪽 NaN/undefined 표시')
    problems += ['JS 오류: ' + e[:120] for e in errors]
    await page.close()
    return pages, problems


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='http://localhost:8765')
    ap.add_argument('--quick', action='store_true')
    a = ap.parse_args()
    themes = ['light'] if a.quick else ['light', 'dark']
    widths = [360] if a.quick else [360, 1280]
    failed = 0
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for sit in SITUATIONS:
            for th in themes:
                for w in widths:
                    pages, probs = await run_one(browser, a.base, sit, th, w)
                    tag = 'FAIL' if probs else 'ok  '
                    failed += bool(probs)
                    print(f'{tag} {sit:8} {th:5} {w:4}px  pages={pages}  ' + '; '.join(probs))
        await browser.close()
    print(f'\n{failed} FAIL' if failed else '\n모두 통과')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    asyncio.run(main())
