"""MAP-DEV-006: R-ONE 주간 스크립트 방어 시험 (가짜 응답만, 네트워크·인증키 없음).
실행: python3 -m unittest tests/test_reb_weekly_defense.py -v"""
import datetime
import json, pathlib, sys, unittest
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import reb_weekly as R

REG = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))


def row(cls, wk, v, itm="매매가격지수", ui="지수"):
    return {"CLS_NM": cls, "CLS_FULLNM": cls, "WRTTIME_IDTFR_ID": wk, "DTA_VAL": str(v), "ITM_NM": itm, "UI_NM": ui, "WRTTIME_DESC": wk}


TODAY = datetime.date(2026, 12, 1)


def sale(rows):
    return R.build(rows, None, REG, {}, today=TODAY)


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


class Gaps(unittest.TestCase):  # 막아야 하는 구멍 (MAP-DEV-005 후보 → 구현)
    def test_week_gap_is_not_weekly_change(self):
        """20261102 → 20261116(2주 간격)을 주간 변동 1.0%로 계산하면 안 돼요."""
        res = sale([row("서울", "20261102", 100), row("서울", "20261116", 101)])
        self.assertNotEqual(res["sido"]["sale"].get("서울"), 1.0)

    def test_future_week_rejected(self):
        res = sale([row("서울", "20261102", 100), row("서울", "99991231", 200)])
        self.assertNotEqual(res["week"]["sale"], "99991231")

    def test_outlier_change_flagged(self):
        """지수 100 → 1000(900%)이 그대로 값이 되면 안 돼요(단위·기준 변경 의심)."""
        res = sale([row("서울", "20261102", 100), row("서울", "20261109", 1000)])
        self.assertNotEqual(res["sido"]["sale"].get("서울"), 900.0)

    def test_sample_five_rows_not_accepted(self):
        """키 없는 샘플(5행) 크기는 정상 수집으로 보지 않아요."""
        rows = [row(n, w, v) for n in ["서울", "부산", "대구", "인천", "광주"] for w, v in (("20261102", 100), ("20261109", 100.5))]
        res = sale(rows)
        self.assertTrue(res["incomplete"])
        self.assertTrue(any("지역 일부 없음" in w for w in res["warnings"]))

    def test_error_code_with_partial_rows_flagged(self):
        """오류 코드와 일부 행이 같이 오면(한도 초과 등) 부분 수집 표시가 있어야 해요."""
        rows = R.rows_of({"X": {"RESULT": {"CODE": "INFO-300", "MESSAGE": "한도"}, "row": [{"a": 1}]}})
        self.assertTrue(rows.partial)
        res = sale(rows + [row("서울", "20261102", 100), row("서울", "20261109", 101)])
        self.assertTrue(res["incomplete"])

    def test_mixed_items_same_week_not_silently_overwritten(self):
        """같은 주·지역에 지수와 변동률 행이 같이 오면 한쪽이 덮어쓰지 않고 구분해야 해요."""
        series = R.pick_regions([row("서울", "20261109", 100.5), row("서울", "20261109", 0.5, "매매가격지수변동률", "%")], REG)
        (v,) = series.values()
        self.assertIsInstance(v["20261109"], list)
        self.assertEqual(len(v["20261109"]), 2)

    def test_apply_confirm_week_checks_result_week(self):
        """--confirm-week는 prices.json의 week 문자열만 비교해요. R-ONE 실제 주(result.week)와의 일치는 보지 않아요."""
        src = (ROOT / "tools/reb_weekly.py").read_text(encoding="utf-8")
        self.assertIn('result.get("week")', src.split("if args.cmd == \"apply\"")[1])
        with self.assertRaises(SystemExit):
            R.guard_apply({"incomplete": False}, {"sale": "20261109"}, "20261102")
        R.guard_apply({"incomplete": False}, {"sale": "20261109"}, "20261109")
        with self.assertRaises(SystemExit):
            R.guard_apply({"incomplete": True, "warnings": ["x"]}, {"sale": "20261109"}, "20261109")
        R.guard_apply({"incomplete": True, "warnings": ["x"]}, {"sale": "20261109"}, "20261109", allow_incomplete=True)


def page_payload(rows, total, code="INFO-000"):
    return {"SttsApiTblData": [{"head": [{"list_total_count": total}, {"RESULT": {"CODE": code, "MESSAGE": "m"}}]}, {"row": rows}]}


