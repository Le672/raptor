import unittest
from types import SimpleNamespace
from rail_missing_geometry import split_verified_station_vertices,verified_interior_projection
import rail_zhongkai_passenger_platforms as z

class ExactZhongkaiPlatformOverlay(unittest.TestCase):
    def test_two_platforms_only_in_local_overlay_and_never_joined(self):
        p=[114.26184,23.02942]; station=['ZKA','仲恺',*p]
        nodes=[(114.260,23.0291),(114.264,23.0291),(114.260,23.0294),(114.264,23.0294),(114.260,23.0295),(114.264,23.0295),(114.260,23.0298),(114.264,23.0298)]
        edges=[(0,1,400,300,1),(2,3,400,0,3),(0,2,30,0,3),(6,7,400,300,1),(4,5,400,0,3),(6,4,30,0,3),(2,4,10,0,3)];lines=[[nodes[e[0]],nodes[e[1]]] for e in edges];q=[]
        for e in (1,4):
            d,t,c=verified_interior_projection(p,*lines[e]);q.append((d,e,0,t,c))
        scope={'station':station,'edgeRecords':{i:list(edges[i]) for i in (1,2,4,5)},'projections':q}
        n,base,l,overlay,anchors=z.prepare_zhongkai_overlay(nodes,edges,lines,scope,split_verified_station_vertices)
        self.assertEqual(len(anchors),2);self.assertEqual(len(base),9);self.assertEqual([i for i,(a,b) in enumerate(zip(base,overlay)) if a[4]!=b[4]],[1,2,4,5,7,8]);self.assertEqual(base[6],edges[6]);self.assertEqual(overlay[6],edges[6]);self.assertTrue(all(base[i][4]&2 for i in (1,2,4,5,7,8)));self.assertTrue(all(not overlay[i][4]&2 for i in (1,2,4,5,7,8)));self.assertEqual({n[i] for i in anchors},{x[4] for x in q});self.assertAlmostEqual(sum(e[2] for e in base),sum(e[2] for e in edges))
        direct=[e for e in overlay if set(e[:2])==set(anchors)];self.assertEqual(direct,[])
    def test_changed_graph_edge_or_partial_receipt_cannot_open_platform(self):
        nodes=[(0,0),(0,1)]; edges=[(0,1,100,0,3)];lines=[nodes];bad={'station':['ZKA','仲恺',0,0],'edgeRecords':{0:[0,1,200,0,3]},'projections':[]}
        n,e,l,o,a=z.prepare_zhongkai_overlay(nodes,edges,lines,bad,split_verified_station_vertices);self.assertIs(e,edges);self.assertIsNone(o);self.assertEqual(a,[])
    def test_unrecognized_graph_must_never_open_siding(self):
        self.assertIsNone(z.verified_zhongkai_platform_scope(SimpleNamespace(version='202701010000-v1'),[],[],verified_interior_projection))
