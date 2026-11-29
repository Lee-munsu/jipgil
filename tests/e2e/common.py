"""집길 화면 테스트 공용 도구.

- 외부 주소(글꼴·실거래가 서버 등)는 기본으로 막아요. 저장소 파일만으로 돌아가요.
- 질문 마법사를 시나리오대로 자동으로 답해요.
"""
import os
import re

BASE = os.environ.get('JG_BASE', 'http://localhost:8765')
WORKER_HOST = 'jipgil-api.moonsu1016.workers.dev'

# 화면 글자에 나오면 안 되는 값
# 한글이 바로 붙어도 잡히게(\b는 한글을 글자로 봐서 'NaN억원'을 놓쳐요)
BAD_TEXT = re.compile(r'(?<![A-Za-z])(?:NaN|undefined|Infinity)(?![A-Za-z])|\[object ')


class Scenario:
    """질문 마법사 답변 규칙.

    sit: 첫 화면 상황 버튼(data-s)
    prefer: 선택지(data-a) 중 이 목록에 있는 값을 먼저 고름. 없으면 첫 번째.
    nums: 숫자 질문 답. 질문 문구에 들어가는 낱말 → 값. 없으면 두 번째 예시값, 예시가 없으면 default_num.
    expect: 결과 화면 글자에 꼭 있어야 하는 낱말
    profile: 결과 후 저장된 답(localStorage jg-profile)에 꼭 있어야 하는 값 — 경로가 맞는지 확실히 확인
    """

    def __init__(self, name, sit, prefer=(), nums=None, expect=(), profile=None, default_num='35'):
        self.name, self.sit, self.prefer = name, sit, list(prefer)
        self.nums = nums or {}
        self.expect = list(expect)
        self.profile = profile or {}
        self.default_num = default_num


# 모든 화면 테스트가 함께 쓰는 시나리오. 월세는 홈의 '전세·월세' 버튼 → '월세 살기'로 들어가요.
SCENARIOS = [
    Scenario('buy', 'buy', prefer=['서울', 'never'], expect=['대출'], profile={'goal': 'buy', 'region': '서울', 'firstHome': True}),
    Scenario('buy-gyeonggi', 'buy', prefer=['경기', 'never'], expect=['경기'], profile={'goal': 'buy', 'region': '경기'}),
    Scenario('jeonse', 'jeonse', prefer=['jeonse', '서울'], expect=['전세'], profile={'goal': 'jeonse'}),
    Scenario('monthly', 'jeonse', prefer=['monthly', '서울'], nums={'만 나이': '40'}, expect=['월세 지원'], profile={'goal': 'monthly', 'age': 40}),
    Scenario('monthly-youth', 'jeonse', prefer=['monthly', '서울', 'y'], nums={'만 나이': '27', '연소득': '2400', '순자산': '3000'}, expect=['월세 지원'], profile={'goal': 'monthly', 'age': 27, 'livingAlone': True}),
    Scenario('marry', 'marry', prefer=['서울'], expect=['신혼'], profile={'newlywed': True}),
    Scenario('baby', 'baby', prefer=['서울'], expect=['신생아'], profile={'newborn': True}),
    Scenario('save', 'none', prefer=['save', '서울'], expect=['청약'], profile={'goal': 'save'}),
    Scenario('other-region', 'none', prefer=['buy', '기타'], expect=['대출'], profile={'goal': 'buy', 'region': '기타'}),
    Scenario('redev', 'redev', prefer=['서울'], expect=['재개발'], profile={'goal': 'redev'}),
    Scenario('auction', 'auction', prefer=['서울'], expect=['경매'], profile={'goal': 'auction'}),
]
BY_NAME = {s.name: s for s in SCENARIOS}


async def new_page(browser, width=390, theme='light', storage=None, allow_external=False, worker=None):
    """새 탭. storage={키: 문자열 값}을 처음 열 때 localStorage에 넣어요.
    worker: 실거래가 서버 대신 쓸 함수 (route, request) -> None. 없으면 서버 요청을 막아요."""
    page = await browser.new_page(viewport={'width': width, 'height': 800})
    page.jg_errors = []
    page.on('pageerror', lambda e: page.jg_errors.append(str(e)))

    async def handle(route):
        url = route.request.url
        if url.startswith(BASE):
            return await route.continue_()
        if worker and WORKER_HOST in url:
            return await worker(route)
        if allow_external:
            return await route.continue_()
        return await route.abort()

    await page.route('**/*', handle)
    init = {'jg-theme': theme}
    init.update(storage or {})
    js = ''.join(f'localStorage.setItem({k!r},{v!r});' for k, v in init.items())
    # 첫 탐색 한 번만 넣어요(새로고침 때 사용자 저장값을 덮지 않게).
    await page.add_init_script('try{if(!sessionStorage.getItem("jg-test-init")){localStorage.clear();' + js +
                               'sessionStorage.setItem("jg-test-init","1")}}catch(e){}')
    return page


async def open_home(page):
    await page.goto(BASE + '/')
    await page.wait_for_selector('[data-s]')


async def run_wizard(page, sc):
    """상황 버튼을 누르고 결과 화면까지 답해요. 돌려주는 값: 결과 페이지 수."""
    await page.click(f'[data-s="{sc.sit}"]')
    for _ in range(40):
        if await page.locator('#app section.blk').count():
            break
        opts = page.locator('.opt')
        if await opts.count():
            vals = await opts.evaluate_all('els=>els.map(e=>e.dataset.a)')
            pick = next((i for p in sc.prefer for i, v in enumerate(vals) if v == p), 0)
            await opts.nth(pick).click()
            await page.wait_for_timeout(330)
            continue
        if await page.locator('#wv').count():
            q = await page.locator('.wq').inner_text()
            val = next((v for k, v in sc.nums.items() if k in q), None)
            pv = page.locator('[data-pv]')
            if val is None and await pv.count() > 1:
                await pv.nth(1).click()
            else:
                await page.fill('#wv', val or sc.default_num)
                await page.click('#wnum button[type=submit]')
            await page.wait_for_timeout(330)
            continue
        await page.wait_for_timeout(200)
    return await page.locator('#app section.blk').count()


async def show_page_with(page, selector):
    """selector가 들어 있는 결과 페이지로 넘겨요. 찾으면 True."""
    n = await page.locator('#app section.blk').count()
    for i in range(n):
        if await page.locator(f'#app section.blk >> nth={i} >> {selector}').count():
            await page.evaluate(f'showPage({i})')
            await page.wait_for_timeout(700)
            return True
    return False


async def app_text(page):
    return await page.evaluate("document.querySelector('#app').innerText")


async def overflow(page):
    return await page.evaluate('document.documentElement.scrollWidth>innerWidth+1')


async def profile_mismatch(page, sc):
    """저장된 답(jg-profile)이 시나리오 기대값과 다른 항목 목록."""
    prof = await page.evaluate("(()=>{try{return JSON.parse(localStorage.getItem('jg-profile'))}catch(e){return null}})()")
    if not isinstance(prof, dict):
        return ['저장된 답(jg-profile) 없음']
    return [f'{k}={prof.get(k)!r} (기대 {v!r})' for k, v in sc.profile.items() if prof.get(k) != v]
