import unittest

from rail_national_corridor import choose_supported_route

class CorridorRouteTest(unittest.TestCase):
    def setUp(self):
        self.nodes = [(0,0),(5000,60),(10000,0),(5000,155),(5000,62)]
        self.prior = [(0,0),(10000,0)]

    def test_connected_bend_replaces_chord(self):
        edges = [(0,1,[(0,0),(5000,60)]),(1,2,[(5000,60),(10000,0)])]
        geometry, reason = choose_supported_route(self.prior, self.nodes, edges, [0], [2])
        self.assertEqual(reason,"corrected")
        self.assertEqual(geometry,[self.nodes[i] for i in (0,1,2)])

    def test_alternate_corridor_is_not_guessed_and_disconnected_fails_closed(self):
        edges = [(0,1,[self.nodes[0],self.nodes[1]]),(1,2,[self.nodes[1],self.nodes[2]]),
                 (0,3,[self.nodes[0],self.nodes[3]]),(3,2,[self.nodes[3],self.nodes[2]])]
        self.assertEqual(choose_supported_route(self.prior,self.nodes,edges,[0],[2]), (None,"ambiguous"))
        self.assertEqual(choose_supported_route(self.prior,self.nodes,edges[:1],[0],[2]), (None,"disconnected"))

    def test_parallel_track_is_the_same_corridor_not_an_alternate_route(self):
        edges = [(0,1,[self.nodes[0],self.nodes[1]]),(1,2,[self.nodes[1],self.nodes[2]]),
                 (0,4,[self.nodes[0],self.nodes[4]]),(4,2,[self.nodes[4],self.nodes[2]])]
        self.assertEqual(choose_supported_route(self.prior,self.nodes,edges,[0],[2])[1],"corrected")
