import hashlib
import json
import runpy
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

builder = runpy.run_path(str(Path(__file__).with_name("build-national-rail-overview.py")))
collect = builder["collect_classes"]
Registry = builder["OperatingSpeedRegistry"]

class RailNetworkColorTests(unittest.TestCase):
    def make(self, root, **extra):
        version = "20261004-v1"

        def asset(name, **data):
            path = root / (name + ".json")
            raw = json.dumps(dict(data, version=version)).encode()
            path.write_bytes(raw)
            return dict(file=path.name, sha256=hashlib.sha256(raw).hexdigest(), bytes=len(raw))

        geometry = dict(asset("geometry", first=0, lines=[[[110, 30], [111, 31]]] * 5,
                              osmWays=[10, 10, 11, 12, 13]), count=5)
        edges = dict(asset("edges", first=0, edges=[[1,2,100,speed,flags] for speed, flags in
                                                  ((350, 0), (60, 1), (350, 0), (250, 1), (400, 2))]), count=5)
        return dict(version=version, counts=dict(edges=5), graph=asset("graph", edgeFiles=[edges]), geometry=[geometry],
                    **(dict(lineIdentity=asset("identity", schema=1, ways=extra["ways"])) if "ways" in extra else {}))

    def test_legacy_geometry_only_uses_verified_way_ids(self):
        registry = Registry(dict(schema=1, lines=[
            dict(id="ng", name="南广铁路", maxOperatingSpeedKmh=250, sourceUrl="https://example.com", wayIds=[10,13])
        ]))
        with tempfile.TemporaryDirectory() as tmp, patch.dict(collect.__globals__, ROOT=Path(tmp)):
            classes, audit = collect(self.make(Path(tmp)), registry)
        self.assertEqual(classes, [6,6,0,0,0])
        self.assertEqual(audit["lines"]["ng"]["edges"], 2)
        self.assertEqual(audit["match"]["unmatched"]["edges"], 2)
        self.assertFalse(audit["hasLineIdentity"])

    def test_new_source_matches_exact_infrastructure_relation_not_edge_speed(self):
        registry = Registry(dict(schema=1, lines=[
            dict(id="ng", name="南广铁路", maxOperatingSpeedKmh=250, sourceUrl="https://example.com", aliases=["南广线"]),
            dict(id="gsh", name="广深港高铁", maxOperatingSpeedKmh=350, sourceUrl="https://example.com", relationIds=[88]),
        ]))
        ways = [[10, ["南广线"], [], []], [11, ["南广线联络线"], [], []], [12, [], [], [88]]]
        with tempfile.TemporaryDirectory() as tmp, patch.dict(collect.__globals__, ROOT=Path(tmp)):
            classes, audit = collect(self.make(Path(tmp), ways=ways), registry)
        self.assertEqual(classes, [6,6,0,9,0])
        self.assertEqual(audit["match"]["relationId"]["edges"], 1)
        self.assertIn(("南广线联络线", 1), audit["topUnresolvedWayNames"])
