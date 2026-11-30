"""집길 UX 기준선 측정 (UX-003 초안 · 평가실). CI 미연결, 보고용.

PR #11/#22의 tests/e2e/common.py(BY_NAME, new_page, open_home)를 그대로 쓰고,
U1 가림 판정은 PR #22 tests/e2e/repro_u1_u2.py의 OVERLAP_JS·CLEAR_JS를 읽어 와서 씁니다(중복 구현 안 함).

측정 10항목: 질문 수 · 결과 길이 · 첫 화면 공백 · 글자 크기 · 터치 영역 · 가림 · 입력 보존 · 뒤로가기 ·
            출처·기준일 표시 · 미확인/추정/보류 상태와 확정 표현.
실행(저장소 맨 위, PR #22 이후 tests/e2e 있는 상태):
  python -m http.server 8765 &
  python ux_metrics_draft.py --tests tests/e2e --out ux-metrics.json [--widths 390,360]
"""
import argparse, asyncio, json, os, re, sys, time

ap = argparse.ArgumentParser()
ap.add_argument('--tests', required=True); ap.add_argument('--out', required=True)
ap.add_argument('--widths', default='390,360'); ap.add_argument('--flows', default='buy,jeonse,monthly,marry,redev,auction')
A = ap.parse_args()
sys.path.insert(0, A.tests)
from common import BY_NAME, new_page, open_home  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402

src = open(os.path.join(A.tests, 'repro_u1_u2.py'), encoding='utf-8').read()
ns = {}; exec(src[src.index('CLEAR_JS = '):src.index('async def measure')], ns)
OVERLAP_JS, CLEAR_JS = ns['OVERLAP_JS'], ns['CLEAR_JS']
VH = 844

PAGE_JS = r"""() => {
 const vis = e => { const s = getComputedStyle(e); return s.display!=='none' && s.visibility!=='hidden' && +s.opacity>0.05 && e.getClientRects().length };
 const sec = document.querySelector('#app section.blk:not([hidden])'); if (!sec) return null;
 const txt = sec.innerText;
 // 글자 크기: 보이는 글자 덩어리(자식 없는 요소 + 직접 텍스트 있는 요소)
 const leaves = [...sec.querySelectorAll('*')].filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim()));
 const fs = leaves.map(e => parseFloat(getComputedStyle(e).fontSize));
 // 터치 영역: 버튼·링크·입력·summary. 문장 속 링크(p/li 안 a, 형제 텍스트 있음)는 제외(WCAG 2.5.8 예외)
 const ctrls = [...sec.querySelectorAll('button,a[href],input:not([type=hidden]),select,summary,[role=button],[data-jump]')].filter(vis);
 const inline = e => e.tagName==='A' && e.parentElement && /^(P|LI|SPAN|SMALL|TD)$/.test(e.parentElement.tagName) && e.parentElement.textContent.trim().length > e.textContent.trim().length + 2;
 const t = ctrls.filter(e => !inline(e)).map(e => { const r = e.getBoundingClientRect(); return [r.width, r.height, (e.innerText||e.getAttribute('aria-label')||e.name||e.tagName).trim().slice(0,16)] });
 const srcEls = sec.querySelectorAll('.src, [class*=src], a[href*="http"]');
 const dateRe = /(20\d\d[.\-년]\s?\d{1,2})|(\d{1,2}월\s?(첫|둘|셋|넷|다섯)?째?\s?주)|기준일|기준[:\s]/;
 const numRe = /\d[\d,.]*\s?(%|만원|억|원|세대|곳)/;
 return {
  h2: (sec.querySelector('h2')||{}).innerText||'', id: sec.id,
  height: document.documentElement.scrollHeight, chars: txt.replace(/\s/g,'').length,
  fontMin: Math.min(...fs), fontLt12: fs.filter(f=>f<12).length, fontLt13: fs.filter(f=>f<13).length, fontN: fs.length,
  touchN: t.length, touchLt44: t.filter(([w,h])=>w<44||h<44).length, touchLt24: t.filter(([w,h])=>w<24||h<24).length,
  touchLt24Ex: t.filter(([w,h])=>w<24||h<24).slice(0,5).map(x=>x[2]+':'+Math.round(x[0])+'x'+Math.round(x[1])),
  hasNumber: numRe.test(txt), hasSource: /출처/.test(txt) || srcEls.length>0, hasDate: dateRe.test(txt),
  status: { 미확인: (txt.match(/미확인/g)||[]).length, 추정: (txt.match(/추정/g)||[]).length, 보류: (txt.match(/보류/g)||[]).length,
            확인필요: (txt.match(/확인(하세요|해 ?보세요|이 필요)/g)||[]).length },
  strong: (txt.match(/(받을 수 있어요|가능해요|안전(해요|합니다|한 편)|확정(?!일자)|보장|무조건|문제 없어요|걱정 없어요|입주권 (못|안) 받|대출(이)? (나와요|돼요))/g)||[])
 } }"""


