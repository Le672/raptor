import unittest
from rail_missing_geometry import apply_verified_route_crossovers, verified_current_route_crossovers, route_jobs, route_points

class RouteOnlyCrossoverTests(unittest.TestCase):
    def setUp(self):
        self.nodes=[(119.0,25.0),(119.001,25.0),(119.001,25.001),(119.002,25.001),(119.003,25.0)]
        self.edges=[(0,1,101,200,1),(1,2,111,0,2),(2,3,101,200,1),(1,4,200,0,2)]
        self.geometry=[[self.nodes[a],self.nodes[b]] for a,b,*_ in self.edges]
        self.ways={1:12345,3:99999}
        self.approved={1:12345}

    def test_only_verified_crossover_makes_mainline_route_connected(self):
        self.assertEqual(list(route_jobs(self.nodes,self.edges,[([0],[3],1000,1)])),[([],[])])
        fixed=apply_verified_route_crossovers(self.nodes,self.edges,self.geometry,self.ways,self.approved)
        self.assertEqual(fixed[:1],self.edges[:1])
        self.assertEqual(fixed[1],(1,2,111,0,0))
        self.assertEqual(fixed[2:],self.edges[2:])
        self.assertEqual(self.edges[1][4],2)
        path,_=list(route_jobs(self.nodes,fixed,[([0],[3],1000,1)]))[0]
        self.assertEqual(path,[0,1,2])
        self.assertEqual(route_points(path,fixed,self.nodes,self.geometry.__getitem__,{0},{3}),[self.nodes[i] for i in (0,1,2,3)])

    def test_fails_closed_when_way_or_geometry_disagrees(self):
        self.assertEqual(apply_verified_route_crossovers(self.nodes,self.edges,self.geometry,{1:0},self.approved),self.edges)
        bad=[*self.geometry];bad[1]=[self.nodes[1],self.nodes[4]]
        self.assertEqual(apply_verified_route_crossovers(self.nodes,self.edges,bad,self.ways,self.approved),self.edges)

    def test_rejects_dead_end_and_other_service_flags(self):
        self.assertEqual(apply_verified_route_crossovers(self.nodes,self.edges,self.geometry,self.ways,{3:99999}),self.edges)
        bad=[*self.edges];bad[1]=(1,2,111,0,6)
        self.assertEqual(apply_verified_route_crossovers(self.nodes,bad,self.geometry,self.ways,self.approved),bad)

    def test_unknown_graph_version_never_enables_legacy_crossovers(self):
        class Graph: version='different-version'
        self.assertEqual(verified_current_route_crossovers(Graph(),self.geometry),{})

class NarrowCrossoverSelectionTests(unittest.TestCase):
    def test_exact_pair_profile_and_both_fingerprints_required(self):
        from unittest.mock import patch
        import rail_missing_geometry as m
        key=(("YTS","永泰"),("HNS","惠安"),1)
        original=([0],[0]); replacement=([1],[1]); edges=[(0,1,14000,200,1),(0,1,1000,0,2)]; overlay=[edges[0],(0,1,1000,0,0)]
        approved={key:(m.route_fingerprint(original[0]),m.route_fingerprint(replacement[0]))}
        with patch.object(m,'ROUTE_CROSSOVER_CORRIDORS',approved), patch.object(m,'ROUTE_CROSSOVER_WAYS',{1:123}), patch.object(m,'route_points',return_value=[(0,0),(1,1)]), patch.object(m,'distinct_alternate',return_value=False):
            self.assertEqual(m.select_verified_crossover(key,original,replacement,edges,overlay,[],None,{0},{1}),(replacement,overlay))
            for wrong in ((("YTS","永泰"),("PTS","莆田"),1),(("YTS","永泰"),("HNS","惠安"),2),(("YTS","永泰"),("HNS","另一个惠安"),1)):
                self.assertEqual(m.select_verified_crossover(wrong,original,replacement,edges,overlay,[],None,{0},{1}),(original,edges))
            self.assertEqual(m.select_verified_crossover(key,original,([1,0],[1,0]),edges,overlay,[],None,{0},{1}),(original,edges))
        with patch.object(m,'ROUTE_CROSSOVER_CORRIDORS',approved),patch.object(m,'ROUTE_CROSSOVER_WAYS',{1:123}),patch.object(m,'route_points',return_value=[(0,0),(1,1)]),patch.object(m,'distinct_alternate',side_effect=[False,True]):
            self.assertEqual(m.select_verified_crossover(key,original,replacement,edges,overlay,[],None,{0},{1}),(original,edges))
