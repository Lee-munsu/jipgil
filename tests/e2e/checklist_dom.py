"""HOME-002 체크리스트 화면 회귀 (PR #6). 외부 API 없이 실행.

예전 기록(jg-ck) 이전, 같은 집 이어 쓰기·다른 집, 재로드 유지, 저장 실패 안내, 다른 탭 반영, 손상 값,
라이트·다크 × 390·1280px 가로 넘침.
실행: python -m http.server 8765 &  python tests/e2e/checklist_dom.py
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

BASE = os.environ.get('JG_BASE', 'http://localhost:8765')
OLD = json.dumps({str(i): True for i in range(10)})
RES = []


def rep(ok, name, detail=''):
    RES.append(bool(ok))
    print(('ok   ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail and not ok else ''))


async def new_page(ctx, storage=None, theme='light', width=390, extra_js=''):
    page = await ctx.new_page()
    await page.set_viewport_size({'width': width, 'height': 860})
    page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e)))
    await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
    init = {'jg-theme': theme, **(storage or {})}
    js = ''.join(f'localStorage.setItem({k!r},{v!r});' for k, v in init.items())
    await page.add_init_script('try{if(!sessionStorage.getItem("t")){' + js + 'sessionStorage.setItem("t","1")}}catch(e){}' + extra_js)
    return page


async def to_checklist(page, resume=False):
    await page.goto(BASE + '/')
    await page.wait_for_selector('[data-s]')
    if resume and await page.locator('#resume').count():
        await page.click('#resume')
    else:
        await page.click('[data-s="jeonse"]')
        for _ in range(30):
            if await page.locator('#app section.blk').count():
                break
            if await page.locator('.opt').count():
                vals = await page.locator('.opt').evaluate_all('e=>e.map(x=>x.dataset.a)')
                await page.locator('.opt').nth(vals.index('jeonse') if 'jeonse' in vals else vals.index('서울') if '서울' in vals else 0).click()
            elif await page.locator('[data-pv]').count() > 1:
                await page.locator('[data-pv]').nth(1).click()
            elif await page.locator('#wv').count():
                await page.fill('#wv', '30'); await page.click('#wnum button[type=submit]')
            await page.wait_for_timeout(330)
    await page.wait_for_selector('#app section.blk')
    await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#ck')))")
    await page.wait_for_timeout(300)


async def state(page):
    return await page.evaluate("""(()=>({checked:[...document.querySelectorAll('#ck input')].filter(x=>x.checked).map(x=>x.dataset.id),
      recheck:[...document.querySelectorAll('#ck .ckre')].filter(x=>!x.hidden).length,
      resume:!document.getElementById('ckresume').hidden, saveWarn:!document.getElementById('cksave').hidden,
      old:localStorage.getItem('jg-ck'), v2:localStorage.getItem('jg-ck2')}))()""")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1) 예전 기록 → 자동 인정 안 함
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck': OLD})
        await to_checklist(page)
        s = await state(page)
        rep(s['checked'] == [] and s['recheck'] == 6 and s['resume'], '예전 체크 10개 → 확인함 0개, "다시 확인" 6개, 이어 쓰기 안내', s)
        rep(s['old'] == OLD, '예전 jg-ck는 지우지 않고 그대로 둠')
        txt = await page.locator('#ckres').inner_text()
        rep(txt.startswith('0 / 10'), '요약 0 / 10', txt)
        # 2) 같은 집 → 4개 이어 쓰기 → 재로드 유지
        await page.click('#ck-resume'); await page.wait_for_timeout(200)
        s = await state(page)
        rep(sorted(s['checked']) == sorted(['owner', 'illegal-building', 'broker', 'balance-day-registry']) and not s['resume'], '같은 집 → 안 바뀐 4개만 이어 씀', s['checked'])
        await page.locator('#ck input[data-id="tax-arrears"]').check(); await page.wait_for_timeout(150)
        await page.reload(); await to_checklist(page, resume=True)
        s = await state(page)
        rep(len(s['checked']) == 5 and 'tax-arrears' in s['checked'] and not s['resume'] and s['recheck'] == 0, '재로드 뒤에도 5개 유지, 이어 쓰기 다시 묻지 않음', s)
        top = await page.evaluate("document.querySelector('#app').innerText")
        rep('5 / 10' in await page.locator('#ckres').inner_text(), '요약 5 / 10')
        rep(not page.errs, 'JS 오류 없음', page.errs[:2])
        # 3) 다른 탭 반영
        page2 = await new_page(ctx)
        await to_checklist(page2, resume=True)
        await page.locator('#ck input[data-id="broker"]').uncheck(); await page.wait_for_timeout(400)
        s2 = await state(page2)
        rep('broker' not in s2['checked'] and len(s2['checked']) == 4, '다른 탭에서 해제하면 이 탭에도 반영(예전 기록 복구 없음)', s2['checked'])
        await ctx.close()
        # 4) 다른 집
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck': OLD})
        await to_checklist(page)
        await page.click('#ck-dismiss'); await page.wait_for_timeout(150)
        await page.reload(); await to_checklist(page, resume=True)
        s = await state(page)
        rep(s['checked'] == [] and not s['resume'], '다른 집 → 0개, 재로드 뒤에도 다시 묻지 않음', s)
        await ctx.close()
        # 5) 손상 값
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck2': '{bad', 'jg-ck': '[1,2'})
        await to_checklist(page)
        s = await state(page)
        rep(s['checked'] == [] and not s['resume'] and not page.errs, '손상된 jg-ck2·jg-ck → 미확인, 오류 없음', s)
        await ctx.close()
        # 6) 저장 실패
        ctx = await b.new_context()
        fail = "const _s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='jg-ck2')throw new Error('QuotaExceeded');return _s.call(this,k,v)};"
        page = await new_page(ctx, extra_js=fail)
        await to_checklist(page)
        await page.locator('#ck input[data-id="owner"]').check(); await page.wait_for_timeout(150)
        s = await state(page)
        rep(s['saveWarn'] and s['checked'] == ['owner'] and s['v2'] is None, '저장 실패 → 안내 표시, 화면 체크는 유지, 저장값 없음', s)
        rep(not page.errs, '저장 실패에도 JS 오류 없음', page.errs[:2])
        await ctx.close()
        # 7) 화면 크기·테마
        for th in ('light', 'dark'):
            for w in (390, 1280):
                ctx = await b.new_context()
                page = await new_page(ctx, {'jg-ck': OLD}, th, w)
                await to_checklist(page)
                await page.wait_for_timeout(900)  # 페이지 넘김 애니메이션이 끝난 뒤 재요
                over = await page.evaluate('document.documentElement.scrollWidth>innerWidth+1')
                if w == 390:
                    await page.locator('#ckresume').scroll_into_view_if_needed()
                    await page.screenshot(path=f'/tmp/ck-{th}.png')
                rep(not over and not page.errs, f'체크리스트 {th} {w}px 넘침·오류 없음')
                await ctx.close()
        await b.close()
    print(f"\n{RES.count(True)} ok · {RES.count(False)} FAIL")
    sys.exit(0 if all(RES) else 1)

asyncio.run(main())
