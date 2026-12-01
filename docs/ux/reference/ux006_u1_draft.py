"""UX-006 U1 가림 지표 3분리 측정. 독립 재현용: 이 파일 하나와 t22/common.py(PR #22 계열)만 쓰고, INT CLEAR_JS는 쓰지 않는다.
A 요소 가림: 실제로 렌더되는 요소(checkVisibility, 닫힌 <details> 안 제외)가 스크롤 중 한 번도 '화면 안 + 떠 있는 요소와 안 겹침'이 못 된 수
B 끝 여백: 맨 아래까지 스크롤했을 때 렌더되는 마지막 본문 요소 아래 ~ 떠 있는 요소 위 간격(px)
C 마지막 요소 도달: (1) 스크롤로 마지막 상호작용 요소가 안 가려진 채 화면에 들어오는가 (2) 키보드 포커스를 주면 떠 있는 요소 밑에 깔리는 요소 수(WCAG 2.4.11 취지)
대조군: 가짜 고정 덮개를 얹어 A·C가 실제로 잡아내는지, 아무것도 안 얹으면 0인지 확인한다."""
import asyncio, json, sys
sys.path.insert(0, '/home/claude/eval/t22')
from playwright.async_api import async_playwright
from common import BY_NAME, new_page, open_home, run_wizard

FLOATS = "['#dictbtn','#dock']"
LIB = r"""
window.__u1 = (() => {
  const fs = () => [...%s, ...(document.querySelector('#__ctl') ? ['#__ctl'] : [])];
  const sec = () => document.querySelector('#app section.blk:not([hidden])');
  const rendered = e => e.checkVisibility({checkOpacity:true, checkVisibilityCSS:true, contentVisibilityAuto:true}) && e.getClientRects().length > 0;
  const floatRects = () => fs().map(s => document.querySelector(s)).filter(e => e && rendered(e)).map(e => e.getBoundingClientRect());
  const ov = (r, q) => Math.min(r.right,q.right)-Math.max(r.left,q.left) > 4 && Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top) > 4;
  const inFloat = e => fs().some(s => { const f = document.querySelector(s); return f && f.contains(e) });
  const TEXT = 'p,li,label,h2,h3,td,small,span,b';
  const INTER = 'a[href],button,input,select,textarea,summary';
  const els = () => [...sec().querySelectorAll(TEXT+','+INTER)].filter(e => rendered(e) && !inFloat(e) && e.getBoundingClientRect().height >= 2 && (e.children.length === 0 || e.matches(INTER)));
  return {
    init(){ window.__els = els(); window.__ever = new Set(); window.__seen = new Set(); return window.__els.length },
    step(){ const fl = floatRects(); window.__els.forEach((t,i) => { if(!rendered(t)) return; const r = t.getBoundingClientRect();
        const inView = r.top >= 0 && r.bottom <= innerHeight; if(inView){ window.__seen.add(i); if(!fl.some(q => ov(r,q))) window.__ever.add(i) } }) },
    result(){ const vh = innerHeight, fl = floatRects(); const tallLimit = vh - (fl.length ? Math.max(...fl.map(q=>q.height)) : 0);
      const miss = []; window.__els.forEach((t,i) => { if(window.__ever.has(i)) return; const r = t.getBoundingClientRect();
        miss.push({tag:t.tagName, cls:String(t.className).slice(0,20), t:t.textContent.trim().replace(/\s+/g,' ').slice(0,20), h:Math.round(r.height), everInView: window.__seen.has(i), tall: r.height > tallLimit}) });
      return {total: window.__els.length, neverClear: miss.length, neverClearNotTall: miss.filter(x=>!x.tall).length, tall: miss.filter(x=>x.tall).length, examples: miss.slice(0,4)} },
    endMargin(){ window.scrollTo({top: document.documentElement.scrollHeight, behavior:'instant'}); const fl = floatRects();
      const list = els().filter(e => !e.matches('summary') || true); let last = null, lb = -1; list.forEach(e => { const b = e.getBoundingClientRect().bottom; if(b > lb && b <= innerHeight + 1){ lb = b; last = e } });
      const top = fl.length ? Math.min(...fl.map(q=>q.top)) : innerHeight;
      return {lastBottom: Math.round(lb), floatTop: Math.round(top), gap: Math.round(top - lb), last: last ? last.textContent.trim().slice(0,14) : null} },
    lastInteractive(){ window.scrollTo({top: document.documentElement.scrollHeight, behavior:'instant'}); const fl = floatRects();
      const it = els().filter(e => e.matches(INTER)); if(!it.length) return {n:0};
      let last = it.reduce((a,b) => b.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom ? b : a);
      const r = last.getBoundingClientRect(); return {n: it.length, t: last.textContent.trim().slice(0,14), inView: r.top >= 0 && r.bottom <= innerHeight, covered: fl.some(q => ov(r,q))} },
    focusCovered(){ const it = els().filter(e => e.matches(INTER) && !e.disabled); const bad = []; let n = 0;
      for(const e of it){ e.focus(); n++; const fl = floatRects(); const r = e.getBoundingClientRect();
        if(document.activeElement === e && (fl.some(q => ov(r,q)) || r.bottom > innerHeight || r.top < 0)) bad.push({tag:e.tagName, t:e.textContent.trim().slice(0,14), top:Math.round(r.top), bottom:Math.round(r.bottom)}) }
      return {focusable: n, covered: bad.length, examples: bad.slice(0,3)} }
  } })();
""" % FLOATS

