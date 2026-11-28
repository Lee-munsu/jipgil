#!/usr/bin/env python3
"""집길 구역 지도 자료 만들기.

tools/zones_src.json(손으로 정리한 구역 목록)과 통계청 시군구·읍면동 경계를 합쳐
data/zones/index.json 과 시도별 data/zones/<시도>.json 을 만든다.

선택: 국토교통부 정비구역 SHP(실제 경계, 시도별 여러 개), 전국 도시정비사업 통합 CSV(단계, 연 1회),
서울시 정비사업 추진현황 엑셀(단계, 분기)을 주면
  - 경계마다 이름으로 단계 자료를 찾아 구역을 자동으로 만들고(서울은 엑셀이 CSV보다 우선)
  - 손으로 정리한 구역(zones_src.json, 가장 최신)과 이름이 맞으면 그 구역에 실제 경계 모양을 붙이고
  - 이름·단계를 못 찾은 경계는 회색 테두리로만 그린다.
외부 패키지 없이(순수 파이썬) 동작한다. pyproj·pyshp 없이 TM 좌표를 위경도로 바꾼다.

사용 예:
  python3 tools/zones_build.py --geo 경계폴더
  python3 tools/zones_build.py --geo 경계폴더 --shp 압축푼폴더/*/LSMD_CONT_UD602_*.shp --csv 통합데이터.csv --xlsx 서울추진현황.xlsx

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
STAGE_WORDS = [('해제', None), ('해산', 'done'), ('청산', 'done'), ('예정구역', 'pre'), ('정비예정', 'pre'), ('준공', 'done'), ('이전고시', 'done'), ('입주', 'done'), ('착공', 'build'), ('분양', 'build'),
               ('이주', 'move'), ('철거', 'move'), ('관리처분', 'mgmt'), ('사업시행자', 'union'), ('사업시행', 'plan'),
               ('조합설립', 'union'), ('조합', 'union'), ('추진위', 'comm'), ('구역지정', 'zone'), ('정비구역', 'zone'),
               ('정비계획', 'zone'), ('예정', 'pre'), ('기본계획', 'pre'), ('후보', 'pre')]


RENAME = {'23030': '미추홀구'}  # 2013 경계 이후 바뀐 이름(인천 남구 → 미추홀구, 2018)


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

    def path(self, polys, tol=0.0, nd=1):
        s = []; fm = '%%.%df %%.%df' % (nd, nd)
        for poly in polys:
            for r in poly:
                pts = [self.P(*p[:2]) for p in r]
                if tol:
                    pts = dp(pts, tol)
                if len(pts) >= 3:
                    seg = []
                    for p in pts:
                        t = fm % p
                        if not seg or seg[-1] != t:
                            seg.append(t)
                    if len(seg) >= 3:
                        s.append('M' + 'L'.join(seg) + 'Z')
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
            d[name] = rec[pos:pos + ln].decode(enc, 'ignore').replace('\x00', '').strip(); pos += ln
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
            parts = [[tm_inv(x, y, pj) for x, y in r[::max(1, len(r) // 400)] + [r[-1]]] for r in parts]
        out.append({'polys': shp_polys(parts), 'rec': rec})
    return out


GENERIC = re.compile(r'^(정비구역|도시환경정비사업|도시환경정비구역|주택재개발정비구역|주택재건축정비구역|재개발정비구역|'
                     r'정비사업 후보지 행위제한지역|정비사업|재개발|재건축|주거환경개선사업|\d*)$')
STRIP = ['재정비촉진구역', '재정비촉진', '주택재개발정비사업', '주택재개발정비구역', '주택재개발사업', '주택재건축정비사업',
         '주택재건축정비구역', '주택재건축', '주택재개발', '재개발정비사업', '재개발정비구역', '재건축정비사업', '재건축정비구역',
         '도시환경정비구역', '도시환경정비사업', '도시정비형재개발구역', '도시정비형재개발', '주택정비형재개발구역',
         '주택정비형재개발', '재개발사업', '재건축사업', '정비구역', '정비사업', '재개발', '재건축', '아파트', '구역', '지구',
         '사업', '일대', '일원', '주변', '번지', '촉진']


def keys(name):
    """이름 맞추기용 열쇠들: '광명제12R' -> {'광명12'}, '수성구28(을지맨션)' -> {'수성구28', '을지맨션', ...}"""
    out = set()
    if not name:
        return out
    base = re.sub(r'\s', '', name)
    variants = {base, re.sub(r'\(.*?\)', '', base)} | set(re.findall(r'\((.*?)\)', base))
    for v in variants:
        v = v.replace('ㆍ', '·')
        for w in STRIP:
            v = v.replace(w, '')
        v = re.sub(r'(?<=[가-힣]{2})제(?=\d)', '', v)
        v = re.sub(r'(?<=\d)R$', '', v)
        v = re.sub(r'(?<=\d)동(?=\d|$)', '', v) if re.search(r'\d동\d', v) else v
        v = v.strip('-_·,.')
        if len(v) >= 2 and not re.fullmatch(r'\d+', v):
            out.add(v)
    return out


def type_of(kind, name=''):
    t = (kind or '') + name
    if '주거환경' in t:
        return None
    return 'recon' if '재건축' in t else 'redev'


CSV_STAGE = {'1': 'pre', '2': 'zone', '3': 'comm', '4': 'union', '5': 'plan', '6': 'mgmt', '7': 'build', '17': 'union'}
XLSX_STAGE = {'구역지정': 'zone', '추진위': 'comm', '조합설립': 'union', '건축심의': 'union', '사업시행': 'plan',
              '관리처분': 'mgmt', '이주': 'move', '착공': 'build', '준공': 'done'}


def num(v):
    try:
        return int(str(v).replace(',', '').strip())
    except ValueError:
        return 0


def load_csv(path):
    """국토교통부 전국 도시정비사업 통합 데이터 (시도,시군구,구역명칭,현 사업추진단계,사업유형,사업시행자,공급 예정 세대수)"""
    for enc in ('utf-8-sig', 'cp949'):
        try:
            rows = list(csv.reader(open(path, encoding=enc)))
            break
        except UnicodeDecodeError:
            continue
    out = []
    for r in rows[1:]:
        if len(r) < 5:
            continue
        sido, sgg, name, st, kind = r[:5]
        m = re.match(r'(\d+)\)', st)
        t = type_of(kind, name)
        hh = num(r[6]) if len(r) > 6 else 0
        if not m or not t or ('도시정비' in kind and hh == 0):
            continue
        out.append({'sido': FULL2SHORT.get(sido, sido[:2]), 'sgg': sgg, 'name': name, 'stage': CSV_STAGE.get(m.group(1)),
                    'type': t, 'hh': hh, 'pub': '사업시행자지정' in st, 'src': 'molit-csv', 'asOf': '2026-05'})
    return out


XLSX_ALL_DATES = {}
POINTS_URL = {'anyang': 'https://www.data.go.kr/data/15150142/fileData.do'}


def load_xlsx(path):
    """서울시 정비사업 추진현황 (자치구, 구역명, 사업유형, 사업추진단계, 이주시작일, 공급세대 총합계)"""
    import openpyxl
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    hdr = rows[0]
    title = str(ws.title)
    m = re.search(r'(\d{2})\.(\d{1,2})', title)
    asof = '20%s-%02d' % (m.group(1), int(m.group(2))) if m else ''
    out = []
    global XLSX_ALL_DATES
    XLSX_ALL_DATES = defaultdict(int)  # (자치구, 고시일) → 같은 날 고시된 구역 수(상업지 등 뺀 것 포함)
    for r in rows[4:]:
        if not r[3] or not r[9]:
            continue
        for d in (r[11], r[12]):
            if hasattr(d, 'strftime'):
                XLSX_ALL_DATES[(str(r[2]), d.strftime('%Y%m%d'))] += 1
        kind, st = str(r[8] or ''), str(r[9])
        t = type_of(kind, str(r[3]))
        hh = num(r[23]) if len(r) > 23 and r[23] is not None else 0
        if not t or ('도시정비' in kind and hh == 0):
            continue
        stage = XLSX_STAGE.get(st)
        if stage == 'mgmt' and len(r) > 20 and r[20]:
            stage = 'move'
        dates = {d.strftime('%Y%m%d') for d in (r[11], r[12]) if hasattr(d, 'strftime')}
        out.append({'sido': '서울', 'sgg': str(r[2]), 'name': str(r[3]), 'stage': stage, 'type': t, 'hh': hh, 'dates': dates,
                    'road': str(r[5] or ''),
                    'pub': str(r[6] or '') == '공공', 'src': 'seoul-xlsx', 'asOf': asof, 'addr': str(r[4] or '')})
    return out


def load_points(path):
    """위도·경도가 들어 있는 정비구역 목록(CSV·XLSX). 열 이름으로 자동 인식: 구역명/정비구역명, 사업단계/추진단계,
    사업유형, 위도, 경도, 시군(구)"""
    if path.lower().endswith(('.xlsx', '.xlsm')):
        import openpyxl
        ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
        rows = [['' if c is None else str(c) for c in r] for r in ws.iter_rows(values_only=True)]
    else:
        for enc in ('utf-8-sig', 'cp949'):
            try:
                rows = list(csv.reader(open(path, encoding=enc)))
                break
            except UnicodeDecodeError:
                continue
    hi = next(i for i, r in enumerate(rows[:10]) if any('위도' in c for c in r))
    hdr = [c.replace(' ', '') for c in rows[hi]]
    col = lambda *ks: next((i for i, c in enumerate(hdr) for k in ks if k in c), None)
    cn, cs, ct, cy, cx, cg = col('정비구역명', '구역명', '사업장명', '명칭'), col('사업단계', '추진단계', '진행단계', '추진현황'), \
        col('사업유형', '사업구분', '사업종류'), col('위도'), col('경도'), col('시군', '자치구', '시군구')
    stem = os.path.splitext(os.path.basename(path))[0]
    m = re.search(r'(20\d{2})(\d{2})(\d{2})', stem)
    asof = '%s-%s' % (m.group(1), m.group(2)) if m else ''
    out = []
    for r in rows[hi + 1:]:
        try:
            lat, lon = float(r[cy]), float(r[cx])
        except (ValueError, IndexError, TypeError):
            continue
        name = r[cn].strip() if cn is not None else ''
        kind = r[ct] if ct is not None else ''
        t = type_of(kind, name)
        stage = stage_of(r[cs]) if cs is not None else None
        if not name or not t or not stage or stage == 'done':  # 이미 끝난 사업(준공·이전고시)은 뺌
            continue
        out.append({'sido': '', 'sgg': r[cg] if cg is not None else '', 'name': name, 'stage': stage, 'type': t, 'hh': 0,
                    'pub': False, 'src': 'pts-' + stem, 'asOf': asof, 'lon': lon, 'lat': lat})
    return out


CITY_OF = {'goyang': '고양시', 'namyangju': '남양주시', 'bucheon': '부천시', 'icheon': '이천시'}


def load_addr(path):
    """위도·경도 없이 주소·면적만 있는 시군 정비사업 목록(CSV·XLSX). 구역 면적으로 실제 경계와 맞춰요.
    열 이름 자동 인식: 시군명/시군구, 사업단계/진행단계, 사업유형/사업구분, 정비구역명/사업장명, 위치, 구역면적.
    부천시 엑셀(재개발·재건축 시트)도 읽어요. 시 이름 열이 없으면 파일 이름 앞부분(namyangju 등)으로 정해요."""
    stem = os.path.splitext(os.path.basename(path))[0]
    m = re.search(r'(20\d{2})(\d{2})(\d{2})', stem)
    asof = '%s-%s' % (m.group(1), m.group(2)) if m else ''
    city0 = CITY_OF.get(stem.split('_')[0], '')
    out = []

    def add(city, name, kind, stage_txt, addr, area, extra_done=False):
        name = re.sub(r'\s+', ' ', (name or '').split('\n')[0]).strip()
        if '재개발' not in kind and '재건축' not in kind and '재개발' not in (name or '') and '재건축' not in (name or ''):
            return
        t = 'recon' if '재건축' in kind else 'redev'
        stage = stage_of(stage_txt)
        if not name or not stage or stage == 'done' or extra_done:
            return
        out.append({'sido': '', 'sgg': city, 'name': name, 'stage': stage, 'type': t, 'hh': 0, 'pub': False,
                    'src': 'adr-' + stem, 'asOf': asof, 'area': area, 'addr': addr})
    if path.lower().endswith(('.xlsx', '.xlsm')):
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        for ws in wb.worksheets:
            if ws.title not in ('재개발', '재건축'):
                continue
            for r in ws.iter_rows(values_only=True):
                if not isinstance(r[0], (int, float)) or not r[1]:
                    continue
                loc = str(r[3] or '')
                a = re.search(r'\(([\d,\.]+)\)', loc)
                area = float(a.group(1).replace(',', '')) if a else None
                st = next((str(c) for c in r[20:] if c), '') if len(r) > 20 else ''
                add(city0, str(r[1]), ws.title, st, loc.split('\n')[0], area)
        return out
    for enc in ('utf-8-sig', 'cp949'):
        try:
            rows = list(csv.reader(open(path, encoding=enc)))
            break
        except UnicodeDecodeError:
            continue
    hdr = [c.replace(' ', '') for c in rows[0]]
    col = lambda *ks: next((i for k in ks for i, c in enumerate(hdr) if k in c), None)
    cc, cs, ck, ck2, cn, ca, cr = col('시군명', '시군구', '시군'), col('사업단계', '진행단계'), col('사업구분'), col('사업유형'), \
        col('정비구역명', '사업장명'), col('위치'), col('구역면적')
    done_cols = [i for i, c in enumerate(hdr) if c.startswith(('준공일자', '이전고시일자'))]
    for r in rows[1:]:
        if len(r) <= max(i for i in (cs, cn) if i is not None):
            continue
        kind = (r[ck] if ck is not None else '') + (r[ck2] if ck2 is not None else '')
        city = (r[cc].strip() if cc is not None else '') or city0
        try:
            area = float(r[cr].replace(',', '')) if cr is not None and r[cr].strip() else None
        except ValueError:
            area = None
        done = any(len(r) > i and r[i].strip() not in ('', '0') for i in done_cols)
        txt = r[cs]
        # 남양주처럼 '착공' 단계인데 현 추진사항이 준공이면 끝난 사업
        if len(r) > 6 and ('준공' in r[6] or '이전고시' in r[6]) and not r[6].strip().startswith(('-',)) and cc is None:
            done = True
        add(city, r[cn], kind, txt, r[ca] if ca is not None and len(r) > ca else '', area, done)
    return out


def stage_of(text):
    for w, sid in STAGE_WORDS:
        if w in (text or ''):
            return sid
    return None


def shp_names(rec):
    names = []
    for k in ('ALIAS', 'REMARK'):
        for line in (rec.get(k) or '').split('\n'):
            line = line.strip().lstrip('-')
            if not line or GENERIC.match(line) or '고시' in line or '변경' in line or len(line) > 40:
                continue
            names.append(line)
    return names


def centroid_ll(polys):
    ring = max((p[0] for p in polys), key=lambda r: abs(ring_area(r)))
    a = cx = cy = 0
    for i in range(len(ring)):
        x0, y0 = ring[i - 1][:2]; x1, y1 = ring[i][:2]
        c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    if a == 0:
        return ring[0][:2]
    return cx / (3 * a), cy / (3 * a)


def area_m2(polys):
    """위·경도 도형의 대략적인 넓이(㎡)"""
    tot = 0.0
    for poly in polys:
        lat = poly[0][0][1]
        k = 111320.0 * math.cos(math.radians(lat)) * 110574.0
        tot += (abs(ring_area(poly[0])) - sum(abs(ring_area(h)) for h in poly[1:])) * k
    return tot


def city_in(city, key):
    """'군포시' 가 '경기 군포시' 나 '경기 성남 분당구' 안의 시인지"""
    toks = key.split(' ')
    return len(toks) > 1 and toks[1].rstrip('시') == (city or '').rstrip('시') and bool(city)


def compact(s):
    return re.sub(r'[\s시군구]', '', s or '')


# ---------- 본체 ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--geo', required=True)
    ap.add_argument('--shp', nargs='*', default=[], help='정비구역 SHP 파일들(시도별 여러 개 가능)')
    ap.add_argument('--csv', help='국토교통부 전국 도시정비사업 통합 데이터 CSV')
    ap.add_argument('--xlsx', help='서울시 정비사업 추진현황 엑셀')
    ap.add_argument('--points', nargs='*', default=[], help='위도·경도가 있는 정비구역 목록(예: 경기도 정비사업 현황)')
    ap.add_argument('--addr', nargs='*', default=[], help='위도·경도 없이 주소·면적만 있는 시군 목록(면적으로 경계와 맞춤)')
    a = ap.parse_args()
    src = json.load(open(os.path.join(ROOT, 'tools', 'zones_src.json'), encoding='utf-8'))

    def geo(name):  # 원본(자세한) 파일이 있으면 그걸 쓰고, 그림 크기에 맞춰 직접 단순화
        full = os.path.join(a.geo, name + '.json')
        return json.load(open(full if os.path.exists(full) else os.path.join(a.geo, name + '_simple.json'), encoding='utf-8'))['features']
    mun = geo('skorea_municipalities_geo')
    sub = geo('skorea_submunicipalities_geo')
    SGG = {}
    for f in mun:
        code = f['properties']['code']; nm = RENAME.get(code, f['properties']['name'])
        key = SIDO[code[:2]][0] + ' ' + sgg_label(nm)
        polys = rings(f['geometry'])
        SGG[key] = {'code': code, 'polys': polys, 'bb': bbox_of(polys)}
    zones = [dict(z) for z in src['zones']]
    for z in zones:
        if z['sgg'] not in SGG:
            sys.exit('시군구 이름을 못 찾음: ' + z['sgg'])
        z['_k'] = keys(z['name'])

    def sgg_at(lon, lat):
        for k, v in SGG.items():
            b = v['bb']
            if b[0] <= lon <= b[2] and b[1] <= lat <= b[3] and in_polys(lon, lat, v['polys']):
                return k
        return None

    # 단계 자료: 서울은 엑셀(분기) 우선, 나머지는 국토부 CSV
    rows = (load_xlsx(a.xlsx) if a.xlsx else []) + (load_csv(a.csv) if a.csv else [])
    if a.xlsx:
        rows = [r for r in rows if not (r['src'] == 'molit-csv' and r['sido'] == '서울')] + \
               [r for r in rows if r['src'] == 'molit-csv' and r['sido'] == '서울' and
                not any(keys(r['name']) & keys(x['name']) for x in rows if x['src'] == 'seoul-xlsx' and x['sgg'] == r['sgg'])]
    for path in a.points:
        pts = load_points(path)
        for r in pts:
            k = sgg_at(r['lon'], r['lat'])
            r['sido'] = k.split(' ')[0] if k else ''
            r['_sgg'] = k
        rows += [r for r in pts if r['_sgg']]
        print('위치 자료', os.path.basename(path), len(pts), '행')
    adr = []
    for path in a.addr:
        part = load_addr(path)
        print('주소 자료', os.path.basename(path), len(part), '행')
        adr += part
    for r in adr:
        c = [k for k in SGG if city_in(r['sgg'], k)]
        pref = next((v for k, v in FULL2SHORT.items() if r.get('addr', '').startswith(k)), '경기' if any(k.startswith('경기') for k in c) else '')
        r['sido'] = next((k.split(' ')[0] for k in c if k.startswith(pref)), c[0].split(' ')[0] if c else '')
    # 같은 구역이 여러 파일에 나오면 가장 최신 것을 쓰고, 빠진 면적·주소는 옛 자료에서 채움
    adr.sort(key=lambda r: r['asOf'], reverse=True)
    kept = []
    for r in adr:
        r['_k'] = keys(r['name'])
        dup = next((x for x in kept if x['sgg'] == r['sgg'] and x['_k'] & r['_k']), None)
        if dup:
            for f in ('area', 'addr'):
                if not dup.get(f) and r.get(f):
                    dup[f] = r[f]
        else:
            kept.append(r)
    rows += [r for r in kept if r['sido']]
    for r in rows:
        r['_k'] = keys(r['name'])
    rows.sort(key=lambda r: r['asOf'], reverse=True)  # 최신 자료가 먼저 맞춰지게
    bysido = defaultdict(list)
    for r in rows:
        bysido[r['sido']].append(r)

    def srclabel(row):
        if row['src'] == 'seoul-xlsx':
            return '서울시 정비사업 추진현황(%s)' % row['asOf']
        if row['src'].startswith(('pts-', 'adr-')):
            return '%s 정비사업 현황(%s)' % (row['sgg'], row['asOf'])
        if row['src'] == 'molit-csv':
            return '국토교통부 전국 도시정비사업 통합 데이터(2026.05 등록, 연 1회 갱신)'
        return row['src']

    # 정비구역 경계
    polys_all = []
    for path in a.shp:
        for s in load_shp(path):
            lon, lat = centroid_ll(s['polys'])
            key = sgg_at(lon, lat)
            if key:
                polys_all.append(dict(s, sgg=key, names=shp_names(s['rec'])))
    stats = defaultdict(int)
    auto = []
    other = defaultdict(list)
    used_rows = set()
    unres = []
    for i, s in enumerate(polys_all):
        pk = set().union(*[keys(n) for n in s['names']]) if s['names'] else set()
        sido = s['sgg'].split(' ')[0]
        # 1) 손으로 정리한 구역과 맞추기
        hit = next((z for z in zones if z['sgg'] == s['sgg'] and '_polys' not in z and z['_k'] & pk), None) if pk else None
        # 2) 단계 자료와 맞추기 (같은 시군구 우선, 없으면 시도 안에서 하나만 맞을 때)
        row = None
        if pk:
            cands = [r for r in bysido.get(sido, []) if r['_k'] & pk]
            same = [r for r in cands if compact(r['sgg']) and (compact(r['sgg']) in compact(s['sgg']) or compact(s['sgg']).endswith(compact(r['sgg'])))]
            row = (same or (cands if len(cands) == 1 else [None]))[0]
            if row and not hit:
                hit = next((z for z in zones if z['sgg'] == s['sgg'] and '_polys' not in z and z['_k'] & row['_k']), None)
        if hit:
            hit['_polys'] = s['polys']; stats['curated'] += 1
            if row:
                used_rows.add(id(row))
            continue
        if row and row['stage']:
            if id(row) in used_rows:
                stats['dup'] += 1
                continue
            used_rows.add(id(row))
            label = srclabel(row)
            note = label + ' 기준 단계예요. 최신 단계는 구청·조합에 확인하세요.'
            if row['hh']:
                note += ' 공급 예정 %s세대.' % format(row['hh'], ',')
            if row['pub']:
                note += ' 조합 대신 공공기관·신탁사 등이 사업시행자로 지정된 곳이라 조합설립 단계로 표시했어요.'
            auto.append(dict(id='a%d' % i, sgg=s['sgg'], name=row['name'], type=row['type'], stage=row['stage'], dongs=[],
                             note=note, asOf=row['asOf'], src=[row['src']], stale=False, _polys=s['polys']))
            stats[row['src']] += 1
        else:
            unres.append((i, s))
    # 이름이 없는 경계: (가) 서울 엑셀 구역지정 고시일과 같은 날 고시된 경계, (나) 위치 자료의 점이 안에 들어가는 경계
    def make(i, s, row, how):
        used_rows.add(id(row))
        if row['src'].startswith(('pts-', 'adr-')):
            # 같은 구역이 이미 있으면(이름이 같으면) 경계만 보태고 끝
            same = next((z for z in zones + auto if z['sgg'] == row['_sgg'] and (z.get('_k') or keys(z['name'])) & row['_k']), None)
            if same:
                if s and '_polys' in same:
                    same['_polys'] = same['_polys'] + s['polys']; stats['merged'] += 1
                elif s and 'shape' not in same and '_pt' not in same and '_polys' not in same:
                    same['_polys'] = s['polys']; stats['merged'] += 1
                return
            # 더 최신인 단계표(국토부·서울)에 같은 이름이 있으면 그 단계를 씀
            newer = next((r for r in rows if not r['src'].startswith(('pts-', 'adr-')) and r['asOf'] >= row['asOf'] and id(r) not in used_rows and r['sido'] == row['sido']
                          and r['_k'] & row['_k'] and compact(r['sgg']) and compact(r['sgg'])[:2] in compact(row['_sgg'])), None)
            if newer:
                used_rows.add(id(newer))
                row = dict(newer, _sgg=row['_sgg'], **({'lon': row['lon'], 'lat': row['lat']} if 'lon' in row else {}))
                how = '위치는 ' + ('시 정비사업 현황 좌표' if 'lon' in row else '시 정비사업 현황 면적·주소')
        src_label = srclabel(row)
        note = src_label + ' 기준 단계예요(' + how + '). 최신 단계는 구청·조합에 확인하세요.'
        if row.get('hh'):
            note += ' 공급 예정 %s세대.' % format(row['hh'], ',')
        d = dict(id='a%d' % i if i is not None else 'p%d' % len(auto), sgg=s['sgg'] if s else row['_sgg'], name=row['name'],
                 type=row['type'], stage=row['stage'], dongs=[], note=note, asOf=row['asOf'], src=[row['src']], stale=False)
        if s:
            d['_polys'] = s['polys']
        else:
            d['_pt'] = (row['lon'], row['lat'])
        auto.append(d); stats[row['src']] += 1
    # 면적으로 맞추기: 주소·면적만 있는 목록의 구역을, 같은 시의 이름 없는 경계 가운데 넓이가 가장 비슷한 것과 연결
    AREA_TOL = 0.06
    area_link = {}
    pairs = []
    cen = {i: centroid_ll(s['polys']) for i, s in unres}
    far = lambda i, j: math.hypot((cen[i][0] - cen[j][0]) * 88000, (cen[i][1] - cen[j][1]) * 110000) > 400  # 같은 자리에 겹친 경계는 한 곳으로 봄
    admin = {}  # 행정동 모양(캐시)
    stem = lambda n: re.sub(r'[0-9·ㆍ제]*(동|읍|면|가|리)$', '', n)

    def admin_at(i, s):
        code = SGG[s['sgg']]['code']
        if code not in admin:
            admin[code] = [(d['properties']['name'], rings(d['geometry'])) for d in sub if d['properties']['code'].startswith(code)]
        for n, pl in admin[code]:
            if in_polys(cen[i][0], cen[i][1], pl):
                return n
        return ''
    adm_of = {i: admin_at(i, s) for i, s in unres}
    if os.environ.get('ZDEBUG'):
        print('ADM', [(s['sgg'], SGG[s['sgg']]['code'], cen[i], adm_of[i]) for i, s in unres if '군포' in s['sgg']][:4])
    for i, s in unres:
        A = area_m2(s['polys'])
        for r in rows:
            if r.get('area') and r['src'].startswith('adr-') and id(r) not in used_rows and r['sido'] == s['sgg'].split(' ')[0] and city_in(r['sgg'], s['sgg']):
                e = abs(A / r['area'] - 1)
                toks = {stem(t) for t in re.findall(r'[가-힣0-9]+(?:동|읍|면|가|리)(?![가-힣])', r.get('addr', ''))}
                dok = bool(adm_of[i]) and stem(adm_of[i]) in toks
                if e <= (0.10 if dok else AREA_TOL):
                    pairs.append((e, i, id(r), r, dok))
    # 주소의 동이 맞는 후보가 하나라도 있으면 그 후보들만 남김
    has_dok = {x[2] for x in pairs if x[4]}
    pairs = [x for x in pairs if x[4] or x[2] not in has_dok]
    pairs.sort(key=lambda x: x[0])
    taken_b, taken_r = set(), set()
    for e, i, rid, r, dok in pairs:
        if i in taken_b or rid in taken_r:
            continue
        # 후보가 비슷하게 가까운 다른 경계(또는 다른 구역)도 있으면 헷갈리니 건너뜀
        rivals = [x for x in pairs if x[2] == rid and x[1] != i and x[1] not in taken_b and x[0] < max(e * 2, 0.01) and far(i, x[1])]
        rivals_b = [x for x in pairs if x[1] == i and x[2] != rid and x[2] not in taken_r and x[0] < max(e * 2, 0.01)]
        if rivals or rivals_b:
            if os.environ.get('ZDEBUG'):
                print('AMBIG', r['name'], r['addr'][-20:], round(e, 3), adm_of[i], [(round(x[0], 3), adm_of[x[1]], x[3]['name']) for x in rivals + rivals_b][:4])
            stats['area_ambiguous'] += 1
            continue
        taken_b.add(i); taken_r.add(rid); area_link[i] = r
    if os.environ.get('ZDEBUG'):
        for r in rows:
            if r.get('area') and r['src'].startswith('adr-') and id(r) not in taken_r and id(r) not in used_rows and not any(city_in(r['sgg'], z['sgg']) and (z.get('_k') or keys(z['name'])) & r['_k'] for z in zones + auto):
                cs = sorted((abs(area_m2(s['polys']) / r['area'] - 1), i) for i, s in unres if city_in(r['sgg'], s['sgg']))[:3]
                print('UNLINKED', r['sgg'], r['name'], r['stage'], int(r['area']), r['addr'][:25], [(round(e, 3), i in taken_b) for e, i in cs])
    for i, s in unres:
        nd = s['rec'].get('NTFDATE', '')
        row = None
        if nd:
            c = [r for r in rows if r['src'] == 'seoul-xlsx' and id(r) not in used_rows and nd in r.get('dates', ())
                 and compact(r['sgg']) in compact(s['sgg'])]
            row = c[0] if len(c) == 1 and XLSX_ALL_DATES.get((c[0]['sgg'], nd)) == 1 else None
            how = '고시일로 경계 연결'
        if not row:
            c = [r for r in rows if 'lon' in r and id(r) not in used_rows and r['_sgg'] == s['sgg'] and in_polys(r['lon'], r['lat'], s['polys'])]
            row = c[0] if len(c) == 1 else None
            how = '위치 좌표로 경계 연결'
        if not row and i in area_link and id(area_link[i]) not in used_rows:
            row = area_link[i]; row['_sgg'] = s['sgg']
            how = '구역 면적으로 경계 연결'
        if row and row['stage']:
            make(i, s, row, how)
        else:
            other[s['sgg']].append(s['polys']); stats['outline_only'] += 1
    for r in rows:  # 경계와 연결되지 않은 위치 자료는 점으로
        if 'lon' in r and id(r) not in used_rows and not any(z['sgg'] == r['_sgg'] and (z.get('_k') or keys(z['name'])) & r['_k'] for z in zones + auto):
            make(None, None, r, '좌표 위치')
    # 경계가 없는 주소 자료: 주소의 동이 행정동과 맞으면 그 동 위치에 점으로 (동 단위 위치라서 안내 문구를 붙임)
    adm_all = {}
    for k, v in SGG.items():
        adm_all[k] = [d['properties']['name'] for d in sub if d['properties']['code'].startswith(v['code'])]
    dong_cnt = defaultdict(int)
    placed = []
    for r in rows:
        if not r['src'].startswith('adr-') or id(r) in used_rows or not r['stage']:
            continue
        if any(city_in(r['sgg'], z['sgg']) and (z.get('_k') or keys(z['name'])) & r['_k'] for z in zones + auto):
            continue
        toks = [stem(t) for t in re.findall(r'[가-힣0-9]+(?:동|읍|면|가|리)(?![가-힣])', r.get('addr', ''))]
        toks = [t for t in toks if len(t) >= 2 and not t.endswith('시')]
        gus = re.findall(r'[가-힣]+구', r.get('addr', ''))
        best = None
        for k in SGG:
            if r['sido'] != k.split(' ')[0] or not city_in(r['sgg'], k) or (gus and k.split(' ')[-1] not in gus and k.split(' ')[-1].endswith('구')):
                continue
            for t in toks:
                m = [n for n in adm_all[k] if stem(n) == t]
                if m:
                    best = (k, m, t); break
            if best:
                break
        if best:
            placed.append((r, best))
            dong_cnt[(best[0], best[2])] += 1
    for r, (k, m, t) in placed:
        if dong_cnt[(k, t)] > 4:  # 한 동에 구역이 너무 몰리면 주소 자료가 믿기 어려워 점을 찍지 않음
            stats['crowded_skip'] += 1
            continue
        used_rows.add(id(r))
        note = srclabel(r) + ' 기준 단계예요(경계 자료에 없어 %s 위치로 표시). 정확한 위치는 구청·조합에 확인하세요.' % m[0]
        auto.append(dict(id='d%d' % len(auto), sgg=k, name=r['name'], type=r['type'], stage=r['stage'], dongs=sorted(set(m)),
                         note=note, asOf=r['asOf'], src=[r['src']], stale=False))
        stats['adr_dong'] += 1
    zones = [z for z in zones] + auto
    print('경계 %d개 / 자료별 구역: %s / 이름·단계 없는 경계 %d, 중복 %d' % (
        len(polys_all), {k: v for k, v in stats.items() if k not in ('outline_only', 'dup')}, stats['outline_only'], stats['dup']))

    # 시군구별 그림
    bysgg = defaultdict(list)
    for z in zones:
        bysgg[z['sgg']].append(z)
    files = defaultdict(lambda: {'gus': {}, 'zones': []})
    for key, lst in bysgg.items():
        g = SGG[key]; v = View(g['polys']); code = g['code']
        x0, y0, x1, y1 = g['bb']; ex = 0.02
        nb = [v.path(o['polys'], 1.5, 0) for k, o in SGG.items() if k != key and
              o['bb'][2] >= x0 - ex and o['bb'][0] <= x1 + ex and o['bb'][3] >= y0 - ex and o['bb'][1] <= y1 + ex]
        dongs = []
        for d in sub:
            if d['properties']['code'].startswith(code):
                pl = rings(d['geometry'])
                dongs.append({'n': d['properties']['name'], 'd': v.path(pl, 0.9, 0), 'c': list(v.centroid(pl))})
        dn = {d['n']: d['c'] for d in dongs}
        sido = key.split(' ')[0]
        files[sido]['gus'][key] = {'vb': [W, v.H], 'nb': nb, 'outline': v.path(g['polys'], 0.6, 0), 'dongs': dongs,
                                   'other': [x for x in (v.path(p, 0.7, 0) for p in other.get(key, [])) if x]}
        groups = defaultdict(list)
        for z in lst:
            z.pop('_k', None)
            if '_pt' in z:
                c = v.P(*z.pop('_pt')); z['x'], z['y'] = round(c[0], 1), round(c[1], 1)
                continue
            if '_polys' in z:
                pl = z.pop('_polys')
                z['shape'] = v.path(pl, 0.5)
                c = v.centroid(pl)
                if not z['shape'] or not c:
                    c = v.P(*centroid_ll(pl))
                z['x'], z['y'] = round(c[0], 1), round(c[1], 1)
                if not z['shape']:
                    z.pop('shape')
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
        order = {s: i for i, s in enumerate(['done', 'build', 'move', 'mgmt', 'plan', 'union', 'comm', 'zone', 'pre'])}
        lst.sort(key=lambda z: (0 if z['src'] and not z['src'][0] in ('molit-csv', 'seoul-xlsx') else 1, order.get(z['stage'], 9), z['name']))
        files[sido]['zones'] += lst
    outdir = os.path.join(ROOT, 'data', 'zones'); os.makedirs(outdir, exist_ok=True)
    for f in os.listdir(outdir):
        os.remove(os.path.join(outdir, f))
    idx = {'asOf': src['asOf'], 'note': src['note'], 'sido': [], 'sources': dict(src['sources'])}
    idx['sources']['molit-csv'] = {'tier': 1, 'publisher': '국토교통부 (2026-05 등록)', 'title': '전국 도시정비사업 통합 데이터',
                                   'url': 'https://www.data.go.kr/data/15160169/fileData.do'}
    idx['sources']['seoul-xlsx'] = {'tier': 1, 'publisher': '서울시 (2026년 6월 기준)', 'title': '서울시 정비사업 추진현황',
                                    'url': 'https://data.seoul.go.kr/dataList/OA-22856/F/1/datasetView.do'}
    idx['sources']['molit-shp'] = {'tier': 1, 'publisher': '국토교통부 (2026-11)', 'title': '연속주제도 도시및주거환경정비 정비구역 경계',
                                   'url': 'https://www.data.go.kr/data/15146864/fileData.do'}
    for path in a.points:
        stem = os.path.splitext(os.path.basename(path))[0]
        m = re.search(r'(20\d{2})(\d{2})(\d{2})', stem)
        rr = [r for r in rows if r['src'] == 'pts-' + stem]
        city = max(set(r['sgg'] for r in rr), key=[r['sgg'] for r in rr].count) if rr else ''
        when = '%s-%s-%s' % m.groups() if m else ''
        idx['sources']['pts-' + stem] = {'tier': 1, 'publisher': '%s (%s 기준)' % (city or '시군', when), 'title': '%s 정비사업 현황' % city,
                                         'url': POINTS_URL.get(stem.split('_')[0], 'https://www.data.go.kr')}
    for path in a.addr:
        stem = os.path.splitext(os.path.basename(path))[0]
        m = re.search(r'(20\d{2})(\d{2})(\d{2})', stem)
        rr = [r for r in rows if r['src'] == 'adr-' + stem]
        city = rr[0]['sgg'] if rr else ''
        if not city:
            city = CITY_OF.get(stem.split('_')[0], '경기도')
        when = '%s-%s-%s' % m.groups() if m else ''
        idx['sources']['adr-' + stem] = {'tier': 1, 'publisher': '%s (%s 기준)' % (city, when), 'title': '%s 정비사업 현황' % city,
                                         'url': 'https://www.data.go.kr'}
    for code, (sname, fname) in SIDO.items():
        if sname not in files:
            continue
        F = files[sname]
        json.dump(F, open(os.path.join(outdir, fname + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        cnt = lambda k: len([z for z in F['zones'] if z['sgg'] == k])
        gl = sorted(F['gus'], key=lambda k: -cnt(k))
        idx['sido'].append({'n': sname, 'f': fname, 'gus': [[k, cnt(k)] for k in gl]})
    json.dump(idx, open(os.path.join(outdir, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    tot = 0
    for s in idx['sido']:
        p = os.path.join(outdir, s['f'] + '.json'); tot += os.path.getsize(p)
        print(s['n'], os.path.getsize(p) // 1024, 'KB', len(s['gus']), '시군구', sum(g[1] for g in s['gus']), '구역')
    print('합계', tot // 1024, 'KB')


if __name__ == '__main__':
    main()
