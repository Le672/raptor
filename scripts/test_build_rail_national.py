import importlib.util
import json
import tempfile
import unittest
from urllib.error import HTTPError
from datetime import date
from pathlib import Path
from unittest.mock import patch


spec = importlib.util.spec_from_file_location("national_feed", Path(__file__).with_name("build-rail-national.py"))
feed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(feed)


class NationalFeedTests(unittest.TestCase):
    def test_publish_budget_preserves_audited_geometry_and_reference_ids(self):
        native = [[1100000+i,300000+(i%2)] for i in range(200)]
        audited = [[1200000.001+i,310000.003+i*i] for i in range(20)]
        data = {"paths": [native, audited],
                "pathProvenance": {"1": {"source": "osm-inferred"}},
                "stations": [["AAA", "甲", 110, 30]],
                "trains": [["G1", 2, [[0,1,1],[0,2,2]], [0,1]]]}
        full = feed.pack_snapshot(data, 10000)
        self.assertEqual(json.loads(full), data)
        reduced = json.loads(feed.pack_snapshot(data, len(full)-300))
        self.assertEqual(reduced["paths"][1], audited)
        self.assertEqual(reduced["paths"][0][0], native[0])
        self.assertEqual(reduced["paths"][0][-1], native[-1])
        self.assertEqual(reduced["trains"], data["trains"])
        self.assertEqual(reduced["pathProvenance"], data["pathProvenance"])
        self.assertEqual(data["paths"][0], native)
        with self.assertRaisesRegex(ValueError, "serving size limit"):
            feed.pack_snapshot(data, 60)

    def test_timetable_geometry_keeps_real_bend_below_old_threshold(self):
        points = [(114.0, 22.50), (114.02, 22.5005), (114.04, 22.50)]
        self.assertEqual(feed.simplify(points, .92), ((1140000, 225000), (1140200, 225005), (1140400, 225000)))

    def test_futian_coarse_chord_is_replaced_in_both_directions(self):
        stations = [("NZQ", "福田"), ("IOQ", "深圳北")]
        coarse = [[1140511,225417],[1140467,225896],[1140240,226118]]
        paths = [coarse, coarse[::-1], [[1140511,225417],[1140512,225420],[1139200,225650],[1140240,226118]]]
        out = ["G6588", 1, [[0,71820,71940],[1,72420,72720]], [0]]
        inc = ["G6587", 1, [[1,71820,71940],[0,72420,72720]], [1]]
        wrong = ["K1", 1, out[2], [0]]
        wrong_corridor = ["G1", 1, out[2], [2]]
        m = feed.append_inferred_paths([out,inc,wrong,wrong_corridor], stations, paths,
            Path(__file__).resolve().parent.parent / "public" / "rail-network")
        self.assertEqual([out[3],inc[3],wrong[3],wrong_corridor[3]], [[3],[4],[0],[2]])
        self.assertEqual(len(m),2)
        self.assertGreater(len(paths[3]),20)
        self.assertGreater(len(paths[4]),20)
        self.assertAlmostEqual(paths[3][0][1]/10000,22.5413178,6)
        self.assertAlmostEqual(paths[4][-1][1]/10000,22.5413178,6)
        from rail_national_path_backfill import _packed_distance
        # Historical snapshot 2026-12-18 20:00:48 Beijing.
        parts = list(zip(paths[3], paths[3][1:]))
        lengths = [_packed_distance(a,b) for a,b in parts]
        offset = sum(lengths) * (72048 - 71940) / (72420 - 71940)
        for (a,b), length in zip(parts,lengths):
            if offset < length:
                frac = offset / length
                location = [(x+(y-x)*frac)/10000 for x,y in zip(a,b)]
                break
            offset -= length
        self.assertAlmostEqual(location[0],114.05006576,6)
        self.assertAlmostEqual(location[1],22.55910411,6)

    def test_fill_only_audited_direction_preserve_other_legs_and_existing_geometry(self):
        rail = Path(__file__).resolve().parent.parent / "public" / "rail-network"
        stations = [("NZQ", "福田"), ("IOQ", "深圳北"), ("DNA", "东莞南"),
                    ("DAQ", "常平"), ("RTQ", "东莞"), ("XWQ", "广州新塘"), ("GGQ", "广州东")]
        stops = [[0,60360,60360],[1,60840,61200],[2,62280,62340],[3,63060,63180],
                 [4,63780,63900],[5,64680,64800],[6,65700,65700]]
        incoming = ["D7596", 1, stops, [], "6i000D75960A"]
        reverse = ["D7595", 1, [[x[0],stops[i][1],stops[i][2]] for i,x in enumerate(stops[::-1])], []]
        other = ["D1", 1, stops[2:4], []]
        gtfs = ["D2", 1, stops, [-1,-1,0,-1,-1,-1]]
        snapshot_paths = [[[10,20],[30,40]]]
        meta = feed.append_inferred_paths([incoming,reverse,other,gtfs], stations, snapshot_paths, rail)
        self.assertEqual(incoming[3], [-1,-1,1,-1,-1,-1])
        self.assertEqual(reverse[3], [])
        self.assertEqual(other[3], [])
        self.assertEqual(gtfs[3][2], 0)
        self.assertEqual(meta["1"]["source"], "osm-inferred")
        self.assertEqual(snapshot_paths[1][0], [1140637.144, 228480.613])
        self.assertEqual(snapshot_paths[1][-1], [1140004.763, 229869.543])
        self.assertIn([1140788.269, 228645.166], snapshot_paths[1]) # Tangxia north junction
        self.assertGreater(len(snapshot_paths[1]), 190)
        with tempfile.TemporaryDirectory() as directory:
            unchanged = ["D7596", 1, stops, []]
            self.assertEqual(feed.append_inferred_paths([unchanged], stations, [], Path(directory)), {})
            self.assertEqual(unchanged[3], [])

    def test_passenger_prefixes_include_both_reforms_not_freight(self):
        for code in ("N123", "V123", "X123", "G123", "D123", "C123", "T123", "K123", "Z123", "Y123", "S123", "1234"):
            with self.subTest(code=code):
                self.assertIsNotNone(feed.CODE.fullmatch(code))
        for code in ("B123", "DH123", "G123/4", "X12345"):
            self.assertIsNone(feed.CODE.fullmatch(code))

    def test_roster_preserves_dated_public_code_and_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            payload = {"status": True, "data": [
                {"train_no": f"id{index}", "station_train_code": f"V{index + 1}(甲-乙)"}
                for index in range(4000)
            ]}
            Path(directory, "2026-11-25.json").write_text(json.dumps(payload), encoding="utf-8")
            self.assertEqual(feed.official_roster(Path(directory), date(2026, 11, 25))["id0"], {"V1"})

    def test_transition_does_not_relabel_old_schedule_even_with_same_id(self):
        days = [date(2026, 11, 24), date(2026, 11, 25)]
        rosters = [{"same-id": {"K123"}}, {"same-id": {"V123"}}]
        self.assertEqual(feed.verified_mask("same-id", "K123", 3, days, rosters, days[1]), 1)
        self.assertEqual(feed.verified_mask("same-id", "V123", 3, days, rosters, days[1]), 2)

    def test_gtfs_future_service_requires_both_calendar_and_dated_roster(self):
        days = [date(2026, 12, 8), date(2026, 12, 26)]
        rosters = [{}, {"new-id": {"X123"}}]
        self.assertEqual(feed.verified_mask("new-id", "X123", 3, days, rosters, days[0]), 2)
        self.assertEqual(feed.verified_mask("new-id", "X123", 1, days, rosters, days[0]), 0)
        self.assertEqual(feed.verified_mask("new-id", "X123", 3, days, [None, None], days[0]), 0)

    def test_only_historical_dates_may_fall_back_to_calendar(self):
        days = [date(2026, 11, 24), date(2026, 11, 25), date(2026, 11, 26)]
        self.assertEqual(feed.verified_mask("id", "V123", 7, days, [None] * 3, days[1]), 1)

    def test_new_services_are_discovered_without_inventing_missing_timetables(self):
        today = date(2026, 12, 8)
        tables = {
            "feed_info": [{"feed_version": "20261124", "feed_start_date": "20261109", "feed_end_date": "20270213"}],
            "calendar_dates": [{"service_id": "daily", "date": "20261208", "exception_type": "1"}],
            "stops": [{"stop_id": str(index), "stop_name": str(index), "stop_lon": "110", "stop_lat": "30"} for index in range(2500)],
            "trips": [{"trip_id": str(index), "trip_short_name": f"V{index + 1}", "service_id": "daily", "shape_id": ""} for index in range(6500)],
            "stop_times": [{"trip_id": str(index), "stop_id": str(stop), "stop_sequence": str(stop), "arrival_time": clock, "departure_time": clock}
                           for index in range(6500) for stop, clock in ((0, "01:00:00"), (1, "02:00:00"))],
            "shapes": [],
        }
        roster = {str(index): {f"V{index + 1}"} for index in range(6500)}
        roster["missing"] = {"N9999"}
        with patch.object(feed, "rows", side_effect=lambda archive, name: iter(tables[name])), patch.object(feed, "official_roster", return_value=roster):
            result = feed.compile_feed(None, Path("unused"), today, "fixture")
        self.assertEqual(len(result["trains"]), 6500)
        self.assertEqual(result["trains"][0][0:2], ["V1", 16])
        self.assertEqual(result["rosterCoverage"][4]["missingTimetableCount"], 1)
        self.assertEqual(result["rosterCoverage"][4]["missingTimetableSample"], ["N9999"])
        self.assertEqual(result["freshness"]["feedAgeDays"], 14)
        self.assertTrue(result["freshness"]["feedOlderThanTwoDays"])
        fetcher = unittest.mock.Mock(return_value={"status": True, "data": {"data": [
            {"station_no": "01", "station_name": "0", "station_train_code": "N9999", "arrive_day_diff": "0", "arrive_time": "----", "start_time": "03:00"},
            {"station_no": "02", "station_name": "1", "station_train_code": "N9999", "arrive_day_diff": "0", "arrive_time": "04:00", "start_time": "----"},
        ]}})
        with patch.object(feed, "rows", side_effect=lambda archive, name: iter(tables[name])), patch.object(feed, "official_roster", return_value=roster), patch.object(feed, "official_routes", return_value={("missing", "N9999"): ("0", "1")}), patch.object(feed.time, "sleep"):
            enriched = feed.compile_feed(None, Path("unused"), today, "fixture", fetcher, 1)
        fetcher.assert_called_once_with(today, "missing")
        self.assertEqual(enriched["trains"][-1], ["N9999", 16, [[0, 10800, 10800], [1, 14400, 14400]], [], "missing"])
        self.assertEqual(enriched["days"][4][1], 6501)
        self.assertEqual(enriched["rosterCoverage"][4]["missingTimetableCount"], 0)
        self.assertEqual(enriched["officialSupplement"]["added"], 1)

    def test_future_feed_or_expired_validity_cannot_publish(self):
        today = date(2026, 12, 8)
        for info in ({"feed_version": "2026-12-09"}, {"feed_version": "2026-12-08", "feed_end_date": "20261207"}):
            with self.subTest(info=info), patch.object(feed, "rows", return_value=iter([info])):
                with self.assertRaisesRegex(ValueError, "freshness|validity"):
                    feed.compile_feed(None, Path("unused"), today, "fixture")

    def test_official_supplement_parses_overnight_stops_without_copying_old_times(self):
        payload = {"status": True, "data": {"data": [
            {"station_no": "01", "station_name": "甲", "station_train_code": "V123", "arrive_day_diff": "0", "arrive_time": "----", "start_time": "23:00"},
            {"station_no": "03", "station_name": "乙", "station_train_code": "V123", "arrive_day_diff": "1", "arrive_time": "01:00", "start_time": "----"},
        ]}}
        self.assertEqual(feed.official_stops(payload, "V123", ("甲", "乙"), {"甲": 0, "乙": 1}), [[0, 82800, 82800], [1, 90000, 90000]])
        for code, route, stations in (("N123", ("甲", "乙"), {"甲": 0, "乙": 1}), ("V123", ("乙", "甲"), {"甲": 0, "乙": 1}), ("V123", ("甲", "乙"), {"甲": 0})):
            with self.subTest(code=code, route=route, stations=stations), self.assertRaises(ValueError):
                feed.official_stops(payload, code, route, stations)

    def test_missing_new_service_gets_its_own_dated_timetable_with_bounded_requests(self):
        days = [date(2026, 11, 24), date(2026, 11, 25), date(2026, 11, 26)]
        rosters = [{"id": {"K123"}}, {"new": {"V123"}}, {"future": {"X123"}}]
        trains = [["K123", 1, [[0, 82800, 82800], [1, 90000, 90000]], [], "id"]]
        fetcher = unittest.mock.Mock(return_value={"status": True, "data": {"data": [
            {"station_no": "01", "station_name": "甲", "station_train_code": "V123", "arrive_day_diff": "0", "start_time": "23:00", "arrive_time": "----"},
            {"station_no": "02", "station_name": "乙", "station_train_code": "V123", "arrive_day_diff": "1", "arrive_time": "01:00", "start_time": "----"},
        ]}})
        routes = {("new", "V123"): ("甲", "乙"), ("future", "X123"): ("甲", "乙")}
        with patch.object(feed, "official_routes", return_value=routes):
            report = feed.supplement_trains(trains, days, rosters, [["A", "甲", 110, 30], ["B", "乙", 111, 30]], Path("unused"), days[1], fetcher, 1)
        fetcher.assert_called_once_with(days[1], "new")
        self.assertEqual(trains[1], ["V123", 2, [[0, 82800, 82800], [1, 90000, 90000]], [], "new"])
        self.assertEqual(report["added"], 1)
        self.assertEqual(report["attempted"], 1)

    def test_throttling_stops_supplement_without_alternative_queries(self):
        today = date(2026, 12, 8)
        fetcher = unittest.mock.Mock(side_effect=HTTPError("https://kyfw.12306.cn", 429, "busy", {}, None))
        routes = {("new", "V123"): ("甲", "乙"), ("next", "N123"): ("甲", "乙")}
        with patch.object(feed, "official_routes", return_value=routes):
            report = feed.supplement_trains([], [today], [{"new": {"V123"}, "next": {"N123"}}], [], Path("unused"), today, fetcher, 60)
        self.assertEqual(report["attempted"], 1)
        self.assertEqual(report["failed"], 1)
        self.assertEqual(report["added"], 0)
        self.assertEqual(fetcher.call_count, 1)

    def test_malformed_official_payloads_are_rejected(self):
        for payload in (None, {}, {"status": True, "data": None}, {"status": True, "data": {"data": [None, None]}}):
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                feed.official_stops(payload, "V123", ("甲", "乙"), {})

    def test_current_day_requires_roster_even_with_recent_feed(self):
        with patch.object(feed, "rows", return_value=iter([{"feed_version": "2026-12-08"}])), patch.object(feed, "official_roster", return_value=None):
            with self.assertRaisesRegex(ValueError, "current origin date"):
                feed.compile_feed(None, Path("unused"), date(2026, 12, 8), "fixture")

    def test_disabled_supplement_performs_no_requests(self):
        fetcher = unittest.mock.Mock()
        today = date(2026, 12, 8)
        report = feed.supplement_trains([], [today], [{"new": {"V123"}}], [], Path("unused"), today, fetcher, 0)
        fetcher.assert_not_called()
        self.assertEqual(report["attempted"], 0)

    def test_cli_caps_official_requests_and_keeps_schema_one(self):
        snapshot = {"schema": 1, "trains": [["G1",1,[[0,0,0],[1,60,60]],[0],"id"]], "paths": [[[1,2],[3,4]]], "days": [["2026-12-08",1,1]], "officialSupplement": {}, "rosterCoverage": []}
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory, "snapshot.json")
            for requested, expected in (("500", 120), ("-1", 0), ("60", 60)):
                arguments = ["build-rail-national.py", "--feed", "fixture.zip", "--feed-url", "fixture", "--rosters", directory, "--today", "2026-12-08", "--official-limit", requested, "--out", str(output)]
                with self.subTest(requested=requested), patch("sys.argv", arguments), patch.object(feed, "ZipFile"), patch.object(feed, "compile_feed", return_value=snapshot) as compiler, patch("builtins.print"):
                    feed.main()
                self.assertEqual(compiler.call_args.args[-2], expected)
                self.assertEqual(compiler.call_args.args[2], date(2026, 12, 8))
                self.assertEqual(json.loads(output.read_text(encoding="utf-8"))["schema"], 1)

    def test_workflow_runs_units_and_pins_date_with_bounded_supplement(self):
        workflow = (Path(__file__).parents[1] / ".github/workflows/update-rail-national.yml").read_text(encoding="utf-8")
        self.assertIn("python -m unittest discover -s scripts -p test_build_rail_national.py", workflow)
        self.assertIn('--today "$today" --official-limit 60', workflow)
        self.assertIn('date -d "$today $offset days"', workflow)
        self.assertIn("cron: '23 0,6,12,18 * * *'", workflow)

    def test_reuse_exact_official_service_accumulates_beyond_first_request_limit(self):
        today = date(2026, 12, 8)
        stations = [["B", "乙", 111, 30], ["A", "甲", 110, 30]]
        previous = {"schema": 1, "days": [["2026-12-08", 1, 2]],
                    "stations": list(reversed(stations)), "trains": [["V123", 1, [[0, 10800, 10800], [1, 14400, 14400]], [], "new"]],
                    "officialSupplement": {"services": [{"date": "2026-12-08", "code": "V123", "trainNo": "new"}]}}
        roster = {"new": {"V123"}, "next": {"N123"}}
        routes = {("new", "V123"): ("甲", "乙"), ("next", "N123"): ("甲", "乙")}
        fetcher = unittest.mock.Mock(return_value={"status": True, "data": {"data": [
            {"station_no": "01", "station_name": "甲", "station_train_code": "N123", "arrive_day_diff": "0", "arrive_time": "----", "start_time": "05:00"},
            {"station_no": "02", "station_name": "乙", "station_train_code": "N123", "arrive_day_diff": "0", "arrive_time": "06:00", "start_time": "----"},
        ]}})
        trains = []
        with patch.object(feed, "official_routes", return_value=routes), patch.object(feed.time, "sleep"):
            report = feed.supplement_trains(trains, [today], [roster], stations, Path("unused"), today, fetcher, 1, previous)
        fetcher.assert_called_once_with(today, "next")
        self.assertEqual(report["reused"], 1)
        self.assertEqual(report["added"], 1)
        self.assertEqual(len(report["services"]), 2)
        self.assertEqual(trains[0][2], [[1, 10800, 10800], [0, 14400, 14400]])

    def test_previous_service_cannot_cross_dates_or_changed_identity(self):
        today = date(2026, 12, 8)
        stations = [["A", "甲", 110, 30], ["B", "乙", 111, 30]]
        for service_day, code, train_id in (("2026-12-09", "V123", "new"), ("2026-12-08", "K123", "new"), ("2026-12-08", "V123", "old")):
            previous = {"schema": 1, "days": [[service_day, 1, 1]], "stations": stations,
                        "trains": [[code, 1, [[0, 10800, 10800], [1, 14400, 14400]], [], train_id]],
                        "officialSupplement": {"services": [{"date": service_day, "code": code, "trainNo": train_id}]}}
            with self.subTest(day=service_day, code=code, train_id=train_id), patch.object(feed, "official_routes", return_value={("new", "V123"): ("甲", "乙")}):
                trains = []
                report = feed.supplement_trains(trains, [today], [{"new": {"V123"}}], stations, Path("unused"), today, None, 0, previous)
                self.assertEqual(report["reused"], 0)
                self.assertEqual(trains, [])

    def test_new_prefixes_and_untried_services_are_prioritized(self):
        today = date(2026, 12, 8)
        previous = {"schema": 1, "officialSupplement": {"attemptedServices": [{"date": "2026-12-08", "trainNo": "aaa", "code": "V123"}]}}
        roster = {"aaa": {"V123"}, "bbb": {"G123"}, "zzz": {"N123"}}
        routes = {(train_id, code): ("甲", "乙") for train_id, codes in roster.items() for code in codes}
        fetcher = unittest.mock.Mock(return_value={})
        with patch.object(feed, "official_routes", return_value=routes), patch.object(feed.time, "sleep"):
            feed.supplement_trains([], [today], [roster], [], Path("unused"), today, fetcher, 1, previous)
        fetcher.assert_called_once_with(today, "zzz")


if __name__ == "__main__":
    unittest.main()
