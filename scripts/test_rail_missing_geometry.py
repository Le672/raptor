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
    def test_verified_september_station_coordinate_corrections(self):
        # Actual current 12/22 feed duplicates the adjacent major hubs.
        rows=[
            ("NGY","牛背梁",(109.05894,34.21551),(109.0465992,33.8548957)),
            ("ZCY","柞水西",(109.05894,34.21551),(109.0954975,33.6602466)),
            ("ZTY","镇安西",(109.05894,34.21551),(109.1076677,33.4415021)),
            ("QQI","清河西",(115.92258,36.86862),(115.6051457,37.0725218)),
            ("VVK","临清东",(115.92258,36.86862),(115.757203,36.8228472)),
            ("ZQI","枣强南",(115.92258,36.86862),(115.6657174,37.3248736)),
            ("SGB","绥化南",(127.09919,46.16396),(126.9985839,46.6114468)),
            ("TGP","塘沽",(117.65494,39.0287),(117.634889,39.0264297)),
            ("KYB","呼兰北",(126.86232,45.962),(126.5932089,46.007694)),
        ]
        stations=[[c,n,*old] for c,n,old,new in rows]+[["XDY","西安东",109.05894,34.21551],["NGY","别站",109.05894,34.21551],["ZZZ","牛背梁",109.05894,34.21551]]
        graph={c:{"name":n,"coordinate":list(new),"candidates":[0]} for c,n,old,new in rows}
        graph["XDY"]={"name":"西安东","coordinate":[109.0592545,34.2154433],"candidates":[0]}
        corrected=correct_station_coordinates(stations,graph)
        self.assertEqual(set(corrected),{r[0] for r in rows})
        self.assertEqual([tuple(x[2:]) for x in stations[:len(rows)]],[r[3] for r in rows])
        self.assertEqual(stations[-3][2:],[109.05894,34.21551])
        self.assertEqual(stations[-2][2:],stations[-1][2:])
        # Distinct false graph identities never overwrite a separately
        # verified current location: same code/name alone is not proof.
        for c,n,good,bad in [
            ("JXF","郏县",[113.26441,33.94671],[113.2414534,34.0933465]),
            ("LZA","龙镇",[126.70919,48.68452],[113.40432735,36.0609615]),
            ("UDP","滦河",[118.66645,39.85289],[117.7337937,40.9444516]),
        ]:
            current=[[c,n,*good]]
            self.assertEqual(correct_station_coordinates(current,{c:{"name":n,"coordinate":bad,"candidates":[0]}}),{})
            self.assertEqual(current[0][2:],good)
    def test_third_verified_station_coordinate_batch(self):
        # Exact current-code/name, with independent public station evidence.
        rows=[["APY","安康西",108.9465361,32.732725],["AXB","伊春西",128.7349333,47.7205625],["KBU","淮北西",116.7314532,33.9431703],["OZU","宿州西",116.9177643,33.5987355],["OJU","双堆集",116.9531686,33.4383152],["SJI","肃宁河间",115.9346822,38.4144607],["XWB","兴隆镇西",126.9385998,46.4068043],["YQU","颍泉北",115.8742246,33.0760329],["SZI","深州东",115.671929,38.0048927],["RYB","日月峡",128.3501917,47.2075796],["RQI","任丘西",116.0212588,38.7029368],["MCU","蒙城",116.5935557,33.210541],["TWK","台前东",115.9239382,36.0067065],["AGK","阳谷东",115.8871176,36.1971101],["GZU","固镇南",117.3032867,33.2526255],["KAW","开江南",107.7965626,30.9162375],["LPU","利辛",116.1826777,33.1062831],["MNU","马鞍山南",118.4987174,31.5946489],["ZPU","郑蒲港",118.3332727,31.5988469],["CCK","曹县西",115.4995082,34.847835],["CPP","昌平",116.1882919,40.1887146],["AOP","燕山",115.9521142,39.7477611],["KJU","含山",118.0662308,31.6586556],["XNP","新市区",114.2103401,36.425491],["SME","寿安",103.5844542,30.2704202],["TTE","天河潭",106.5675876,26.42602],["LIP","临水",114.2361167,36.433225],["CXT","陈相屯",123.531838,41.5592856],["KNJ","惠农南",106.7026583,39.208125],["ZUM","竹园",103.3963,24.1141694],["MEY","米脂",110.1671343,37.7471529]]
        for code,name,lon,lat in rows:
            old=[lon+0.05,lat+0.05]
            stations=[[code,name,*old],[code,"别站",*old],["ZZZ",name,*old]]
            graph={code:{"name":name,"coordinate":[lon,lat],"candidates":[0]}}
            changes=correct_station_coordinates(stations,graph)
            self.assertEqual(stations[0][2:],[lon,lat],code)
            self.assertIn(code,changes)
            self.assertEqual(stations[1][2:],old)
            self.assertEqual(stations[2][2:],old)
            # Same code/name with contradictory independent coordinate is not accepted.
            self.assertEqual(correct_station_coordinates([[code,name,*old]],{code:{"name":name,"coordinate":[lon+1,lat+1],"candidates":[0]}}),{})
    def test_external_station_correction_only_known_bad_location(self):
        rows=[["LIJ","李家坪",104.32464,35.66082,[104.4551,35.69386]],["MZJ","庙庄",106.83779,35.43516,[106.85555,35.39799]],["VQT","天桥",124.5017222,40.8122222,[124.50561,40.82859]],["QOL","青沟子",127.06782,42.0155,[126.44208,42.0164]],["YRO","大柴旦东",95.87117,37.32337,[96.50782,37.28608]],["XQH","新桥",121.31914,31.06139,[121.38947,31.02607]],["XZH","莘庄",121.3804196,31.1114602,[121.38086,31.11301]]]
        for code,name,lon,lat,old in rows:
            stations=[[code,name,*old],[code,"别站",*old],[code,name,lon+1,lat+1]]
            # The external source and known wrong feed identity are explicit;
            # a distant same-name graph entity must not replace that evidence.
            graph={code:{"name":name,"coordinate":[lon+2,lat+2],"candidates":[0]}}
            changes=correct_station_coordinates(stations,graph)
            self.assertEqual(stations[0][2:],[lon,lat],code)
            self.assertEqual(stations[1][2:],old)
            self.assertEqual(stations[2][2:],[lon+1,lat+1])
            self.assertIn(code,changes)
    def test_strict_external_virtual_anchor_refuses_other_lines_or_unpinned_graph(self):
        from rail_missing_geometry import split_verified_station_vertices
        point=(104.32464,35.66082)
        a,b=(104.320,35.66082),(104.330,35.66082)
        c,d=(104.32464,35.656),(104.32464,35.666)
        nodes=[a,b,c,d]
        edges=[(0,1,900,120,0),(2,3,1100,160,0)]
        lines=[[a,point,b],[c,point,d]]
        station=[["LIJ","李家坪",*point]]
        self.assertEqual(split_verified_station_vertices(station,{},nodes,edges,lines)[3],{})
        nn,ee,ll,anchors=split_verified_station_vertices(station,{},nodes,edges,lines,{"LIJ":frozenset((0,))})
        self.assertEqual(len(anchors[0]),1)
        self.assertEqual(tuple(nn[anchors[0][0]]),point)
        self.assertIn(edges[1],ee)
        self.assertEqual(ll[1],lines[1])
        self.assertNotIn(anchors[0][0],ee[1][:2])
    def test_verified_terminal_alias_does_not_reassign_similar_station(self):
        point=(109.4886883,18.2987761)
        nodes=[point,(109.49,18.3)]
        edges=[(0,1,200,160,0)]
        index={"SEQ":{"name":"三亚","coordinate":list(point),"candidates":[0]}}
        stations=[["JUQ","三亚",109.48868,18.29869],["JUQ","其他",*point],["ZZZ","三亚",*point],["JUQ","三亚",108.0,17.0]]
        matched,low=station_anchors(stations,index,nodes,edges,{})
        self.assertEqual(matched[0][1],[0])
        self.assertEqual(matched[1:],[None,None,None])
        self.assertEqual(stations[0][0],"JUQ")
        self.assertNotIn(0,low)
    def test_known_station_never_trusts_a_new_wrong_feed_and_wrong_map_agreement(self):
        # A newer graph/GTFS may agree with each other but disagree with the
        # independently verified same station, so an unknown wrong point
        # cannot silently become a direct authoritative rail anchor.
        wrong=(104.5,35.8); good=(104.32464,35.66082)
        nodes=[wrong,(104.51,35.8),good,(104.33,35.66)]
        edges=[(0,1,1000,160,0),(2,3,1000,0,2)]
        index={"LIJ":{"name":"李家坪","coordinate":list(wrong),"candidates":[0]}}
        matched,_=station_anchors([["LIJ","李家坪",*wrong]],index,nodes,edges,{})
        self.assertEqual(matched,[None])
        # Even a correct station point cannot anchor to a forbidden edge.
        index["LIJ"]={"name":"李家坪","coordinate":list(good),"candidates":[2]}
        matched,_=station_anchors([["LIJ","李家坪",*good]],index,nodes,edges,{})
        self.assertEqual(matched,[None])
    def test_original_vertex_station_split_preserves_graph_identity(self):
        from rail_missing_geometry import split_verified_station_vertices
        point=(104.63066,28.73087)
        a,b=(104.622,28.73087),(104.639,28.73087)
        c,d=(104.63066,28.722),(104.63066,28.739)
        e,f=(104.622,28.73087),(104.639,28.73087)
        nodes=[a,b,c,d,e,f]
        edges=[(0,1,1800,250,1),(2,3,1900,200,0),(4,5,1800,0,2)]
        lines=[[a,point,b],[c,point,d],[e,point,f]]
        stations=[["YKE","宜宾",*point],["YKE","别站",*point],["ZZZ","宜宾",*point],["YKE","宜宾",104.70066,28.73087]]
        new_nodes,new_edges,new_lines,anchors=split_verified_station_vertices(stations,{},nodes,edges,lines)
        self.assertEqual(set(anchors),{0})
        self.assertEqual(len(anchors[0]),2)
        self.assertNotEqual(anchors[0][0],anchors[0][1])
        self.assertEqual([tuple(new_nodes[n]) for n in anchors[0]],[point,point])
        self.assertEqual(len(new_nodes),8)
        self.assertEqual(len(new_edges),5)
        self.assertEqual(new_edges[2],edges[2]) # prohibited railway edge unchanged
        self.assertEqual(new_lines[2],lines[2])
        self.assertEqual(len(nodes),6) # published graph untouched
        first=[e for e in new_edges if e[3:]==(250,1)]
        second=[e for e in new_edges if e[3:]==(200,0)]
        self.assertAlmostEqual(sum(e[2] for e in first),1800)
        self.assertAlmostEqual(sum(e[2] for e in second),1900)
        self.assertTrue(all(tuple(line[0])==tuple(new_nodes[e[0]]) and tuple(line[-1])==tuple(new_nodes[e[1]]) for e,line in zip(new_edges,new_lines)))
        # Coincident geometric vertices on different original edges are NOT
        # made into a new transfer junction.
        jobs=[([0],[3],5000,0),([0],anchors[0],3000,2)]
        routed=list(route_jobs(new_nodes,new_edges,jobs))
        self.assertEqual(routed[0],([],[]))
        self.assertTrue(routed[1][0])
        route=route_points(routed[1][0],new_edges,new_nodes,new_lines.__getitem__,{0},set(anchors[0]))
        self.assertEqual([tuple(p) for p in route],[a,point])
        matches,low=station_anchors(stations,{},new_nodes,new_edges,{},new_lines.__getitem__,anchors)
        self.assertEqual(matches[0][1],anchors[0])
        self.assertEqual(low,{0})
        self.assertTrue(all(match is None for match in matches[1:]))
    def test_verified_entity_rejects_near_but_conflicting_indexed_station(self):
        from rail_missing_geometry import split_verified_station_vertices
        point=(104.63066,28.73087); a,b=(104.622,28.73087),(104.639,28.73087)
        wrong=(104.636,28.734)
        nodes=[a,b,wrong,(104.637,28.734)]
        edges=[(0,1,1800,250,1),(2,3,100,80,0)]
        lines=[[a,point,b],[wrong,nodes[3]]]
        indexed={"YKE":{"name":"宜宾","coordinate":wrong,"candidates":[2]}}
        stations=[["YKE","宜宾",*point]]
        nn,ee,ll,anchors=split_verified_station_vertices(stations,indexed,nodes,edges,lines)
        self.assertTrue(anchors[0])
        matches,low=station_anchors(stations,indexed,nn,ee,{},ll.__getitem__,anchors)
        self.assertEqual(matches[0][1],anchors[0]);self.assertEqual(low,{0})
        self.assertNotIn(2,matches[0][1])
    def test_virtual_anchor_requires_actual_nearby_vertex_not_interpolation(self):
        from rail_missing_geometry import split_verified_station_vertices
        point=(104.63066,28.73087);a,b=(104.622,28.73087),(104.639,28.73087)
        nodes=[a,b];edges=[(0,1,1800,250,1)]
        # Line happens to pass through the station; no existing vertex in
        # 80m. Do not fabricate an interpolated point or relax the threshold.
        for line in [[a,b],[a,(104.63066,28.732),b]]:
            new_nodes,new_edges,new_lines,anchors=split_verified_station_vertices([["YKE","宜宾",*point]],{},nodes,edges,[line])
            self.assertEqual(anchors,{})
            self.assertEqual(new_nodes,nodes)
            self.assertEqual(new_edges,edges)
    def test_whitelisted_interior_projection_preserves_original_segment_and_topology(self):
        from rail_missing_geometry import split_verified_station_vertices
        from rail_service_grades import physical_distance
        # Same station, no original vertex within 80 m. Two independent
        # operating lines cross visually, plus a non-operating forbidden edge.
        point=(104.63066,28.73087)
        a,b=(104.622,28.73087),(104.639,28.73087)
        c,d=(104.63066,28.722),(104.63066,28.739)
        e,f=(104.622,28.73088),(104.639,28.73088)
        nodes=[a,b,c,d,e,f]
        lines=[[a,b],[c,d],[e,f]]
        edges=[(0,1,physical_distance(a,b),250,1),(2,3,physical_distance(c,d),160,0),(4,5,physical_distance(e,f),80,2)]
        stations=[["YKE","宜宾",*point],["ZZZ","宜宾",*point]]
        nn,ee,ll,anchors=split_verified_station_vertices(stations,{},nodes,edges,lines)
        self.assertEqual(anchors,{}) # no edge whitelist, no synthetic point
        receipts={}
        nn,ee,ll,anchors=split_verified_station_vertices(stations,{},nodes,edges,lines,{"YKE":{0,1,2}},receipts)
        self.assertEqual(set(anchors),{0});self.assertEqual(set(receipts),{0})
        self.assertEqual(len(anchors[0]),2);self.assertNotEqual(*anchors[0])
        self.assertTrue(all(tuple(nn[n])==point for n in anchors[0]))
        self.assertEqual(ee[2],edges[2]);self.assertEqual(ll[2],lines[2]);self.assertEqual(len(nodes),6)
        self.assertAlmostEqual(sum(e[2] for e in ee if e[3:]==(250,1)),edges[0][2])
        self.assertAlmostEqual(sum(e[2] for e in ee if e[3:]==(160,0)),edges[1][2])
        jobs=[([0],[3],5000,0),([0],anchors[0],3000,2)]
        got=list(route_jobs(nn,ee,jobs))
        self.assertEqual(got[0],([],[]))
        route=route_points(got[1][0],ee,nn,ll.__getitem__,{0},set(anchors[0]))
        self.assertEqual([tuple(x) for x in route],[a,point])
    def test_projection_edge_whitelist_is_pinned_to_exact_manifest(self):
        from rail_missing_geometry import projection_edges_for_graph, PROJECTION_EDGE_EVIDENCE
        from types import SimpleNamespace
        self.assertEqual(PROJECTION_EDGE_EVIDENCE["YKE"],frozenset((83564,83560)))
        self.assertNotIn("GZA",PROJECTION_EDGE_EVIDENCE)
        self.assertNotIn("TIE",PROJECTION_EDGE_EVIDENCE)
        self.assertNotIn("YQL",PROJECTION_EDGE_EVIDENCE)
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);(root/"manifest.json").write_text("{}")
            self.assertEqual(projection_edges_for_graph(SimpleNamespace(version="202612212122-v1",root=root)),{})
            self.assertEqual(projection_edges_for_graph(SimpleNamespace(version="other",root=root)),{})
    def test_recertified_current_projection_edges_are_independently_pinned(self):
        from rail_missing_geometry import projection_edges_for_graph, PROJECTION_CURRENT_EDGE_EVIDENCE, PROJECTION_CURRENT_MANIFEST_SHA256
        from types import SimpleNamespace
        from unittest.mock import patch
        self.assertEqual(len(PROJECTION_CURRENT_EDGE_EVIDENCE),17)
        self.assertEqual(sum(map(len,PROJECTION_CURRENT_EDGE_EVIDENCE.values())),30)
        self.assertEqual(PROJECTION_CURRENT_EDGE_EVIDENCE["YKE"],frozenset((83581,83585)))
        self.assertEqual(PROJECTION_CURRENT_EDGE_EVIDENCE["BGH"],frozenset((556569,556614)))
        for code in ("LIJ","JXF","GZA","TIE","YQL"):
            self.assertNotIn(code,PROJECTION_CURRENT_EDGE_EVIDENCE)
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); (root/"manifest.json").write_text("{}")
            self.assertEqual(projection_edges_for_graph(SimpleNamespace(version="202612232121-v1",root=root)),{})
            with patch("rail_missing_geometry.hashlib.sha256") as mock:
                mock.return_value.hexdigest.return_value=PROJECTION_CURRENT_MANIFEST_SHA256
                self.assertEqual(projection_edges_for_graph(SimpleNamespace(version="202612232121-v1",root=root)),PROJECTION_CURRENT_EDGE_EVIDENCE)
                self.assertEqual(projection_edges_for_graph(SimpleNamespace(version="202612212122-v1",root=root)),{})
                self.assertEqual(projection_edges_for_graph(SimpleNamespace(version="later",root=root)),{})
    def test_projection_requires_authorized_matching_operating_edge_and_80m(self):
        from rail_missing_geometry import split_verified_station_vertices
        from rail_service_grades import physical_distance
        point=(104.63066,28.73087)
        a,b=(104.622,28.732),(104.639,28.732) # 125 m from true station
        c,d=(104.622,28.73087),(104.639,28.73087)
        nodes=[a,b,c,d]
        edges=[(0,1,physical_distance(a,b),250,1),(2,3,physical_distance(c,d),250,1)]
        stations=[["YKE","宜宾",*point]]
        nn,ee,ll,anchors=split_verified_station_vertices(stations,{},nodes,edges,[[a,b],[c,d]],{"YKE":{0}})
        self.assertEqual(anchors,{}) # no fallback to unapproved coincident line
        self.assertEqual(nn,nodes);self.assertEqual(ee,edges)
    def test_two_verified_stations_on_one_edge_keep_original_vertex_order(self):
        from rail_missing_geometry import split_verified_station_vertices
        first=(104.63066,28.73087);second=(104.95269,28.88202)
        a,b=(104.60,28.70),(105.00,28.90)
        from rail_service_grades import physical_distance
        line=[a,first,second,b]; meters=sum(physical_distance(u,v) for u,v in zip(line,line[1:]))
        nodes=[a,b]; edges=[(0,1,meters,250,1)];lines=[line]
        stations=[["YKE","宜宾",*first],["NEE","南溪",*second]]
        new_nodes,new_edges,new_lines,anchors=split_verified_station_vertices(stations,{},nodes,edges,lines)
        self.assertEqual(set(anchors),{0,1})
        self.assertEqual(len(new_edges),3)
        self.assertAlmostEqual(sum(e[2] for e in new_edges),meters)
        jobs=[(anchors[0],anchors[1],meters,2)]
        route=list(route_jobs(new_nodes,new_edges,jobs))[0][0]
        points=route_points(route,new_edges,new_nodes,new_lines.__getitem__,set(anchors[0]),set(anchors[1]))
        self.assertEqual([tuple(p) for p in points],[first,second])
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

