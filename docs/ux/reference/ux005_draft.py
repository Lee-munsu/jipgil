"""UX-005 측정: 하단 영역·안전 여백·키보드(에뮬레이션)·확대·접근성·공유 노출. main 05bbdf6, 로컬 헤드리스 Chrome.
PR #11/#22 common.py 재사용, 코드·index.html 수정 없음."""
import asyncio, json, os, re, sys
sys.path.insert(0, '/home/claude/eval/t22')
from playwright.async_api import async_playwright
from common import BY_NAME, new_page, open_home, run_wizard
import common

OUT = '/home/claude/eval/u005'; os.makedirs(OUT, exist_ok=True)
FLOWS = ['buy', 'jeonse', 'monthly', 'marry', 'redev', 'auction']
WIDTHS = [360, 390, 1280]

CONTRAST_JS = r"""(theme) => {
 const parse=c=>{const m=c.match(/rgba?\(([^)]+)\)/);if(!m)return null;const p=m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3?p[3]:1}};
 const over=(f,b)=>({r:f.r*f.a+b.r*(1-f.a),g:f.g*f.a+b.g*(1-f.a),b:f.b*f.a+b.b*(1-f.a),a:1});
 const lum=c=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b)};
 const bgOf=el=>{let layers=[];for(let e=el;e;e=e.parentElement){const s=getComputedStyle(e);if(s.backgroundImage&&s.backgroundImage!=='none')return null;const c=parse(s.backgroundColor);if(c&&c.a>0){layers.push(c);if(c.a>=1)break}}
   let base=parse(getComputedStyle(document.body).backgroundColor);if(!base||base.a<1)base={r:255,g:255,b:255,a:1};
   let c=base;for(let i=layers.length-1;i>=0;i--)c=over(layers[i],c);return c};
 const out=[];const seen=new Set();
 for(const el of document.querySelectorAll('body *')){
  if(!el.offsetParent&&getComputedStyle(el).position!=='fixed')continue;
  const own=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own)continue;
  const s=getComputedStyle(el);if(+s.opacity<0.99||s.visibility==='hidden')continue;
  let op=1;for(let e=el;e;e=e.parentElement)op*=+getComputedStyle(e).opacity;if(op<0.99)continue;
  const r=el.getBoundingClientRect();if(r.width<1||r.height<1)continue;
  const fg=parse(s.color);const bg=bgOf(el);if(!fg||!bg)continue;const f2=over(fg,bg);
  const L1=lum(f2),L2=lum(bg);const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
  const fs=parseFloat(s.fontSize),bold=parseInt(s.fontWeight)>=700;const large=fs>=24||(fs>=18.66&&bold);
  const need=large?3:4.5;
  if(ratio<need){const key=el.tagName+'.'+el.className+'|'+s.color+'|'+fs;if(seen.has(key))continue;seen.add(key);
   out.push({sel:el.tagName.toLowerCase()+(el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\s+/).join('.'):''),ratio:+ratio.toFixed(2),need,fs,text:el.textContent.trim().slice(0,18)})}}
 return out}"""

A11Y_JS = r"""() => {
 const vis=e=>e.offsetParent!==null||getComputedStyle(e).position==='fixed';
 const name=e=>(e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.innerText||e.getAttribute('title')||e.getAttribute('alt')||'').trim();
 const btns=[...document.querySelectorAll('button,a,[role=button],[data-go]')].filter(vis);
 const noName=btns.filter(e=>!name(e)).map(e=>e.outerHTML.slice(0,80));
 const inputs=[...document.querySelectorAll('input,select,textarea')].filter(vis);
 const noLabel=inputs.filter(i=>!(i.getAttribute('aria-label')||i.getAttribute('aria-labelledby')||(i.id&&document.querySelector('label[for="'+i.id+'"]'))||i.closest('label')||i.title)).map(i=>i.outerHTML.slice(0,90));
 const clickNonInteractive=[...document.querySelectorAll('[data-go],[data-pv],[onclick]')].filter(e=>vis(e)&&!['BUTTON','A','INPUT','SUMMARY'].includes(e.tagName)&&!e.getAttribute('role')&&e.tabIndex<0).map(e=>e.tagName+'.'+e.className).slice(0,8);
 const noHref=[...document.querySelectorAll('a')].filter(a=>vis(a)&&!a.getAttribute('href')).length;
 const blank=[...document.querySelectorAll('a[target=_blank]')].filter(a=>!/noopener/.test(a.rel)).length;
 return {buttons:btns.length,noName:noName.length,noNameEx:noName.slice(0,4),inputs:inputs.length,noLabel:noLabel.length,noLabelEx:noLabel.slice(0,4),
   clickNonInteractive,anchorsNoHref:noHref,blankNoNoopener:blank,
   live:document.querySelectorAll('[aria-live],[role=status],[role=alert]').length,
   dialogs:document.querySelectorAll('[role=dialog],dialog,[aria-modal]').length,
   h1:document.querySelectorAll('h1').length,main:document.querySelectorAll('main,[role=main]').length,
   skip:!!document.querySelector('a[href^="#"][class*=skip]')}}"""

