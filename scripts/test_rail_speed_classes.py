import unittest
import json
from pathlib import Path
from datetime import date
from rail_line_operating_speeds import OperatingSpeedRegistry, speed_class, way_identity

def entry(identity, speed, **more):
    return dict(id=identity, name=identity, maxOperatingSpeedKmh=speed,
                sourceUrl="https://example.com/official", **more)

class RailLineSpeedTests(unittest.TestCase):
    def test_registry_resolves_both_example_corridors_to_distinct_speeds(self):
        root = Path(__file__).resolve().parent.parent
        payload = json.loads((root / "src/data/rail-line-operating-speeds.json").read_text(encoding="utf-8"))
        registry = OperatingSpeedRegistry(payload, as_of=date(2026, 12, 18))
        south = registry.resolve(631439369, 0)[0]
        coast = registry.resolve(444758134, 0)[0]
        self.assertEqual((south, coast), ("nanguang", "guangshengang"))
        self.assertEqual([registry.lines[key]["maxOperatingSpeedKmh"] for key in (south, coast)], [250, 300])
        self.assertEqual(registry.resolve(444758134, 2), (None, "excluded"))

    def test_thresholds(self):
        for speed, expected in ((None, 0),(79,1),(80,2),(120,3),(160,4),(200,5),(250,6),(299,6),(300,7),(309,7),(310,8),(350,9),(400,10)):
            self.assertEqual(speed_class(speed), expected)

    def test_whole_line_membership_never_uses_segment_speed_or_proximity(self):
        reg = OperatingSpeedRegistry(dict(schema=1, lines=[
            entry("南广铁路", 250, aliases=["南广线"], wayIds=[10]),
            entry("广深港高铁", 350, relationIds=[103]),
        ]))
        self.assertEqual(reg.resolve(10, 0), ("南广铁路", "wayId"))
        self.assertEqual(reg.resolve(11, 1, (["南广线"], [], [])), ("南广铁路", "exactName"))
        self.assertEqual(reg.resolve(12, 0, (["广深港高铁"], [], [103])), ("广深港高铁", "relationId"))
        self.assertEqual(reg.resolve(13, 1, (["南广线联络线"], [], [])), (None, "unmatched"))
        self.assertEqual(reg.resolve(14, 1), (None, "unmatched"))
        self.assertEqual(reg.resolve(10, 2), (None, "excluded"))
        self.assertEqual(reg.resolve(10, 0, (["广深港高铁"], [], [103])), (None, "ambiguous"))

    def test_ambiguous_exact_matches_and_conflicting_registry_values(self):
        reg = OperatingSpeedRegistry(dict(schema=1, lines=[
            entry("线路甲", 250, aliases=["同名"]),
            entry("线路乙", 350, aliases=["同名"], refs=["中国铁路线路乙"]),
            entry("线路丙", 300, status="disputed"),
        ]))
        self.assertEqual(reg.resolve(2, 0, (["同名"], [], [])), (None, "ambiguous"))
        self.assertEqual(reg.resolve(3, 0, ([], ["中国铁路线路乙"], [])), ("线路乙", "exactRef"))
        self.assertEqual(reg.resolve(4, 0, (["线路丙"], [], [])), (None, "unverified"))

    def test_generic_way_alt_name_and_common_ref_are_not_automatically_expanded(self):
        self.assertEqual(way_identity({"name": "甲线", "alt_name": "乙线", "ref": "C1;C2"}),
                         (["甲线"], ["C1;C2"]))

    def test_future_published_speed_is_not_yet_an_operating_speed(self):
        line = entry("future", 350, wayIds=[25], effectiveDate="2030-07-01")
        fixture = dict(schema=1, lines=[line])
        self.assertEqual(OperatingSpeedRegistry(fixture, as_of=date(2030, 6, 30)).resolve(25, 0), (None, "unverified"))
        self.assertEqual(OperatingSpeedRegistry(fixture, as_of=date(2030, 7, 1)).resolve(25, 0), ("future", "wayId"))
