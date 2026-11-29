"""경매 화면 안전성 회귀 (PR #5 · AUC-002). 외부 API 없이 실행.

확인: 오류·미확정·상충이면 종합 카드·가격 그래프·자금 표시에서 안전/권유 표현이 사라지는지,
초록(권유) 카드가 어떤 경우에도 나오지 않는지, 반영한 떠안을 돈이 조건 변경 시 무효(stale)가 되는지,
입찰가 0·최대가 초과·아주 큰 값, 세입자 여러 명, 라이트·다크 × 390·1280px 가로 넘침.

실행: python -m http.server 8765 &  python tests/e2e/auction_dom.py
"""
import asyncio, os, re, sys
from playwright.async_api import async_playwright

BASE = os.environ.get('JG_BASE', 'http://localhost:8765')
BAD = re.compile(r'(?<![A-Za-z])(?:NaN|undefined|Infinity)(?![A-Za-z])|\[object ')
FORBID = ['입찰해 볼 만해요', '초록 구간이 입찰해 볼 만한', '1순위로 배당', '가장 먼저 받아요', '정확해져요', '필요한 현금을 낼 수 있어요']
RES = []


def rep(ok, name, detail=''):
    RES.append(ok)
    print(('ok   ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail and not ok else ''))


async def open_auction(b, theme='light', width=390):
    page = await b.new_page(viewport={'width': width, 'height': 860})
    page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e)))
    await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
    await page.add_init_script(f"try{{localStorage.clear();localStorage.setItem('jg-theme','{theme}')}}catch(e){{}}")
    await page.goto(BASE + '/')
    await page.click('[data-s="auction"]')
    for _ in range(30):
        if await page.locator('#app section.blk').count():
            break
        if await page.locator('.opt').count():
            vals = await page.locator('.opt').evaluate_all('e=>e.map(x=>x.dataset.a)')
            await page.locator('.opt').nth(vals.index('서울') if '서울' in vals else 0).click()
        elif await page.locator('[data-pv]').count() > 1:
            await page.locator('[data-pv]').nth(1).click()
        elif await page.locator('#wv').count():
            await page.fill('#wv', '5000'); await page.click('#wnum button[type=submit]')
        await page.wait_for_timeout(330)
    return page


async def setv(page, vals):
    for k, v in vals.items():
        el = page.locator('#' + k)
        tag = await el.evaluate('e=>e.tagName')
        if tag == 'SELECT':
            await el.select_option(str(v))
        else:
            await el.fill(str(v))
        await el.dispatch_event('input')
    await page.wait_for_timeout(150)


async def text(page, sel):
    return await page.locator(sel).inner_text() if await page.locator(sel).count() else ''


async def no_green(page):
    """경매 두 화면 안에 초록 카드(.vc.ok)·초록 구간(.lz)·금지 문구가 없는지."""
    n = await page.locator('#s-au-bid .vc.ok, #s-au-right .vc.ok, #s-au-bid .lz').count()
    t = await text(page, '#s-au-bid') + await text(page, '#s-au-right')
    bad = [w for w in FORBID if w in t]
    m = BAD.search(t)
    return n == 0 and not bad and not m, f'초록 {n}개, 금지 {bad}, {m.group(0) if m else ""}'


ALL_NA = None


