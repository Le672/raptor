import unittest
from rail_hua_north import hua_overlay,eligible_hua_member,validate_hua_member
from rail_specific_passenger_legs import service_digest,point_digest

class HuaNorthTests(unittest.TestCase):
    def test_only_approved_overlay_scope_and_original_split(self):
        edges=[(0,1,100,300,1),(1,2,25,0,2),(2,3,10,0,2),(1,3,100,0,1),(4,5,20,0,1)]
        scope={'allowed':{0,1},'opened':{1}}
        out=hua_overlay(edges,scope,{4:0})
        self.assertEqual([e[4] for e in out],[1,0,2,3,1])
        self.assertEqual([e[4] for e in edges],[1,2,2,1,1])
    def test_complete_service_and_exact_route_required(self):
        stations=[['HUA','惠州北',114.3,23.1],['GOG','赣州西',114.4,25.8],['OTHER','另一站',115,20]]
        tr=['G123',1,[[0,0,0],[1,3600,3600]],[-1],'123456789012']
        pts=[[114.3,23.1],[114.4,25.8]]
        r={'from':stations[0][:2],'to':stations[1][:2],'runtime':3600,'length':100,'pointSha':point_digest(pts)}
        scope={'rules':{(service_digest(tr,stations),0):r},'trainKeys':{(tr[0],tr[4])}};key=(tuple(r['from']),tuple(r['to']),2)
        self.assertTrue(validate_hua_member(scope,tr,0,stations,key,100,[0],pts,[(0,1,100,300,1)],False))
        self.assertFalse(validate_hua_member(scope,tr,0,stations,key,99.9,[0],pts,[(0,1,100,300,1)],False))
        self.assertFalse(validate_hua_member(scope,tr,0,stations,key,100,[0],pts,[(0,1,100,300,1)],True))
        modified=[*tr];modified[0]='G124'
        self.assertIsNone(eligible_hua_member(scope,modified,0,stations,key))

if __name__=='__main__':unittest.main()
