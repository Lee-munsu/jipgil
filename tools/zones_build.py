#!/usr/bin/env python3
"""집길 구역 지도 자료 만들기.

tools/zones_src.json(손으로 정리한 구역 목록)과 통계청 시군구·읍면동 경계를 합쳐
data/zones/index.json 과 시도별 data/zones/<시도>.json 을 만든다.

선택: 국토교통부 정비구역 SHP(실제 경계)와 전국 도시정비사업 통합 CSV(단계)를 주면
  - 이름이 맞는 구역에 실제 경계 모양(shape)을 붙이고
  - --add-all 을 주면 목록에 없는 구역도 SHP 경계 + CSV 단계로 자동 추가한다.
외부 패키지 없이(순수 파이썬) 동작한다. pyproj·pyshp 없이 TM 좌표를 위경도로 바꾼다.

사용 예:
  python3 tools/zones_build.py --geo 경계폴더
  python3 tools/zones_build.py --geo 경계폴더 --shp 정비구역.shp --csv 통합데이터.csv --add-all

경계폴더: github.com/southkorea/southkorea-maps 의 kostat/2013/json
  (skorea_municipalities_geo.json·skorea_submunicipalities_geo.json 원본 권장, 없으면 _simple)
"""
import argparse, csv, json, math, os, re, struct, sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIDO = {'11': ('서울', 'seoul'), '21': ('부산', 'busan'), '22': ('대구', 'daegu'), '23': ('인천', 'incheon'),
        '24': ('광주', 'gwangju'), '25': ('대전', 'daejeon'), '26': ('울산', 'ulsan'), '29': ('세종', 'sejong'),
        '31': ('경기', 'gyeonggi'), '32': ('강원', 'gangwon'), '33': ('충북', 'chungbuk'), '34': ('충남', 'chungnam'),
        '35': ('전북', 'jeonbuk'), '36': ('전남', 'jeonnam'), '37': ('경북', 'gyeongbuk'), '38': ('경남', 'gyeongnam'),
        '39': ('제주', 'jeju')}