BOTTOM_JS = r"""() => {
 const R=s=>{const e=document.querySelector(s);if(!e)return null;const cs=getComputedStyle(e);const r=e.getBoundingClientRect();
   const shown=cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.bottom>0&&r.top<innerHeight;return {shown,top:Math.round(r.top),bottom:Math.round(r.bottom),left:Math.round(r.left),w:Math.round(r.width),h:Math.round(r.height),fs:cs.fontSize}};
 const vh=innerHeight;window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
 return new Promise(res=>setTimeout(()=>{
  const sec=[...document.querySelectorAll('#app section.blk')].find(s=>s.offsetParent!==null);
  let last=null,secBottom=null;if(sec){secBottom=Math.round(sec.getBoundingClientRect().bottom);const els=[...sec.querySelectorAll('*')].filter(e=>e.offsetParent!==null&&e.children.length===0&&e.getBoundingClientRect().height>0&&e.getBoundingClientRect().bottom<=secBottom+2&&e.textContent.trim());
    els.sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom);const e=els[0];if(e){const r=e.getBoundingClientRect();last={tag:e.tagName,text:e.textContent.trim().slice(0,16),bottom:Math.round(r.bottom),top:Math.round(r.top)}}}
  const fab=R('#dictbtn'),dock=R('#dock');
  const cover=[fab,dock].filter(x=>x&&x.shown).map(x=>x.top);const floatTop=cover.length?Math.min(...cover):vh;
  const cs=getComputedStyle(document.body);
  res({vh,secBottom,scrollMax:Math.round(document.documentElement.scrollHeight-vh),docH:document.documentElement.scrollHeight,scrollY:Math.round(scrollY),fab,dock,lastBottom:last,floatTop,
    gapLastToFloat:last?floatTop-last.bottom:null,bodyPadBottom:cs.paddingBottom,appPadBottom:getComputedStyle(document.querySelector('#app')).paddingBottom,
    hasDockClass:document.body.classList.contains('has-dock')})},700))}"""


async def shot(page, name, **kw):
    await page.screenshot(path=f'{OUT}/{name}.png', **kw)


async def home_metrics(b, w, theme='light'):
    page = await new_page(b, width=w, theme=theme)
    h = 844 if w < 1000 else 800
    await page.set_viewport_size({'width': w, 'height': h})
    await open_home(page); await page.wait_for_timeout(1200)
    m = await page.evaluate("""(h)=>{const sits=[...document.querySelectorAll('button.sit')];const rs=sits.map(e=>{const r=e.getBoundingClientRect();return {t:e.textContent.trim().replace(/\\s+/g,' ').slice(0,22),top:Math.round(r.top),h:Math.round(r.height),w:Math.round(r.width)}});
      const h1=document.querySelector('h1,.hero h2,header h1');const fab=document.querySelector('#dictbtn');const fr=fab.getBoundingClientRect();
      return {title:(h1?h1.textContent.trim():'').slice(0,40),sitCount:rs.length,sit:rs,belowFold:rs.filter(x=>x.top>=h).map(x=>x.t),
        sitMinH:Math.min(...rs.map(x=>x.h)),scrollW:document.documentElement.scrollWidth,innerW:innerWidth,docH:document.documentElement.scrollHeight,
        fab:{shown:getComputedStyle(fab).display!=='none',top:Math.round(fr.top),h:Math.round(fr.height),w:Math.round(fr.width)},
        fonts:[...new Set([...document.querySelectorAll('body *')].filter(e=>e.offsetParent).map(e=>getComputedStyle(e).fontFamily.split(',')[0].trim()))].slice(0,4)}}""", h)
    m['a11y'] = await page.evaluate(A11Y_JS)
    m['contrastFail'] = await page.evaluate(CONTRAST_JS, theme)
    await shot(page, f'home-{w}-{theme}')
    await page.close(); return m


