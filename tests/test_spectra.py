"""The simulated spectra. Run from the project folder:  python -m unittest tests.test_spectra"""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from uvbmodel import spectra as S  # noqa: E402


def at(x, y, position):
    return float(y[int(np.argmin(np.abs(x - position)))])


class Spectra(unittest.TestCase):
    def test_ftir_axis_and_baseline(self):
        x, y = S.spectrum('ftir', 0.5, 0.2, 0.3)
        self.assertEqual((len(x), float(x[0]), float(x[-1])), (1000, 400.0, 4000.0))
        self.assertAlmostEqual(at(x, y, 3500), 0.1, places=9)  # far from every peak: the baseline alone

    def test_each_component_moves_only_its_own_peaks(self):
        x, base = S.spectrum('ftir', 0.5, 0.2, 0.3)
        for changed, own, other in (((1.0, 0.2, 0.3), 1650, 2925), ((0.5, 0.4, 0.3), 2925, 1650), ((0.5, 0.2, 0.6), 1050, 1650)):
            _, y = S.spectrum('ftir', *changed)
            self.assertAlmostEqual((at(x, y, own) - 0.1) / (at(x, base, own) - 0.1), 2.0, places=6)
            self.assertAlmostEqual(at(x, y, other), at(x, base, other), places=9)

    def test_mass_axis_and_scale(self):
        x, y = S.spectrum('mass', 0.5, 0.2, 0.3)
        self.assertEqual((len(x), float(x[0]), float(x[-1])), (200, 100.0, 1000.0))
        _, doubled = S.spectrum('mass', 1.0, 0.4, 0.6)
        np.testing.assert_allclose(doubled, 2 * y, rtol=1e-12)

    def test_unknown_kind_is_refused(self):
        with self.assertRaises(KeyError):
            S.spectrum('raman', 0.5, 0.2, 0.3)


if __name__ == '__main__':
    unittest.main()
