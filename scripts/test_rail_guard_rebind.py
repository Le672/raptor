import copy
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from rail_guard_rebind import edge_signature,resolve_certificate,digest,route_digest,GuardRecertificationError,verify_reference_scope
from rail_guard_release_gate import validate_targets,validate_coverage,validate_station_fields
from rail_specific_passenger_legs import service_digest
class StableGuardTest(unittest.TestCase):
    def setup_graph(self):
        nodes=[[0.,0.],[1.,0.],[2.,0.]]
        lines=[[[0.,0.],[1.,0.]],[[1.,0.],[2.,0.]]]
        ref_edges=[[0,1,100.,90,0],[1,2,100.,90,0]]
        ways=[101,102]
        identity=[[101,["既有線"],["100"],[20]],[102,["既有線"],["100"],[20]]]
        first={0:[101,edge_signature(nodes,ref_edges[0],101,lines[0])],1:[102,edge_signature(nodes,ref_edges[1],102,lines[1])]}
        route=route_digest([0,1])
        cert={"edges":{str(k):v for k,v in first.items()},"orderedPaths":{route:[0,1]},"pathEndpoints":{route:[nodes[0],nodes[2]]},"wayIdentity":{str(z[0]):digest(z[1:]) for z in identity}}
        graph=SimpleNamespace(root=None,version="new",nodes=nodes,edges=ref_edges[::-1],manifest={"lineIdentity":"identity","geometry":[{"first":0}]})
        asset={"version":"new","first":0,"osmWays":ways[::-1],"lines":lines[::-1]}
        return graph,cert,route,asset,{"version":"new","ways":identity}
    def test_exact_remap_and_direction_continuity(self):
        g,c,r,a,i=self.setup_graph()
        with patch("rail_guard_rebind.read_asset",side_effect=lambda root,f:i if f=="identity" else a):
            mapping,paths=resolve_certificate(g,c)
        self.assertEqual(mapping,{1:0,0:1})
        self.assertEqual(paths[r],(route_digest([1,0]),[1,0]))
    def test_changed_line_identity_blocks(self):
        g,c,r,a,i=self.setup_graph();i["ways"][0][2]=["999"]
        with patch("rail_guard_rebind.read_asset",side_effect=lambda root,f:i if f=="identity" else a):
            with self.assertRaises(GuardRecertificationError):resolve_certificate(g,c)
    def test_changed_flags_or_duplicate_edges_block(self):
        g,c,r,a,i=self.setup_graph();g.edges[0][4]=2
        with patch("rail_guard_rebind.read_asset",side_effect=lambda root,f:i if f=="identity" else a):
            with self.assertRaises(GuardRecertificationError):resolve_certificate(g,c)
        g,c,r,a,i=self.setup_graph();g.edges.append(g.edges[0]);a["osmWays"].append(a["osmWays"][0]);a["lines"].append(a["lines"][0])
        with patch("rail_guard_rebind.read_asset",side_effect=lambda root,f:i if f=="identity" else a):
            with self.assertRaises(GuardRecertificationError):resolve_certificate(g,c)
    def test_changed_station_to_station_order_blocks(self):
        g,c,r,a,i=self.setup_graph();c["pathEndpoints"][r]=[g.nodes[2],g.nodes[0]]
        with patch("rail_guard_rebind.read_asset",side_effect=lambda root,f:i if f=="identity" else a):
            with self.assertRaises(GuardRecertificationError):resolve_certificate(g,c)
    def test_new_service_rule_missing_certificate_blocks(self):
        base={"passenger":{},"city":{},"passengerCorridors":{},"cityRoutes":{},"history":{},"crossovers":{},"crossoverRoutes":{},"nine":{("D90","6500000D9002"):{"oldEdgeSha":"omitted-old","newEdgeSha":"omitted-new"}}}
        cert={"orderedPaths":{},"pathEndpoints":{}}
        with self.assertRaises(GuardRecertificationError):
            verify_reference_scope(cert,base)