SIDO_BY_NAME = {v[0]: k for k, v in SIDO.items()}
FULL2SHORT = {'서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천', '광주광역시': '광주',
              '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '경기도': '경기', '강원도': '강원',
              '강원특별자치도': '강원', '충청북도': '충북', '충청남도': '충남', '전라북도': '전북', '전북특별자치도': '전북',
              '전라남도': '전남', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주'}
W, HMAX, PAD = 360.0, 300.0, 12.0
STAGE_WORDS = [('준공', 'done'), ('이전고시', 'done'), ('입주', 'done'), ('착공', 'build'), ('분양', 'build'),
               ('이주', 'move'), ('철거', 'move'), ('관리처분', 'mgmt'), ('사업시행', 'plan'), ('조합설립', 'union'),
               ('사업시행자', 'union'), ('추진위', 'comm'), ('구역지정', 'zone'), ('정비구역', 'zone'),
               ('정비계획', 'zone'), ('기본계획', 'pre'), ('후보', 'pre')]


def sgg_label(name):
    """'성남시분당구' -> '성남 분당구'"""
    m = re.match(r'^(.+?)시(.+[구])$', name)
    return m.group(1) + ' ' + m.group(2) if m else name


# ---------- 좌표 ----------
def rings(geom):
    return [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']


def bbox_of(polys):
    xs = [p[0] for poly in polys for r in poly for p in r]
    ys = [p[1] for poly in polys for r in poly for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def pip(x, y, ring):
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][:2]
        xj, yj = ring[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            c = not c
        j = i
    return c


def in_polys(x, y, polys):
    return any(pip(x, y, poly[0]) and not any(pip(x, y, h) for h in poly[1:]) for poly in polys)


def dp(pts, tol):
    """Douglas-Peucker 단순화 (닫힌 고리는 가장 먼 점에서 둘로 나눠 처리)"""
    if len(pts) < 4:
        return pts
    if pts[0] == pts[-1] or math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-9:
        k = max(range(len(pts)), key=lambda i: math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]))
        if 0 < k < len(pts) - 1:
            return dp(pts[:k + 1], tol)[:-1] + dp(pts[k:], tol)
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        best, bi = -1, -1
        for i in range(a + 1, b):
            d = abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            st += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


class View:
    """시군구 하나를 360px 폭 그림 좌표로 옮기는 틀"""

    def __init__(self, polys):
        x0, y0, x1, y1 = bbox_of(polys)
        self.x0, self.y1 = x0, y1
        self.c = math.cos(math.radians((y0 + y1) / 2))
        w, h = (x1 - x0) * self.c, (y1 - y0)
        self.k = min((W - 2 * PAD) / w, (HMAX - 2 * PAD) / h)
        self.H = round(h * self.k + 2 * PAD, 1)
        self.ox = PAD + ((W - 2 * PAD) - w * self.k) / 2
        self.bb = (x0, y0, x1, y1)

    def P(self, x, y):
        return ((x - self.x0) * self.c * self.k + self.ox, (self.y1 - y) * self.k + PAD)

    def path(self, polys, tol=0.0):
        s = []
        for poly in polys:
            for r in poly:
                pts = [self.P(*p[:2]) for p in r]
                if tol:
                    pts = dp(pts, tol)
                if len(pts) >= 3:
                    s.append('M' + 'L'.join('%.1f %.1f' % p for p in pts) + 'Z')
        return ''.join(s)

    def centroid(self, polys):
        best = None
        for poly in polys:
            pts = [self.P(*p[:2]) for p in poly[0]]
            a = cx = cy = 0
            for i in range(len(pts)):
                xa, ya = pts[i]; xb, yb = pts[(i + 1) % len(pts)]
                cr = xa * yb - xb * ya
                a += cr; cx += (xa + xb) * cr; cy += (ya + yb) * cr
            if a == 0:
                continue
            a /= 2
            if best is None or abs(a) > best[0]:
                best = (abs(a), cx / (6 * a), cy / (6 * a))
        return (round(best[1], 1), round(best[2], 1)) if best else None


# ---------- TM → 위경도 (pyproj 없이) ----------
def parse_prj(txt):
    if not txt or 'PROJCS' not in txt:
        return None
    g = lambda k: float(re.search(r'PARAMETER\["%s",\s*([-\d.eE]+)' % k, txt, re.I).group(1))
    sph = re.search(r'SPHEROID\["[^"]*",\s*([\d.]+),\s*([\d.]+)', txt)
    a, rf = float(sph.group(1)), float(sph.group(2))
    p = dict(a=a, f=1 / rf, lat0=g('latitude_of_origin'), lon0=g('central_meridian'), k0=g('scale_factor'),
             fe=g('false_easting'), fn=g('false_northing'), bessel=abs(a - 6377397.155) < 1)
    return p


def tm_inv(x, y, p):
    a, f, k0 = p['a'], p['f'], p['k0']
    e2 = f * (2 - f); ep2 = e2 / (1 - e2)
    lat0, lon0 = math.radians(p['lat0']), math.radians(p['lon0'])
    def M(phi):
        return a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
                    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
                    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
                    - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    m = M(lat0) + (y - p['fn']) / k0
    mu = m / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    phi1 = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
            + (151 * e1 ** 3 / 96) * math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * math.sin(8 * mu))
    C1 = ep2 * math.cos(phi1) ** 2; T1 = math.tan(phi1) ** 2
    N1 = a / math.sqrt(1 - e2 * math.sin(phi1) ** 2); R1 = a * (1 - e2) / (1 - e2 * math.sin(phi1) ** 2) ** 1.5
    D = (x - p['fe']) / (N1 * k0)
    lat = phi1 - (N1 * math.tan(phi1) / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
                                                + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720)
    lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / math.cos(phi1)
    lat, lon = math.degrees(lat), math.degrees(lon)
    if p['bessel']:  # 한국 측지계(Bessel) → WGS84 근사 이동(약 수 m 오차)
        lat, lon = bessel_to_wgs(lat, lon, p['a'], p['f'])
    return lon, lat


def bessel_to_wgs(lat, lon, a, f):
    tx, ty, tz, rx, ry, rz, s = -115.80, 474.99, 674.11, 1.16, -2.31, -1.63, 6.43
    e2 = f * (2 - f); la, lo = math.radians(lat), math.radians(lon)
    N = a / math.sqrt(1 - e2 * math.sin(la) ** 2)
    X = N * math.cos(la) * math.cos(lo); Y = N * math.cos(la) * math.sin(lo); Z = N * (1 - e2) * math.sin(la)
    r = math.radians(1 / 3600); ds = 1 + s * 1e-6
    X2 = tx + ds * (X - rz * r * Y + ry * r * Z); Y2 = ty + ds * (rz * r * X + Y - rx * r * Z); Z2 = tz + ds * (-ry * r * X + rx * r * Y + Z)
    A, F = 6378137.0, 1 / 298.257223563; E2 = F * (2 - F)
    lo2 = math.atan2(Y2, X2); pp = math.hypot(X2, Y2); la2 = math.atan2(Z2, pp * (1 - E2))
    for _ in range(5):
        N2 = A / math.sqrt(1 - E2 * math.sin(la2) ** 2); la2 = math.atan2(Z2 + E2 * N2 * math.sin(la2), pp)
    return math.degrees(la2), math.degrees(lo2)


