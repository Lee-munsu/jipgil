"""HOME-002 체크리스트 화면 회귀 (PR #6). 외부 API 없이 실행.

예전 기록(jg-ck) 이전, 같은 계약 이어 쓰기·다른 계약·새 계약 시작, 미래 버전·손상 원본 보호, 입력값 유지, 재로드 유지, 저장 실패 안내, 다른 탭 반영, 손상 값,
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
      ro:!document.getElementById('ckro').hidden, why:Object.fromEntries([...document.querySelectorAll('#ck .ckre')].filter(x=>!x.hidden).map(x=>[x.dataset.id,x.textContent])),
      old:localStorage.getItem('jg-ck'), v2:localStorage.getItem('jg-ck2'), bak:localStorage.getItem('jg-ck2.bak'), inputs:localStorage.getItem('jg-inputs')}))()""")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1) 예전 기록 → 자동 인정 안 함
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck': OLD})
        await to_checklist(page)
        s = await state(page)
        rep(s['checked'] == [] and s['recheck'] == 7 and s['resume'], '예전 체크 10개 → 확인함 0개, "다시 확인" 7개(바뀐 6 + 잔금일), 이어 쓰기 안내', s)
        rep(s['why'].get('balance-day-registry') == '잔금일 당일에 다시 확인', '잔금일 등기부 → "잔금일 당일에 다시 확인"', s['why'])
        btn = await page.locator('#ck-resume').inner_text()
        rep('같은 계약서' in btn and '같은 집' not in btn, '버튼 문구 "같은 계약서예요"', btn)
        rep('갱신' in await page.locator('#ck-dismiss').inner_text(), '다른 쪽 버튼: 새·변경·갱신 계약', await page.locator('#ck-dismiss').inner_text())
        rep(s['old'] == OLD, '예전 jg-ck는 지우지 않고 그대로 둠')
        txt = await page.locator('#ckres').inner_text()
        rep(txt.startswith('0 / 10'), '요약 0 / 10', txt)
        # 2) 같은 계약 → 3개 이어 쓰기(잔금일 제외) → 재로드 유지
        await page.click('#ck-resume'); await page.wait_for_timeout(200)
        s = await state(page)
        rep(sorted(s['checked']) == sorted(['owner', 'illegal-building', 'broker']) and not s['resume'] and s['recheck'] == 7, '같은 계약 → 안 바뀐 3개만 이어 씀, 재확인 7개 유지', s)
        it = json.loads(s['v2'])['items']['owner']
        rep(it.get('at') is None and it.get('from') == 'legacy' and it.get('migratedAt'), '이어 쓴 항목: at=null, migratedAt 따로', it)
        await page.locator('#ck input[data-id="tax-arrears"]').check(); await page.wait_for_timeout(150)
        await page.reload(); await to_checklist(page, resume=True)
        s = await state(page)
        rep(len(s['checked']) == 4 and 'tax-arrears' in s['checked'] and not s['resume'] and s['recheck'] == 6, '재로드 뒤에도 4개 유지, 재확인 6개 유지, 이어 쓰기 다시 묻지 않음', s)
        rep(json.loads(s['v2'])['items']['owner'].get('from') == 'legacy', '재로드·다른 저장 뒤에도 이전 출처(from) 보존')
        top = await page.evaluate("document.querySelector('#app').innerText")
        rep('4 / 10' in await page.locator('#ckres').inner_text(), '요약 4 / 10')
        rep(not page.errs, 'JS 오류 없음', page.errs[:2])
        # 3) 다른 탭 반영
        page2 = await new_page(ctx)
        await to_checklist(page2, resume=True)
        await page.locator('#ck input[data-id="broker"]').uncheck(); await page.wait_for_timeout(400)
        s2 = await state(page2)
        rep('broker' not in s2['checked'] and len(s2['checked']) == 3, '다른 탭에서 해제하면 이 탭에도 반영(예전 기록 복구 없음)', s2['checked'])
        # 3-1) 새 계약 시작(다른 탭에도 반영)
        await page.click('#ck-new'); await page.wait_for_timeout(100)
        rep(await page.locator('#ck-new-confirm').is_visible(), '새 계약 시작 → 확인 칸 표시(바로 지우지 않음)')
        await page.click('[data-ckkind="renewal"]'); await page.wait_for_timeout(400)
        s = await state(page); s2 = await state(page2)
        v2 = json.loads(s['v2'])
        rep(s['checked'] == [] and s['recheck'] == 0 and len(v2.get('archive', [])) == 1 and v2['legacy']['decision'] == 'other', '새 계약 → 체크 비움, 이전 계약 기록 보존, 예전 기록 안 씀', v2)
        rep(s2['checked'] == [], '새 계약 시작이 다른 탭에도 반영', s2['checked'])
        rep(v2['contract']['kind'] == 'renewal' and '갱신' in await page.locator('#ckctr').inner_text(), '갱신 계약으로 기록·표시', v2.get('contract'))
        await ctx.close()
        # 4) 다른 집
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck': OLD})
        await to_checklist(page)
        await page.click('#ck-dismiss'); await page.wait_for_timeout(150)
        await page.reload(); await to_checklist(page, resume=True)
        s = await state(page)
        rep(s['checked'] == [] and not s['resume'] and s['recheck'] == 0, '다른 계약 → 0개, 재로드 뒤에도 다시 묻지 않음', s)
        await ctx.close()
        # 5) 손상 값
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck2': '{bad', 'jg-ck': '[1,2'})
        await to_checklist(page)
        s = await state(page)
        rep(s['checked'] == [] and not s['resume'] and not page.errs, '손상된 jg-ck2·jg-ck → 미확인, 오류 없음', s)
        await page.locator('#ck input[data-id="owner"]').check(); await page.wait_for_timeout(150)
        s = await state(page)
        rep(s['bak'] == '{bad' and json.loads(s['v2'])['schemaVersion'] == 2, '손상 원본은 덮어쓰기 전에 jg-ck2.bak로 한 번 백업', s['bak'])
        await ctx.close()
        # 5-1) 미래 버전: 읽기 전용, 원본 그대로
        V3 = json.dumps({'schemaVersion': 3, 'items': {'broker': {'checked': True, 'rev': 9}}, 'x': 1})
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck2': V3, 'jg-ck': OLD})
        await to_checklist(page)
        s = await state(page)
        rep(s['ro'] and not s['resume'] and s['checked'] == [] and not await page.locator('#cknew').is_visible(), '미래 버전 → 읽기 전용 안내, 예전 기록 다시 안 옮김, 새 계약 버튼 숨김', s)
        await page.locator('#ck input[data-id="owner"]').check(); await page.wait_for_timeout(150)
        s = await state(page)
        rep(s['v2'] == V3 and not s['saveWarn'] and s['checked'] == ['owner'], '미래 버전 원본은 체크해도 덮어쓰지 않음', s['v2'])
        await page.reload(); await to_checklist(page, resume=True)
        rep((await state(page))['v2'] == V3 and not page.errs, '재로드 뒤에도 원본 그대로, 오류 없음')
        await ctx.close()
        # 5-2) 명시적 해제 → 이어 쓰기로 복구 안 됨
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck': OLD})
        await to_checklist(page)
        await page.locator('#ck input[data-id="owner"]').check(); await page.locator('#ck input[data-id="owner"]').uncheck(); await page.wait_for_timeout(150)
        await page.click('#ck-resume'); await page.wait_for_timeout(150)
        s = await state(page)
        rep('owner' not in s['checked'] and sorted(s['checked']) == ['broker', 'illegal-building'], '직접 해제한 항목은 이어 쓰기로 다시 체크되지 않음', s['checked'])
        await ctx.close()
        # 5-3) 입력값 유지: 체크리스트 조작·새 계약 시작이 계산기 입력값(jg-inputs)을 건드리지 않음
        ctx = await b.new_context()
        page = await new_page(ctx)
        await to_checklist(page)
        await page.evaluate("(()=>{const x=document.getElementById('mn-d');x.value='31000';x.dispatchEvent(new Event('input',{bubbles:true}))})()")
        await page.wait_for_timeout(200)
        before = (await state(page))['inputs']
        await page.locator('#ck input[data-id="owner"]').check(); await page.click('#ck-new'); await page.click('[data-ckkind="new"]'); await page.wait_for_timeout(150)
        after = (await state(page))['inputs']
        await page.reload(); await to_checklist(page, resume=True)
        val = await page.evaluate("document.getElementById('mn-d')&&document.getElementById('mn-d').value")
        rep(before and '31000' in before and before == after and val == '31000', '체크·새 계약 시작 뒤에도 입력값 유지(재로드 후 31000)', [before, after, val])
        await ctx.close()
        # 5-4) 개인정보 삭제 훅: 계약 초기화 / HOME 전체 삭제(공통 키는 유지), 화면 상태도 비움
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck': OLD, 'jg-score': '{"a":1}', 'jg-profile': '{"x":1}'})
        await to_checklist(page)
        await page.click('#ck-resume'); await page.wait_for_timeout(150)
        r = await page.evaluate("homeResetState('contract')")
        s = await state(page)
        rep(r['ok'] and s['checked'] == [] and len(json.loads(s['v2'])['archive']) == 1 and s['old'] is not None, '훅 contract: 체크만 비우고 이력·예전 기록 유지', r)
        r = await page.evaluate("homeResetState('all')")
        keys = await page.evaluate("Object.keys(localStorage).sort()")
        s = await state(page)
        rep(r['ok'] and 'jg-ck2' not in keys and 'jg-ck' not in keys and 'jg-score' not in keys and 'jg-profile' in keys and s['checked'] == [] and not s['resume'], '훅 all: HOME 키만 삭제, jg-profile(INT)은 유지, 화면도 비움', [r, keys])
        # 5-5) 구버전 탭(main 코드)이 삭제 뒤 jg-ck를 다시 쓰는 경우 → 자동 인정 없음, 이어 쓰기 질문만
        await page.evaluate("localStorage.setItem('jg-ck', JSON.stringify({0:true,8:true}))")
        await page.reload(); await to_checklist(page)
        s = await state(page)
        rep(s['checked'] == [] and s['resume'], '삭제 뒤 구버전 탭이 jg-ck 재생성 → 확인함 0개, 질문만 다시 뜸(데이터 재생성은 막지 못함)', s)
        await ctx.close()
        # 5-6) cb08c62 탭이 쓴 형식(decision 없음) → 이어 쓴 날짜는 null, 잔금일 재확인
        CB = json.dumps({'schemaVersion': 2, 'legacy': {'from': 'jg-ck', 'used': True, 'items': {'owner': {'checked': True, 'rev': 1}, 'balance-day-registry': {'checked': True, 'rev': 1}}},
                         'items': {'owner': {'checked': True, 'rev': 1, 'at': '2026-11-29'}, 'balance-day-registry': {'checked': True, 'rev': 1, 'at': '2026-11-29'}}})
        ctx = await b.new_context()
        page = await new_page(ctx, {'jg-ck2': CB})
        await to_checklist(page)
        s = await state(page)
        rep(s['checked'] == ['owner'] and s['why'].get('balance-day-registry') == '잔금일 당일에 다시 확인' and not page.errs, 'cb08c62 형식: 잔금일은 다시 확인, 소유자는 유지', s)
        await page.locator('#ck input[data-id="broker"]').check(); await page.wait_for_timeout(150)
        it = json.loads((await state(page))['v2'])['items']['owner']
        rep(it.get('at') is None and it.get('from') == 'legacy-unverified', '저장 뒤에도 임의 날짜 없음(at=null)', it)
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
