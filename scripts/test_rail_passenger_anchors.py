import unittest
from rail_passenger_anchors import restrict_station_index

class PassengerAnchors(unittest.TestCase):
 def setUp(self):
  self.nodes=[(0,0),(1,0),(2,0),(3,0),(4,0)]
  self.edges=[(0,1,100,0,0),(1,2,100,0,0),(2,3,80,200,1),(3,4,80,200,1)]
  self.index={'ABC':{'name':'试站','coordinate':[2,0],'candidates':[1,3]},'OTHER':{'name':'其他','coordinate':[1,0],'candidates':[1]}}
  self.rules={'ABC':{'name':'试站','coordinate':[2,0],'candidates':[1,3],'ref':'1234','relation':4321,'excluded':{1:{'coordinate':[1,0],'incident':{0:101,1:102}}}}}
  self.ways={0:101,1:102};self.identities={101:(['货线'],['1234'],[4321]),102:(['货线'],['1234'],[4321])}
 def test_only_verified_freight_anchor_removed(self):
  result,n=restrict_station_index(self.index,self.nodes,self.edges,self.ways,self.identities,self.rules)
  self.assertEqual(n,1);self.assertEqual(result['ABC']['candidates'],[3]);self.assertEqual(self.index['ABC']['candidates'],[1,3]);self.assertEqual(result['OTHER'],self.index['OTHER'])
 def test_wrong_identity_way_or_topology_refused(self):
  for edges,ways,ident in [(self.edges+[(1,4,80,200,1)],self.ways,self.identities),(self.edges,{0:999,1:102},self.identities),(self.edges,self.ways,{101:([],['1234','3056'],[4321]),102:self.identities[102]})]:
   self.assertEqual(restrict_station_index(self.index,self.nodes,edges,ways,ident,self.rules),(self.index,0))
 def test_wrong_station_or_coordinates_refused(self):
  wrong={**self.index,'ABC':{**self.index['ABC'],'name':'同码异站'}}
  self.assertEqual(restrict_station_index(wrong,self.nodes,self.edges,self.ways,self.identities,self.rules),(wrong,0))
  self.assertEqual(restrict_station_index(self.index,[(0,0),(1,1),*self.nodes[2:]],self.edges,self.ways,self.identities,self.rules),(self.index,0))
 def test_unrecognized_snapshot_keeps_original_index(self):
  from rail_passenger_anchors import passenger_station_index
  class Graph: version='new-version';stations=self.index
  self.assertEqual(passenger_station_index(Graph()),(self.index,0))
 def test_no_surviving_passenger_anchor_refused(self):
  only={'ABC':{**self.index['ABC'],'candidates':[1]}}; rule={'ABC':{**self.rules['ABC'],'candidates':[1]}}
  self.assertEqual(restrict_station_index(only,self.nodes,self.edges,self.ways,self.identities,rule),(only,0))

class PassengerRouteSelection(unittest.TestCase):
 def test_requires_original_false_terminal_and_both_path_fingerprints(self):
  from unittest.mock import patch
  import rail_passenger_anchors as p
  key=(("ABC","试站"),("DEF","客站"),1)
  olds=([0],[0]);news=([1],[1]);edges=[(0,2,1200,0,0),(1,2,1250,0,0)]
  points=lambda *args:[(0,0),(1,1)]
  ambiguity=lambda *args:False
  with patch.object(p,'VERIFIED_PASSENGER_CORRIDORS',{key:(p.route_fingerprint(olds[0]),p.route_fingerprint(news[0]))}):
   def select(k=key,old=olds,new=news,s=(0,1),e=(2,),ns=(1,),ne=(2,),amb=ambiguity):
    return p.select_verified_passenger_route(k,old,new,edges,[],None,s,e,ns,ne,points,amb)
   self.assertEqual(select(),(news,True))
   self.assertEqual(select(s=(0,1),ns=(0,1)),(olds,False))
   self.assertEqual(select(k=(("ABC","试站"),("DEF","另站"),1)),(olds,False))
   self.assertEqual(select(new=([0],[0])),(olds,False))
   with patch.object(p,'route_fingerprint',wraps=p.route_fingerprint):
    self.assertEqual(select(amb=lambda pts,alts,ids,g:ids==news[0]),(olds,False))
