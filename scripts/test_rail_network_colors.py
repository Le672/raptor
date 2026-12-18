import runpy
import unittest
from pathlib import Path

builder = runpy.run_path(str(Path(__file__).with_name("build-national-rail-overview.py")))


class RailNetworkColorTests(unittest.TestCase):
    def test_uses_only_explicit_track_metadata(self):
        classify = builder["classify_track"]
        for speed, flags, expected in ((0, 0, 0), (160, 0, 4), (249, 0, 5),
                                       (250, 0, 6), (350, 1, 8), (0, 1, 10), (160, 3, 0)):
            with self.subTest(speed=speed, flags=flags):
                self.assertEqual(classify([1, 2, 100, speed, flags]), expected)