# ---------- SHP·DBF (pyshp 없이) ----------
def read_dbf(path):
    b = open(path, 'rb').read()
    n, hl, rl = struct.unpack('<IHH', b[4:12])
    fields = []
    for i in range(32, hl - 1, 32):
        name = b[i:i + 11].split(b'\0')[0].decode('ascii', 'ignore')
        fields.append((name, b[i + 16]))
    raw = b[hl:hl + n * rl]
    enc = 'utf-8'
    try:
        raw.decode('utf-8')
    except UnicodeDecodeError:
        enc = 'cp949'
    out = []
    for r in range(n):
        rec = b[hl + r * rl: hl + (r + 1) * rl]; pos = 1; d = {}
        for name, ln in fields:
            d[name] = rec[pos:pos + ln].decode(enc, 'ignore').strip(); pos += ln
        out.append(d)
    return out


def read_shp(path):
    b = open(path, 'rb').read(); pos = 100; shapes = []
    while pos < len(b):
        _, ln = struct.unpack('>II', b[pos:pos + 8]); pos += 8
        st = struct.unpack('<i', b[pos:pos + 4])[0]
        if st in (5, 15, 25):
            npart, npt = struct.unpack('<ii', b[pos + 36:pos + 44])
            parts = list(struct.unpack('<%di' % npart, b[pos + 44:pos + 44 + 4 * npart]))
            o = pos + 44 + 4 * npart
            pts = [struct.unpack('<dd', b[o + 16 * i:o + 16 * i + 16]) for i in range(npt)]
            parts.append(npt)
            shapes.append([pts[parts[i]:parts[i + 1]] for i in range(npart)])
        else:
            shapes.append(None)
        pos += ln * 2
    return shapes


def ring_area(r):
    return sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r))) / 2


def shp_polys(parts):
    """SHP 링 묶음 → [[바깥, 구멍...], ...] (바깥은 시계방향=넓이 음수)"""
    polys = []
    for r in parts:
        if ring_area(r) <= 0 or not polys:
            polys.append([r])
        else:
            polys[-1].append(r)
    return polys


def norm(s):
    s = re.sub(r'\s|\(.*?\)', '', s or '')
    return re.sub(r'(주택|재개발|재건축|정비|사업|구역|지구|정비구역|도시정비형|주택정비형)', '', s)


def stage_of(text):
    for w, sid in STAGE_WORDS:
        if w in (text or ''):
            return sid
    return None


def load_shp(path):
    shapes = read_shp(path)
    recs = read_dbf(path[:-4] + '.dbf')
    prj = path[:-4] + '.prj'
    pj = parse_prj(open(prj, encoding='utf-8', errors='ignore').read()) if os.path.exists(prj) else None
    out = []
    for parts, rec in zip(shapes, recs):
        if not parts:
            continue
        if pj:
            parts = [[tm_inv(x, y, pj) for x, y in r] for r in parts]
        out.append({'polys': shp_polys(parts), 'rec': rec})
    return out


def load_csv(path):
    for enc in ('utf-8-sig', 'cp949'):
        try:
            rows = list(csv.DictReader(open(path, encoding=enc)))
            break
        except UnicodeDecodeError:
            continue
    out = []
    for r in rows:
        g = lambda *ks: next((r[k] for k in r if any(q in k for q in ks) and r[k]), '')
        out.append({'sido': FULL2SHORT.get(g('시도'), g('시도')[:2]), 'sgg': g('시군구'), 'name': g('구역명'),
                    'stage': stage_of(g('추진단계', '단계')), 'kind': g('사업유형')})
    return out


