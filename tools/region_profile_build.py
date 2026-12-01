#!/usr/bin/env python3
"""서울 25개 구 지역 카드 자료(region_profile) 만들기 — MAP-DEV-003, CT-018 R1 시범

기존 파일을 읽기만 하고(regions.json·prices.json·invest.json·zones/), 지역마다 한 묶음으로 모아요.
원본을 고치거나 값을 지어내지 않아요. 없는 값은 null + 상태로 남겨요(0으로 채우지 않음).

상태(CT-018 5상태): verified 확인됨 · parent 상위 지역 값 · na 해당 없음 · insufficient 자료 부족 · pending 준비 중
따로 붙는 칸: origin(official 공식 · article 기사 · compiled 손정리 · test 테스트) · reference_date(기준일)
              · coverage(complete/partial/unknown) · stale은 화면(lib/region-card.js)이 기준일로 판단

사용
  python3 tools/region_profile_build.py --out tests/fixtures/region-profile-seoul.json
  python3 tools/region_profile_build.py --weekly-rone tools/out/reb-weekly.json --out tools/out/region-profile-seoul.json
    (tools/reb_weekly.py fetch 결과를 넣으면 주간 변동을 공식 값으로 써요. 결과에 _test가 있으면 origin=test)
"""
import argparse
import collections
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCHEMA = "jipgil.region_profile/0.1"
SIDO = "서울"
SIDO_CODE = "11"
STAGES = ["pre", "zone", "comm", "union", "plan", "mgmt", "move", "build", "done"]


def load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


def tier_origin(source_ids, sources):
    tiers = {sources.get(s, {}).get("tier") for s in source_ids}
    if tiers == {1}:
        return "official"
    if 1 in tiers:
        return "compiled"
    return "article" if tiers else None


def weekly_layer(name, prices, rone):
    """주간 변동: 구 값 → 없으면 서울(시도) 값을 '상위 지역 값'으로 → 그것도 없으면 자료 부족"""
    short = name.removesuffix("구") if name.endswith("구") and len(name) > 2 else name
    out = {}
    for metric in ("sale", "jeonse"):
        if rone is not None:
            origin = "test" if rone.get("_test") else "official"
            gu, sd = rone["seoulGu"].get(metric, {}), rone["sido"].get(metric, {})
            ref, label, srcs = None, (rone.get("week") or {}).get(metric), ["rone"]
            sido_srcs = srcs
        else:
            origin = tier_origin(prices["seoulGu"].get("src", []), prices["sources"])
            gu, sd = prices["seoulGu"].get(metric, {}), prices["sido"].get(metric, {})
            ref, label, srcs = prices.get("asOf"), prices.get("week"), list(prices["seoulGu"].get("src", []))
            sido_srcs = list(prices["sido"].get("src", []))
        base = {"unit": "%", "period_label": label, "reference_date": ref, "origin": origin, "source_ids": srcs,
                "methodology": "weekly_change"}
        if isinstance(gu.get(short), (int, float)):
            out[metric] = {**base, "status": "verified", "scope": "sigungu", "value": gu[short]}
        elif isinstance(sd.get(SIDO), (int, float)):
            out[metric] = {**base, "status": "parent", "scope": "sido", "value": sd[SIDO], "source_ids": sido_srcs,
                           "origin": origin if rone is not None else tier_origin(sido_srcs, prices["sources"]),
                           "note": f"{name} 값이 없어 서울 전체 값을 보여 줘요"}
        else:
            out[metric] = {**base, "status": "insufficient", "scope": None, "value": None}
    return out


def zones_layer(name, zones, zindex):
    """등록 정비구역: zones/seoul.json에서 시군구 속성(sgg)이 같은 구역. 등록분만이라 coverage=partial."""
    mine = [z for z in zones if z.get("sgg") == f"{SIDO} {name}"]
    by_stage = collections.Counter(z.get("stage") for z in mine)
    base = {"coverage": "partial", "reference_date": zindex.get("asOf"), "origin": "compiled",
            "match_method": "sgg_attribute", "source_ids": sorted({s for z in mine for s in z.get("src", [])}),
            "note": "단계 자료가 붙은 구역만 세요. 이름·단계를 못 찾은 경계는 빠져 있어 전체 구역 수가 아니에요."}
    if not mine:
        return {**base, "status": "insufficient", "count": None,
                "note": "등록 자료에서 찾지 못했어요. 구역이 없다는 뜻은 아니에요."}
    return {**base, "status": "verified", "count": len(mine),
            "by_stage": {s: by_stage[s] for s in STAGES if by_stage.get(s)},
            "by_type": dict(collections.Counter(z.get("type") for z in mine)),
            "stale_count": sum(1 for z in mine if z.get("stale")),
            "ids": [z["id"] for z in mine]}