async def flow_bottom(b, name, w):
    page = await new_page(b, width=w)
    h = 844 if w < 1000 else 800
    await page.set_viewport_size({'width': w, 'height': h})
    await open_home(page)
    n = await run_wizard(page, BY_NAME[name]); await page.wait_for_timeout(1500)
    res = {'pages': n, 'urlAfter': page.url, 'perPage': []}
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(700)
        bm = await page.evaluate(BOTTOM_JS)
        res['perPage'].append({'i': i + 1, 'gap': bm['gapLastToFloat'], 'secBottom': bm['secBottom'], 'scrollY': bm['scrollY'], 'scrollMax': bm['scrollMax'], 'floatTop': bm['floatTop'], 'vh': bm['vh'], 'fab': bm['fab'], 'dock': bm['dock'], 'bodyPad': bm['bodyPadBottom'], 'appPad': bm['appPadBottom']})
        if i == 0 and name in ('buy', 'redev') and w in (360, 1280):
            await shot(page, f'{name}-{w}-p1-bottom')
    gaps = [p['gap'] for p in res['perPage'] if p['gap'] is not None]
    res['neverClearStep50'] = await fine_occlusion(page, n)
    res['minGap'] = min(gaps) if gaps else None
    res['pagesGapNeg'] = sum(1 for g in gaps if g < 16)
    if w == 360 and name == 'buy':
        res['a11yResult'] = await page.evaluate(A11Y_JS)
        res['contrastResult'] = await page.evaluate(CONTRAST_JS, 'light')
        res['keys'] = await page.evaluate("Object.keys(localStorage).map(k=>[k,(localStorage.getItem(k)||'').length])")
        prof = await page.evaluate("localStorage.getItem('jg-profile')")
        res['profileFields'] = list(json.loads(prof).keys()) if prof else []
    await page.close(); return res


src = open('/home/claude/eval/t22/repro_u1_u2.py').read()
_ns = {}; exec(src[src.index('OVERLAP_JS = '):src.index('CLEAR_JS = ')] if False else '', _ns)
async def fine_occlusion(page, n, step=50):
    ns = {}
    exec(src[src.index('CLEAR_JS = '):src.index('async def measure')], ns)
    OV, CL = ns['OVERLAP_JS'], ns['CLEAR_JS']
    never = []
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(500)
        h = await page.evaluate('document.documentElement.scrollHeight'); y = 0; ever, base = set(), set()
        while y <= h + step:
            await page.evaluate(f"window.scrollTo({{top:{y},behavior:'instant'}})"); await page.wait_for_timeout(15)
            ever.update((await page.evaluate(CL, ['#dictbtn', '#dock']))['clear'])
            base.update((await page.evaluate(CL, []))['clear']); y += step
        never.append(len(base - ever))
    return never

