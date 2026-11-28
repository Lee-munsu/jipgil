"""시세 지도용 경계 파일(data/pricemap.json)을 만들어요.

원본: southkorea/southkorea-maps 저장소의 kostat/2013/json (통계청 2013 경계, 자유 이용)
  git clone --depth 1 https://github.com/southkorea/southkorea-maps
사용법:
  python3 tools/pricemap_build.py --geo <southkorea-maps/kostat/2013/json 폴더>

결과: {"sido": {"vb": "...", "areas": {"서울": {"d": "M..", "x": .., "y": ..}, ...}},
       "seoul": {...같은 모양, 키는 '강남'처럼 '구'를 뺀 이름...}}
"""
import argparse, json, math, os

SIDO = {'서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천',
        '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종',
        '경기도': '경기', '강원도': '강원', '충청북도': '충북', '충청남도': '충남', '전라북도': '전북',
        '전라남도': '전남', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주'}


def rings(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates'][0]]
    return [p[0] for p in geom['coordinates']]


def dp(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        best, idx = 0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if d > best:
                best, idx = d, i
        if best > tol and idx > 0:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def area(r):
    return abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))) / 2


def centroid(r):
    a = cx = cy = 0
    for i in range(len(r)):
        x0, y0 = r[i - 1]; x1, y1 = r[i]
        c = x0 * y1 - x1 * y0
        a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    if not a:
        return r[0]
    return cx / (3 * a), cy / (3 * a)


def prep(features, keyfn, lon=None, shift=None):
    # 먼 섬(울릉·독도·백령 등)을 빼고, 제주처럼 멀리 떨어진 곳은 조금 올려서 화면을 아껴요
    out = []
    for f in features:
        key = keyfn(f['properties'])
        g = f['geometry']
        polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        keep = []
        for poly in polys:
            r = poly[0]
            cx = sum(p[0] for p in r) / len(r)
            if lon and not (lon[0] <= cx <= lon[1]):
                continue
            dy = (shift or {}).get(key, 0)
            keep.append([[[x, y + dy] for x, y in r]])
        if keep:
            out.append({'properties': f['properties'], 'geometry': {'type': 'MultiPolygon', 'coordinates': keep}})
    return out


def build(features, keyfn, width, tol, min_area):
    allp = [pt for f in features for r in rings(f['geometry']) for pt in r]
    lat0 = sum(p[1] for p in allp) / len(allp)
    k = math.cos(math.radians(lat0))
    xs = [p[0] * k for p in allp]; ys = [-p[1] for p in allp]
    minx, maxx, miny, maxy = min(xs), max(xs), min(ys), max(ys)
    s = width / (maxx - minx)
    height = (maxy - miny) * s
    pr = lambda p: ((p[0] * k - minx) * s, (-p[1] - miny) * s)
    out = {}
    for f in features:
        key = keyfn(f['properties'])
        if not key:
            continue
        parts, big, bigA = [], None, 0
        for r in rings(f['geometry']):
            q = [pr(p) for p in r]
            A = area(q)
            if A < min_area:
                continue
            mid = len(q) // 2
            q = dp(q[:mid + 1], tol) + dp(q[mid:], tol)[1:]
            if len(q) < 4:
                continue
            if A > bigA:
                big, bigA = q, A
            parts.append('M' + 'L'.join('%.1f %.1f' % p for p in q[:-1]) + 'Z')
        if not parts:
            continue
        cx, cy = centroid(big)
        out[key] = {'d': ''.join(parts), 'x': round(cx, 1), 'y': round(cy, 1)}
    return {'vb': '0 0 %d %d' % (round(width), math.ceil(height)), 'areas': out}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--geo', required=True)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'data', 'pricemap.json'))
    a = ap.parse_args()
    prov = json.load(open(os.path.join(a.geo, 'skorea_provinces_geo_simple.json'), encoding='utf-8'))
    mun = json.load(open(os.path.join(a.geo, 'skorea_municipalities_geo_simple.json'), encoding='utf-8'))
    seoul = [f for f in mun['features'] if str(f['properties']['code']).startswith('11')]
    res = {
        'note': '통계청 2013년 행정구역 경계(southkorea/southkorea-maps)를 단순화한 그림이에요. 제주는 화면에 맞게 위로 옮겼고 먼 섬은 뺐어요. 그 뒤 바뀐 경계가 있을 수 있어요.',
        'sido': build(prep(prov['features'], lambda p: SIDO.get(p['name']), lon=(125.0, 130.0), shift={'제주': 0.55}), lambda p: SIDO.get(p['name']), 300, 0.9, 6),
        'seoul': build(seoul, lambda p: p['name'][:-1] if p['name'].endswith('구') else p['name'], 320, 0.7, 2),
    }
    json.dump(res, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('saved', a.out, os.path.getsize(a.out), 'bytes',
          len(res['sido']['areas']), 'sido', len(res['seoul']['areas']), 'gu')


if __name__ == '__main__':
    main()
