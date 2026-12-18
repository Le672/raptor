import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("rail_overview", Path(__file__).with_name("build-national-rail-overview.py"))
overview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(overview)


class RailSpeedClasses(unittest.TestCase):
    def test_thresholds_and_unverified_tracks(self):
        expected = {0: 0, 1: 1, 79: 1, 80: 2, 119: 2, 120: 3, 159: 3,
                    160: 4, 199: 4, 200: 5, 249: 5, 250: 6, 309: 6,
                    310: 7, 349: 7, 350: 8, 399: 8, 400: 9, 450: 9}
        for speed, category in expected.items():
            with self.subTest(speed=speed):
                self.assertEqual(overview.classify_track([0, 1, 100, speed, 0]), category)
        self.assertEqual(overview.classify_track([0, 1, 100, 0, 1]), 10)
        self.assertEqual(overview.classify_track([0, 1, 100, 400, 3]), 0)
        self.assertEqual(overview.classify_track([0, 1, 100, 225, 1]), 5)
