import unittest
from unittest.mock import patch

from rail_national_corridor import backfill_supported_corridors, choose_supported_route, discovery_prior

class CorridorRouteTest(unittest.TestCase):
    def setUp(self):
        self.nodes = [(0,0),(5000,60),(10000,0),(5000,155),(5000,62)]
        self.prior = [(0,0),(10000,0)]

    def test_connected_bend_replaces_chord(self):
        edges = [(0,1,[(0,0),(5000,60)]),(1,2,[(5000,60),(10000,0)])]
        geometry, reason = choose_supported_route(self.prior, self.nodes, edges, [0], [2])
        self.assertEqual(reason,"corrected")
        self.assertEqual(geometry,[self.nodes[i] for i in (0,1,2)])

    def test_alternate_corridor_is_not_guessed_and_disconnected_fails_closed(self):
        edges = [(0,1,[self.nodes[0],self.nodes[1]]),(1,2,[self.nodes[1],self.nodes[2]]),
                 (0,3,[self.nodes[0],self.nodes[3]]),(3,2,[self.nodes[3],self.nodes[2]])]
        self.assertEqual(choose_supported_route(self.prior,self.nodes,edges,[0],[2]), (None,"ambiguous"))
        self.assertEqual(choose_supported_route(self.prior,self.nodes,edges[:1],[0],[2]), (None,"disconnected"))

    def test_parallel_track_is_the_same_corridor_not_an_alternate_route(self):
        edges = [(0,1,[self.nodes[0],self.nodes[1]]),(1,2,[self.nodes[1],self.nodes[2]]),
                 (0,4,[self.nodes[0],self.nodes[4]]),(4,2,[self.nodes[4],self.nodes[2]])]
        self.assertEqual(choose_supported_route(self.prior,self.nodes,edges,[0],[2])[1],"corrected")

    def test_dense_native_path_is_discovered_and_protected_graph_is_not_reprocessed(self):
        native = [[1100000+i,300000] for i in range(0,1001,50)]
        tracks = [[1100000,300000],[1100500,300008],[1101000,300000]]
        trains = [["G1",1,[[0,0,0],[1,240,240]],[0]],
                  ["G2",1,[[0,0,0],[1,240,240]],[1]]]
        class Graph:
            version = "demo"
            stations = {"AAA": {"name":"甲", "candidates":[0]},
                        "BBB": {"name":"乙", "candidates":[2]}}
            nodes = [[x/10000,y/10000] for x,y in tracks]
            def local_edges(self,*args):
                project = args[-2]
                a,b,c = [project(p) for p in self.nodes]
                return [(0,1,[a,b]),(1,2,[b,c])]
        paths=[native,native]
        with patch("rail_national_corridor.BuildGraph", return_value=Graph()):
            meta, report = backfill_supported_corridors(trains,[["AAA","甲"],["BBB","乙"]],paths,None,
                                                         protected_path_ids={"1":{"source":"osm-inferred"}})
        self.assertEqual(report["corrected"],1)
        self.assertEqual(trains[0][3],[2])
        self.assertEqual(trains[1][3],[1])
        self.assertEqual(report["graph_paths_preserved"],1)
        self.assertEqual(paths[0],native)
        self.assertEqual(list(meta),["2"])

    def test_discovery_projection_does_not_rewrite_the_fine_source(self):
        fine=[(float(i), float(i%2)) for i in range(30)]
        self.assertEqual(discovery_prior(fine),[fine[0],fine[-1]])
        self.assertEqual(len(fine),30)

    def test_dense_native_futian_requires_disagreement_at_multiple_locations(self):
        from pathlib import Path
        from rail_national_path_backfill import (FUTIAN_CORRIDORS, limit_to_futian_platform,
                                                 load_corridor, _matches_coarse_corridor)
        pair, anchors, edges = FUTIAN_CORRIDORS[1]
        line = limit_to_futian_platform(load_corridor(
            Path(__file__).resolve().parent.parent / "public" / "rail-network",
            pair, anchors, edges, (8400,10000)), True)
        old = [[1140240,226118],[1140467,225896],[1140486,225774],
               [1140487,225658],[1140510,225588],[1140511,225417]]
        dense = [[a[0]+(b[0]-a[0])*i/10,a[1]+(b[1]-a[1])*i/10]
                 for a,b in zip(old,old[1:]) for i in range(10)]+[old[-1]]
        self.assertTrue(_matches_coarse_corridor(dense,line))
        self.assertFalse(_matches_coarse_corridor(line,line))

    def test_bounded_distance_preserves_exact_threshold_on_diagonal_boundary(self):
        from rail_national_corridor import bounded_distances, distance_to_path
        line=[(-450.5,-300.75),(1100.25,996.45),(1945.3,1800.19)]
        query=bounded_distances(line,45)
        for x in range(-455,1947,17):
            y=round((x+450.5)*1297.2/1550.75-300.75)
            for dy in (-80,-45,0,45,80):
                pt=(x,y+dy)
                expected=distance_to_path(pt,line)
                self.assertEqual(query(pt)<=45,expected<=45)
                if expected<=45:
                    self.assertAlmostEqual(query(pt),expected,places=7)