class ReleaseGateTest(unittest.TestCase):
    def setup_snapshot(self):
        old=[[[1.,1.],[2.,2.]]];good=[[[1.,1.],[1.5,1.5],[2.,2.]]]
        s={"stations":[["AAA","始发",1.,1.],["BBB","到达",2.,2.]],"trains":[["D1",1,[[0,0,0],[1,3600,3600]],[0],"ID1"]],"days":[["2026-12-24",1]],"paths":old,"pathProvenance":{"0":{"source":"osm-inferred","confidence":"low"}}}
        t={"targets":[{"code":"D1","serviceSha":service_digest(s["trains"][0],s["stations"]),"legIndex":0,"wrongPointSha":digest(old[0]),"correctPointSha":digest(good[0]),"correctConfidence":"low","correctHistoricalCorridorDate":None}]}
        healthy=copy.deepcopy(s);healthy["paths"]=good
        return s,healthy,t
    def test_known_wrong_and_confidence_regressions_block(self):
        old,new,p=self.setup_snapshot()
        with self.assertRaises(GuardRecertificationError):validate_targets(old,p)
        self.assertEqual(validate_targets(new,p)["matchedVerifiedTargets"],1)
        new["pathProvenance"]["0"]={}
        with self.assertRaises(GuardRecertificationError):validate_targets(new,p)
    def test_exact_timetable_coverage_regressions_block(self):
        old,new,p=self.setup_snapshot()
        self.assertEqual(validate_coverage(old,new,identical_input=True)["coverageLoss"],0)
        new["trains"][0][3]=[-1]
        with self.assertRaises(GuardRecertificationError):validate_coverage(old,new,identical_input=True)
    def test_verified_station_field_receipts_and_count_cannot_silently_disappear(self):
        _,new,p=self.setup_snapshot()
        p["stationFieldScopes"]=[{"stations":{"AAA":["始发",1.,1.],"BBB":["到达",2.,2.]},"metric":"verifiedGuangdongStationFields","count":2}]
        new["missingGeometryAudit"]={"verifiedGuangdongStationFields":2}
        self.assertEqual(validate_station_fields(new,p),{"verifiedGuangdongStationFields":2})
        new["missingGeometryAudit"]["verifiedGuangdongStationFields"]=0
        with self.assertRaises(GuardRecertificationError):validate_targets(new,p)
        new["missingGeometryAudit"]["verifiedGuangdongStationFields"]=2
        new["stations"][1][2]=3.
        with self.assertRaises(GuardRecertificationError):validate_targets(new,p)
    def test_certified_multiple_original_track_station_projections_are_counted(self):
        _,new,p=self.setup_snapshot()
        p["stationFieldScopes"]=[{"stations":{code:[name,x,y]},"metric":"verifiedMultiStationAnchors","count":1} for code,name,x,y in new["stations"]]
        new["missingGeometryAudit"]={"verifiedMultiStationAnchors":2}
        self.assertEqual(validate_targets(new,p)["verifiedStationFieldScope"],{"verifiedMultiStationAnchors":2})
        new["missingGeometryAudit"]["verifiedMultiStationAnchors"]=1
        with self.assertRaises(GuardRecertificationError):validate_targets(new,p)
    def test_exact_field_anchor_provenance_is_required(self):
        old,new,p=self.setup_snapshot(); p["targets"][0]["correctAnchorEvidence"]="verified-station-original-edge-projection"
        with self.assertRaises(GuardRecertificationError):validate_targets(new,p)
        new["pathProvenance"]["0"]["anchorEvidence"]="verified-station-original-edge-projection"
        self.assertEqual(validate_targets(new,p)["matchedVerifiedTargets"],1)
    def test_unrelated_train_identity_not_misclassified(self):
        old,new,p=self.setup_snapshot()
        old["trains"][0][4]="different"
        self.assertEqual(validate_targets(old,p)["matchedVerifiedTargets"],0)
class StationScopeEvidencePresenceTest(unittest.TestCase):
    def test_historical_graph_without_line_identity_keeps_original_behavior_but_live_graph_fails_closed(self):
        from types import SimpleNamespace
        from pathlib import Path
        from rail_hua_north import verified_hua_north_scope
        from rail_xwq_hua import verify_xwq_graph_scope
        from rail_station_evidence_rebind import verify_station_evidence_scope
        for verify in (verified_hua_north_scope,verify_xwq_graph_scope,verify_station_evidence_scope):
            historical=SimpleNamespace(root=Path('unused'),manifest={},version='20261004-v1')
            self.assertIsNone(verify(historical))
            live=SimpleNamespace(root=Path('unused'),manifest={},version='202612232121-v1')
            with self.assertRaises(GuardRecertificationError):verify(live)

if __name__=="__main__":unittest.main()
