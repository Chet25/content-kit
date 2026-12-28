import unittest
from checks.scale import plan, percentiles


class ScaleTests(unittest.TestCase):
    def test_mix(self):
        self.assertEqual(plan(1, 1), [(1, 0, 0)])
        self.assertEqual(plan(10, 1), [(10, 0, 0)])
        self.assertEqual(plan(100, 1), [(93, 5, 2)])
        self.assertEqual(plan(10000, 4), [(2325, 125, 50)] * 4)
        self.assertEqual([sum(group) for group in zip(*plan(1000, 4))], [930, 50, 20])

    def test_percentiles(self):
        self.assertEqual(percentiles(list(range(100, 0, -1))), [50, 95, 99])
