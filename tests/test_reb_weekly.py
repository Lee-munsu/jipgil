"""tools/reb_weekly.py 시험 (R-ONE은 부르지 않아요, 가짜 응답 사용). 실행: python3 -m unittest tests/test_reb_weekly.py"""
import copy
import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import reb_weekly as rw  # noqa: E402

REGIONS = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))
PRICES = json.loads((ROOT / "data/prices.json").read_text(encoding="utf-8"))


def payload(rows, code="INFO-000"):
    return {"SttsApiTblData": [{"head": [{"list_total_count": len(rows)}, {"RESULT": {"CODE": code, "MESSAGE": "m"}}]}, {"row": rows}]}


def row(full, week, val, itm="지수", unit="지수"):
    return {"CLS_FULLNM": full, "CLS_NM": full.split(">")[-1], "WRTTIME_IDTFR_ID": week, "WRTTIME_DESC": f"{week}주",
            "DTA_VAL": val, "ITM_NM": itm, "UI_NM": unit}


INDEX_ROWS = [
    row("서울", "202646", 100.00), row("서울", "202647", 100.01),
    row("경기도", "202646", 95.00), row("경기도", "202647", 95.1615),
    row("서울>강북지역>동북권>성북구", "202646", 100.00), row("서울>강북지역>동북권>성북구", "202647", 100.33),
    row("서울>강남지역>동남권>송파구", "202646", 110.00), row("서울>강남지역>동남권>송파구", "202647", 109.45),
    row("서울>강북지역", "202647", 101.0),           # 권역은 빼요
    row("부산>중부산권>중구", "202647", 90.0),        # 서울 아닌 중구는 빼요
    row("세종", "202647", 88.0),                       # 앞주 없음 → null
]


class T(unittest.TestCase):
    def test_rows_and_error(self):
        self.assertEqual(len(rw.rows_of(payload(INDEX_ROWS))), len(INDEX_ROWS))
        with self.assertRaises(ValueError):
            rw.rows_of(payload([], code="INFO-200"))

    def test_index_to_change(self):
        res = rw.build(rw.rows_of(payload(INDEX_ROWS)), None, REGIONS, {"sale": "T"})
        self.assertEqual(res["week"]["sale"], "202647")
        self.assertEqual(res["sido"]["sale"], {"서울": 0.01, "경기": 0.17})
        self.assertEqual(res["seoulGu"]["sale"], {"성북": 0.33, "송파": -0.5})
        self.assertNotIn("세종", res["sido"]["sale"], "앞주가 없으면 만들지 않아요")
        sejong = [s for s in res["area_stat"] if s["region_code"] == "36"][0]
        self.assertIsNone(sejong["value"])
        self.assertIn("통계표 미지정", res["missing"]["jeonse"])
        self.assertIn("종로구", res["missing"]["sale"])
        gu = [s for s in res["area_stat"] if s["region_code"] == "11290"][0]
        self.assertEqual(gu["methodology"], "index_ratio")
        self.assertEqual(gu["region_level"], "sigungu")

    def test_published_rate_used_as_is(self):
        rows = [row("서울>강북지역>동북권>노원구", "202647", 0.27, itm="변동률", unit="%")]
        res = rw.build(None, rw.rows_of(payload(rows)), REGIONS, {})
        self.assertEqual(res["seoulGu"]["jeonse"], {"노원": 0.27})

    def test_apply_keeps_other_fields_and_unknowns(self):
        prices = copy.deepcopy(PRICES)
        res = rw.build(rw.rows_of(payload(INDEX_ROWS)), None, REGIONS, {"sale": "T244183132827305"})
        changed = rw.apply(res, prices)
        self.assertEqual(prices["seoulGu"]["sale"]["송파"], -0.5)
        self.assertEqual(prices["seoulGu"]["sale"]["강남"], PRICES["seoulGu"]["sale"]["강남"], "공식 값이 없으면 기존 값 유지")
        self.assertEqual(prices["seoulGu"]["jeonse"], PRICES["seoulGu"]["jeonse"])
        self.assertEqual(prices["sido"]["src"][0], "rone")
        for k in PRICES:
            if k not in ("sido", "seoulGu", "sources"):
                self.assertEqual(prices[k], PRICES[k], k)
        self.assertIsInstance(changed, list)


if __name__ == "__main__":
    unittest.main()
