"""The files the site and the JavaScript tests read are what the Python model writes today.
Run from the project folder:  python -m unittest tests.test_golden
"""
import json
import math
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from tools import write_golden as W  # noqa: E402


def same(a, b):
    """Equal structures, with numbers compared to 1e-9 relative."""
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None or isinstance(a, str) or isinstance(b, str):
        return a == b
    return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)


def stored(path):
    with open(os.path.join(ROOT, path), encoding='utf-8') as f:
        return json.load(f)


class Golden(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.params, cls.golden = W.build()

    def test_files_are_current(self):
        self.assertTrue(same(stored('site/static/params.json'), self.params), 'site/static/params.json is out of date')
        self.assertTrue(same(stored('tests/golden.json'), self.golden), 'tests/golden.json is out of date')

    def test_params_file_has_what_the_site_reads(self):
        self.assertEqual(sorted(self.params), ['filters', 'limits', 'params', 'scenarios', 'spectra', 'version'])
        self.assertEqual([s['id'] for s in self.params['scenarios']], ['1', '2', '3', '4', '5', '6a', '6b', '6c', '6d', '7'])
        self.assertEqual(self.params['params']['bwf_step_factor'], 0.01)

    def test_spectra_file_is_current(self):
        self.assertTrue(same(stored('tests/golden_spectra.json'), W.build_spectra()), 'tests/golden_spectra.json is out of date')

    def test_golden_covers_the_inputs(self):
        inputs = [case['input'] for case in self.golden]
        self.assertGreaterEqual(len(inputs), 50)
        self.assertEqual(len({json.dumps(i, sort_keys=True) for i in inputs}), len(inputs), 'a case is repeated')
        self.assertLessEqual({280, 290, 300, 310, 320, 400, 420}, {i['wavelength_nm'] for i in inputs})
        self.assertEqual((min(i['uvb_w_m2'] for i in inputs), max(i['uvb_w_m2'] for i in inputs)), (0, 100))
        self.assertEqual((min(i['hours'] for i in inputs), max(i['hours'] for i in inputs)), (0.25, 72))
        self.assertEqual((min(i['par_umol'] for i in inputs), max(i['par_umol'] for i in inputs)), (0, 2000))
        for case in self.golden:
            self.assertEqual(len(case['output']), 6)
            self.assertEqual(len(case['after_one_minute']), 6)


if __name__ == '__main__':
    unittest.main()