# ---------- 본체 ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--geo', required=True)
    ap.add_argument('--shp'); ap.add_argument('--csv'); ap.add_argument('--add-all', action='store_true')
    a = ap.parse_args()
    src = json.load(open(os.path.join(ROOT, 'tools', 'zones_src.json'), encoding='utf-8'))
    def geo(name):  # 원본(자세한) 파일이 있으면 그걸 쓰고, 그림 크기에 맞춰 직접 단순화
        full = os.path.join(a.geo, name + '.json')
        return json.load(open(full if os.path.exists(full) else os.path.join(a.geo, name + '_simple.json'), encoding='utf-8'))['features']
    mun = geo('skorea_municipalities_geo')
    sub = geo('skorea_submunicipalities_geo')
    SGG = {}
    for f in mun:
        code = f['properties']['code']; key = SIDO[code[:2]][0] + ' ' + sgg_label(f['properties']['name'])
        SGG[key] = {'code': code, 'polys': rings(f['geometry'])}
    zones = [dict(z) for z in src['zones']]
    for z in zones:
        if z['sgg'] not in SGG:
            sys.exit('시군구 이름을 못 찾음: ' + z['sgg'])
    csvrows = load_csv(a.csv) if a.csv else []
    shp = load_shp(a.shp) if a.shp else []
    # SHP 경계 붙이기 / 자동 추가
    for i, s in enumerate(shp):
        lon, lat = s['polys'][0][0][0][:2]
        key = next((k for k, v in SGG.items() if in_polys(lon, lat, v['polys'])), None)
        if not key:
            continue
        names = [v for v in s['rec'].values() if re.search('[가-힣]', v)]
        nm = next((v for v in names if re.search('구역|지구|단지|아파트|마을', v)), names[0] if names else '')
        hit = next((z for z in zones if z['sgg'] == key and norm(z['name']) and
                    any(norm(z['name']) in norm(v) or norm(v) in norm(z['name']) for v in names if norm(v))), None)
        if hit:
            hit['_polys'] = s['polys']
        elif a.add_all and nm:
            row = next((r for r in csvrows if r['sgg'] and r['sgg'] in key and norm(r['name']) == norm(nm)), None)
            if row and row['stage']:
                zones.append(dict(id='shp%d' % i, sgg=key, name=nm, type='recon' if '재건축' in (row['kind'] + nm) else 'redev',
                                  stage=row['stage'], dongs=[], note='국토교통부 전국 도시정비사업 통합 데이터 기준(연 1회 갱신).',
                                  asOf='', src=['molit-csv'], stale=False, _polys=s['polys']))
    # 시군구별 그림
    bysgg = defaultdict(list)
    for z in zones:
        bysgg[z['sgg']].append(z)
    files = defaultdict(lambda: {'gus': {}, 'zones': []})
    for key, lst in bysgg.items():
        g = SGG[key]; v = View(g['polys']); code = g['code']
        x0, y0, x1, y1 = v.bb; ex = 0.02
        nb = [v.path(o['polys'], 1.2) for k, o in SGG.items() if k != key and
              (lambda b: b[2] >= x0 - ex and b[0] <= x1 + ex and b[3] >= y0 - ex and b[1] <= y1 + ex)(bbox_of(o['polys']))]
        dongs = []
        for d in sub:
            if d['properties']['code'].startswith(code):
                pl = rings(d['geometry'])
                dongs.append({'n': d['properties']['name'], 'd': v.path(pl, 0.6), 'c': list(v.centroid(pl))})
        dn = {d['n']: d['c'] for d in dongs}
        sido = key.split(' ')[0]
        files[sido]['gus'][key] = {'vb': [W, v.H], 'nb': nb, 'outline': v.path(g['polys'], 0.5), 'dongs': dongs}
        groups = defaultdict(list)
        for z in lst:
            if '_polys' in z:
                z['shape'] = v.path(z.pop('_polys'), 0.4)
                cx = re.findall(r'([\d.]+) ([\d.]+)', z['shape'])
                xs = [float(p[0]) for p in cx]; ys = [float(p[1]) for p in cx]
                z['x'], z['y'] = round(sum(xs) / len(xs), 1), round(sum(ys) / len(ys), 1)
                continue
            for n in z['dongs']:
                if n not in dn:
                    sys.exit('동 이름을 못 찾음: %s %s' % (key, n))
            groups[tuple(sorted(z['dongs']))].append(z)
        for ds, gl in groups.items():
            bx = sum(dn[n][0] for n in ds) / len(ds); by = sum(dn[n][1] for n in ds) / len(ds)
            for i, z in enumerate(gl):
                if len(gl) == 1:
                    z['x'], z['y'] = round(bx, 1), round(by, 1)
                else:
                    r = 15 * math.sqrt(i + 0.3); t = i * 2.39996
                    z['x'], z['y'] = round(bx + r * math.cos(t), 1), round(by + r * math.sin(t), 1)
        files[sido]['zones'] += lst
    outdir = os.path.join(ROOT, 'data', 'zones'); os.makedirs(outdir, exist_ok=True)
    idx = {'asOf': src['asOf'], 'note': src['note'], 'sido': [], 'sources': src['sources']}
    if a.csv:
        idx['sources']['molit-csv'] = {'tier': 1, 'publisher': '국토교통부', 'title': '전국 도시정비사업 통합 데이터',
                                       'url': 'https://www.data.go.kr/data/15160169/fileData.do'}
    for code, (sname, fname) in SIDO.items():
        if sname not in files:
            continue
        F = files[sname]
        json.dump(F, open(os.path.join(outdir, fname + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        gl = sorted(F['gus'], key=lambda k: -len([z for z in F['zones'] if z['sgg'] == k]))
        idx['sido'].append({'n': sname, 'f': fname, 'gus': [[k, len([z for z in F['zones'] if z['sgg'] == k])] for k in gl]})
    json.dump(idx, open(os.path.join(outdir, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    for s in idx['sido']:
        p = os.path.join(outdir, s['f'] + '.json')
        print(s['n'], os.path.getsize(p) // 1024, 'KB', [g[0] for g in s['gus']])


if __name__ == '__main__':
    main()
