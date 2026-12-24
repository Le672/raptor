import unittest
from rail_xwq_hua import prepare_xwq_scope,eligible_xwq_member,validate_xwq_member
from rail_missing_geometry import verified_interior_projection,split_verified_station_vertices
from rail_specific_passenger_legs import service_digest,point_digest

class XwqHuaTest(unittest.TestCase):
    def test_scoped_boarding_point_stays_closed_in_normal_graph(self):
        a=[10,20];b=[10.01,20];point=[10.005,20.0001]
        nodes=[a,b];edges=[(0,1,1000,0,2)];lines=[[a,b]]
        d,t,p=verified_interior_projection(point,a,b)
        scope={'projection':(d,0,0,t,p),'edgeRecord':list(edges[0]),'anchorStation':['XWQ','广州新塘',*point]}
        origins={}
        nn,ee,ll,anchor=prepare_xwq_scope(nodes,edges,lines,scope,split_verified_station_vertices,origins)
        self.assertEqual(tuple(nn[anchor]),p);self.assertEqual([e[4] for e in ee],[2,2])
        self.assertEqual(origins,{1:0});self.assertEqual(edges,[(0,1,1000,0,2)])
    def test_exact_profile_full_service_and_point_hash(self):
        s=[['XWQ','广州新塘',113,23],['HUA','惠州北',114,23]]
        t=['C6776',1,[[0,0,0],[1,1680,1680]],[-1],'63000C677601']
        pts=[s[0][2:],s[1][2:]];r={'from':s[0][:2],'to':s[1][:2],'runtime':1680,'length':100,'pointSha':point_digest(pts)}
        scope={'rules':{(service_digest(t,s),0):r},'trainKeys':{(t[0],t[4])}}
        key=(tuple(r['from']),tuple(r['to']),1)
        self.assertTrue(validate_xwq_member(scope,t,0,s,key,100,[0],pts,[(0,1,100,250,1)],False))
        self.assertFalse(validate_xwq_member(scope,t,0,s,key,99,[0],pts,[(0,1,100,250,1)],False))
        self.assertIsNone(eligible_xwq_member(scope,t,0,s,(*key[:2],2)))
        self.assertFalse(validate_xwq_member(scope,t,0,s,key,100,[0],pts,[(0,1,100,250,1)],True))

if __name__=='__main__':unittest.main()
