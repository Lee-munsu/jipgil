"""집길 화면 회귀 점검(스모크 테스트) — 외부 API 없이 실행.

시나리오(tests/e2e/common.py SCENARIOS) 11개를 라이트·다크 × 360·1280px로 돌려요.
매매(서울·경기·그 외 도), 전세, **월세(일반·청년)**, 결혼, 출산, 청약 준비, 재개발, 경매.

각 화면에서 확인하는 것 (= 이 테스트가 보장하는 범위):
  - 결과 화면까지 도착하는지, 의도한 경로인지(저장된 답 goal·지역·나이 등 + 결과 글자에 그 경로의 낱말)
  - 페이지 수가 기준(tests/e2e/baseline.json)과 같은지
  - 모든 페이지에서: JS 오류 0, 가로 넘침 0, 화면 글자에 NaN·undefined·Infinity·[object 없음
보장하지 않는 것: 계산 숫자가 맞는지(→ tests/*.test.mjs, features.py), 실제 기기·Safari, 배포 사이트.

준비: pip install playwright==1.63.0 && python -m playwright install chromium
실행: 저장소 맨 위 폴더에서
  python -m http.server 8765 &
  python tests/e2e/smoke.py              # 전체 44화면
  python tests/e2e/smoke.py --quick      # 라이트 × 360px만 (11화면)
  python tests/e2e/smoke.py --update-baseline   # 페이지 수가 일부러 바뀐 PR에서만
FAIL이 하나라도 있으면 종료 코드 1.
"""
import argparse
import asyncio
import json
import os
import sys

from playwright.async_api import async_playwright

sys.path.insert(0, os.path.dirname(__file__))
from common import SCENARIOS, BAD_TEXT, new_page, open_home, run_wizard, app_text, overflow, profile_mismatch  # noqa: E402

BASELINE = os.path.join(os.path.dirname(__file__), 'baseline.json')


async def run_one(browser, sc, theme, width, expect_pages):
    page = await new_page(browser, width=width, theme=theme)
    await open_home(page)
    pages = await run_wizard(page, sc)
    probs = []
    if pages == 0:
        probs.append('결과 화면에 도착하지 못함')
    else:
        probs += ['경로 다름: ' + m for m in await profile_mismatch(page, sc)]
        if await page.evaluate('document.documentElement.dataset.theme') != theme:
            probs.append('테마가 적용되지 않음')
        if expect_pages is not None and pages != expect_pages:
            probs.append(f'페이지 수 {pages} (기준 {expect_pages})')
    all_text = ''
    for i in range(pages):
        await page.evaluate(f"typeof showPage==='function'&&showPage({i})")
        await page.wait_for_timeout(800)  # 페이지 넘김 애니메이션이 끝난 뒤 재요
        if await overflow(page):
            probs.append(f'{i + 1}쪽 가로 넘침')
        t = await app_text(page)
        all_text += t
        m = BAD_TEXT.search(t)
        if m:
            probs.append(f'{i + 1}쪽에 "{m.group(0)}" 표시')
    for w in sc.expect:
        if pages and w not in all_text:
            probs.append(f'결과에 "{w}" 없음(경로가 다를 수 있음)')
    probs += ['JS 오류: ' + e[:120] for e in page.jg_errors]
    await page.close()
    return pages, probs


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--update-baseline', action='store_true')
    ap.add_argument('--only', help='시나리오 이름(쉼표로 여러 개)')
    a = ap.parse_args()
    base = {} if a.update_baseline or not os.path.exists(BASELINE) else json.load(open(BASELINE, encoding='utf-8'))
    themes = ['light'] if a.quick else ['light', 'dark']
    widths = [360] if a.quick else [360, 1280]
    scs = [s for s in SCENARIOS if not a.only or s.name in a.only.split(',')]
    failed, counts = 0, {}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for sc in scs:
            for th in themes:
                for w in widths:
                    pages, probs = await run_one(browser, sc, th, w, base.get(sc.name))
                    counts.setdefault(sc.name, pages)
                    failed += bool(probs)
                    print(f"{'FAIL' if probs else 'ok  '} {sc.name:14} {th:5} {w:4}px  pages={pages}  " + '; '.join(probs))
        await browser.close()
    if a.update_baseline:
        json.dump(counts, open(BASELINE, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
        print('기준 페이지 수 저장:', counts)
    print(f'\n{failed} FAIL' if failed else '\n모두 통과')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    asyncio.run(main())
