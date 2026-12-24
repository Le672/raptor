import unittest
from types import SimpleNamespace
import rail_missing_geometry as rail

class VerifiedStationMultiprojections(unittest.TestCase):
    def test_dual_rail_receipts_preserve_both_edges_and_do_not_link_them(self):
        p=[113.26441,33.94671];nodes=[(113.263,33.9462),(113.266,33.9462),(113.263,33.9463),(113.266,33.9463)]
        edges=[(0,1,300,350,1),(2,3,300,350,1)];lines=[list(nodes[:2]),list(nodes[2:])];points=[]
        for eid,line in enumerate(lines):
            d,t,q=rail.verified_interior_projection(p,*line);points.append((d,eid,0,t,q))
        station=['JXF','郏县',*p];indexed={'JXF':{'name':'郏县','coordinate':p,'candidates':[0,1]}};report={}
        n,e,l,a=rail.split_verified_station_vertices([station],indexed,nodes,edges,lines,projection_report=report,exact_projections={0:points})
        self.assertEqual(len(a[0]),2);self.assertEqual({n[k] for k in a[0]},{r[4] for r in points});self.assertEqual(len(e),4)
        self.assertAlmostEqual(e[0][2]+e[2][2],300);self.assertAlmostEqual(e[1][2]+e[3][2],300)
        self.assertFalse(any(set(z[:2])&set(a[0])==set(a[0]) for z in e))
        self.assertEqual(len(report[0]),2)
        matches,low=rail.station_anchors([station],indexed,n,e,{},virtual_anchors=a,exact_projections={0:points}); self.assertEqual(set(matches[0][1]),set(a[0]));self.assertEqual(low,{0})
        # An invalid second receipt is not allowed to leave a partial dual anchor.
        bad=[points[0],(*points[1][:4],(0,0))];_,_,_,absent=rail.split_verified_station_vertices([station],indexed,nodes,edges,lines,exact_projections={0:bad}); self.assertEqual(absent,{})
    def test_current_identity_matches_exact_index_or_unindexed_station(self):
        p=[113.26441,33.94671]; station=['JXF','郏县',*p];line=[[113.263,33.9462],[113.266,33.9462]];d,t,q=rail.verified_interior_projection(p,*line);edge=[0,1,300,350,1];way=[99,['郑渝高速线'],['3063'],[]]; rec={'edge':0,'way':99,'lineRef':'3063','edgeRecord':edge,'segment':0,'segmentEndpoints':line,'projected':list(q)}
        expected={'name':'郏县','coordinate':p,'candidates':[0,1]}; proof={'name':'郏县','coordinate':p,'expectedIndex':expected}
        fn=getattr(rail,'verify_exact_multi_receipt',None);self.assertIsNotNone(fn)
        self.assertEqual(fn(station,expected,proof,rec,edge,line,way),(d,0,0,t,q))
        self.assertIsNone(fn(station,None,proof,rec,edge,line,way));self.assertIsNone(fn(station,{**expected,'candidates':[1,0]},proof,rec,edge,line,way));self.assertIsNone(fn(['JXF','郏县东',*p],expected,proof,rec,edge,line,way));self.assertIsNone(fn(station,expected,proof,rec,[0,1,300,350,3],line,way));self.assertIsNone(fn(station,expected,proof,rec,edge,line,[99,[],['0630'],[]]))
    def test_unknown_future_graph_no_receipt_reuse(self):
        self.assertEqual(rail.verified_multi_station_projections(SimpleNamespace(version='202701010000-v1'),[],[]),{})
