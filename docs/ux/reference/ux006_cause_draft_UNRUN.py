import asyncio,sys,json,collections
sys.path.insert(0,'t22')
from playwright.async_api import async_playwright
from common import *
src=open('ux005.py').read(); ns={}; exec(src[src.index('CONTRAST_JS = '):src.index('A11Y_JS = ')],ns); CONTRAST_JS=ns['CONTRAST_JS']
FLOWS=['buy','jeonse','monthly','marry','redev','auction']
TOUCH="""()=>{const sec=document.querySelector('#app section.blk:not([hidden])')||document;const out=[];
 const inline=e=>{const p=e.parentElement;if(!p)return false;if(e.tagName!=='A'&&!e.classList.contains('term'))return false;const cs=getComputedStyle(e);return cs.display==='inline'&&[...p.childNodes].some(n=>n.nodeType===3&&n.textContent.trim().length>3)};
 for(const e of [...sec.querySelectorAll('a[href],button,input:not([type=hidden]),select,summary')].concat([...document.querySelectorAll('#dock a,#dictbtn')])){
  if(!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true,contentVisibilityAuto:true}))continue;const r=e.getBoundingClientRect();if(r.width<2)continue;
  const key=e.tagName.toLowerCase()+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\\s+/).slice(0,2).join('.'):'')+(e.closest('#dock')?' @dock':'')+(e.closest('.src')?' @src':'');
  out.push({key,w:Math.round(r.width),h:Math.round(r.height),inline:inline(e)})}
 return out}"""
HIDFOCUS="""()=>{const out=[];for(const e of document.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')){
  if(e.tabIndex<0)continue;if(!e.checkVisibility({checkVisibilityCSS:true,contentVisibilityAuto:true}))continue;const r=e.getBoundingClientRect();
  let fixed=false;for(let x=e;x;x=x.parentElement){if(getComputedStyle(x).position==='fixed'){fixed=true;break}}
  const off=fixed&&(r.top>=innerHeight||r.bottom<=0||r.left>=innerWidth||r.right<=0);
  const hidAttr=!!e.closest('[aria-hidden=true],[inert]');
  if(off)out.push({t:(e.getAttribute('aria-label')||e.textContent).trim().slice(0,12),anc:(e.closest('#dock')?'#dock':e.closest('#sheet')?'#sheet':e.closest('#tip')?'#tip':'?'),ariaHiddenOrInert:hidAttr,top:Math.round(r.top)})}
 return out}"""
OVER="""()=>{const iw=innerWidth;const out=[];for(const e of document.querySelectorAll('#app *,header *')){if(!e.checkVisibility({checkVisibilityCSS:true,contentVisibilityAuto:true}))continue;const r=e.getBoundingClientRect();if(r.width<1)continue;
  if(r.right>iw+1){let sc=false;for(let x=e.parentElement;x&&x!==document.body;x=x.parentElement){const o=getComputedStyle(x).overflowX;if((o==='auto'||o==='scroll'||o==='hidden')&&x.getBoundingClientRect().right<=iw+1){sc=x.tagName.toLowerCase()+'.'+x.className+':'+o;break}}
   out.push({sel:e.tagName.toLowerCase()+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\\s+/).slice(0,2).join('.'):''),right:Math.round(r.right),w:Math.round(r.width),contained:sc,ws:getComputedStyle(e).whiteSpace,minW:getComputedStyle(e).minWidth})}}
 return {sw:document.documentElement.scrollWidth,iw,items:out}}"""
