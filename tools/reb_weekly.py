#!/usr/bin/env python3
"""한국부동산원 R-ONE 주간 아파트 매매·전세 변동률 받기 (MAP-DEV-002)

공식 자료(한국부동산원 부동산통계정보 R-ONE Open API, 공공데이터포털 15134761 '이용허락범위 제한 없음')에서
시도 17곳 + 서울 25개 구의 주간 매매·전세 변동률을 받아요. 받지 못한 값은 만들지 않고 비워 둬요(null).

인증키: 환경변수 REB_API_KEY (R-ONE 회원가입 → Open API → 인증키 발급). 코드·파일에 적지 마세요.
R-ONE은 CORS를 지원하지 않아 화면에서 바로 부를 수 없어요 → 이 스크립트(또는 서버)에서만 불러요.

사용 순서
  1) 통계표 찾기:  REB_API_KEY=... python3 tools/reb_weekly.py find 전세가격지수
     (매매는 공개 사례에서 확인된 T244183132827305 '(주) 매매가격지수'. 전세 ID는 아직 미확인 → 여기서 찾기)
  2) 받기:        REB_API_KEY=... python3 tools/reb_weekly.py fetch --sale T244183132827305 --jeonse <ID> \
                     --out tools/out/reb-weekly.json
     (인증키 없이 R-ONE에서 받은 JSON 파일이 있으면 --sale-file/--jeonse-file 로 대신 넣을 수 있어요)
  3) 확인 후 반영: python3 tools/reb_weekly.py apply tools/out/reb-weekly.json data/prices.json --confirm-week "2026년 11월 넷째 주"
     → prices.json의 sido·seoulGu 값만 공식 값으로 바꾸고 출처를 'rone'으로 적어요. 다른 칸은 건드리지 않아요.
       (화면 형식은 그대로라 index.html 변경 없음. 반영은 컨트롤타워 승인 뒤)

결과 파일은 데이터 규격 v0.2의 area_stat 형식 목록 + 화면용 요약(sido·seoulGu)이에요.
"""
import argparse
import json
import os
import pathlib
import sys
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = "https://www.reb.or.kr/r-one/openapi/"
SOURCE_ID = "rone"
LICENSE = "공공데이터포털 15134761 이용허락범위 제한 없음 (한국부동산원 R-ONE 이용약관 적용)"

# prices.json이 쓰는 시도 짧은 이름 ← R-ONE 이름(긴 이름·옛 이름 모두)
SIDO = {
    "서울": "11", "부산": "26", "대구": "27", "인천": "28", "광주": "29", "대전": "30", "울산": "31", "세종": "36",
    "경기": "41", "강원": "51", "충북": "43", "충남": "44", "전북": "52", "전남": "46", "경북": "47", "경남": "48", "제주": "50",
}
LONG = {
    "서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구", "인천광역시": "인천", "광주광역시": "광주",
    "대전광역시": "대전", "울산광역시": "울산", "세종특별자치시": "세종", "경기도": "경기", "강원도": "강원",
    "강원특별자치도": "강원", "충청북도": "충북", "충청남도": "충남", "전라북도": "전북", "전북특별자치도": "전북",
    "전라남도": "전남", "경상북도": "경북", "경상남도": "경남", "제주특별자치도": "제주", "제주도": "제주",
}


def short_sido(name):
    n = (name or "").strip()
    return n if n in SIDO else LONG.get(n)


def call(service, params, key):
    q = {"KEY": key, "Type": "json", "pIndex": "1", "pSize": "1000", **params}
    url = API + service + "?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": "Jipgil-REB-weekly/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read(20_000_001).decode("utf-8"))