def auction_layer(name, auction, sources):
    rate = auction.get("rates", {}).get(SIDO)
    if rate and isinstance(rate.get("v"), (int, float)):
        r = {"status": "parent", "scope": "sido", "value": rate["v"], "unit": "%", "period_label": rate.get("when"),
             "origin": tier_origin([rate.get("src")], sources), "source_ids": [rate.get("src")],
             "metric": "apt_auction_sale_rate", "note": "구별 낙찰가율은 없어 서울 아파트 전체 값이에요"}
    else:
        r = {"status": "insufficient", "value": None}
    court = None
    for c in auction.get("courts", {}).get(SIDO, []):
        if name in c.get("a", []):
            court = c
            break
    if court:
        ct = {"status": "verified", "value": court["n"], "origin": tier_origin([court.get("src")], sources),
              "source_ids": [court.get("src")], "check_url": auction.get("courtCheck"), "note": auction.get("courtNote")}
    else:
        ct = {"status": "insufficient", "value": None, "check_url": auction.get("courtCheck")}
    return {"rate": r, "court": ct}


def regulation_layer(g, regions):
    srcs = list(regions.get("sources", {}).keys())
    if g.get("regulated") is None:
        return {"status": "insufficient", "value": None, "source_ids": srcs}
    return {"status": "verified", "value": {"regulated": bool(g["regulated"]), "kinds": None},
            "validity": {"from": None, "to": None, "status": "unknown"},
            "reference_date": regions.get("asOf"), "origin": tier_origin(srcs, regions.get("sources", {})),
            "source_ids": srcs, "speculative": f"{SIDO} {g['name']}" in regions.get("speculative", []),
            "note": "지정 기간·대상 확인 전이라 규제 판정은 보류해요"}


def build(rone=None):
    regions, prices, invest = load("data/regions.json"), load("data/prices.json"), load("data/invest.json")
    zfile, zindex = load("data/zones/seoul.json"), load("data/zones/index.json")
    out = []
    for g in regions["regions"][SIDO]:
        code = g.get("code")
        region = {"code_system": "kr_lawd", "region_code": code, "level": "sigungu", "name": g["name"],
                  "sido": SIDO, "sido_code": SIDO_CODE, "status": "verified" if code else "pending_code"}
        if not code or not str(code).startswith(SIDO_CODE):
            # 코드가 없거나 시도와 안 맞으면 다른 자료를 이름으로 잇지 않아요(CT-018)
            out.append({"region": {**region, "status": "pending_code"}, "layers": {}})
            continue
        out.append({"region": region, "layers": {
            "regulation": regulation_layer(g, regions),
            "weekly": weekly_layer(g["name"], prices, rone),
            "zones": zones_layer(g["name"], zfile["zones"], zindex),
            "auction": auction_layer(g["name"], invest["auction"], invest.get("sources", {})),
            "realtrade": {"status": "pending", "lawd": code, "sale": {"path": "/stats", "months": 6},
                          "rent": {"path": "/rent", "months": 3}, "unit_status": "unconfirmed",
                          "methodology": "계약 건 단순 평균, 해제 거래 제외, 59㎡(59~61)·84㎡(84~86)·연식 3구간",
                          "source_ids": ["molit-rtms"]},
            "supply": {"status": "pending"}, "transport": {"status": "pending"},
            "school": {"status": "pending"}, "life": {"status": "pending"},
        }})
    sources = {}
    zsrc = load("tools/zones_src.json").get("sources", {})
    for blk in (prices.get("sources", {}), invest.get("sources", {}), regions.get("sources", {}), zsrc):
        sources.update(blk)
    # zones_build가 원본 파일 이름으로 붙이는 출처(tools/raw/README.md). 원본 주소는 README 참고
    sources.setdefault("molit-csv", {"tier": 1, "publisher": "국토교통부", "title": "전국 도시정비사업 통합 데이터 (2026-05 등록, 연 1회)", "url": None})
    sources.setdefault("seoul-xlsx", {"tier": 1, "publisher": "서울특별시", "title": "정비사업 추진현황 (2026년 6월 말, 분기)", "url": None})
    sources.setdefault("molit-rtms", {"tier": 1, "publisher": "국토교통부", "title": "아파트 매매·전월세 실거래가 (공공데이터포털)",
                                      "url": "https://www.data.go.kr/data/15126468/openapi.do"})
    used = {s for r in out for s in json.dumps(r["layers"]).split('"') if s in sources}
    return {"schema": SCHEMA, "sido": SIDO, "sido_code": SIDO_CODE,
            "inputs": {"regions": regions.get("asOf"), "prices": prices.get("asOf"), "invest": invest.get("asOf"),
                       "zones": zindex.get("asOf"), "weekly": "rone" if rone else "prices.json"},
            "regions": out, "sources": {k: sources[k] for k in sorted(used)}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    ap.add_argument("--weekly-rone")
    a = ap.parse_args()
    rone = json.loads(pathlib.Path(a.weekly_rone).read_text(encoding="utf-8")) if a.weekly_rone else None
    res = build(rone)
    p = pathlib.Path(a.out)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    st = collections.Counter(r["layers"].get("weekly", {}).get("sale", {}).get("status") for r in res["regions"])
    print(f"{p}: {len(res['regions'])}곳, 주간 매매 상태 {dict(st)}")


if __name__ == "__main__":
    main()
