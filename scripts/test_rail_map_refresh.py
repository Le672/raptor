"""Focused tests for snapshot publication gates."""
import importlib.util
import io
import pathlib
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('refresh', pathlib.Path(__file__).with_name('rail-map-release.py'))
refresh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(refresh)


class PublicationGates(unittest.TestCase):
    def test_regressed_source_date_is_rejected_even_if_other_sources_advance(self):
        old = {'china': '2026-10-04T20:20:21Z', 'taiwan': '2026-10-03T20:20:50Z'}
        self.assertFalse(refresh.newer_sources(old, dict(old)))
        self.assertTrue(refresh.newer_sources(old, {**old, 'china': '2026-10-05T20:20:21Z'}))
        with self.assertRaises(ValueError):
            refresh.newer_sources(old, {'china': '2026-10-05T20:20:21Z', 'taiwan': '2026-10-02T20:20:50Z'})

    def test_archive_cannot_overwrite_application_source_or_escape_checkout(self):
        for hostile_path in ('../outside.js', 'src/lib/rail-network.ts', 'public/rail-network/20261004-v1/../../test.js'):
            with self.subTest(hostile_path=hostile_path), tempfile.TemporaryDirectory() as d:
                base = pathlib.Path(d)
                archive = base / 'rail-map.tar.gz'
                with tarfile.open(archive, 'w:gz') as tar:
                    member = tarfile.TarInfo(hostile_path)
                    member.size = 1
                    tar.addfile(member, io.BytesIO(b'x'))
                with self.assertRaises(ValueError):
                    refresh.unpack(archive, base / 'out', '20261209-v1')
                self.assertFalse((base / 'src').exists())

    def test_route_without_real_connectivity_is_rejected(self):
        stations = {'AAA': {'candidates': [0]}, 'BBB': {'candidates': [2]}}
        refresh.check_routes(3, [[0,1,1,0,0],[1,2,1,0,0]], stations, [('AAA','BBB')])
        with self.assertRaises(ValueError):
            refresh.check_routes(3, [[0,1,1,0,0],[1,2,1,0,8]], stations, [('AAA','BBB')])
