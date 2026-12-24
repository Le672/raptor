import unittest
from unittest.mock import patch
import rail_intercity_field as city

class IntercityFieldTests(unittest.TestCase):
 def test_exact_current_group_identity_and_direction(self):
  key=(("AAA","甲"),("BBB","乙"),1);ids=[('S1','service1'),('S2','service2')];rule={key:('a','b',frozenset(ids))}
  with patch.object(city,'ROUTES',rule):
   self.assertTrue(city.eligible_intercity_group(key,ids))
   self.assertFalse(city.eligible_intercity_group(key,[ids[0],('D1','service2')]))
   self.assertFalse(city.eligible_intercity_group(key,[('S1','other'),ids[1]]))
   self.assertFalse(city.eligible_intercity_group(key[::-1],ids))
 def test_only_verified_new_and_old_route_no_ambiguity(self):
  key=(("AAA","甲"),("BBB","乙"),1);a=([0],[0]);b=([1],[1]); edges=[(0,2,7000,0,0),(1,3,7750,0,0)];rule={key:(city.route_fingerprint(a[0]),city.route_fingerprint(b[0]),frozenset([('S1','id')]))}
  with patch.object(city,'ROUTES',rule):
   args=(key,a,b,edges,[],None,[0],[2],[1],[3],lambda *args:[(0,0),(1,1)])
   self.assertEqual(city.select_intercity_route(*args,lambda *args:False),(b,True))
   self.assertEqual(city.select_intercity_route(*args,lambda pts,alts,ids,g:ids==b[0]),(a,False))
   self.assertEqual(city.select_intercity_route(key,a,([0],[0]),*args[3:],lambda *args:False),(a,False))
 def test_unknown_graph_must_not_enable_fields(self):
  class Graph:version='new'
  self.assertEqual(city.verified_intercity_fields(Graph()),{})
