import unittest
from unittest.mock import patch
import rail_specific_passenger_legs as s

class SpecificPassengerLegs(unittest.TestCase):
 def test_real_only_nine_precise_rules(self):
  self.assertEqual(set(s.RULES),{('D195','550000D19501'),('D196','710000D19600'),('D76','5700000D7600'),('D78','7600000D7800'),('D90','6500000D9002'),('Z1288','6b000Z128800'),('Z1286','65000Z128600'),('Z56','6b00000Z5600'),('V458','6b0000V45800')})
  self.assertEqual(len(s.RULES),9)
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
 def test_d90_true_station_departure_and_reject_stale_anchor(self):
  actual=s.RULES[('D90','6500000D9002')]
  self.assertEqual(actual['fromNode'],258119)
  self.assertEqual(actual['newEdges'][:7],[283944,283945,283946,283947,283479,283739,283491])
  self.assertEqual(actual['newPointSha'],'de6a68eb83ea76735abd3ee1a2da9310fd3d5db8a06dc0a3b4b9219218cc76bb')
  # A minimal selector fixture tests the actual D90 anchor IDs, not a
  # synthetic claim about the railway. The stale 1.645km-outside anchor is
  # not permitted even if every other route fingerprint agrees.
  stations=[['CZQ','郴州',113.0277796,25.8112435],['ZZQ','株洲',113.151682,27.838836]]
  tr=['D90',1,[[0,0,0],[1,10800,10800]],[],'6500000D9002'];key=actual['line']+(actual['profile'],)
  edges=[(258119,258118,10,0,0),(258119,258118,9,0,0)]
  old,new=[0],[1];oldpts=[[1.,2.],[3.,4.]];newpts=[[1.,2.],[2.,3.],[3.,4.]]
  rule={**actual,'scheduleSha':s.service_digest(tr,stations),'oldEdgeSha':s.path_digest(old),'oldPointSha':s.point_digest(oldpts),'newEdges':new,'newEdgeSha':s.path_digest(new),'newPointSha':s.point_digest(newpts),'newLengthMillimeters':9000}
  matches=[({'name':'郴州','coordinate':stations[0][2:]},[258119,258149]),({'name':'株洲','coordinate':stations[1][2:]},[258118])]
  args={'rules':{('D90','6500000D9002'):rule},'key':key,'tr':tr,'index':0,'limit':15,'path':old,'coords':oldpts,'historical':False,'low':True,'prior_points':None,'prior_date':None,'stations':stations,'matches':matches,'edges':edges,'nodes':[],'geometry':None,'route_points':lambda *a:newpts,'follows_stop_order':lambda *a:True}
  self.assertEqual(s.select_specific_passenger_leg(**args),(new,newpts))
  bad={**rule,'fromNode':208815}
  with patch.object(s,'path_digest',wraps=s.path_digest) as digest:
   self.assertIsNone(s.select_specific_passenger_leg(**{**args,'rules':{('D90','6500000D9002'):bad}}))
   self.assertGreater(digest.call_count,0)
 def test_wrong_graph_disables_every_rule(self):
  class Graph:version='new'
  self.assertEqual(s.verified_specific_passenger_legs(Graph()),{})
