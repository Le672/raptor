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
    def test_portal_publish_never_downloads_a_new_geofabrik_extract(self):
        workflows = pathlib.Path(__file__).resolve().parents[1] / ".github/workflows"
        site = (workflows / "deploy.yml").read_text(encoding="utf-8")
        self.assertIn("refresh-rail-map.sh restore", site)
        self.assertNotIn("refresh-rail-map.sh generate", site)
        self.assertNotIn("RAIL_MAP_REFRESH", site)
        self.assertIn("types: [rail-map-ready]", site)
        self.assertIn("group: portal-production", site)

    def test_map_release_only_dispatches_after_verified_archive(self):
        workflows = pathlib.Path(__file__).resolve().parents[1] / ".github/workflows"
        data = (workflows / "update-rail-map.yml").read_text(encoding="utf-8")
        self.assertIn("group: rail-map-data", data)
        self.assertNotIn("pages deploy", data)
        self.assertNotIn("CLOUDFLARE_API_TOKEN", data)
        self.assertIn("steps.rail-map.outputs.generated == 'true'", data)
        self.assertLess(data.index("refresh-rail-map.sh generate"), data.index("refresh-rail-map.sh publish"))
        self.assertLess(data.index("refresh-rail-map.sh publish"), data.index("event_type=rail-map-ready"))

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
