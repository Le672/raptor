import unittest
from types import SimpleNamespace
import rail_missing_geometry as rail

class VerifiedDuckAnchors(unittest.TestCase):
    def test_unknown_future_graph_never_reads_or_reuses_receipts(self):
        self.assertEqual(rail.verified_duck_line_projections(SimpleNamespace(version="202701010000-v1"),[],[]),{})

    def test_line_identity_table_is_indexed_by_osm_way_not_graph_edge(self):
        find=getattr(rail,'duck_line_way_records',None)
        self.assertIsNotNone(find,'OSM way lookup missing')
        source={'ways':[[11,['其他线'],['1234'],[]],[305820177,['鸭大线'],['0216'],[3077845]]]}
        self.assertEqual(find(source,{305820177}),{305820177:source['ways'][1]})
    def test_exact_unindexed_station_receipt_and_wrong_identity(self):
        proof={'name':'松岭','coordinate':[126.71981,41.89496],'edge':0,'way':305820177,'edgeRecord':[0,1,5000,70,0], 'segment':0,'segmentEndpoints':[[126.718,41.8949],[126.722,41.8949]], 'lineRef':'0216'}
        line=proof['segmentEndpoints'];point=rail.verified_interior_projection(proof['coordinate'],*line);proof['projected']=list(point[2]);
        check=getattr(rail,'exact_duck_station_projection',None)
        self.assertIsNotNone(check,'Exact station receipt verifier missing')
        station=['SWL',proof['name'],*proof['coordinate']]; way=[proof['way'],['鸭大线'],['0216'],[3077845]]
        self.assertEqual(check('SWL',station,{},proof,proof['edgeRecord'],line,way),(point[0],0,0,point[1],point[2]))
        for changed in [['SWL','松岭西',*proof['coordinate']], ['SWL','松岭',126.71982,41.89496], ['ABC','松岭',*proof['coordinate']]]:
            self.assertIsNone(check('SWL',changed,{},proof,proof['edgeRecord'],line,way))
        self.assertIsNone(check('SWL',station,{'SWL':{}},proof,proof['edgeRecord'],line,way))
        self.assertIsNone(check('SWL',station,{},proof,[0,1,5000,70,2],line,way))
        self.assertIsNone(check('SWL',station,{},proof,proof['edgeRecord'],line,[99,[],['0216'],[]]))
        self.assertIsNone(check('SWL',station,{},proof,proof['edgeRecord'],line,[proof['way'],[],['0126'],[]]))
        self.assertIsNone(check('SWL',station,{},proof,proof['edgeRecord'],[line[0],[126.722,41.8948]],way))
    def test_verified_projection_splits_only_pinned_edge_and_preserves_weight(self):
        p=[126.71981,41.89496];nodes=[(126.718,41.8949),(126.722,41.8949),(126.718,41.89496),(126.722,41.89496)]
        edges=[(0,1,400,70,0),(2,3,400,70,0)];lines=[list(nodes[:2]),list(nodes[2:])];d,t,q=rail.verified_interior_projection(p,*lines[0]);receipt={0:(d,0,0,t,q)};stations=[['SWL','松岭',*p]];proof={}
        self.assertTrue(hasattr(rail,'exact_duck_station_projection'),'Exact station projection integration missing')
        n,e,l,a=rail.split_verified_station_vertices(stations,{},nodes,edges,lines,projection_report=proof,exact_projections=receipt)
        self.assertEqual(anchors:=a[0],[4]);self.assertEqual(n[4],q);self.assertEqual(e[1],edges[1]);self.assertEqual(l[1],lines[1]);self.assertAlmostEqual(e[0][2]+e[2][2],edges[0][2]);self.assertEqual(proof[0],[{'edge':0,'segment':0,'point':list(q)}]);self.assertEqual(stations,[['SWL','松岭',*p]])
        matches,low=rail.station_anchors(stations,{},n,e,{},virtual_anchors=a,exact_projections=receipt)
        self.assertEqual(matches[0][1],anchors);self.assertEqual(low,{0})
        _,_,_,a2=rail.split_verified_station_vertices(stations,{},nodes,edges,lines,exact_projections={})
        self.assertEqual(a2,{})
