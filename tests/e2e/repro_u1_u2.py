"""UX-001 U1·U2 재현 측정 (CT-013). 기준은 PR #15 UX-002 4절.

U1: 결과 모든 페이지를 200px씩 내리며, 떠 있는 요소(#dictbtn, 하단 독 #dock)와 겹치는
    글자·입력칸·버튼 수를 셉니다. 페이지 끝 여백 ≥ 떠 있는 요소 높이 + 16px 인지도 봅니다.
U2: 결과 1쪽 첫 내용 블록 위쪽 끝이 머리 아래 + 24px 이내인지, 모든 .rv가 1.5초 안에
    opacity 1이 되는지(움직임 줄이기 설정 포함) 봅니다.

이 파일은 '측정'용이에요(이름이 *_dom.py가 아니라 CI 필수 검사에 들어가지 않음).
수정 PR이 들어오면 같은 검사를 영역 테스트(tests/e2e/common_ui_dom.py)로 옮겨 필수 검사로 만듭니다.
실행: python -m http.server 8765 &  python tests/e2e/repro_u1_u2.py [--json out.json]
"""
import argparse, asyncio, json, os, sys
from playwright.async_api import async_playwright

sys.path.insert(0, os.path.dirname(__file__))
from common import BY_NAME, new_page, open_home, run_wizard  # noqa: E402

PATHS = ['buy', 'jeonse', 'monthly', 'redev', 'auction']

# 끝까지 가려지는 요소: 어느 스크롤 위치에서도 '화면 안 + 떠 있는 요소와 안 겹침'이 한 번도 안 된 요소.
# (스크롤 중 잠깐 아래로 지나가는 겹침은 하단 메뉴가 있는 화면에서는 늘 생기므로 따로 셉니다.)
CLEAR_JS = r"""(fl) => {
  const vis = e => { const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 };
  const floats = fl.map(s => document.querySelector(s)).filter(e => e && vis(e)).map(e => [e, e.getBoundingClientRect()]);
  const sec = document.querySelector('#app section.blk:not([hidden])'); if (!sec) return {all: 0, clear: []};
  const ts = [...sec.querySelectorAll('p,li,label,input,select,button,a,h2,h3,td')];
  const clear = [];
  ts.forEach((t, i) => { if (!vis(t) || !t.getClientRects().length) return; const r = t.getBoundingClientRect(); if (r.height < 2) return;
    const inView = r.top >= 0 && r.bottom <= innerHeight;
    const over = floats.some(([f, q]) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 4 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 4);
    if (inView && !over) clear.push(i) });
  return {all: ts.filter(t => vis(t) && t.getClientRects().length && t.getBoundingClientRect().height >= 2).length, clear} }"""

OVERLAP_JS = r"""(fl) => {
  const vis = e => { const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 };
  const floats = fl.map(s => document.querySelector(s)).filter(e => e && vis(e)).map(e => [e, e.getBoundingClientRect()]);
  const hit = new Set();
  const targets = [...document.querySelectorAll('#app section.blk:not([hidden]) :is(p,li,b,span,label,input,select,button,a,h2,h3,td,small)')]
    .filter(e => vis(e) && !floats.some(([f]) => f.contains(e)) && e.getClientRects().length);
  for (const t of targets) { const r = t.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    for (const [f, q] of floats) { const ix = Math.min(r.right, q.right) - Math.max(r.left, q.left), iy = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
      if (ix > 4 && iy > 4 && (t.children.length === 0 || /^(INPUT|SELECT|BUTTON)$/.test(t.tagName))) hit.add(f.id + '→' + t.tagName.toLowerCase() + (t.id ? '#' + t.id : '')) } }
  return [...hit] }"""


