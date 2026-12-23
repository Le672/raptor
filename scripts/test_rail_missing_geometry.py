import unittest, subprocess, tempfile
from pathlib import Path
from rail_missing_geometry import correct_station_coordinates, route_jobs, route_points, path_coverage, distinct_alternate, ensure_geometry_coverage, encode_path, prior_key, matches_native_prior, encode_paths, route_with_prior, station_anchors, follows_stop_order, encode_segment_paths, verify_segment_paths

class TestMissing(unittest.TestCase):
    def test_connected_route(self):
        nodes=[(113.,23.),(113.005,23.),(113.01,23.)]
        edges=[(0,1,510,120,0),(1,2,510,120,0)]
        jobs=[([0],[2],2000,0)]
        got=list(route_jobs(nodes,edges,jobs))
        self.assertEqual(got[0][0],[0,1])
        self.assertEqual(set(got[0][1]),{0,1})
    def test_disconnected(self):
        nodes=[(113.,23.),(113.005,23.),(113.01,23.)]
        edges=[(0,1,510,120,0)]
        self.assertEqual(list(route_jobs(nodes,edges,[([0],[2],2000,0)])),[([],[])])
    def test_geometry_join(self):
        nodes=[(113.,23.),(113.005,23.),(113.01,23.)]
        edges=[(0,1,510,120,0),(1,2,510,120,0)]
        g={0:[nodes[0],nodes[1]],1:[nodes[1],nodes[2]]}
        points=route_points([0,1],edges,nodes,g.__getitem__,{0},{2})
        self.assertEqual(points,[nodes[0],nodes[1],nodes[2]])
        self.assertIsNone(route_points([1,0],edges,nodes,g.__getitem__,{0},{2}))
    def test_competing_corridor(self):
        line=[(113.,23.),(113.01,23.),(113.02,23.),(113.03,23.)]
        far=[(113.01,23.006),(113.02,23.006)]
        near=[(113.01,23.0002),(113.02,23.0002)]
        self.assertTrue(distinct_alternate(line,[1],[0],{1:far}.__getitem__))
        self.assertFalse(distinct_alternate(line,[1],[0],{1:near}.__getitem__))
    def test_low_geometry_rejected(self):
        snapshot={'days':[['2026-12-23',1,None]],'trains':[['G1',1,[[0,0,0],[1,180,180]],[],'id']], 'paths':[]}
        with self.assertRaisesRegex(ValueError,"geometry coverage"):
            ensure_geometry_coverage(snapshot, "2026-12-23")
    def test_lossless_polyline(self):
        points=[[1130000.123,230000.456],[1130001.001,229999.999],[1130000.999,230000.000]]
        encoded=encode_path(points)
        self.assertTrue(encoded.startswith("E7:"))
        values=[];acc=shift=0
        for ch in encoded[3:]:
            v=ord(ch)-63;acc|=(v&31)<<shift
            if v&32:shift+=5;continue
            values.append(-(acc//2)-1 if acc&1 else acc//2);acc=shift=0
        old=[0,0];decoded=[]
        for a,b in zip(values[::2],values[1::2]):
            old[0]+=a;old[1]+=b;decoded.append([old[0]/1000,old[1]/1000])
        self.assertEqual(points,decoded)
    def test_prior_is_complete_order_and_time_identity(self):
        stations=[["A","甲",113,23],["B","乙",113.01,23],["C","丙",113.02,23]]
        tr=["G1",1,[[0,0,0],[1,60,90],[2,180,180]],[],"id"]
        other=["G1",2,[[0,0,0],[1,60,90],[2,181,181]],[],"id"]
        self.assertNotEqual(prior_key(tr,stations),prior_key(other,stations))
    def test_prior_corridor_not_copied(self):
        line=[(113.,23.),(113.01,23.),(113.02,23.),(113.03,23.)]
        prior=[[x*10000,y*10000] for x,y in line]
        shifted=[[x*10000,(y+.015)*10000] for x,y in line]
        self.assertTrue(matches_native_prior(line,prior))
        self.assertFalse(matches_native_prior(line,shifted))
    def test_exact_path_aliases(self):
        line=[[1130000.123,230000.456],[1130001.001,229999.999]]
        self.assertEqual(encode_paths([line,line[::-1],line]),[encode_path(line),"R:0","P:0"])
    def test_prior_can_select_real_alternative(self):
        nodes=[(113.,23.),(113.015,23.006),(113.03,23.),(113.015,23.)]
        edges=[(0,1,1600,120,0),(1,2,1600,120,0),(0,3,1500,120,0),(3,2,1500,120,0)]
        geom={i:[nodes[e[0]],nodes[e[1]]] for i,e in enumerate(edges)}
        prior=[[x*10000,y*10000] for x,y in (nodes[0],nodes[1],nodes[2])]
        path,points=route_with_prior([0,1,2,3],edges,nodes,geom.__getitem__,{0},{2},prior,4000)
        self.assertEqual(path,[0,1])
        self.assertEqual(points,[nodes[0],nodes[1],nodes[2]])
    def test_healthy_previous_blocks_large_drop(self):
        a={"days":[["2026-12-22",1,None]],"trains":[["G1",1,[[0,0,0],[1,60,60],[2,120,120]],[0,0],"id"]],"paths":[[[1,2],[3,4]]]}
        b={"days":[["2026-12-23",1,None]],"trains":[["G1",1,[[0,0,0],[1,60,60],[2,120,120]],[0,-1],"id"]],"paths":[[[1,2],[3,4]]]}
        with self.assertRaisesRegex(ValueError,"geometry coverage"):
            ensure_geometry_coverage(b,"2026-12-23",previous=a)
    def test_exact_station_alias_and_prior_anchor(self):
        stations=[["UUH/","徐州东",117.3,34.269],["missing","甲",113.,23.]]
        indexed={"UUH":{"name":"徐州东","coordinate":[117.3,34.269],"candidates":[0]}}
        nodes=[(117.3,34.269),(113.,23.),(113.001,23.),(113.002,23.)]
        edges=[(1,2,110,120,0),(2,3,110,120,0)]
        hints={1:[(113.,23.),(113.0001,23.)]}
        matches,low=station_anchors(stations,indexed,nodes,edges,hints)
        self.assertEqual(matches[0][1],[0])
        self.assertNotIn(0,low)
        self.assertIn(1,low)
        self.assertIn(1,matches[1][1])
    def test_station_coordinate_corrections_exact_identity(self):
        stations=[["CEE","成都龙泉驿",104.57404,30.73493],["CEE","别站",104.57404,30.73493],["ZZZ","成都龙泉驿",104.57404,30.73493]]
        indexed={"CEE":{"name":"成都龙泉驿","coordinate":[104.1914934,30.5974567],"candidates":[0]}}
        changes=correct_station_coordinates(stations,indexed)
        self.assertEqual(stations[0][2:],[104.1914934,30.5974567])
        self.assertEqual(stations[1][2:],[104.57404,30.73493])
        self.assertEqual(stations[2][2:],[104.57404,30.73493])
        self.assertEqual(changes["CEE"]["previous"],[104.57404,30.73493])
    def test_verified_station_anchor_no_nearby_other_station(self):
        stations=[["GGN","高坪",110.08491,30.66667],["ZZZ","高坪",110.08491,30.66667]]
        nodes=[(110.08491,30.66667),(110.086,30.66667),(110.0868,30.66667),(110.087,30.66667)]
        edges=[(0,1,110,120,0),(2,3,30,120,0)]
        matches,low=station_anchors(stations,{},nodes,edges,{},lambda i:[nodes[j] for j in edges[i][:2]])
        self.assertEqual(matches[0][1],[0,1])
        self.assertIsNone(matches[1])
        self.assertEqual(low,{0})
    def test_out_of_order_station_rejected(self):
        nodes=[(113.,23.),(113.02,23.),(113.04,23.)]
        edges=[(0,1,2000,120,0),(1,2,2000,120,0)]
        matches=[({"coordinate":x},[i]) for i,x in enumerate(nodes)]
        tr=["G1",1,[[0,0,0],[2,120,120],[1,180,180]],[],"id"]
        self.assertFalse(follows_stop_order(tr,0,[0,1],edges,matches))
    def test_segment_dictionary_preserves_direction_and_connections(self):
        line=[[1130000+j,230000+j*.001] for j in range(80)]
        paths=[line,line[::-1],line[15:],line[10:65],line[:40]+[line[39]]+line[40:]]
        rows,dictionary=encode_segment_paths(paths,mod=4)
        self.assertEqual(rows[1],"R:0")
        verify_segment_paths(paths,rows,dictionary)
        with self.assertRaises(ValueError):
            verify_segment_paths(paths,[rows[0],"R:2",*rows[2:]],dictionary)
    def test_coverage(self):
        snapshot={'days':[['2026-12-23',1,None]],'trains':[['G1',1,[[0,0,0],[1,180,180]],[0],'id']], 'paths':[[[1,2],[2,3]]]}
        self.assertEqual(path_coverage(snapshot),[1])
if __name__=='__main__':unittest.main()

