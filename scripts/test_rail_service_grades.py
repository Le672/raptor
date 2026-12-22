import hashlib
import json
import tempfile
import unittest
import shutil
from pathlib import Path
from rail_service_grades import LineGroups, service_grade, service_class, classify_services, route_jobs

class ServiceGrades(unittest.TestCase):
    def test_departure_day_and_speed_bands(self):
        self.assertEqual(service_grade('T12','2026-12-27'), (140,0))
        self.assertEqual(service_grade('T12','2026-12-28'), (300,2))
        self.assertEqual(service_grade('K12','2026-12-28'), (250,2))
        self.assertEqual(service_grade('G12','2026-12-28'), (350,2))
        self.assertEqual(service_grade('X12','2026-12-28'), (400,2))
        self.assertEqual([service_class(x) for x in [0,120,140,160,200,250,300,350,400]],list(range(9)))

    def test_explicit_line_membership_not_proximity(self):
        metadata={1:(["甲线"],["0001"],[7]),2:(["乙线"],["0002"],[8]),3:([],[],[7]),4:([],[],[7,8]),5:([],[],[])}
        keys=LineGroups(metadata)
        self.assertEqual(keys.key(metadata[3]),'ref:0001')
        self.assertIsNone(keys.key(metadata[4]))
        self.assertIsNone(keys.key(metadata[5]))

    @unittest.skipUnless(shutil.which("g++"), "C++ toolchain required")
    def test_graph_routes_high_and_classic_services_on_separate_tracks(self):
        nodes=[[110,30],[110.01,30],[110.02,30],[110.01,30.002]]
        edges=[[0,1,1000,120,0],[1,2,1000,120,0],[0,3,1100,350,1],[3,2,1100,350,1], [0,2,100,350,8]]
        stations=[{'coordinate':nodes[0],'candidates':[0]},{'coordinate':nodes[2],'candidates':[2]}]
        jobs=[{'a':0,'b':1,'profile':2,'speed':350,'seconds':300},{'a':0,'b':1,'profile':0,'speed':120,'seconds':300}]
        high,classic=list(route_jobs(nodes,edges,jobs,stations))
        self.assertEqual(high,[2,3]); self.assertEqual(classic,[0,1])

    def test_whole_line_uses_max_service_grade_without_segment_speed(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);version='20261222-v1'
            def asset(name,**data):
                raw=json.dumps(dict(data,version=version)).encode(); (root/name).write_bytes(raw);return dict(file=name,bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest())
            nodes=asset('nodes',first=0,nodes=[[110,30],[110.02,30],[110.04,30],[110.06,30]])|{'count':4}
            edges=asset('edges',first=0,edges=[[0,1,2500,80,0],[1,2,2500,400,0],[2,3,2500,350,0],[0,1,100,350,2]])|{'count':4}
            graph=asset('graph',nodeFiles=[nodes],edgeFiles=[edges],stations={'AAA':{'name':'甲','coordinate':[110,30],'candidates':[0]},'BBB':{'name':'乙','coordinate':[110.02,30],'candidates':[1]}})
            ids=asset('identity',ways=[[1,['甲线'],['0001'],[7]],[2,['甲线'],['0001'],[7]],[3,['乙线'],['0002'],[8]],[4,['甲线'],['0001'],[7]]])
            geo=asset('geometry',first=0,osmWays=[1,2,3,4])|{'count':4}
            manifest=dict(version=version,counts={'edges':4},graph=graph,geometry=[geo],lineIdentity=ids)
            timetable={'schema':1,'feedDate':'2026-12-28','days':[['2026-12-28',2,None]],'stations':[['AAA','甲',110,30],['BBB','乙',110.02,30]],'trains':[['T1',1,[[0,0,0],[1,600,600]],[]],['G1',1,[[0,0,0],[1,600,600]],[]]]}
            classes,audit=classify_services(root,manifest,timetable,route_function=lambda *a: iter([[0]]))
            self.assertEqual(classes,[7,7,0,0])
            self.assertEqual(audit['lines']['ref:0001']['train'],'G1')
            self.assertEqual(audit['match']['lineService']['edges'],2)
            self.assertEqual(audit['match']['excluded']['edges'],1)

if __name__=='__main__': unittest.main()
