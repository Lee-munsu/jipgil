"""MAP-DEV-005 후보: R-ONE 주간 스크립트 방어 시험 (tools/reb_weekly.py는 수정하지 않음).
실행: python3 -I -m unittest tests/candidates/test_reb_weekly_defense.py -v
expectedFailure = 지금 코드가 막지 못하는 구멍(고치면 '예상치 못한 성공'으로 알려 줘요)."""
import json, pathlib, sys, unittest
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import reb_weekly as R

REG = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))


def row(cls, wk, v, itm="매매가격지수", ui="지수"):
    return {"CLS_NM": cls, "CLS_FULLNM": cls, "WRTTIME_IDTFR_ID": wk, "DTA_VAL": str(v), "ITM_NM": itm, "UI_NM": ui, "WRTTIME_DESC": wk}


def sale(rows):
    return R.build(rows, None, REG, {})


class Guarded(unittest.TestCase):  # 지금 통과해야 하는 것
    def test_missing_regions_are_reported_not_zero(self):
        res = sale([row("서울", "20261102", 100), row("서울", "20261109", 101)])
        self.assertNotIn("부산", res["sido"]["sale"])
        self.assertIn("부산", res["missing"]["sale"])

    def test_no_previous_week_gives_null_not_zero(self):
        res = sale([row("서울", "20261109", 101)])
        self.assertEqual(res["sido"]["sale"], {})
        self.assertIsNone(res["area_stat"][0]["value"])

    def test_error_code_without_rows_raises(self):
        with self.assertRaises(ValueError):
            R.rows_of({"X": {"RESULT": {"CODE": "INFO-200", "MESSAGE": "없음"}}})

    def test_non_numeric_value_skipped(self):
        self.assertEqual(R.pick_regions([row("서울", "20261109", "-")], REG), {})


class Gaps(unittest.TestCase):  # 고쳐야 할 구멍
    @unittest.expectedFailure
    def test_week_gap_is_not_weekly_change(self):
        """20261102 → 20261116(2주 간격)을 주간 변동 1.0%로 계산하면 안 돼요."""
        res = sale([row("서울", "20261102", 100), row("서울", "20261116", 101)])
        self.assertNotEqual(res["sido"]["sale"].get("서울"), 1.0)

    @unittest.expectedFailure
    def test_future_week_rejected(self):
        res = sale([row("서울", "20261102", 100), row("서울", "99991231", 200)])
        self.assertNotEqual(res["week"]["sale"], "99991231")

    @unittest.expectedFailure
    def test_outlier_change_flagged(self):
        """지수 100 → 1000(900%)이 그대로 값이 되면 안 돼요(단위·기준 변경 의심)."""
        res = sale([row("서울", "20261102", 100), row("서울", "20261109", 1000)])
        self.assertNotEqual(res["sido"]["sale"].get("서울"), 900.0)

    @unittest.expectedFailure
    def test_sample_five_rows_not_accepted(self):
        """키 없는 샘플(5행) 크기는 정상 수집으로 보지 않아요."""
        rows = [row(n, w, v) for n in ["서울", "부산", "대구", "인천", "광주"] for w, v in (("20261102", 100), ("20261109", 100.5))]
        res = sale(rows)
        self.assertTrue(res.get("incomplete") or res.get("warnings"))

    @unittest.expectedFailure
    def test_error_code_with_partial_rows_flagged(self):
        """오류 코드와 일부 행이 같이 오면(한도 초과 등) 부분 수집 표시가 있어야 해요."""
        rows = R.rows_of({"X": {"RESULT": {"CODE": "INFO-300", "MESSAGE": "한도"}, "row": [{"a": 1}]}})
        self.assertTrue(getattr(rows, "partial", False))

    @unittest.expectedFailure
    def test_mixed_items_same_week_not_silently_overwritten(self):
        """같은 주·지역에 지수와 변동률 행이 같이 오면 한쪽이 덮어쓰지 않고 구분해야 해요."""
        series = R.pick_regions([row("서울", "20261109", 100.5), row("서울", "20261109", 0.5, "매매가격지수변동률", "%")], REG)
        (v,) = series.values()
        self.assertIsInstance(v["20261109"], list)

    @unittest.expectedFailure
    def test_apply_confirm_week_checks_result_week(self):
        """--confirm-week는 prices.json의 week 문자열만 비교해요. R-ONE 실제 주(result.week)와의 일치는 보지 않아요."""
        src = (ROOT / "tools/reb_weekly.py").read_text(encoding="utf-8")
        self.assertIn('result.get("week")', src.split("if args.cmd == \"apply\"")[1])


if __name__ == "__main__":
    unittest.main()