async def main():
    R={}
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        # contrast by selector across flows, light+dark @390
        for theme in ('light','dark'):
            agg=collections.OrderedDict()
            for f in FLOWS:
                pg=await new_page(b,width=390,theme=theme); await pg.set_viewport_size({'width':390,'height':844}); await open_home(pg)
                if f=='buy':
                    for x in await pg.evaluate(CONTRAST_JS,theme): agg.setdefault('HOME '+x['sel']+' '+x['text'],x)
                n=await run_wizard(pg,BY_NAME[f]); await pg.wait_for_timeout(1000)
                for i in range(n):
                    await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(500)
                    for x in await pg.evaluate(CONTRAST_JS,theme):
                        k=x['sel']+'|'+str(x['fs']); 
                        if k not in agg: agg[k]=dict(x,flows=set())
                        agg[k].setdefault('flows',set()).add(f)
                await pg.close()
            R['contrast_'+theme]=[dict(v,flows=sorted(v.get('flows',[]))) for v in agg.values()]
            print(theme,len(agg),flush=True)
        # touch inventory 360
        inv=collections.defaultdict(lambda:{'n':0,'minW':999,'minH':999,'inline':0})
        for f in FLOWS:
            pg=await new_page(b,width=360); await pg.set_viewport_size({'width':360,'height':844}); await open_home(pg); n=await run_wizard(pg,BY_NAME[f]); await pg.wait_for_timeout(1000)
            for i in range(n):
                await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(450)
                for x in await pg.evaluate(TOUCH):
                    if x['w']>=44 and x['h']>=44: continue
                    d=inv[x['key']]; d['n']+=1; d['minW']=min(d['minW'],x['w']); d['minH']=min(d['minH'],x['h']); d['inline']+=1 if x['inline'] else 0
            await pg.close()
        R['touch360']=sorted(([k,v] for k,v in inv.items()),key=lambda kv:-kv[1]['n'])
        # hidden focus
        pg=await new_page(b,width=390); await open_home(pg); R['hiddenFocus_home']=await pg.evaluate(HIDFOCUS)
        await pg.click('[data-s="buy"]'); await pg.wait_for_timeout(500); R['hiddenFocus_wizard']=await pg.evaluate(HIDFOCUS)
        R['dockOn']=await pg.evaluate("(()=>{const d=document.querySelector('#dock');return {cls:d.className,ariaHidden:d.getAttribute('aria-hidden'),inert:d.inert,tf:getComputedStyle(d).transform,vis:getComputedStyle(d).visibility}})()")
        await open_home(pg); n=await run_wizard(pg,BY_NAME['buy']); await pg.wait_for_timeout(1200); R['hiddenFocus_result']=await pg.evaluate(HIDFOCUS)
        await pg.evaluate('showPage(0)'); await pg.evaluate("document.querySelector('#dictbtn').click()"); await pg.wait_for_timeout(700); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(700)
        R['hiddenFocus_afterDictClose']=await pg.evaluate(HIDFOCUS)
        await pg.close()
        # overflow @180/320
        for w in (320,180):
            ag=collections.defaultdict(lambda:{'n':0,'maxRight':0,'contained':0,'pages':0,'ex':None})
            for f in ('buy','jeonse','redev','auction'):
                pg=await new_page(b,width=w); await pg.set_viewport_size({'width':w,'height':640}); await open_home(pg)
                if f=='buy':
                    r=await pg.evaluate(OVER)
                    for it in r['items']: a=ag['HOME '+it['sel']]; a['n']+=1; a['maxRight']=max(a['maxRight'],it['right']); a['contained']+=1 if it['contained'] else 0; a['ex']=it
                n=await run_wizard(pg,BY_NAME[f]); await pg.wait_for_timeout(900)
                for i in range(n):
                    await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(400)
                    r=await pg.evaluate(OVER)
                    for it in r['items']: a=ag[it['sel']]; a['n']+=1; a['maxRight']=max(a['maxRight'],it['right']); a['contained']+=1 if it['contained'] else 0; a['ex']=it
                    if r['sw']>r['iw']: ag['__pageHorizScroll '+f+str(i+1)]['n']+=1; ag['__pageHorizScroll '+f+str(i+1)]['maxRight']=r['sw']
                await pg.close()
            R[f'overflow{w}']=sorted(([k,v] for k,v in ag.items()),key=lambda kv:-kv[1]['maxRight'])[:14]
            print('ovf',w,flush=True)
        await b.close()
    json.dump(R,open('u005/cause.json','w'),ensure_ascii=False,indent=1)
asyncio.run(main())