async def fill_checklist(page, status='na', why='명세서 11/20 기재 없음'):
    ids = await page.locator('#arc li[data-id]').evaluate_all('e=>e.map(x=>x.dataset.id)')
    for i in ids:
        await page.select_option('#rk-' + i, status)
        await page.fill('#rw-' + i, why)
        await page.dispatch_event('#rw-' + i, 'input')
    await page.wait_for_timeout(150)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await open_auction(b)
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#auf')))")
        base_in = {'au-appr': 50000, 'au-fail': 1, 'au-cut': 20, 'au-mk': 60000, 'au-mv': 300, 'au-fix': 500, 'au-margin': 10, 'au-inc': 6000}
        await setv(page, base_in)
        t = await text(page, '#auout')
        rep('종합 판단 보류' in t and '조건부 최대 입찰가' in t, '기본(권리 미확인·떠안을 돈 빈칸) → 보류 + 조건부 최대 입찰가', t[:120])
        ok, d = await no_green(page); rep(ok, '기본 상태에 초록·권유 표현 없음', d)
        rep('보류' in await text(page, '#auout .mhave') or not await page.locator('#auout .mhave').count(), '자금 충분 표시 보류', await text(page, '#auout .mhave'))
        rep('필요한 현금 · 대출 없이' in t, '무대출 시나리오를 따로 보여줌')
        # 오류 즉시 그래프·판정·자금 표시 제거
        await setv(page, {'au-mv': -1})
        rep(await page.locator('#auout .lad, #auout .mhave, #auout .mrange').count() == 0 and '입력을 확인해 주세요' in await text(page, '#auout'),
            '오류가 나면 그래프·최대가·자금 표시를 모두 지움')
        await setv(page, {'au-mv': 300, 'au-appr': '1e300'})
        rep('너무 커요' in await text(page, '#auout') and not BAD.search(await text(page, '#auout')), '아주 큰 값 1e300 → 오류, NaN 없음')
        await setv(page, {'au-appr': 50000, 'au-bidv': 0})
        rep('0보다 커야' in await text(page, '#auout'), '입찰가 0 → 오류')
        await setv(page, {'au-bidv': 59000})
        rep('최대 입찰가를 넘어요' in await text(page, '#auout'), '입찰가 > 최대 입찰가 → 별도 경고')
        await setv(page, {'au-bidv': ''})
        # 세입자: 대항력 있음 + 배당 → 반영 → 조건 변경 시 stale
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        rep('세입자 확인 전' in await text(page, '#arout') and '보류' in await text(page, '#arsum'), '세입자 미확인 → 보류')
        await setv(page, {'ar-who': 'one', 'ar-base': '2025-05-01', 'ar-mv': '2025-04-01', 'ar-fix': '2025-04-01', 'ar-dep': 20000, 'ar-bid': 10000})
        rep('미확정' in await text(page, '#arout') and not await page.locator('#ar-apply').count(), '인도·배당요구 미확인 → 떠안을 돈 미확정, 반영 버튼 없음')
        await setv(page, {'ar-occ': 'same', 'ar-ask': 'y'})
        t = await text(page, '#arout')
        rep(await page.locator('#ar-apply[data-v="10100"]').count() == 1 and '(추정)' in t, '확인 후 떠안을 돈 1억 100만원(추정) + 반영 버튼', t[:160])
        await page.click('#ar-apply'); await page.wait_for_timeout(300)
        rep(await page.locator('#au-extra').input_value() == '10100', '반영하면 계산기 떠안을 돈 = 10100')
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        await setv(page, {'ar-bid': 15000})
        rep('예전 값' in await text(page, '#arout') and '예전 계산값' in await text(page, '#auout'), '낙찰가를 바꾸면 반영값이 예전 값(stale)으로 표시')
        await page.click('#ar-apply'); await page.wait_for_timeout(300)
        rep('예전 계산값' not in await text(page, '#auout') and await page.locator('#au-extra').input_value() == '5150', '다시 반영하면 stale 해제(20000−14850=5150)')
        # 여러 명
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        await setv(page, {'ar-who': 'many'})
        rep('2명 이상' in await text(page, '#arout') and '보류' in await text(page, '#arsum'), '세입자 2명 이상 → 자동 합산 안 함·보류')
        # 상충: 체크리스트 모두 해당 없음 + 대항력 있는 세입자
        await setv(page, {'ar-who': 'one'})
        await fill_checklist(page)
        rep('상충' in await text(page, '#arsum') or '임차인 해당 없음' in await text(page, '#arsum'), '체크리스트 "해당 없음" vs 대항력 있는 세입자 → 상충 표시', await text(page, '#arsum'))
        # 모두 정해짐: 세입자 없음(근거) + 해당 없음 + 비용 확인함
        await setv(page, {'ar-who': 'none', 'ar-who-why': '현황조사서 점유자 없음'})
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#auf')))")
        await setv(page, {'au-extra': 0, 'au-mv-s': 'verified', 'au-fix-s': 'verified', 'au-extra-s': 'verified'})
        t = await text(page, '#auout')
        rep('가격 범위 안' in t and '판단 보류' not in t, '모두 정해지면 "가정에서 가격 범위 안"(중립)', t[:200])
        ok, d = await no_green(page); rep(ok, '모두 정해져도 초록·권유 표현 없음', d)
        rep('숫자상으로는' in await text(page, '#auout .mhave') or '모자라요' in await text(page, '#auout .mhave') or not await page.locator('#auout .mhave').count(),
            '모두 정해지면 대출 없이 기준 자금 비교 표시', await text(page, '#auout .mhave'))
        rep(not page.errs, 'JS 오류 없음', '; '.join(page.errs[:2]))
        await page.close()
        # 라이트·다크 × 390·1280 가로 넘침, 스크린샷
        os.makedirs('/tmp/auc-shots', exist_ok=True)
        for th in ('light', 'dark'):
            for w in (390, 1280):
                pg = await open_auction(b, th, w)
                bad = []
                n = await pg.locator('#app section.blk').count()
                for i in range(n):
                    await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(700)
                    if await pg.evaluate('document.documentElement.scrollWidth>innerWidth+1'): bad.append(f'{i+1}쪽 넘침')
                    if await pg.locator('#app section.blk:not([hidden]) #arf').count():
                        await setv(pg, {'ar-who': 'one', 'ar-occ': 'date'})
                        await pg.screenshot(path=f'/tmp/auc-shots/right-{th}-{w}.png', full_page=True)
                    if await pg.locator('#app section.blk:not([hidden]) #auf').count():
                        await setv(pg, {'au-appr': 50000, 'au-mk': 60000})
                        await pg.screenshot(path=f'/tmp/auc-shots/bid-{th}-{w}.png', full_page=True)
                rep(not bad and not pg.errs, f'경매 {n}쪽 {th} {w}px 넘침·오류 없음', '; '.join(bad + pg.errs[:2]))
                await pg.close()
        await b.close()
    print(f"\n{RES.count(True)} ok · {RES.count(False)} FAIL")
    sys.exit(0 if all(RES) else 1)

asyncio.run(main())