async def wizard(page, sc, stop_after=None):
    """common.run_wizard와 같은 규칙으로 답하면서 질문 문구를 모아요. stop_after개 답한 뒤 멈출 수 있어요."""
    await page.click(f'[data-s="{sc.sit}"]'); qs = []
    for _ in range(40):
        if await page.locator('#app section.blk').count(): break
        if stop_after is not None and len(qs) >= stop_after: return qs
        q = (await page.locator('.wq').inner_text()).strip() if await page.locator('.wq').count() else ''
        opts = page.locator('.opt')
        if await opts.count():
            qs.append(q); vals = await opts.evaluate_all('els=>els.map(e=>e.dataset.a)')
            pick = next((i for p in sc.prefer for i, v in enumerate(vals) if v == p), 0)
            await opts.nth(pick).click(); await page.wait_for_timeout(330); continue
        if await page.locator('#wv').count():
            qs.append(q); val = next((v for k, v in sc.nums.items() if k in q), None); pv = page.locator('[data-pv]')
            if val is None and await pv.count() > 1: await pv.nth(1).click()
            else: await page.fill('#wv', val or sc.default_num); await page.click('#wnum button[type=submit]')
            await page.wait_for_timeout(330); continue
        await page.wait_for_timeout(200)
    return qs


async def first_screen(page):
    await page.evaluate('showPage(0)'); await page.evaluate('scrollTo(0,0)'); await page.wait_for_timeout(1500)
    return await page.evaluate("""() => { const head = document.querySelector('header'); const hb = head ? head.getBoundingClientRect().bottom : 0;
      const fv = [...document.querySelectorAll('#app *')].find(e => e.offsetParent !== null && e.children.length === 0 && e.textContent.trim()
        && +getComputedStyle(e).opacity > 0.5 && +getComputedStyle(e.closest('.rv') || e).opacity > 0.5);
      const rvs = [...document.querySelectorAll('#app .rv')].filter(e => e.offsetParent !== null);
      return {headerBottom: Math.round(hb), firstTextTop: fv ? Math.round(fv.getBoundingClientRect().top) : null,
        rvHidden: rvs.filter(e => +getComputedStyle(e).opacity < 0.99).length, rvTotal: rvs.length} }""")


async def occlusion(page, n):
    hits, never = set(), []
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(600)
        h = await page.evaluate('document.documentElement.scrollHeight'); y = 0; ever, base = set(), set()
        while y <= h + 200:
            await page.evaluate(f'scrollTo(0,{y})'); await page.wait_for_timeout(30)
            for x in await page.evaluate(OVERLAP_JS, ['#dictbtn', '#dock']): hits.add(f'{i+1}:{x}')
            ever.update((await page.evaluate(CLEAR_JS, ['#dictbtn', '#dock']))['clear'])
            base.update((await page.evaluate(CLEAR_JS, []))['clear']); y += 200
        never.append(len(base - ever))
    return {'passingOverlaps': len(hits), 'neverClear': never, 'neverClearTotal': sum(never)}