async def keyboard_emulation(b):
    """키보드 높이를 가상으로 줄인 화면(390×508, 앞서 844). 실제 키보드가 아님."""
    out = {}
    page = await new_page(b, width=390)
    await page.set_viewport_size({'width': 390, 'height': 844})
    await open_home(page); await page.click('[data-s="buy"]')
    for _ in range(40):
        if await page.locator('#wv').count(): break
        opts = page.locator('.opt')
        if await opts.count(): await opts.first.click(); await page.wait_for_timeout(330)
        else: await page.wait_for_timeout(200)
    out['wizardNumberInput'] = await page.locator('#wv').count() > 0
    if out['wizardNumberInput']:
        for kh in (336, 420):
            await page.set_viewport_size({'width': 390, 'height': 844 - kh}); await page.wait_for_timeout(300)
            await page.focus('#wv'); await page.wait_for_timeout(500)
            out[f'kb{kh}'] = await page.evaluate("""()=>{const r=e=>{const x=document.querySelector(e);if(!x)return null;const b=x.getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom),h:Math.round(b.height),shown:getComputedStyle(x).display!=='none'}};
              return {vh:innerHeight,input:r('#wv'),submit:r('#wnum button[type=submit]'),fab:r('#dictbtn'),dock:r('#dock'),wback:r('#wback'),question:r('.wq'),inputFont:getComputedStyle(document.querySelector('#wv')).fontSize}}""")
            x = out[f'kb{kh}']
            x['inputVisible'] = bool(x['input'] and 0 <= x['input']['top'] and x['input']['bottom'] <= x['vh'])
            x['submitVisible'] = bool(x['submit'] and x['submit']['bottom'] <= x['vh'])
            f = x['fab']; x['fabOverInput'] = bool(f and f['shown'] and x['input'] and not (f['bottom'] <= x['input']['top'] or f['top'] >= x['input']['bottom']))
            if kh == 336: await shot(page, 'kbd-390-wizard')
        out['inputFontSizeIOSZoom'] = out['kb336']['inputFont']
    await page.close()
    # 결과 화면 계산 입력칸
    page = await new_page(b, width=390)
    await page.set_viewport_size({'width': 390, 'height': 844})
    await open_home(page); n = await run_wizard(page, BY_NAME['buy']); await page.wait_for_timeout(1200)
    found = None
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(600)
        if await page.locator('#app section.blk >> input:visible').count():
            found = i; break
    out['resultInputPage'] = None if found is None else found + 1
    if found is not None:
        await page.set_viewport_size({'width': 390, 'height': 508}); await page.wait_for_timeout(300)
        inp = page.locator('#app section.blk >> input:visible').first
        await inp.scroll_into_view_if_needed(); await inp.focus(); await page.wait_for_timeout(500)
        out['resultInput'] = await page.evaluate("""()=>{const a=document.activeElement;const r=a.getBoundingClientRect();const q=s=>{const e=document.querySelector(s);if(!e||getComputedStyle(e).display==='none')return null;const b=e.getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom)}};
          return {id:a.id,type:a.type,fs:getComputedStyle(a).fontSize,top:Math.round(r.top),bottom:Math.round(r.bottom),vh:innerHeight,fab:q('#dictbtn'),dock:q('#dock')}}""")
        x = out['resultInput']; fl = [v for v in (x['fab'], x['dock']) if v]
        x['coveredByFloating'] = any(not (v['bottom'] <= x['top'] or v['top'] >= x['bottom']) for v in fl)
        await shot(page, 'kbd-390-result-input')
    await page.close(); return out


async def zoom_reflow(b):
    out = {}
    for w in (320, 180):
        page = await new_page(b, width=w)
        await page.set_viewport_size({'width': w, 'height': 640})
        await open_home(page); await page.wait_for_timeout(800)
        r = {'home': await page.evaluate("({sw:document.documentElement.scrollWidth,iw:innerWidth})")}
        n = await run_wizard(page, BY_NAME['buy']); await page.wait_for_timeout(1200)
        worst = 0; clipped = 0
        for i in range(n):
            await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(500)
            d = await page.evaluate("""()=>{const iw=innerWidth;const over=[...document.querySelectorAll('#app *')].filter(e=>e.offsetParent&&e.getBoundingClientRect().right>iw+1&&!e.closest('.dock,.fab,[class*=scroll],.chips')).length;return {sw:document.documentElement.scrollWidth,iw,over}}""")
            worst = max(worst, d['sw'] - d['iw']); clipped += d['over']
        r['buyResult'] = {'pages': n, 'maxHorizOverflowPx': worst, 'elementsPastRight': clipped}
        if w == 180: await shot(page, 'zoom200-360-as-180')
        out[w] = r; await page.close()
    page = await new_page(b, width=390); await open_home(page)
    out['viewportMeta'] = await page.evaluate("document.querySelector('meta[name=viewport]').content")
    await page.close(); return out


async def dict_sheet(b):
    out = {}
    for w in (360, 1280):
        page = await new_page(b, width=w)
        h = 844 if w < 1000 else 800
        await page.set_viewport_size({'width': w, 'height': h}); await open_home(page); await page.wait_for_timeout(1000)
        await page.click('#dictbtn'); await page.wait_for_timeout(900)
        d = await page.evaluate("""()=>{const a=document.activeElement;const sh=document.querySelector('.sheet,#dsheet,[id*=dict],.dict');const sel=a?a.tagName+'#'+a.id+'.'+a.className:null;
          const s=document.querySelector('.sheet-open')?document.querySelector('.sheet,.dsheet,#sheet'):null;
          const dlg=document.querySelector('[role=dialog],[aria-modal=true],dialog');const r=sh?sh.getBoundingClientRect():null;
          return {bodySheetOpen:document.body.classList.contains('sheet-open'),activeEl:sel,activeFont:a?getComputedStyle(a).fontSize:null,role:dlg?dlg.outerHTML.slice(0,80):null,sheetH:r?Math.round(r.height):null,vh:innerHeight}}""")
        await page.keyboard.press('Escape'); await page.wait_for_timeout(600)
        d['escCloses'] = not await page.evaluate("document.body.classList.contains('sheet-open')")
        d['focusAfterClose'] = await page.evaluate("document.activeElement?document.activeElement.tagName+'#'+document.activeElement.id:null")
        if w == 360:
            await page.click('#dictbtn'); await page.wait_for_timeout(700); await shot(page, 'dict-360')
        out[w] = d; await page.close()
    return out


