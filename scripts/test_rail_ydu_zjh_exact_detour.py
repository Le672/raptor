import unittest,copy,collections,json,tempfile
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
from rail_specific_passenger_legs import service_digest
from rail_ydu_zjh_exact_detour import fill_verified_ydu_zjh
class ExactDetourTests(unittest.TestCase):
    def setUp(self):
        self.stations=[['YDU','扬州东',119.52332,32.40661],['ZJH','镇江',119.42699,32.19966]]
        self.tr=['G8365',1,[[0,0,0],[1,1740,1740]],[-1],'48000G836501']
        self.days=[['2026-12-24']];self.paths=[];self.meta={};self.report=collections.Counter()
        self.cert={'stations':{x[0]:{'name':x[1],'coordinate':x[2:]} for x in self.stations},'members':[{'code':self.tr[0],'trainNo':self.tr[4],'serviceSha':service_digest(self.tr,self.stations),'legIndex':0,'runtime':1740,'profile':2,'pair':['YDU','ZJH'],'candidates':[0]}]}
        self.graph=SimpleNamespace(version='202612232121-v1',stations={});self.routes={0:{'direction':['YDU','ZJH'],'length':69326.29,'points':[[1.,2.],[3.,4.]],'nodes':set()}}
    def execute(self):
        with tempfile.TemporaryDirectory() as root:
            p=Path(root)/'c.json';p.write_text(json.dumps(self.cert))
            with patch('rail_ydu_zjh_exact_detour.CERT',p),patch('rail_ydu_zjh_exact_detour.BuildGraph',return_value=self.graph) as build,patch('rail_ydu_zjh_exact_detour.read_routes',return_value=self.routes):
                fill_verified_ydu_zjh([self.tr],self.stations,self.paths,Path(root),self.days,self.meta,self.report)
                return build.called
    def test_exact_missing_only(self):
        self.assertTrue(self.execute());self.assertEqual(self.tr[3],[0]);self.assertEqual(self.report['verifiedYangzhouZhenjiangDetourLegs'],1);self.assertEqual(self.meta['0']['confidence'],'low')
    def test_never_replace_current_valid_path(self):
        self.paths=[[[5.,6.],[7.,8.]]];self.tr[3]=[0];self.assertFalse(self.execute());self.assertEqual(len(self.paths),1)
    def test_changed_identity_runtime_or_station_not_applied(self):
        for modifier in (lambda:self.tr.__setitem__(4,'another'),lambda:self.tr[2][1].__setitem__(1,1800),lambda:self.stations[1].__setitem__(2,119.4)):
            self.setUp();modifier();self.assertFalse(self.execute());self.assertEqual(self.tr[3],[-1])
    def test_speed_budget_is_not_overridden(self):
        self.routes[0]['length']=999999.;self.assertTrue(self.execute());self.assertEqual(self.tr[3],[-1])
    def test_wrong_direction_is_not_applied(self):
        self.routes[0]['direction']=['ZJH','YDU'];self.assertTrue(self.execute());self.assertEqual(self.tr[3],[-1])
if __name__=='__main__':unittest.main()
