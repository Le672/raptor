import unittest
from types import SimpleNamespace
import rail_guangdong_station_fields as f
from rail_missing_geometry import verified_interior_projection

class GuangdongStationFields(unittest.TestCase):
    def setup_pair(self):
        g=SimpleNamespace(nodes=[[10,10],[10,10.001],[10.002,10],[10.002,10.001]],stations={'GBA':{'name':'广州白云','coordinate':[10,10],'candidates':[0,2]}})
        pair={'GBA':{'name':'广州白云','previousCoordinate':[10,10],'coordinate':[10,10],'expectedIndex':g.stations['GBA'],'sources':['official'],'nativeNodes':[{'node':0,'coordinate':[10,10],'edges':[{'edge':0,'edgeRecord':[0,1,100,80,0]}]}],'projections':[]},'GZA':{'name':'广州白云','previousCoordinate':[10,10],'coordinate':[10.002,10],'expectedIndex':None,'sources':['city'],'nativeNodes':[{'node':2,'coordinate':[10.002,10],'edges':[{'edge':1,'edgeRecord':[2,3,100,160,0]}]}],'projections':[]}}
        rows={c:(i,[c,'广州白云',10,10]) for i,c in enumerate(pair)}
        return g,pair,rows
    def test_pair_separates_native_fields_and_corrects_only_verified_code(self):
        g,pair,rows=self.setup_pair();result=f.verify_field_pair(g,rows,pair,lambda rec:True,verified_interior_projection)
        self.assertIsNotNone(result);idx,groups,corr=result
        self.assertEqual(idx['GBA']['candidates'],[0]);self.assertEqual(idx['GZA']['candidates'],[2]);self.assertEqual(corr['GZA']['corrected'],[10.002,10]);self.assertNotIn('GBA',corr);self.assertEqual(groups,{})
        self.assertEqual(g.stations['GBA']['candidates'],[0,2]);self.assertEqual(rows['GZA'][1][2:],[10,10])
    def test_incomplete_bad_or_same_field_fails_entire_pair(self):
        g,pair,rows=self.setup_pair();self.assertIsNone(f.verify_field_pair(g,rows,pair,lambda rec:rec['edge']==0,verified_interior_projection))
        rows['GZA'][1][1]='广州南';self.assertIsNone(f.verify_field_pair(g,rows,pair,lambda rec:True,verified_interior_projection));rows['GZA'][1][1]='广州白云'
        pair['GZA']['nativeNodes']=pair['GBA']['nativeNodes'];self.assertIsNone(f.verify_field_pair(g,rows,pair,lambda rec:True,verified_interior_projection));
    def test_wrong_manifest_cannot_apply_fields(self):
        self.assertEqual(f.verified_guangdong_station_fields(SimpleNamespace(version='202701010000-v1'),[],[],verified_interior_projection),({}, {}, {}))