async def measure(b, sc_name, width, reduce):
    ctx = await b.new_context(viewport={'width': width, 'height': 844}, reduced_motion='reduce' if reduce else 'no-preference')
    page = await ctx.new_page()
    page.jg_errors = []
    await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(os.environ.get('JG_BASE', 'http://localhost:8765')) else r.abort())
    await page.add_init_script("try{localStorage.clear()}catch(e){}")
    await open_home(page)
    n = await run_wizard(page, BY_NAME[sc_name])
    out = {'path': sc_name, 'width': width, 'reduce': reduce, 'pages': n}
    # U2: 1쪽 첫 블록 위치·opacity
    await page.evaluate('showPage(0)'); await page.evaluate('scrollTo(0,0)')
    await page.wait_for_timeout(1500)
    out['u2'] = await page.evaluate("""() => {
      const head = document.querySelector('header') || document.querySelector('.top'); const hb = head ? head.getBoundingClientRect().bottom : 0;
      const sec = document.querySelector('#app section.blk:not([hidden])'); const first = [...document.querySelectorAll('#app > *')].find(e => e.offsetParent !== null && e.getBoundingClientRect().height > 8);
      const prof = document.querySelector('.prof'); const rvs = [...document.querySelectorAll('#app .rv')].filter(e => e.offsetParent !== null);
      const firstVisible = [...document.querySelectorAll('#app *')].find(e => e.offsetParent !== null && e.children.length === 0 && e.textContent.trim() && +getComputedStyle(e).opacity > 0.5 && getComputedStyle(e.closest('.rv') || e).opacity > 0.5);
      return { headerBottom: Math.round(hb), firstBlockTop: first ? Math.round(first.getBoundingClientRect().top) : null,
        firstVisibleTextTop: firstVisible ? Math.round(firstVisible.getBoundingClientRect().top) : null,
        profOpacity: prof ? +getComputedStyle(prof).opacity : null, profClass: prof ? prof.className : null,
        rvTotal: rvs.length, rvNotVisible: rvs.filter(e => +getComputedStyle(e).opacity < 0.99).length } }""")
    # U1: 페이지마다 200px씩 내리며 겹침
    hits, pad, stuck = set(), [], []
    for i in range(n):
        await page.evaluate(f'showPage({i})'); await page.wait_for_timeout(700)
        h = await page.evaluate('document.documentElement.scrollHeight')
        y = 0; ever = set(); base = set()
        while y <= h + 200:
            await page.evaluate(f'scrollTo(0,{y})'); await page.wait_for_timeout(40)
            for x in await page.evaluate(OVERLAP_JS, ['#dictbtn', '#dock']): hits.add(f'{i+1}쪽 {x}')
            c = await page.evaluate(CLEAR_JS, ['#dictbtn', '#dock']); ever.update(c['clear'])
            c0 = await page.evaluate(CLEAR_JS, []); base.update(c0['clear'])  # 떠 있는 요소가 없다고 쳐도 화면에 다 안 들어오는 요소(긴 표·접힌 칸)는 빼요
            y += 200
        stuck.append(len(base - ever))
        pad.append(await page.evaluate("""() => { const d = document.querySelector('#dictbtn'), k = document.querySelector('#dock');
          const fh = Math.max(d ? d.getBoundingClientRect().height : 0, k ? k.getBoundingClientRect().height : 0);
          const sec = document.querySelector('#app section.blk:not([hidden])'); const last = sec && [...sec.querySelectorAll('*')].filter(e => e.offsetParent !== null).pop();
          scrollTo(0, document.documentElement.scrollHeight); const lb = last ? last.getBoundingClientRect().bottom : 0;
          return { floatH: Math.round(fh), gapBelowLast: Math.round(innerHeight - lb) } }"""))
    out['u1'] = {'overlaps': sorted(hits), 'count': len(hits), 'endPadding': pad, 'neverClear': stuck}
    await ctx.close()
    return out


async def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--json'); ap.add_argument('--quick', action='store_true'); a = ap.parse_args()
    res = []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        sizes = ((390, False), (360, True), (1280, False)) if not a.quick else ((390, False),)
        for sc in PATHS:
            for w, red in sizes:
                r = await measure(b, sc, w, red); res.append(r)
                u2 = r['u2']; u1 = r['u1']
                gapok = all(x['gapBelowLast'] >= x['floatH'] + 16 for x in u1['endPadding'])
                print(f"{sc:8} {w:4}px{' 움직임줄임' if red else ''}  U1 지나가는 겹침 {u1['count']:3}개 끝까지 가려짐 {sum(u1['neverClear'])}개 끝여백OK={gapok}  "
                      f"U2 첫글자 {u2['firstVisibleTextTop']}px(머리 {u2['headerBottom']}) 프로필 opacity {u2['profOpacity']} 안보이는 .rv {u2['rvNotVisible']}/{u2['rvTotal']}")
        await b.close()
    if a.json: json.dump(res, open(a.json, 'w'), ensure_ascii=False, indent=1)

asyncio.run(main())
