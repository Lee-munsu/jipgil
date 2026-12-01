"""HOME-DEV-006 (CT-120) 독립 QA — HOME 초기화 훅(메모리/UI 전용) 위험 재현. 외부 API 없이 실행.

index.html 파일은 바꾸지 않아요. 실행 중인 페이지(`<script>{ ... }` 블록 끝)에 homeResetHook 시제품을 런타임으로 주입하고(요청 응답만 가공),
공통 삭제 모듈(lib/storage-core.js, PR #22)을 불러와 실제 JGStorage.resetAll / onStorageEvent 로 돌려요.
=> "연결 전 시제품 검증"이에요. 실제 index.html 연결 뒤의 검증(= docs/HOME-RESET-HOOK.md 4절 화면 시험)을 대신하지 않아요.

실행: python -m http.server 8765 &  python tests/e2e/home_reset_proto.py
      (storage-core 위치: 환경변수 JG_STORAGE_CORE, 기본 lib/storage-core.js — 없으면 SKIP)
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

BASE = os.environ.get('JG_BASE', 'http://localhost:8765')
CORE = os.environ.get('JG_STORAGE_CORE', os.path.join(os.path.dirname(__file__), '..', '..', 'lib', 'storage-core.js'))
RES = []


def rep(ok, name, detail=''):
    RES.append(bool(ok))
    print(('ok   ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail and not ok else ''))


def info(name, detail):
    print(f'info {name}  — {detail}')


HARNESS = r"""
window.__JGQA={
 // 연결 제안(docs/HOME-RESET-HOOK.md 2절)과 같은 모양 — 저장소를 쓰지 않는 함수만 넘김
 good(ctx){HC.homeApplyReset(ctx,{dropChecklist(){CKS=null;CKSAVE=true},blankFields(ids){ids.forEach(id=>{const el=document.getElementById(id);if(el)el.value=''})},markResultsStale(){document.querySelectorAll('#mnout,#scout,#lcout').forEach(b=>{b.dataset.stale='1'})},repaintChecklist(){if($('#ck'))ckRender()}})},
 // 음성 대조군: 금지 함수를 부르는 훅
 bad(ctx){try{if($('#lc'))calcLoan();else if($('#mnf'))calcMoney()}catch(e){} try{calcScore()}catch(e){}},
 // 음성 대조군 2: 입력칸을 비우되 input 이벤트를 보내는 훅
 evt(ctx){document.querySelectorAll('#mnf input,#lc input,#sc input').forEach(el=>{el.value='';el.dispatchEvent(new Event('input',{bubbles:true}))})},
 mem(){return {cks:CKS?Object.keys(CKS.items||{}).filter(k=>CKS.items[k].checked):null,hasR:!!R,fields:Object.fromEntries([...document.querySelectorAll('#mnf input,#lc input,#sc input')].map(e=>[e.id,e.value]))}},
 baseOfR(){try{return JSON.stringify(inputBase(R.u))}catch(e){return null}}
};
"""


async def new_page(ctx, harness=True):
    page = await ctx.new_page()
    await page.set_viewport_size({'width': 390, 'height': 860})
    page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e)))
    await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
    if harness:
        async def h(route):
            r = await route.fetch(); body = await r.text()
            i = body.rindex('\n}\n</script>\n</body>')
            await route.fulfill(response=r, body=body[:i] + HARNESS + body[i:])
        await page.route(BASE + '/index.html', h); await page.route(BASE + '/', h)
    await page.add_init_script('window.__W=[];window.__BLOCK=[];const _s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.__BLOCK.indexOf(k)>=0)throw new Error("quota");window.__W.push(k);return _s.call(this,k,v)};'
                               'try{if(!sessionStorage.getItem("t")){localStorage.setItem("jg-theme","light");sessionStorage.setItem("t","1")}}catch(e){}')
    return page


async def to_checklist(page):
    await page.goto(BASE + '/')
    await page.wait_for_selector('[data-s]')
    if await page.locator('#resume').count():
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


async def wire(page, hook='good'):
    await page.add_script_tag(path=os.path.abspath(CORE))
    await page.evaluate("(h)=>{JGStorage.registerReset('HOME',h==='none'?undefined:window.__JGQA[h]);window.addEventListener('storage',e=>{window.__SE=(window.__SE||0)+1;JGStorage.onStorageEvent(e)})}", hook)
    if hook == 'none':
        await page.evaluate("JGStorage.registerReset('HOME',()=>{})")  # 구버전 탭 모사: 훅이 아무것도 안 함(추가 정리 없음)


async def ls(page):
    return await page.evaluate("Object.fromEntries(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)]))")


async def typev(page, sel, val):
    # 보이지 않는 슬라이드의 칸도 사용자 입력과 같은 경로(input 이벤트 → 문서 리스너)로 넣어요
    await page.evaluate("([s,v])=>{const e=document.querySelector(s);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}", [sel, val])
    await page.wait_for_timeout(100)


async def fill_inputs(page, d='5000', h='30000'):
    await typev(page, '#mn-d', d); await typev(page, '#mn-h', h)


async def tick(page, n=3):
    ids = await page.evaluate("[...document.querySelectorAll('#ck input[data-id]')].map(x=>x.dataset.id)")
    for i in ids[:n]:
        await page.evaluate("(i)=>{const x=document.querySelector('#ck input[data-id=\"'+i+'\"]');x.checked=true;x.dispatchEvent(new Event('change',{bubbles:true}))}", i)
    await page.wait_for_timeout(100)
    return ids[:n]


async def reset(page, kinds='undefined'):
    return await page.evaluate("(k)=>{const w0=__W.length;const r=JGStorage.resetAll(localStorage,k===null?undefined:k);r.writesDuring=__W.slice(w0);return r}", None if kinds == 'undefined' else kinds)


async def setup(ctx, hook='good', checks=3):
    pg = await new_page(ctx)
    await to_checklist(pg)
    await wire(pg, hook)
    return pg


async def main():
    if not os.path.exists(CORE):
        print('SKIP: lib/storage-core.js(PR #22)가 없어요 — 병합 스택에서 실행하세요'); return 0
    async with async_playwright() as p:
        b = await p.chromium.launch()

        # ── A. 화면 시험 5개 명세(시제품 주입): 입력칸 값 → 공통 삭제 → 칸 비움·키 없음·다른 칸 입력 시 이전 값 재저장 없음
        ctx = await b.new_context(); pg = await setup(ctx)
        await fill_inputs(pg)
        before = await ls(pg)
        rep('jg-inputs' in before and json.loads(before['jg-inputs']), 'A0 준비: 입력 뒤 jg-inputs 저장됨')
        r = await reset(pg)
        s = await ls(pg); m = await pg.evaluate("__JGQA.mem()")
        rep(r['hooks']['called'].count('HOME') == 1 and not r['hooks']['errors'], 'A1 HOME 훅 호출·오류 없음', json.dumps(r['hooks'], ensure_ascii=False))
        rep(m['fields'].get('mn-d') == '' and m['fields'].get('mn-h') == '', 'A1 입력칸 비움', str(m['fields']))
        rep('jg-inputs' not in s and 'jg-score' not in s, 'A1 jg-inputs·jg-score 키 없음')
        rep(not [k for k in r['writesDuring'] if k.startswith('jg-ck') or k in ('jg-inputs', 'jg-score')], 'A1 삭제·훅 중 HOME 키 쓰기 0건', str(r['writesDuring']))
        rep(r['regenerated'] == [], 'A4 recheck regenerated []', str(r['regenerated']))
        await pg.wait_for_timeout(2500)
        for ev in ('focus', 'blur', 'resize', 'visibilitychange', 'pagehide'):
            await pg.evaluate("(e)=>window.dispatchEvent(new Event(e))", ev)
        s2 = await ls(pg)
        rep('jg-inputs' not in s2 and 'jg-score' not in s2 and 'jg-ck2' not in s2, 'A5 2.5초 대기·이벤트 뒤 HOME 키 여전히 없음', str([k for k in s2 if k.startswith('jg-')]))
        # 다른 칸 하나만 입력 → 이전 칸 값 재저장 없음
        await typev(pg, '#mn-d', '777')
        s3 = await ls(pg); saved = json.loads(s3.get('jg-inputs', '{}'))
        vals = [v.get('vals') for v in saved.values()] if saved else []
        rep(vals and all(set(v.keys()) <= {'mn-d'} for v in vals), 'A1 칸 하나 입력 → 저장값에 그 칸만(지운 mn-h 없음)', json.dumps(saved, ensure_ascii=False))
        base = json.dumps([v.get('base') for v in saved.values()], ensure_ascii=False) if saved else ''
        if saved and any(v.get('base') for v in saved.values()):
            info('R1 [INT 메모리] 삭제 뒤 칸 하나만 입력해도 jg-inputs.base 에 프로필 기본값이 다시 써짐',
                 f'base={base} — 원인: 메모리 R.u(프로필)가 INT 훅에서 비워지지 않음(inputBase(R.u)). HOME 훅으로는 못 막음 → INT 훅이 R=null·첫 화면 복귀 해야 함')
        await ctx.close()

        # ── B. 체크 3개 → 공통 삭제 → 0개 → 1개 → 저장값에 그 1개만
        ctx = await b.new_context(); pg = await setup(ctx)
        t3 = await tick(pg, 3)
        s = await ls(pg); rep(len(json.loads(s['jg-ck2'])['items']) >= 3 and sum(1 for x in json.loads(s['jg-ck2'])['items'].values() if x.get('checked')) == 3, 'B0 체크 3개 저장됨')
        r = await reset(pg)
        m = await pg.evaluate("__JGQA.mem()")
        s = await ls(pg)
        rep(m['cks'] == [] and await pg.evaluate("document.querySelectorAll('#ck input:checked').length") == 0, 'B1 삭제 뒤 메모리·화면 체크 0개', str(m['cks']))
        rep('jg-ck2' not in s and 'jg-ck' not in s and not [k for k in r['writesDuring'] if k.startswith('jg-ck')], 'B1 jg-ck2·jg-ck 없음, 훅이 쓰지 않음', str(r['writesDuring']))
        await pg.evaluate("(i)=>{const x=document.querySelector('#ck input[data-id=\"'+i+'\"]');x.checked=true;x.dispatchEvent(new Event('change',{bubbles:true}))}", t3[0])
        await pg.wait_for_timeout(100)
        s = await ls(pg); items = json.loads(s['jg-ck2'])['items']
        got = sorted(k for k, v in items.items() if v.get('checked'))
        rep(got == [t3[0]], 'B2 체크 1개 → 저장값에 그 1개만(지운 3개 되살아나지 않음)', str(got))
        await ctx.close()

        ctx = await b.new_context(); pg = await setup(ctx, hook='none')
        t3 = await tick(pg, 3)
        await pg.evaluate("JGStorage.resetAll(localStorage)")
        # 이 탭엔 훅이 없음(구버전/미연결). 기존 storage 리스너는 다른 탭 변경에만 반응 → 같은 탭에선 메모리 CKS가 남음
        await pg.evaluate("(i)=>{const x=document.querySelector('#ck input[data-id=\"'+i+'\"]');x.checked=true;x.dispatchEvent(new Event('change',{bubbles:true}))}", t3[0])
        await pg.wait_for_timeout(100)
        s = await ls(pg); items = json.loads(s['jg-ck2'])['items'] if 'jg-ck2' in s else {}
        got = sorted(k for k, v in items.items() if v.get('checked'))
        rep(len(got) == 3, 'B3 [음성 대조] 훅 없이(미연결) 삭제 → 체크 한 번에 지운 3개가 되살아남(= 훅 연결 필요성 재현)', str(got))
        await ctx.close()

        # ── C. 금지 함수·이벤트 음성 대조군(훅 이름 검사가 막는 이유 재현)
        ctx = await b.new_context(); pg = await setup(ctx, hook='bad')
        await fill_inputs(pg)
        r = await reset(pg)
        rep('jg-inputs' in r['regenerated'] or 'jg-inputs' in (await ls(pg)), 'C1 [음성] 훅이 calcMoney 를 부르면 jg-inputs 되살아남 → recheck 가 검출', str(r['regenerated']))
        rep(r['ok'] is False, 'C1 resetAll.ok=false 로 표시됨')
        await pg.evaluate("document.body.insertAdjacentHTML('beforeend','<form id=\"sc\"><input id=\"s-hy\" value=\"3\"><input id=\"s-dep\" value=\"1\"><input id=\"s-acc\" value=\"24\"></form><div id=\"scout\"></div>')")
        await pg.evaluate("localStorage.removeItem('jg-score');localStorage.removeItem('jg-inputs')")
        r = await reset(pg)  # 삭제할 게 없어 훅 안 불림 — 아래에서 직접 확인
        await pg.evaluate("localStorage.setItem('jg-score','{}');localStorage.setItem('jg-inputs','{}')")
        r = await reset(pg)
        s = await ls(pg)
        rep('jg-score' in s, 'C2 [음성] 훅이 calcScore 를 부르면 jg-score 되살아남', str(r['regenerated']))
        await ctx.close()

        ctx = await b.new_context(); pg = await setup(ctx, hook='evt')
        await fill_inputs(pg)
        r = await reset(pg)
        s = await ls(pg)
        rep('jg-inputs' in s, 'C3 [음성] 칸을 비우며 input 이벤트를 보내면 jg-inputs 되살아남(빈 칸이어도 base 재저장)', str(r['regenerated']))
        await ctx.close()

        # ── D. 다른 탭
        ctx = await b.new_context()
        A = await setup(ctx); await fill_inputs(A); tA = await tick(A, 3)
        Bp = await new_page(ctx); await Bp.goto(BASE + '/'); await Bp.wait_for_selector('[data-s]')
        await Bp.add_script_tag(path=os.path.abspath(CORE))
        rb = await Bp.evaluate("JGStorage.resetAll(localStorage)")
        await A.wait_for_timeout(700)
        m = await A.evaluate("__JGQA.mem()"); s = await ls(A)
        rep((await A.evaluate("window.__SE||0")) >= 1, 'D1 다른 탭 삭제 → 이 탭에 storage 이벤트 도착')
        rep(m['fields'].get('mn-d') == '' and m['fields'].get('mn-h') == '', 'D2 다른 탭 삭제 → 이 탭 입력칸 비움(훅 source=other-tab)', str(m['fields']))
        rep(m['cks'] == [] and await A.evaluate("document.querySelectorAll('#ck input:checked').length") == 0, 'D3 다른 탭 삭제 → 이 탭 체크 0개', str(m['cks']))
        rep(not [k for k in s if k in ('jg-inputs', 'jg-score', 'jg-ck2', 'jg-ck')], 'D4 이 탭이 지운 키를 다시 만들지 않음', str([k for k in s if k.startswith('jg-')]))
        await typev(A, '#mn-d', '9')
        s = await ls(A); sv = json.loads(s.get('jg-inputs', '{}'))
        rep(all(set(v.get('vals', {}).keys()) <= {'mn-d'} for v in sv.values()), 'D5 이후 칸 하나 입력 → 저장값에 그 칸만', json.dumps(sv, ensure_ascii=False))
        await ctx.close()

        # D-control: 이 탭이 훅 없이 열려 있던(구버전·미연결) 경우 — 입력칸은 그대로 남아 다음 입력 때 되살아남(체크는 기존 storage 리스너로 안전)
        ctx = await b.new_context()
        A = await setup(ctx, hook='none'); await fill_inputs(A); await tick(A, 3)
        Bp = await new_page(ctx); await Bp.goto(BASE + '/'); await Bp.wait_for_selector('[data-s]')
        await Bp.add_script_tag(path=os.path.abspath(CORE)); await Bp.evaluate("JGStorage.resetAll(localStorage)")
        await A.wait_for_timeout(700)
        m = await A.evaluate("__JGQA.mem()")
        rep(m['cks'] == [], 'D6 [기존 코드] 훅 없어도 체크는 다른 탭 삭제를 반영(기존 storage 리스너 ckLoad)', str(m['cks']))
        rep(m['fields'].get('mn-d') == '5000', 'D7 [음성] 훅 없으면 입력칸 값이 남음(재현)', str(m['fields']))
        await typev(A, '#mn-h', '1')
        s = await ls(A); sv = json.loads(s.get('jg-inputs', '{}'))
        rep(any('mn-d' in v.get('vals', {}) for v in sv.values()), 'D8 [음성] 훅 없으면 다른 칸 입력이 삭제된 mn-d 를 다시 저장(재현)', json.dumps(sv, ensure_ascii=False))
        await ctx.close()

        # ── E. 선택 삭제 범위(kinds)
        async def scenario(kinds):
            ctx = await b.new_context(); pg = await setup(ctx)
            await fill_inputs(pg); await tick(pg, 3)
            r = await reset(pg, kinds)
            m = await pg.evaluate("__JGQA.mem()"); s = await ls(pg)
            res = (r, m, s, pg)
            return ctx, res
        ctx, (r, m, s, pg) = await scenario(['personal'])
        rep(m['cks'] and len(m['cks']) == 3 and 'jg-ck2' in s, 'E1 personal만 → 체크 3개·jg-ck2 유지', str(m['cks']))
        rep(m['fields'].get('mn-d') == '' and 'jg-inputs' not in s, 'E1 personal만 → 입력칸·jg-inputs 삭제', str(m['fields']))
        await ctx.close()
        ctx, (r, m, s, pg) = await scenario(['record'])
        rep(m['cks'] == [] and 'jg-ck2' not in s, 'E2 record만 → 체크 비움·jg-ck2 삭제', str(m['cks']))
        rep(m['fields'].get('mn-d') == '5000' and 'jg-inputs' in s, 'E2 record만 → 입력칸·jg-inputs 유지(가만히 두기)', str(m['fields']))
        rep(r['regenerated'] == [], 'E2 regenerated []', str(r['regenerated']))
        await ctx.close()
        ctx, (r, m, s, pg) = await scenario(['setting'])
        rep(r['hooks']['called'] == [] or 'HOME' not in r['hooks']['called'], 'E3 setting만 → HOME 훅 호출 안 함', str(r['hooks']))
        rep(len(m['cks']) == 3 and m['fields'].get('mn-d') == '5000', 'E3 setting만 → HOME 상태 그대로', str(m))
        await ctx.close()
        ctx, (r, m, s, pg) = await scenario([])
        rep(r.get('error') == 'empty-kinds' and len(m['cks']) == 3 and m['fields'].get('mn-d') == '5000', 'E4 빈 목록 → 거부·HOME 상태 그대로', str(r.get('error')))
        await ctx.close()
        ctx, (r, m, s, pg) = await scenario(['saved'])
        rep('HOME' not in r['hooks']['called'] and len(m['cks']) == 3, 'E5 saved만 → HOME 건드리지 않음')
        await ctx.close()
        ctx, (r, m, s, pg) = await scenario(['personal', 'record'])
        rep(m['cks'] == [] and m['fields'].get('mn-d') == '' and r['regenerated'] == [], 'E6 기본(개인+기록) → HOME 전부 정리', str(m))
        await ctx.close()

        # E7 저장 실패로 jg-inputs 가 없던 경우: HOME 키가 하나도 안 지워져 훅이 호출되지 않음 → 칸 값 남음(INT 훅·첫 화면 복귀에 의존)
        ctx = await b.new_context(); pg = await setup(ctx)
        await pg.evaluate("window.__BLOCK.push('jg-inputs')"); await pg.evaluate("localStorage.removeItem('jg-inputs')")
        await typev(pg, '#mn-d', '4321')
        s = await ls(pg); r = await reset(pg)
        m = await pg.evaluate("__JGQA.mem()")
        if 'jg-inputs' not in s and m['fields'].get('mn-d') == '4321':
            info('R2 [P2 갭] jg-inputs 저장이 실패한 기기(용량·사생활 보호 모드)에서는 HOME 키가 안 지워져 훅이 호출되지 않음',
                 f'칸 값 {m["fields"]} 가 화면에 남음. 공통 삭제가 kinds 에 personal 이 있으면 removed 가 비어도 HOME 훅을 부르거나, INT 훅이 첫 화면으로 돌아가 다시 그려야 함')
        rep('HOME' not in r['hooks']['called'], 'E7 재현 확인: removed 에 HOME 키가 없으면 HOME 훅 미호출(storage-core 동작)')
        await ctx.close()

        # ── F. jg-ck2.bak 잔존
        CORRUPT = '{not json'
        async def with_corrupt(kinds=None):
            ctx = await b.new_context(); pg = await new_page(ctx)
            await pg.add_init_script('try{if(!sessionStorage.getItem("c")){localStorage.setItem("jg-ck2",' + json.dumps(CORRUPT) + ');sessionStorage.setItem("c","1")}}catch(e){}')
            await to_checklist(pg); await wire(pg)
            await tick(pg, 1)
            return ctx, pg
        ctx, pg = await with_corrupt()
        s = await ls(pg)
        rep(s.get('jg-ck2.bak') == CORRUPT, 'F0 손상 원본 → 체크 시 jg-ck2.bak 1회 백업')
        r = await reset(pg)
        s = await ls(pg)
        rep('jg-ck2.bak' not in s and 'jg-ck2' not in s and r['regenerated'] == [], 'F1 기본 삭제(개인+기록)에서 jg-ck2.bak 도 삭제, 되살아남 없음', str(r['regenerated']))
        await pg.reload(); await pg.wait_for_selector('[data-s]'); await pg.wait_for_timeout(500)
        s = await ls(pg)
        rep('jg-ck2.bak' not in s, 'F2 새로고침 뒤에도 jg-ck2.bak 안 생김(보기만 하면 백업 없음)')
        await ctx.close()
        ctx, pg = await with_corrupt()
        r = await reset(pg, ['personal'])
        s = await ls(pg)
        rep(s.get('jg-ck2.bak') == CORRUPT, 'F3 personal만 삭제 → jg-ck2.bak 원본 남음(record 종류 — 설계대로, 삭제 화면에 "기록은 그대로" 안내 필요)')
        info('R3 [잔존] jg-ck2.bak 는 사용자가 쓴 적 없는 "손상 원본"이라 화면에 안 보임', '기록 삭제를 고르지 않으면 계속 남음 → 삭제 화면 목록(INT)에 포함 여부 확인 필요')
        await ctx.close()
        ctx = await b.new_context(); pg = await new_page(ctx)
        await pg.add_init_script('try{if(!sessionStorage.getItem("c")){localStorage.setItem("jg-ck2.bak",JSON.stringify({schemaVersion:2,items:{"balance-day-registry":{checked:true,rev:2,at:"2026-01-01"}},legacy:null,archive:[]}));sessionStorage.setItem("c","1")}}catch(e){}')
        await to_checklist(pg); await wire(pg)
        m = await pg.evaluate("__JGQA.mem()"); s = await ls(pg)
        rep(m['cks'] == [] and 'jg-ck2' not in s, 'F4 jg-ck2 없이 jg-ck2.bak 만 있어도 되살리지 않음(읽지 않음)', str(m['cks']))
        bak0 = (await ls(pg)).get('jg-ck2.bak')
        await tick(pg, 1)
        s = await ls(pg)
        rep(bak0 and s.get('jg-ck2.bak') == bak0 and 'jg-ck2' in s and len(await pg.evaluate("__JGQA.mem().cks")) == 1, 'F5 정상 jg-ck2 새로 생겨도 기존 bak 는 그대로(덮어쓰지 않음)이고 체크 상태에 섞이지 않음')
        await ctx.close()

        # ── G. JS 오류
        ctx = await b.new_context(); pg = await setup(ctx)
        await fill_inputs(pg); await tick(pg, 2); await reset(pg)
        rep(pg.errs == [], 'G1 시험 전체 JS 오류 없음', str(pg.errs))
        await ctx.close()
        await b.close()
    n = len(RES); ok = sum(RES)
    print(f'\n{ok}/{n}', 'PASS' if ok == n else 'FAIL')
    return 0 if ok == n else 1


sys.exit(asyncio.run(main()))
