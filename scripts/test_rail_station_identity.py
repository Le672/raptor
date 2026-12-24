import unittest
from rail_station_identity import REGISTRY, RECORDS, corrected_graph_stations, constrain_named_candidates
class Identity(unittest.TestCase):
    def test_exact_identity_rejects_remote_same_name(self):
        row=RECORDS["XDB"]
        wrong={"coordinate":row["previousGraphCoordinate"]}
        right={"coordinate":row["coordinate"]}
        self.assertEqual(constrain_named_candidates("XDB","向阳",[wrong,right],None,[]),[right])
        self.assertEqual(constrain_named_candidates("XDB","向阳",[wrong],None,[]),[])
        self.assertEqual(constrain_named_candidates("XDB","异名",[wrong],None,[]),[wrong])
    def test_unreferenced_remote_replacement_leaves_prior(self):
        old={"name":"甲","coordinate":[100,30]}
        far={"coordinate":[120,40]}
        self.assertEqual(constrain_named_candidates("ZZZ","甲",[far],old,[]),[])
        self.assertEqual(constrain_named_candidates("ZZZ","甲",[far],old,[far]),[far])
    def test_overlay_gates_manifest_and_old_identity(self):
        row=RECORDS["JXF"]
        base={"JXF":{"name":row["name"],"coordinate":row["previousGraphCoordinate"],"candidates":row["previousCandidates"]},"ABC":{"name":"保留"}}
        self.assertIs(corrected_graph_stations(base,"future",REGISTRY["graphSha256"],[],[]),base)
        fixed=corrected_graph_stations(base,REGISTRY["graphVersion"],REGISTRY["graphSha256"],[],[])
        self.assertEqual(fixed["JXF"]["coordinate"],row["coordinate"])
        self.assertEqual(fixed["JXF"]["candidates"],[])
        self.assertIs(fixed["ABC"],base["ABC"])
        self.assertEqual(base["JXF"]["coordinate"],row["previousGraphCoordinate"])