def rows_of(payload):
    """R-ONE 응답에서 row 목록을 꺼내요. 결과 코드가 정상(INFO-000)이 아니면 오류."""
    found, codes = [], []

    def walk(o):
        if isinstance(o, dict):
            res = o.get("RESULT")
            if isinstance(res, dict) and res.get("CODE"):
                codes.append((res.get("CODE"), res.get("MESSAGE", "")))
            for k, v in o.items():
                if k == "row" and isinstance(v, list):
                    found.extend(x for x in v if isinstance(x, dict))
                else:
                    walk(v)
        elif isinstance(o, list):
            for x in o:
                walk(x)

    walk(payload)
    bad = [c for c in codes if c[0] not in ("INFO-000",)]
    if bad and not found:
        raise ValueError(f"R-ONE 오류 {bad[0][0]} {bad[0][1]}")
    return found


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def pick_regions(rows, regions):
    """row → {(level, key): {week: value}} . level: sido / seoul_gu"""
    seoul_codes = {g["name"]: g["code"] for g in regions["regions"].get("서울", []) if g.get("code")}
    out = {}
    for r in rows:
        full = str(r.get("CLS_FULLNM") or r.get("CLS_NM") or "")
        parts = [p.strip() for p in full.split(">") if p.strip()]
        name = str(r.get("CLS_NM") or (parts[-1] if parts else "")).strip()
        week = str(r.get("WRTTIME_IDTFR_ID") or "").strip()
        val = num(r.get("DTA_VAL"))
        if not week or val is None:
            continue
        if len(parts) <= 1 and short_sido(name):
            key = ("sido", short_sido(name), SIDO[short_sido(name)])
        elif parts and short_sido(parts[0]) == "서울" and name in seoul_codes:
            key = ("seoul_gu", name, seoul_codes[name])
        else:
            continue  # 권역(강북지역·도심권 등)·다른 시군구는 이번 범위 밖
        out.setdefault(key, {})[week] = {"v": val, "desc": r.get("WRTTIME_DESC"), "itm": r.get("ITM_NM"), "unit": r.get("UI_NM")}
    return out


def changes(series_by_region, week=None):
    """지수면 (이번 주/지난주 - 1)×100, 변동률 항목이면 그대로. 앞주가 없으면 null."""
    weeks = sorted({w for s in series_by_region.values() for w in s})
    if not weeks:
        return None, {}
    wk = week or weeks[-1]
    prev = weeks[weeks.index(wk) - 1] if wk in weeks and weeks.index(wk) > 0 else None
    res = {}
    for key, s in series_by_region.items():
        cur = s.get(wk)
        if not cur:
            continue
        rate_item = any(t in str(cur.get("itm") or "") + str(cur.get("unit") or "") for t in ("변동률", "증감률", "%"))
        if rate_item:
            res[key] = {"value": round(cur["v"], 2), "methodology": "published_rate", "desc": cur.get("desc")}
        elif prev and s.get(prev) and s[prev]["v"]:
            res[key] = {"value": round((cur["v"] / s[prev]["v"] - 1) * 100, 2), "methodology": "index_ratio",
                        "index": cur["v"], "index_prev": s[prev]["v"], "desc": cur.get("desc")}
        else:
            res[key] = {"value": None, "methodology": "index_ratio", "desc": cur.get("desc"), "note": "앞주 지수 없음"}
    return wk, res


def build(sale_rows, jeonse_rows, regions, statbl):
    out = {"source_id": SOURCE_ID, "publisher": "한국부동산원 R-ONE 주간아파트가격동향", "license": LICENSE,
           "statbl": statbl, "area_stat": [], "sido": {"sale": {}, "jeonse": {}}, "seoulGu": {"sale": {}, "jeonse": {}},
           "missing": {"sale": [], "jeonse": []}}
    for metric, rows in (("sale", sale_rows), ("jeonse", jeonse_rows)):
        if rows is None:
            out["missing"][metric].append("통계표 미지정")
            continue
        wk, ch = changes(pick_regions(rows, regions))
        out.setdefault("week", {})[metric] = wk
        for (level, name, code), c in sorted(ch.items()):
            out["area_stat"].append({
                "stat_id": f"rone:{metric}_weekly_change:{code}:{wk}", "region_code": code,
                "region_level": "sido" if level == "sido" else "sigungu", "code_system": "kr_lawd",
                "metric": f"apt_{metric}_price_weekly_change", "period_start": None, "period_end": wk,
                "period_label": c.get("desc"), "property_type": "apartment", "value": c["value"], "unit": "%",
                "sample_size": None, "methodology": c["methodology"], "source_id": SOURCE_ID, "reference_date": None,
            })
            if c["value"] is None:
                continue
            tgt = out["sido"] if level == "sido" else out["seoulGu"]
            tgt[metric][name if level == "sido" else name.removesuffix("구")] = c["value"]
        have_sido = set(out["sido"][metric])
        have_gu = set(out["seoulGu"][metric])
        out["missing"][metric] += [s for s in SIDO if s not in have_sido]
        out["missing"][metric] += [g["name"] for g in regions["regions"].get("서울", []) if g["name"].removesuffix("구") not in have_gu]
    return out