async def tab_focus(b):
    page = await new_page(b, width=390)
    await open_home(page); await page.wait_for_timeout(800)
    stops = []
    for i in range(14):
        await page.keyboard.press('Tab'); await page.wait_for_timeout(80)
        stops.append(await page.evaluate("""()=>{const a=document.activeElement;if(!a||a===document.body)return null;const s=getComputedStyle(a);const r=a.getBoundingClientRect();
          return {t:(a.getAttribute('aria-label')||a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,14),tag:a.tagName,outline:s.outlineStyle+' '+s.outlineWidth,shadow:s.boxShadow!=='none',inView:r.top>=0&&r.bottom<=innerHeight}}"""))
    await shot(page, 'tab-focus-390')
    await page.close()
    noRing = [s for s in stops if s and s['outline'].startswith('none') and not s['shadow']]
    return {'stops': stops, 'withoutVisibleRing': len(noRing), 'offscreenStops': sum(1 for s in stops if s and not s['inView']), 'nullStops': sum(1 for s in stops if s is None)}


async def share_probe(b):
    out = {}
    reqs = []
    page = await new_page(b, width=390, allow_external=True)
    page.on('request', lambda r: reqs.append(r.url.split('?')[0][:80]))
    await open_home(page); await page.wait_for_timeout(1500)
    await run_wizard(page, BY_NAME['buy']); await page.wait_for_timeout(1000)
    out['urlAfterWizard'] = page.url
    out['hasHashOrQuery'] = ('#' in page.url) or ('?' in page.url)
    out['externalHosts'] = sorted({re.sub(r'^https?://([^/]+).*', r'\1', u) for u in reqs if not u.startswith('http://localhost')})
    out['meta'] = await page.evaluate("""()=>({og:document.querySelectorAll('meta[property^="og:"]').length,twitter:document.querySelectorAll('meta[name^="twitter:"]').length,desc:!!document.querySelector('meta[name=description]'),canonical:!!document.querySelector('link[rel=canonical]'),robots:!!document.querySelector('meta[name=robots]'),referrer:!!document.querySelector('meta[name=referrer]'),title:document.title})""")
    out['shareUi'] = await page.evaluate("""()=>({shareBtn:[...document.querySelectorAll('button,a')].filter(e=>/공유|share|복사|링크|저장|인쇄|PDF/i.test((e.textContent||'')+(e.getAttribute('aria-label')||''))).map(e=>e.textContent.trim().slice(0,16)).slice(0,10),navShare:typeof navigator.share})""")
    out['storage'] = await page.evaluate("Object.fromEntries(Object.keys(localStorage).map(k=>{let v=localStorage.getItem(k);let f=null;try{f=Object.keys(JSON.parse(v))}catch(e){};return [k,{len:v.length,fields:f&&f.slice(0,20)}]}))")
    out['deleteUi'] = await page.evaluate("[...document.querySelectorAll('button,a,summary')].filter(e=>/삭제|지우기|초기화|처음부터/.test(e.textContent)).map(e=>e.textContent.trim().slice(0,16)).slice(0,8)")
    await page.close(); return out


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        R = {'base': 'main 05bbdf6 local', 'tool': 'playwright+/usr/bin/google-chrome headless'}
        R['home'] = {f'{w}-{t}': await home_metrics(b, w, t) for w in WIDTHS for t in (('light', 'dark') if w == 390 else ('light',))}
        R['bottom'] = {}
        for f in FLOWS:
            R['bottom'][f] = {str(w): await flow_bottom(b, f, w) for w in WIDTHS}
            print('flow', f, {w: R['bottom'][f][str(w)]['minGap'] for w in WIDTHS}, flush=True)
        R['keyboard'] = await keyboard_emulation(b); print('kbd done', flush=True)
        R['zoom'] = await zoom_reflow(b); print('zoom done', flush=True)
        R['dict'] = await dict_sheet(b); print('dict done', flush=True)
        R['tab'] = await tab_focus(b); print('tab done', flush=True)
        R['share'] = await share_probe(b); print('share done', flush=True)
        await b.close()
    json.dump(R, open(f'{OUT}/result.json', 'w'), ensure_ascii=False, indent=1)

asyncio.run(main())