class Paging(unittest.TestCase):
    def fake(self, pages, total, fail_at=None):
        calls = []

        def fn(service, params, key):
            n = int(params["pIndex"])
            calls.append(n)
            if fail_at == n:
                raise OSError("연결 끊김")
            return page_payload(pages.get(n, []), total)
        return fn, calls

    def test_all_pages_collected(self):
        fn, calls = self.fake({1: [{"a": 1}, {"a": 2}], 2: [{"a": 3}]}, 3)
        rows = R.fetch_all("S", {}, "k", call_fn=fn, page_size=2)
        self.assertEqual(len(rows), 3)
        self.assertFalse(rows.partial)
        self.assertEqual(calls, [1, 2])

    def test_short_of_total_is_partial(self):
        fn, _ = self.fake({1: [{"a": 1}, {"a": 2}], 2: []}, 5)
        rows = R.fetch_all("S", {}, "k", call_fn=fn, page_size=2)
        self.assertTrue(rows.partial)
        self.assertTrue(any("전체 5건 중 2건" in e for e in rows.errors))

    def test_later_page_failure_is_partial_first_page_failure_raises(self):
        fn, _ = self.fake({1: [{"a": 1}, {"a": 2}]}, 4, fail_at=2)
        rows = R.fetch_all("S", {}, "k", call_fn=fn, page_size=2)
        self.assertTrue(rows.partial)
        fn1, _ = self.fake({}, 4, fail_at=1)
        with self.assertRaises(OSError):
            R.fetch_all("S", {}, "k", call_fn=fn1, page_size=2)

    def test_unknown_total_warns(self):
        rows = R.rows_of({"X": {"row": [row("서울", "20261102", 100), row("서울", "20261109", 101)]}})
        self.assertIsNone(rows.total)
        res = sale(rows)
        self.assertTrue(any("전체 건수" in w for w in res["warnings"]))

    def test_max_pages_stops(self):
        fn, calls = self.fake({n: [{"a": n}] for n in range(1, 10)}, 999)
        rows = R.fetch_all("S", {}, "k", call_fn=fn, page_size=1, max_pages=3)
        self.assertEqual(calls, [1, 2, 3])
        self.assertTrue(rows.partial)


class Weeks(unittest.TestCase):
    def test_yyyyww_consecutive_across_year_end(self):
        # 2026년은 ISO 53주까지 있어요: 202653 → 202701
        rows = [row("서울", "202653", 100), row("서울", "202701", 101)]
        res = R.build(rows, None, REG, {}, today=datetime.date(2027, 2, 1))
        self.assertEqual(res["sido"]["sale"].get("서울"), 1.0)

    def test_yyyyww_gap_is_null(self):
        rows = [row("서울", "202646", 100), row("서울", "202648", 101)]
        res = R.build(rows, None, REG, {}, today=datetime.date(2026, 12, 1))
        self.assertNotIn("서울", res["sido"]["sale"])
        self.assertTrue(any("앞주" in (s.get("note") or "") for s in res["area_stat"]))

    def test_bad_week_format_dropped_and_flagged(self):
        res = sale([row("서울", "2026-11", 100), row("서울", "20261102", 100), row("서울", "20261109", 101)])
        self.assertTrue(res["incomplete"])
        self.assertEqual(res["sido"]["sale"]["서울"], 1.0)

    def test_outlier_listed_in_warnings(self):
        res = sale([row("서울", "20261102", 100), row("서울", "20261109", 1000)])
        self.assertTrue(any("이상치" in w for w in res["warnings"]))
        self.assertIsNone(res["area_stat"][0]["value"])

    def test_index_and_rate_same_week_uses_index_and_cross_checks(self):
        rows = [row("서울", "20261102", 100), row("서울", "20261109", 101),
                row("서울", "20261109", 0.2, "매매가격지수변동률", "%")]
        res = sale(rows)
        self.assertEqual(res["sido"]["sale"]["서울"], 1.0)
        self.assertTrue(any("공식 변동률과" in w for w in res["warnings"]))

    def test_conflicting_duplicate_values_are_blank(self):
        res = sale([row("서울", "20261102", 100), row("서울", "20261109", 101), row("서울", "20261109", 105)])
        self.assertNotIn("서울", res["sido"]["sale"])

    def test_sale_jeonse_week_mismatch_is_incomplete(self):
        s = [row("서울", "20261102", 100), row("서울", "20261109", 101)]
        j = [row("서울", "20261026", 100), row("서울", "20261102", 101)]
        res = R.build(s, j, REG, {}, today=TODAY)
        self.assertTrue(any("서로 달라요" in w for w in res["warnings"]))


if __name__ == "__main__":
    unittest.main()