async def scan(pg, step=40):
    await pg.evaluate("window.scrollTo({top:0,behavior:'instant'})"); await pg.wait_for_timeout(200)
    n = await pg.evaluate("window.__u1.init()"); h = await pg.evaluate('document.documentElement.scrollHeight'); y = 0
    while y <= h + step:
        await pg.evaluate(f"window.scrollTo({{top:{y},behavior:'instant'}})"); await pg.wait_for_timeout(8); await pg.evaluate("window.__u1.step()"); y += step
    return await pg.evaluate("window.__u1.result()")

async def flow(b, name, w, control=None):
    pg = await new_page(b, width=w); await pg.set_viewport_size({'width': w, 'height': 844}); await open_home(pg)
    await pg.add_script_tag(content=LIB)
    n = await run_wizard(pg, BY_NAME[name]); await pg.wait_for_timeout(1200)
    out = []
    for i in range(n):
        await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(500)
        if control:  # 대조군: 가짜 고정 덮개
            await pg.evaluate("""()=>{const d=document.createElement('div');d.id='__ctl';d.style.cssText='position:fixed;left:0;right:0;top:0;height:844px;z-index:99;background:rgba(0,0,0,.01)';document.body.appendChild(d)}""")
        A = await scan(pg); B = await pg.evaluate("window.__u1.endMargin()"); C1 = await pg.evaluate("window.__u1.lastInteractive()"); C2 = await pg.evaluate("window.__u1.focusCovered()")
        out.append({'p': i+1, 'A': {k: A[k] for k in ('total','neverClear','neverClearNotTall','tall','examples')}, 'B': B, 'C1': C1, 'C2': C2})
    await pg.close(); return out

async def probe(b):
    out = {}
    # 대조군 1: 덮개 없음 → A·C2 앞서 측정값과 같아야 함(위 본 측정). 대조군 2: 가짜 덮개 → A·C2 > 0
    r = await flow(b, 'buy', 390, control=True); out['control_cover'] = [(x['A']['neverClear'], x['C2']['covered']) for x in r]
    # 시험용 CSS(저장소 변경 아님): scroll-padding-bottom 주입 → C2 감소 확인
    for pad in (96, 150):
        pg = await new_page(b, width=390); await pg.set_viewport_size({'width':390,'height':844}); await open_home(pg); await pg.add_script_tag(content=LIB)
        n = await run_wizard(pg, BY_NAME['jeonse']); await pg.wait_for_timeout(1000)
        await pg.add_style_tag(content=f'html{{scroll-padding-bottom:{pad}px}}')
        res = []
        for i in range(n):
            await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(500); await pg.evaluate("window.scrollTo({top:0,behavior:'instant'})")
            res.append(await pg.evaluate("window.__u1.focusCovered()"))
        out[f'scrollPadding{pad}'] = [x['covered'] for x in res]; out[f'scrollPadding{pad}_ex'] = [x['examples'] for x in res if x['examples']][:2]
        await pg.close()
    pg = await new_page(b, width=390); await pg.set_viewport_size({'width':390,'height':844}); await open_home(pg); await pg.add_script_tag(content=LIB)
    n = await run_wizard(pg, BY_NAME['jeonse']); await pg.wait_for_timeout(1000)
    ex = []
    for i in range(n):
        await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(500); await pg.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        r = await pg.evaluate("window.__u1.focusCovered()"); ex.append((i+1, r['focusable'], r['covered'], r['examples']))
    out['jeonse390_focus'] = ex; await pg.close()
    json.dump(out, open('/home/claude/eval/u005/u1_probe.json','w'), ensure_ascii=False, indent=1); print(json.dumps(out, ensure_ascii=False)[:2500])

async def main():
    R = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for w in (360, 390, 1280):
            for name in ['buy','jeonse','monthly','marry','redev','auction']:
                r = await flow(b, name, w); R[f'{name}-{w}'] = r
                print(name, w, 'A(neverClear,notTall,tall)=', [(x['A']['neverClear'], x['A']['neverClearNotTall'], x['A']['tall']) for x in r],
                      'B gap=', [x['B']['gap'] for x in r], 'C1 cov=', [x['C1'].get('covered') for x in r], 'C2 cov=', [x['C2']['covered'] for x in r], flush=True)
        await b.close()
    json.dump(R, open('/home/claude/eval/u005/u1_split.json', 'w'), ensure_ascii=False, indent=1)
if len(sys.argv) > 1 and sys.argv[1] == 'probe':
    async def _p():
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); await probe(b); await b.close()
    asyncio.run(_p())
else:
    asyncio.run(main())
