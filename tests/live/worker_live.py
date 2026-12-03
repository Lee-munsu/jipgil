"""실제 실거래가 서버(Cloudflare Worker) 연결 테스트 — 외부 네트워크 필요, PR 자동 테스트에는 넣지 않아요.

확인하는 것: /stats·/rent가 200으로 답하는지, 응답 칸이 화면이 쓰는 모양(tests/fixtures)과 같은지,
숫자 칸이 숫자인지, 잘못된 지역 코드는 400으로 거절하는지.
호출 수: 3번(캐시가 있으면 공공데이터포털은 부르지 않아요). 할당량을 아끼려고 지역 하나만 봐요.

실행: python tests/live/worker_live.py [--base https://jipgil-api.moonsu1016.workers.dev] [--lawd 11440]
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def get(url):
    req = urllib.request.Request(url, headers={'Origin': 'https://jipgil.pages.dev', 'User-Agent': 'jipgil-live-test'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, dict(r.headers), json.load(r)
    except urllib.error.HTTPError as e:
        try:
            body = json.load(e)
        except Exception:
            body = None
        return e.code, dict(e.headers), body
    except urllib.error.URLError as e:  # 연결 자체가 안 됨(네트워크 차단·서버 다운)
        return 0, {}, {'error': '연결 실패: ' + str(e.reason)[:120]}


def keys(o):
    return sorted(k for k in o if k != 'updated')


def main():
    cfg = json.load(open(os.path.join(ROOT, 'data', 'config.json'), encoding='utf-8'))
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=cfg['apiBase'].rstrip('/'))
    ap.add_argument('--lawd', default='11440')
    a = ap.parse_args()
    fails = []
    for path, fx, months in (('stats', 'worker-stats.json', 1), ('rent', 'worker-rent.json', 1)):
        url = f'{a.base}/{path}?lawd={a.lawd}&months={months}'
        st, hd, body = get(url)
        print(f'{path}: HTTP {st} · X-Cache {hd.get("X-Cache", "-")} · count {body.get("count") if isinstance(body, dict) else "-"}')
        if st != 200 or not isinstance(body, dict):
            fails.append(f'{path} HTTP {st} {(body or {}).get("error", "") if isinstance(body, dict) else ""}')
            continue
        want = keys(json.load(open(os.path.join(ROOT, 'tests', 'fixtures', fx), encoding='utf-8')))
        if keys(body) != want:
            fails.append(f'{path} 응답 칸이 다름: {keys(body)} != {want}')
        if not isinstance(body.get('count'), int):
            fails.append(f'{path} count가 정수가 아님')
        if body.get('count') == 0:
            print(f'::warning::{path} 거래 0건 — 공공데이터포털 상태 또는 승인 여부 확인')
        acao = hd.get('Access-Control-Allow-Origin')
        if acao not in ('https://jipgil.pages.dev', '*'):
            fails.append(f'{path} CORS 허용 주소 {acao}')
    st, _, _ = get(f'{a.base}/stats?lawd=abc&months=1')
    print(f'잘못된 지역 코드: HTTP {st}')
    if st != 400:
        fails.append(f'잘못된 lawd에 {st} (400이어야 함)')
    print('\n' + ('FAIL\n- ' + '\n- '.join(fails) if fails else '모두 통과'))
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