async def run_flow(b, name, width):
    sc = BY_NAME[name]; out = {'flow': name, 'width': width}
    page = await new_page(b, width=width); await page.set_viewport_size({'width': width, 'height': VH})
    await open_home(page); qs = await wizard(page, sc); n = await page.locator('#app section.blk').count()
    out['questions'] = len(qs); out['questionTexts'] = qs; out['pages'] = n
    out['firstScreen'] = await first_screen(page)
    pages = []
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(600); await page.evaluate('scrollTo(0,0)')
        m = await page.evaluate(PAGE_JS); m['screens'] = round(m['height'] / VH, 2); pages.append(m)
    out['resultPages'] = pages
    out['dock'] = await page.evaluate("()=>{const d=document.querySelector('#dock');if(!d)return null;const a=[...d.querySelectorAll('a,button')].filter(e=>e.offsetParent!==null);return {items:a.length,minFont:Math.min(...a.map(e=>parseFloat(getComputedStyle(e.querySelector('span')||e).fontSize)))}}")
    out['occlusion'] = await occlusion(page, n)
    # 입력 보존 (c): 결과의 첫 숫자 입력칸을 바꾼 뒤 새로고침 → 이어서 보기 → 값 유지?
    keep = {'resumeButton': None, 'calcInputKept': None, 'calcInputId': None}
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(400)
        fid = await page.evaluate("()=>{const e=[...document.querySelectorAll('#app section.blk:not([hidden]) input[type=number],#app section.blk:not([hidden]) input[inputmode=numeric],#app section.blk:not([hidden]) input[inputmode=decimal]')].find(x=>x.offsetParent!==null&&x.id);return e?e.id:null}")
        if fid:
            keep['calcInputId'] = fid; await page.fill('#' + fid, '777'); await page.dispatch_event('#' + fid, 'input'); await page.wait_for_timeout(300); break
    await page.reload(); await page.wait_for_selector('[data-s]')
    keep['resumeButton'] = await page.locator('#resume').count() > 0 and await page.locator('#resume').is_visible()
    if keep['resumeButton']:
        await page.click('#resume'); await page.wait_for_timeout(800)
        keep['resultRestored'] = await page.locator('#app section.blk').count() == n
        if keep['calcInputId']:
            for i in range(n):
                await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(300)
                if await page.locator('#' + keep['calcInputId']).count():
                    keep['calcInputKept'] = (await page.input_value('#' + keep['calcInputId'])) == '777'; break
    out['inputKeep'] = keep
    await page.close()
    # 입력 보존 (a)·뒤로가기: 빈 페이지 → 앱 → 질문 2개 답 → 브라우저 뒤로 / 새로고침
    ctx = await b.new_context(viewport={'width': width, 'height': VH}); p2 = await ctx.new_page()
    await p2.route('**/*', lambda r: r.continue_() if r.request.url.startswith(os.environ.get('JG_BASE', 'http://localhost:8765')) or r.request.url.startswith('about:') else r.abort())
    await p2.goto('about:blank'); await p2.goto(os.environ.get('JG_BASE', 'http://localhost:8765') + '/'); await p2.wait_for_selector('[data-s]')
    await p2.evaluate("try{localStorage.clear()}catch(e){}"); await p2.reload(); await p2.wait_for_selector('[data-s]')
    await wizard(p2, sc, stop_after=2)
    step_before = await p2.locator('.wcount').inner_text() if await p2.locator('.wcount').count() else None
    back = {'wizardStepBefore': step_before, 'inAppBackButton': await p2.locator('#wback').count() > 0}
    if back['inAppBackButton']:
        await p2.click('#wback'); await p2.wait_for_timeout(400)
        back['inAppBackStep'] = await p2.locator('.wcount').inner_text() if await p2.locator('.wcount').count() else None
    await p2.reload(); await p2.wait_for_timeout(800)
    back['afterReloadMidWizard'] = 'wizard' if await p2.locator('.wiz').count() else ('home+resume' if await p2.locator('#resume').count() and await p2.locator('#resume').is_visible() else 'home')
    await wizard(p2, sc); await p2.wait_for_timeout(500)
    if await p2.locator('#app section.blk').count() > 2:
        await p2.evaluate('showPage(2)'); await p2.wait_for_timeout(300)
    try:
        await p2.go_back(timeout=5000)
    except Exception:
        pass
    await p2.wait_for_timeout(500)
    back['browserBackFromResult'] = 'left-site' if p2.url.startswith('about:') else ('in-app' if await p2.locator('#app').count() else p2.url)
    out['back'] = back
    await ctx.close()
    return out


async def main():
    res = {'measuredAt': time.strftime('%Y-%m-%dT%H:%M:%S%z'), 'viewportHeight': VH, 'runs': []}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
        for w in [int(x) for x in A.widths.split(',')]:
            for f in A.flows.split(','):
                r = await run_flow(b, f, w); res['runs'].append(r)
                pg = r['resultPages']
                print(f"{f:8} {w}px Q{r['questions']:2} P{r['pages']} 최대 {max(x['screens'] for x in pg)}화면 첫글자 {r['firstScreen']['firstTextTop']}px(머리 {r['firstScreen']['headerBottom']}) "
                      f"<12px {sum(x['fontLt12'] for x in pg)} 터치<44 {sum(x['touchLt44'] for x in pg)} <24 {sum(x['touchLt24'] for x in pg)} 끝까지가림 {r['occlusion']['neverClearTotal']} "
                      f"보존 {r['inputKeep']} 뒤로 {r['back']['browserBackFromResult']} 중간새로고침 {r['back']['afterReloadMidWizard']}", flush=True)
        await b.close()
    json.dump(res, open(A.out, 'w'), ensure_ascii=False, indent=1)

asyncio.run(main())
