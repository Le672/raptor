import unittest
from types import SimpleNamespace
from rail_station_evidence_rebind import rebind_nodes,remap_receipt,remap_index
from rail_guard_rebind import GuardRecertificationError

class StationRebindTests(unittest.TestCase):
    def setUp(self):
        self.a=[10,20];self.b=[10.1,20.1];self.c=[10.2,20.2]
        # reversed graph node / physical direction, renumbered edge IDs
        self.graph=SimpleNamespace(nodes=[self.c,self.a,self.b],edges=[[2,0,100,80,1],[2,1,100,80,1]])
        self.cert={'nodes':{'4':[self.a,[7]],'5':[self.b,[7,8]],'6':[self.c,[8]]}}
        self.edges={7:1,8:0}
    def test_numbering_change_requires_exact_full_incidence(self):
        self.assertEqual(rebind_nodes(self.graph,self.cert,self.edges),{4:1,5:2,6:0})
        self.graph.edges.append([1,0,90,100,1])
        with self.assertRaisesRegex(GuardRecertificationError,'incident topology'):
            rebind_nodes(self.graph,self.cert,self.edges)
    def test_exact_coordinate_never_proximity(self):
        self.graph.nodes[1]=[10.000001,20]
        with self.assertRaisesRegex(GuardRecertificationError,'topology'):
            rebind_nodes(self.graph,self.cert,self.edges)
    def test_projection_segment_orientation_and_position(self):
        r={'edge':7,'edgeRecord':[4,5,100,80,1],'way':123,'segment':0,'segmentEndpoints':[self.a,self.b],'projected':[10.05,20.05]}
        remap_receipt(r,self.graph,self.edges,lambda e:[self.b,self.a])
        self.assertEqual(r['edge'],1)
        self.assertEqual(r['edgeRecord'],[2,1,100,80,1])
        self.assertEqual(r['segmentEndpoints'],[self.b,self.a])
        self.assertEqual(r['projected'],[10.05,20.05])
        r['edge']=7
        with self.assertRaisesRegex(GuardRecertificationError,'segment changed or ambiguous'):
            remap_receipt(r,self.graph,self.edges,lambda e:[self.b,self.a,self.b])
    def test_index_order_and_name_kept(self):
        n={4:1,5:2,6:0}
        self.assertEqual(remap_index({'name':'精确站','coordinate':self.b,'candidates':[6,4,5]},n),{'name':'精确站','coordinate':self.b,'candidates':[0,1,2]})
        self.assertIsNone(remap_index(None,n))

if __name__=='__main__':unittest.main()