def apply(result, prices):
    """prices.json의 sido·seoulGu만 공식 값으로. 공식 값이 없는 지역은 기존(기사) 값을 지우지 않고 그대로 둬요."""
    changed = []
    for block in ("sido", "seoulGu"):
        for metric in ("sale", "jeonse"):
            new = result[block][metric]
            if not new:
                continue
            cur = prices.setdefault(block, {}).setdefault(metric, {})
            for k, v in new.items():
                if cur.get(k) != v:
                    changed.append(f"{block}.{metric}.{k}: {cur.get(k)} → {v}")
                cur[k] = v
        srcs = prices[block].setdefault("src", [])
        if SOURCE_ID not in srcs:
            srcs.insert(0, SOURCE_ID)
    prices.setdefault("sources", {}).setdefault(SOURCE_ID, {"tier": 1, "publisher": "한국부동산원 R-ONE",
                                                            "title": "주간 아파트가격 동향 원문", "url": "https://www.reb.or.kr/r-one"})
    prices["sources"][SOURCE_ID]["statbl"] = result.get("statbl")
    prices["sources"][SOURCE_ID]["week"] = result.get("week")
    return changed


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("find", help="통계표 이름으로 STATBL_ID 찾기")
    f.add_argument("word")
    g = sub.add_parser("fetch", help="매매·전세 주간 자료 받기")
    g.add_argument("--sale")
    g.add_argument("--jeonse")
    g.add_argument("--sale-file")
    g.add_argument("--jeonse-file")
    g.add_argument("--start", help="시작 주 YYYYWW (기본: 최근 8주 정도)")
    g.add_argument("--out", required=True)
    a = sub.add_parser("apply", help="받은 결과를 prices.json의 sido·seoulGu에 반영")
    a.add_argument("result")
    a.add_argument("prices")
    a.add_argument("--confirm-week", required=True,
                   help="prices.json의 week 값(예: '2026년 11월 넷째 주')을 그대로. R-ONE 주와 같은 주인지 사람이 확인했다는 표시")
    args = ap.parse_args(argv)
    key = os.environ.get("REB_API_KEY", "")

    if args.cmd == "find":
        if not key:
            raise SystemExit("REB_API_KEY가 필요해요")
        rows = rows_of(call("SttsApiTbl.do", {}, key))
        for r in rows:
            nm = str(r.get("STATBL_NM", ""))
            if args.word in nm:
                print(r.get("STATBL_ID"), r.get("DTACYCLE_CD") or r.get("DTACYCLE_NM") or "", nm)
        return

    if args.cmd == "fetch":
        regions = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))

        def load(statbl, file):
            if file:
                return rows_of(json.loads(pathlib.Path(file).read_text(encoding="utf-8")))
            if not statbl:
                return None
            if not key:
                raise SystemExit("REB_API_KEY가 필요해요 (또는 --sale-file/--jeonse-file)")
            p = {"STATBL_ID": statbl, "DTACYCLE_CD": "WK"}
            if args.start:
                p["START_WRTTIME"] = args.start
            return rows_of(call("SttsApiTblData.do", p, key))

        res = build(load(args.sale, args.sale_file), load(args.jeonse, args.jeonse_file), regions,
                    {"sale": args.sale, "jeonse": args.jeonse})
        out = pathlib.Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{out}: 주 {res.get('week')}, 시도 매매 {len(res['sido']['sale'])}·전세 {len(res['sido']['jeonse'])}, "
              f"서울 구 매매 {len(res['seoulGu']['sale'])}·전세 {len(res['seoulGu']['jeonse'])}")
        for m, miss in res["missing"].items():
            if miss:
                print(f"  빠짐({m}): {', '.join(miss)}", file=sys.stderr)
        return

    if args.cmd == "apply":
        result = json.loads(pathlib.Path(args.result).read_text(encoding="utf-8"))
        p = pathlib.Path(args.prices)
        prices = json.loads(p.read_text(encoding="utf-8"))
        if args.confirm_week != prices.get("week"):
            raise SystemExit(f"주가 달라요: prices.json은 '{prices.get('week')}'. 다른 주의 값을 섞지 않도록 week·asOf를 먼저 맞추세요")
        changed = apply(result, prices)
        p.write_text(json.dumps(prices, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{len(changed)}개 바뀜")
        for c in changed:
            print("  " + c)


if __name__ == "__main__":
    main()
