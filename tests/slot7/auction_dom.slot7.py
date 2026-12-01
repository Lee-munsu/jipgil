# 슬롯7 패치안 A 적용본(/tmp 복사본)에서만 실행. 기존 '낙찰가×0.99' 가정을 사용자가 입력한 실제 배당할 금액(ar-pool)으로 옮김.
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
FORBID = ['입찰해 볼 만해요', '초록 구간이 입찰해 볼 만한', '1순위로 배당', '가장 먼저 받아요', '정확해져요', '필요한 현금을 낼 수 있어요', '1명으로 바꿔', '모두 지워지고']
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
        await page.evaluate(f"(()=>{{let e=document.getElementById({k!r});while(e){{if(e.tagName==='DETAILS')e.open=true;e=e.parentElement}}}})()")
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
    await page.evaluate("document.getElementById('ar-rd').open=true")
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
        t = await text(page, '#auout')   # CT-022: 지수 표기는 형식 오류로 막아요
        rep('숫자가 아닌' in t and '지수' in t and not BAD.search(t), '지수 표기 1e300 → 형식 오류, NaN 없음', t[:120])
        await setv(page, {'au-appr': '9' * 30})
        rep('너무 커요' in await text(page, '#auout'), '아주 큰 값(30자리) → 너무 커요')
        await setv(page, {'au-appr': 50000, 'au-bidv': 0})
        rep('0보다 커야' in await text(page, '#auout'), '입찰가 0 → 오류')
        await setv(page, {'au-bidv': 59000})
        rep('최대 입찰가를 넘어요' in await text(page, '#auout'), '입찰가 > 최대 입찰가 → 별도 경고')
        await setv(page, {'au-bidv': ''})
        # 세입자: 대항력 있음 + 배당 → 반영 → 조건 변경 시 stale
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        rep('세입자 확인 전' in await text(page, '#arout') and '보류' in await text(page, '#arsum'), '세입자 미확인 → 보류')
        await setv(page, {'ar-who': 'one'})
        await setv(page, {'ar-base': '2025-05-01', 'ar-mv': '2025-04-01', 'ar-fix-s': 'date', 'ar-fix': '2025-04-01', 'ar-dep': 20000, 'ar-bid': 10000, 'ar-pool': 9900})
        rep('미확정' in await text(page, '#arout') and not await page.locator('#ar-apply').count(), '인도·배당요구 미확인 → 떠안을 돈 미확정, 반영 버튼 없음')
        await setv(page, {'ar-occ': 'same', 'ar-ask': 'y'})
        t = await text(page, '#arout')
        rep(await page.locator('#ar-apply[data-v="10100"]').count() == 1 and '(추정)' in t, '확인 후 떠안을 돈 1억 100만원(추정) + 반영 버튼', t[:160])
        await page.click('#ar-apply'); await page.wait_for_timeout(300)
        rep(await page.locator('#au-extra').input_value() == '10100', '반영하면 계산기 떠안을 돈 = 10100')
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        await setv(page, {'ar-bid': 15000, 'ar-pool': 14850})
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
        # ---------- AUC-003 ----------
        page = await open_auction(b)
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#auf')))")
        await setv(page, {'au-appr': 50000, 'au-mk': 60000})
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        vis = lambda sel: page.evaluate(f"(()=>{{const e=document.querySelector({sel!r});return !!e&&e.offsetParent!==null}})()")
        hidden_ids = ['ar-who-why', 'ar-base', 'ar-mv', 'ar-occ', 'ar-dep', 'ar-fix-s', 'ar-ask', 'ar-sen']
        st = [await vis('#' + i) for i in hidden_ids]
        rep(await vis('#ar-who') and not any(st), '처음(세입자 미확인): 세입자 질문만 보이고 다른 칸은 숨김', st)
        order = await page.evaluate("[...document.querySelectorAll('#arf input,#arf select')].filter(e=>e.offsetParent!==null).map(e=>e.id)")
        rep(order == ['ar-who'], '숨긴 칸은 탭 순서에서 빠짐', order)
        await setv(page, {'ar-who': 'none'})
        rep(await vis('#ar-who-why') and not await vis('#ar-base') and '다른 점유자' in await text(page, '#ar-g-none'), '없음 → 근거 칸 + 다른 점유자 안내만')
        rep('근거' in await text(page, '#arout') or '보류' in await text(page, '#arout'), '없음 + 근거 비움 → 보류')
        await setv(page, {'ar-who-why': '현황조사서 점유자 없음'})
        rep('세입자 없음으로 기록' in await text(page, '#arout'), '없음 + 근거 → 기록')
        await setv(page, {'ar-who': 'one'})
        rep(await vis('#ar-base') and await vis('#ar-occ') and not await vis('#ar-occd'), '1명 → 기본 칸, 점유 시작일은 숨김')
        inv = await page.locator('#arf [aria-invalid="true"]').count()
        rep(inv == 0 and '입력을 기다리고' in await text(page, '#arout'), '1명을 고른 직후 빈칸은 오류 표시 없이 "입력 대기"', inv)
        await setv(page, {'ar-occ': 'date'})
        rep(await vis('#ar-occd'), '점유 "시작일 따로" → 시작일 칸 보임')
        await setv(page, {'ar-occd': '2025-04-20', 'ar-occ': 'same', 'ar-base': '2025-05-01', 'ar-mv': '2025-04-01', 'ar-dep': 20000})
        rep(not await vis('#ar-occd') and await page.locator('#ar-occd').input_value() == '2025-04-20', '분기를 바꾸면 숨기되 값은 보존')
        # 확정일자 모름 vs 없음
        await setv(page, {'ar-ask': 'y', 'ar-bid': 10000, 'ar-pool': 9900, 'ar-sen': 0})
        t_unk = await text(page, '#arout')
        await setv(page, {'ar-fix-s': 'none'})
        t_none = await text(page, '#arout')
        rep('미확정' in t_unk and '확정일자가 있는지 모르면' in t_unk and '확정일자가 없으면' in t_none, '확정일자 "모름"(보류)과 "없음 확인"이 다르게 판정', (t_unk[:80], t_none[:80]))
        await setv(page, {'ar-fix-s': 'date', 'ar-fix': '2025-04-01', 'ar-tier': '서울'})
        await page.click('#ar-apply'); await page.wait_for_timeout(300)
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        # 1명 → 없음 → 1명: 값 보존, 반영값 stale → 되돌리면 fresh
        await setv(page, {'ar-who': 'none'})
        rep('예전 값' in await text(page, '#arout') and '예전 계산값' in await text(page, '#auout'), '1명→없음: 반영한 인수금액이 무효(stale)', ((await text(page, '#arout'))[:90], (await text(page, '#auout'))[:90], await page.locator('#au-extra').input_value()))
        await setv(page, {'ar-who': 'one'})
        rep(await page.locator('#ar-dep').input_value() == '20000' and '예전 값' not in await text(page, '#arout'), '없음→1명: 값 그대로, 조건이 같아지면 다시 유효')
        await setv(page, {'ar-who': 'many'})
        t = await text(page, '#arout')
        rep('자동으로 합산하지 않' in t and not await page.locator('#ar-apply').count() and '예전 값' in t and '1명으로' not in t, '여러 명: 합산·반영 안 함, 1명으로 바꾸라는 안내 없음, 반영값 stale')
        await setv(page, {'ar-who': 'one'})
        rep(await page.locator('#ar-fix').input_value() == '2025-04-01', '여러 명→1명: 값 보존')
        # 12항목 유지 + 모두 미확인이면 안전 판정 없음
        rep(await page.locator('#arc li[data-id]').count() == 12 and '보류' in await text(page, '#arsum'), '그 밖의 권리 12개 유지, 미확인이면 보류')
        rep('다음에 확인할 일' in await text(page, '#arsum'), '종합 판단 아래 "다음에 확인할 일"')
        # 보기 방식 전환: 값 보존, 자세히 보기에서 2·3단계 펼침
        await page.click('[data-aumode="pro"]'); await page.wait_for_timeout(150)
        pro_open = await page.evaluate("document.getElementById('ar-pay').open&&document.getElementById('ar-rd').open")
        await page.click('[data-aumode="easy"]'); await page.wait_for_timeout(150)
        rep(pro_open and await page.locator('#ar-dep').input_value() == '20000' and await page.locator('#au-extra').input_value() != '', '쉽게/자세히 전환: 2·3단계 펼침, 입력값 보존')
        # 오류 → aria-invalid + aria-describedby
        await setv(page, {'ar-dep': -5})
        d = await page.locator('#ar-dep').get_attribute('aria-describedby') or ''
        rep(await page.locator('#ar-dep').get_attribute('aria-invalid') == 'true' and 'arout-err' in d, '세입자 입력 오류 → aria-invalid + 오류 문구 연결', d)
        await setv(page, {'ar-dep': 20000})
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#auf')))")
        await setv(page, {'au-appr': -1})
        rep(await page.locator('#au-appr').get_attribute('aria-describedby') == 'auout-err' and await page.locator('#auout-err').count() == 1, '계산기 입력 오류 → 오류 문구 연결(QA-002 P2)')
        await setv(page, {'au-appr': 50000})
        # 키보드: 세입자 질문에서 Tab으로 다음 칸 이동, 숨긴 칸 건너뜀
        await page.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        await setv(page, {'ar-occ': 'same'})
        await page.focus('#ar-occ'); await page.keyboard.press('Tab')
        f1 = await page.evaluate('document.activeElement.id')
        await page.keyboard.press('Shift+Tab')
        f2 = await page.evaluate('document.activeElement.id')
        rep(f1 == 'ar-dep' and f2 == 'ar-occ', '키보드 Tab: 점유 → (숨긴 시작일 건너뜀) → 보증금, Shift+Tab 되돌아감', (f1, f2))
        op = await page.evaluate("[...document.querySelectorAll('#arsum .vc,#arout .vc,#auout .vc')].map(e=>+getComputedStyle(e).opacity)")
        rep(op and min(op) > 0.9, '다시 그린 판정 카드가 실제로 보임(투명 아님)', op)
        rep(not page.errs, 'AUC-003 동작 중 JS 오류 없음', page.errs[:2])
        await page.close()
        # 라이트·다크 × 390·1280 가로 넘침, 스크린샷
        # ===== AUC-DEV-002: 입력 안전성 · 접근성 · 법리 보완 =====
        pg = await open_auction(b)
        await pg.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#auf')))")
        await setv(pg, base_in)
        await pg.locator('#au-appr').fill('')
        await pg.locator('#au-appr').press_sequentially('--5')                      # 브라우저가 못 읽는 숫자 → value 빈칸 + badInput
        await pg.locator('#au-appr').dispatch_event('input'); await pg.wait_for_timeout(150)
        bi = await pg.evaluate("document.getElementById('au-appr').validity.badInput")
        t = await text(pg, '#auout')
        rep(bi and '숫자가 아닌' in t and await pg.get_attribute('#au-appr', 'aria-invalid') == 'true', '숫자칸 badInput(--5) → 빈칸이 아니라 오류 + aria-invalid', t[:100])
        rep(await pg.evaluate("(()=>{const e=document.getElementById('au-appr'),d=(e.getAttribute('aria-describedby')||'').split(' ');return d.length>0&&d.every(i=>document.getElementById(i))})()"), '계산기 오류 칸 aria-describedby → 실제 오류 문구')
        await setv(pg, {'au-appr': 50000, 'au-extra': 8000, 'au-extra-s': 'verified'})
        t = await text(pg, '#auout')
        rep('과세표준 = 입찰가+인수금액' in t and '시세 기준' not in t, '취득세 = 입찰가+인수금액 과세표준 기준(시세 기준 문구 없음)', t[:200])
        await pg.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        await setv(pg, {'ar-who': 'one'})
        dang = await pg.evaluate("[...document.querySelectorAll('#arf [aria-describedby]')].flatMap(e=>e.getAttribute('aria-describedby').split(' ').filter(i=>!document.getElementById(i)).map(i=>e.id+'→'+i))")
        rep(not dang, '권리분석 모든 칸 aria-describedby 대상이 존재', ', '.join(dang[:5]))
        opts = await pg.locator('#ar-ask option').evaluate_all('e=>e.map(x=>x.value)')
        rep(opts == ['unk', 'y', 'n', 'auto'] and await pg.locator('#ar-reg').count() == 1, '배당요구 예외(auto) 선택지 + 경매개시결정 등기일 칸', str(opts))
        # 후순위 소액임차인: 등기일 모름 → 최우선변제 빼고(보수) · 판단 보류 / 등기일 넣으면 반영
        await setv(pg, {'ar-base': '2024-01-10', 'ar-mv': '2024-03-01', 'ar-occ': 'same', 'ar-dep': '5000', 'ar-fix-s': 'date', 'ar-fix': '2024-03-01', 'ar-ask': 'y', 'ar-tier': '서울', 'ar-bid': '30000', 'ar-pool': '29700', 'ar-sen': '20000', 'ar-sec-s': 'same', 'ar-prev': 'none'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep('경매개시결정 등기 전에' in t, '등기일 모름 → 최우선변제 요건 안내(보수 계산)', t[:160])
        await setv(pg, {'ar-reg': '2025-06-01'})
        t2 = await pg.evaluate("document.getElementById('arout').textContent")   # 쉽게 보기는 근거 2개만 보여 주고 나머지는 자세히 보기에 있어요
        rep('최우선변제로 약' in t2 and '배당요구 종기까지' in t2, '등기일 넣으면 최우선변제 추정 + 유지 요건 안내(자세히 보기)', t2[:160])
        await setv(pg, {'ar-reg': '2099-01-01'})
        rep(await pg.get_attribute('#ar-reg', 'aria-invalid') == 'true' and 'arout-err' in (await pg.get_attribute('#ar-reg', 'aria-describedby') or ''), '미래 등기일 → aria-invalid + 오류 문구 연결')
        await setv(pg, {'ar-reg': '', 'ar-ask': 'auto', 'ar-occ': 'no'})
        t = await text(pg, '#arout')
        rep('판단 보류' in t or '미확정' in t, '임차권등기 + 점유 안 함 → 자동 판단 안 함', t[:120])
        # 말소기준권리가 2023.2.21 전 → 예전 기준은 참고값만, 계산은 보수
        await setv(pg, {'ar-occ': 'same', 'ar-ask': 'y', 'ar-base': '2015-03-01', 'ar-mv': '2015-01-01', 'ar-fix-s': 'none', 'ar-dep': '9000'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep('참고: 2014-01-01 기준' in t and '확정하지 않아요' in t and '9,000' in t.replace('9000', '9,000'), '2015 서울: 예전 기준 참고값만 표시, 인수 9,000(보수)', t[:260])
        await setv(pg, {'ar-who': 'none'}); await setv(pg, {'ar-who': 'one'})
        rep(await pg.input_value('#ar-dep') == '9000' and await pg.input_value('#ar-base') == '2015-03-01', '분기 바꿨다 돌아와도 숨긴 칸 값 보존')
        rep(await pg.locator('#arc li[data-id]').count() == 12, '그 밖의 권리 12개 유지')
        rep(not pg.errs, 'AUC-DEV-002 시나리오 JS 오류 없음', '; '.join(pg.errs[:2]))
        await pg.close()
        # ===== AUC-DEV-003 (CT-022): 최초 담보물권일 · 이전 임차권등기 · 인정가액 · 저장 초기화 훅 =====
        pg = await open_auction(b)
        vis = lambda sel: pg.locator(sel).is_visible()
        await pg.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        await setv(pg, {'ar-who': 'one'})
        await setv(pg, {'ar-base': '2024-01-10', 'ar-mv': '2024-03-01', 'ar-occ': 'same', 'ar-dep': '5000', 'ar-fix-s': 'date', 'ar-fix': '2024-03-01', 'ar-ask': 'y', 'ar-tier': '서울', 'ar-bid': '30000', 'ar-pool': '29700', 'ar-sen': '20000', 'ar-reg': '2025-06-01', 'ar-prev': 'none'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep(await pg.input_value('#ar-sec-s') == 'unk' and '처음 설정된 담보권 날짜를 몰라서' in t and '최우선변제로 약' not in t, '최초 담보물권일 기본 모름 → 소액 기준 자동 확정 안 함', t[:160])
        rep(not await vis('#ar-sec'), '최초 담보물권일 날짜 칸은 "다른 날"일 때만 보임')
        await setv(pg, {'ar-sec-s': 'date', 'ar-sec': '2015-03-01'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep(await vis('#ar-sec') and '참고: 2014-01-01 기준' in t, '말소기준 2024 · 최초 담보물권 2015 → 2015 기준 참고값(확정 안 함)', t[:200])
        await setv(pg, {'ar-sec-s': 'same'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep(not await vis('#ar-sec') and await pg.input_value('#ar-sec') == '2015-03-01' and '최우선변제로 약' in t, '"같은 날"로 바꾸면 날짜 칸 숨김·값 보존·계산 제외 → 현행 기준 반영', t[:160])
        await setv(pg, {'ar-prev': 'yes'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep('최우선변제를 받지 못해요' in t, '이전 임차권등기 있음 → 최우선변제 없음 안내', t[:160])
        await setv(pg, {'ar-sec-s': 'date', 'ar-sec': '2099-01-01'})
        rep(await pg.get_attribute('#ar-sec', 'aria-invalid') == 'true', '미래 담보권 날짜 → aria-invalid')
        await setv(pg, {'ar-sec-s': 'complex'})
        rep(await pg.get_attribute('#ar-sec', 'aria-invalid') is None, '날짜 칸을 숨기면 그 칸 오류 표시도 사라짐')
        rep('확인 ' in await text(pg, '#ar-pay-n') and '/ 8' in await text(pg, '#ar-pay-n'), '배당 관련 확인 개수 8개 기준', await text(pg, '#ar-pay-n'))
        # 인정가액: 빈칸(미확정) · 0(오류) · 값(참고값)
        await pg.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#auf')))")
        await setv(pg, {'au-appr': 50000, 'au-mk': 60000, 'au-inc': 6000})
        t = await text(pg, '#auout')
        rep('금융기관 담보 인정가액을 알면' in t and '대출 추정 기준' not in t, '인정가액 빈칸 → 대출 가능액 계산 안 함(미확정)', t[:200])
        await setv(pg, {'au-bankv': '0'})
        rep('0보다 커야' in await text(pg, '#auout') and await pg.get_attribute('#au-bankv', 'aria-invalid') == 'true', '인정가액 0 → 오류(빈칸과 구분)')
        await setv(pg, {'au-bankv': '45000'})
        t = await text(pg, '#auout')
        rep('참고·심사 전' in t and '대출 추정 기준' in t, '인정가액 입력 → 참고값 + 대출 없이 금액 유지', t[:200])
        await setv(pg, {'au-inc': '0'})
        rep('연소득 0' in await text(pg, '#auout'), '연소득 0 입력 → 빈칸(미확정)과 다른 안내')
        await setv(pg, {'au-inc': '6000', 'au-extra': '8000', 'au-extra-s': 'verified'})
        t = await text(pg, '#auout')
        rep('과세표준 = 입찰가+인수금액' in t and t.count('인수금액(부담할 보증금)') == 1, '인수금액은 비용 목록에 한 번 + 과세표준에 포함', t[:120])
        # 저장 초기화 훅
        await pg.evaluate("localStorage.setItem('jg-aurate', JSON.stringify({'서울':{v:90,when:'11월'}}))")
        done = await pg.evaluate("(()=>{localStorage.removeItem('jg-aurate');return auOnStorageCleared(['jg-aurate'])})()")
        rep(set(['auf', 'arf', 'arc', 'jg-aurate']) <= set(done) and await pg.input_value('#au-bankv') == '' and await pg.input_value('#ar-dep') == '' and await pg.input_value('#ar-sec-s') == 'unk',
            '저장 초기화 훅: 경매 입력칸·메모리 상태 비움', str(done))
        rep(await pg.locator('#arc li[data-id]').count() == 12, '훅 뒤에도 권리 12개 유지')
        await pg.evaluate("document.querySelector('[data-aumode=\"pro\"]')&&document.querySelector('[data-aumode=\"pro\"]').click()")
        rep(not pg.errs, 'AUC-DEV-003 시나리오 JS 오류 없음', '; '.join(pg.errs[:2]))
        await pg.close()
        os.makedirs('/tmp/auc-shots', exist_ok=True)
        for th in ('light', 'dark'):
            for w in (360, 390, 1280):
                pg = await open_auction(b, th, w)
                bad = []
                n = await pg.locator('#app section.blk').count()
                for i in range(n):
                    await pg.evaluate(f'showPage({i})'); await pg.wait_for_timeout(900)
                    if await pg.evaluate('document.documentElement.scrollWidth>innerWidth+1'): bad.append(f'{i+1}쪽 넘침')
                    if await pg.locator('#app section.blk:not([hidden]) #arf').count():
                        await setv(pg, {'ar-who': 'one'}); await setv(pg, {'ar-occ': 'date', 'ar-fix-s': 'date'})
                        await pg.screenshot(path=f'/tmp/auc-shots/right-{th}-{w}.png', full_page=True)
                    if await pg.locator('#app section.blk:not([hidden]) #auf').count():
                        await setv(pg, {'au-appr': 50000, 'au-mk': 60000})
                        await pg.screenshot(path=f'/tmp/auc-shots/bid-{th}-{w}.png', full_page=True)
                rep(not bad and not pg.errs, f'경매 {n}쪽 {th} {w}px 넘침·오류 없음', '; '.join(bad + pg.errs[:2]))
                await pg.close()
        # ===== AUC-DEV-006 (CT-120): 실제 배당할 금액(ar-pool) 슬롯7 시험 =====
        pg = await open_auction(b)
        await pg.evaluate("showPage([...document.querySelectorAll('#app section.blk')].findIndex(s=>s.querySelector('#arf')))")
        base = {'ar-who': 'one', 'ar-base': '2025-05-01', 'ar-mv': '2025-04-01', 'ar-occ': 'same', 'ar-dep': '5000', 'ar-fix-s': 'date', 'ar-fix': '2025-04-01', 'ar-ask': 'y', 'ar-bid': '30000', 'ar-sen': '0'}
        await setv(pg, base)
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep(await pg.locator('#ar-pool').count() == 1 and ('미확정' in t or '보류' in t), 'ar-pool 칸 존재, 낙찰가만 넣으면 인수금액을 확정하지 않음', t[:160])
        rep('1억' not in t and '떠안을 돈 0원' not in t, '재원 빈칸 → 0원/확정 금액을 보여주지 않음', t[:160])
        await setv(pg, {'ar-pool': '29700'})
        t = await pg.evaluate("document.getElementById('arout').textContent")
        rep(await pg.get_attribute('#ar-pool', 'aria-invalid') is None, '재원 입력 후 오류 표시 없음', t[:120])
        await setv(pg, {'ar-pool': '-5'})
        rep(await pg.get_attribute('#ar-pool', 'aria-invalid') == 'true' and 'arout-err' in (await pg.get_attribute('#ar-pool', 'aria-describedby') or ''), '재원 음수 → aria-invalid + 오류 문구 연결')
        await setv(pg, {'ar-pool': ''})
        rep(await pg.get_attribute('#ar-pool', 'aria-invalid') is None, '재원 빈칸은 오류가 아니라 보류', '')
        await setv(pg, {'ar-pool': '0'})
        rep(await pg.get_attribute('#ar-pool', 'aria-invalid') is None, '재원 명시적 0은 입력값(오류 아님)', '')
        rep(not pg.errs, 'CT-120 시나리오 JS 오류 없음', '; '.join(pg.errs[:2]))
        await pg.close()
        await b.close()
    print(f"\n{RES.count(True)} ok · {RES.count(False)} FAIL")
    sys.exit(0 if all(RES) else 1)

asyncio.run(main())
