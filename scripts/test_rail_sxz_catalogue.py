import unittest
from rail_station_identity import RECORDS, REGISTRY, constrain_named_candidates, corrected_graph_stations

class SuixiCatalogue(unittest.TestCase):
    def test_sxz_catalogue_matches_current_old_station_not_mislabeled_new_station(self):
        old={'id':1692209475,'coordinate':[110.2624679,21.4008526],'tags':{'name':'遂溪','name:zh':'遂溪','railway':'station','public_transport':'station'}}
        wrong={'id':13374222462,'coordinate':[110.2371545,21.3334454],'tags':{'name':'遂溪南','name:zh':'遂溪','official_name':'遂溪南站','railway':'station','train':'yes'}}
        # Even a near mislabeled future construction site cannot qualify.
        fake={**wrong,'coordinate':old['coordinate']};construction={**old,'tags':{**old['tags'],'construction':'station'}}
        self.assertIn('SXZ',RECORDS)
        self.assertEqual(constrain_named_candidates('SXZ','遂溪',[wrong,fake,construction,old],None,[]),[old])
        self.assertEqual(constrain_named_candidates('XYZ','遂溪',[fake],None,[]),[fake])
        self.assertEqual(constrain_named_candidates('SXZ','遂溪南',[wrong],None,[]),[wrong])
        self.assertTrue(RECORDS['SXZ']['coordinateOnly'])
    def test_catalogue_correction_never_overlays_a_graph_station_or_timetable(self):
        from rail_missing_geometry import STATION_EVIDENCE
        self.assertNotIn("SXZ",STATION_EVIDENCE)
        row={'name':'遂溪','coordinate':[110.2371545,21.3334454],'candidates':[]};a={'SXZ':row}
        self.assertIs(corrected_graph_stations(a,REGISTRY['graphVersion'],REGISTRY['graphSha256'],[],[])['SXZ'], row)

    def test_donghai_catalogue_retains_jixi_station_not_same_name_quanzhou_construction(self):
        self.assertIn('DHB',RECORDS)
        existing={'id':9137873809,'coordinate':[131.3072726,45.2883303],'tags':{'name':'东海','name:zh':'东海','railway':'station','operator':'中国铁路哈尔滨局集团有限公司 鸡西车务段'}}
        unrelated={'id':14486288323,'coordinate':[118.6724576,24.8627251],'tags':{'name':'东海','railway':'station','train':'yes'}}
        self.assertTrue(RECORDS['DHB']['coordinateOnly'])
        self.assertEqual(constrain_named_candidates('DHB','东海',[existing,unrelated],None,[]),[existing])
        self.assertEqual(constrain_named_candidates('DHB','东海',[unrelated],None,[]),[])
        from rail_missing_geometry import STATION_EVIDENCE
        self.assertNotIn('DHB',STATION_EVIDENCE)
