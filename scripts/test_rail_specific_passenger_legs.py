import unittest
from unittest.mock import patch
import rail_specific_passenger_legs as s

class SpecificPassengerLegs(unittest.TestCase):
 def test_real_only_eight_precise_rules(self):
  self.assertEqual(set(s.RULES),{('D195','550000D19501'),('D196','710000D19600'),('D76','5700000D7600'),('D78','7600000D7800'),('Z1288','6b000Z128800'),('Z1286','65000Z128600'),('Z56','6b00000Z5600'),('V458','6b0000V45800')})
  self.assertEqual(len(s.RULES),8)
  for r in s.RULES.values():self.assertEqual(s.path_digest(r['newEdges']),r['newEdgeSha'])
 def test_exact_route_and_no_mismatch_or_unverified_geometry(self):
  stations=[['A','甲',0,0],['B','乙',2,0]];tr=['D1',1,[[0,1,1],[1,100,100]],[],'ID1'];key=(('A','甲'),('B','乙'),1)
  edges=[(0,2,10,0,0),(0,1,4,0,0),(1,2,5,0,0)]
  old=[0];new=[1,2];oldpts=[[0.,0.],[2.,0.]];newpts=[[0.,0.],[1.,0.],[2.,0.]]
  anchors=[({'name':'甲','coordinate':[0.,0.]},[0]),({'name':'乙','coordinate':[2.,0.]},[2])]
  rule={'line':key[:2],'profile':1,'scheduleSha':s.service_digest(tr,stations),'runtime':99,'oldEdgeSha':s.path_digest(old),'oldPointSha':s.point_digest(oldpts),'newEdges':new,'newEdgeSha':s.path_digest(new),'newPointSha':s.point_digest(newpts),'fromNode':0,'toNode':2,'oldHistoricalPriorSha':None,'availablePriorSha':None,'priorDate':None,'oldLow':True,'newLow':True,'newLengthMillimeters':9000}
  arguments={'rules':{('D1','ID1'):rule},'key':key,'tr':tr,'index':0,'limit':15,'path':old,'coords':oldpts,'historical':False,'low':True,'prior_points':None,'prior_date':None,'stations':stations,'matches':anchors,'edges':edges,'nodes':[], 'geometry':None,'route_points':lambda *args:newpts,'follows_stop_order':lambda *args:True}
  self.assertEqual(s.select_specific_passenger_leg(**arguments),(new,newpts))
  for field,bad in [('tr',['D1',1,tr[2],[],'OTHER']),('key',(key[0],key[1],0)),('path',[2]),('coords',[[0.,0.],[1.,0.]]),('historical',True),('limit',8),('low',False),('follows_stop_order',lambda *args:False),('route_points',lambda *args:None),('matches',[(anchors[0][0],[1]),anchors[1]])]:
   args={**arguments,field:bad};self.assertIsNone(s.select_specific_passenger_leg(**args),field)
  histprior=[[0.,0.],[1.,0.]]; hist={**rule,'oldHistoricalPriorSha':s.prior_digest(histprior),'availablePriorSha':s.prior_digest(histprior),'priorDate':'2026-12-20','oldLow':False}
  args={**arguments,'rules':{('D1','ID1'):hist},'historical':True,'low':False,'prior_points':histprior,'prior_date':'2026-12-20'}
  self.assertEqual(s.select_specific_passenger_leg(**args),(new,newpts))
  self.assertIsNone(s.select_specific_passenger_leg(**{**args,'prior_points':[[1.,0.],[2.,0.]]}))
  self.assertIsNone(s.select_specific_passenger_leg(**{**args,'prior_date':'2026-12-21'}))
  unused={**hist,'oldHistoricalPriorSha':None,'newLow':False}
  args={**args,'rules':{('D1','ID1'):unused},'historical':False}
  self.assertEqual(s.select_specific_passenger_leg(**args),(new,newpts))
  self.assertIsNone(s.select_specific_passenger_leg(**{**args,'prior_points':None,'prior_date':None}))
 def test_wrong_graph_disables_every_rule(self):
  class Graph:version='new'
  self.assertEqual(s.verified_specific_passenger_legs(Graph()),{})
