import unittest
from unittest.mock import patch
import rail_history_prior_guard as guard

class HistoryPriorGuard(unittest.TestCase):
 def test_exact_evidence_only(self):
  key=(("ABC","甲站"),("DEF","乙站"),1)
  prior=[[1,2],[2,3]];wrong=[4,5];correct=[6,7]
  target=('D001','identity');other=('D002','other')
  rule={key:(guard.prior_fingerprint(prior),guard.route_fingerprint(wrong),guard.route_fingerprint(correct),frozenset([target]))}
  with patch.object(guard,'RULES',rule):
   self.assertTrue(guard.reject_verified_bad_prior(True,'2026-12-20',key,prior,wrong,correct,target))
   self.assertFalse(guard.reject_verified_bad_prior(False,'2026-12-20',key,prior,wrong,correct,target))
   self.assertFalse(guard.reject_verified_bad_prior(True,'2026-12-21',key,prior,wrong,correct,target))
   self.assertFalse(guard.reject_verified_bad_prior(True,'2026-12-20',key,prior,wrong,correct,other))
   self.assertFalse(guard.reject_verified_bad_prior(True,'2026-12-20',key,prior,[5,4],correct,target))
   self.assertFalse(guard.reject_verified_bad_prior(True,'2026-12-20',key,prior,wrong,[7,6],target))
   self.assertFalse(guard.reject_verified_bad_prior(True,'2026-12-20',key,prior[::-1],wrong,correct,target))
   self.assertFalse(guard.reject_verified_bad_prior(True,'2026-12-20',(("ABC","同码异站"),key[1],1),prior,wrong,correct,target))
