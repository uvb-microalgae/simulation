"""The script that regenerates the paper's fit, tables and figures. Run from the project folder:
python -m unittest tests.test_reproduce
"""
import csv
import json
import math
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from paper import reproduce as R  # noqa: E402
from uvbmodel import model as M  # noqa: E402
from tests.test_model import TABLE3_MODEL, TABLE4  # noqa: E402

OUT = os.path.join(ROOT, 'paper', 'out')

# The manuscript's Table 2: fitted value as printed, and its relative standard error in percent.
TABLE2_FITTED = {
    'kuv_prot': ('0.266', 8), 'kuv_lip': ('0.315', 9), 'kuv_carb': ('0.239', 8),
    'kstress_prot': ('0.389', 1.5), 'kstress_lip': ('0.099', 2.3), 'kstress_carb': ('0.334', 1.0),
}


def read_csv(name):
    with open(os.path.join(OUT, name), newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


class Fit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fit = R.fit()

    def test_fit_matches_table2(self):
        self.assertEqual(self.fit['n_values'], 21)
        for name, (printed, se_pct) in TABLE2_FITTED.items():
            self.assertEqual(f"{self.fit['values'][name]:.3f}", printed, name)
            got = 100 * self.fit['relative_standard_errors'][name]
            tolerance = 0.5 if se_pct >= 5 else 0.1  # the table prints whole percents above 5 %, one decimal below
            self.assertLessEqual(abs(got - se_pct), tolerance + 1e-9, f'{name}: standard error {got:.2f} % against printed {se_pct} %')

    def test_fit_does_not_depend_on_the_start(self):
        other = R.fit(start=1.0)
        for name in TABLE2_FITTED:
            self.assertTrue(math.isclose(other['values'][name], self.fit['values'][name], rel_tol=1e-6), name)

    def test_fit_file_is_current(self):
        with open(os.path.join(OUT, 'fit.json'), encoding='utf-8') as f:
            stored = json.load(f)
        for name in TABLE2_FITTED:  # the file keeps six significant digits
            self.assertTrue(math.isclose(stored['values'][name], self.fit['values'][name], rel_tol=1e-5), name)

    def test_model_uses_the_fit(self):
        with open(os.path.join(OUT, 'fit.json'), encoding='utf-8') as f:
            stored = json.load(f)
        for name in TABLE2_FITTED:
            self.assertEqual(M.PARAMS[name], stored['values'][name], name)


class Tables(unittest.TestCase):
    def test_table4_file_is_current(self):
        self.assertEqual(read_csv('table4.csv'), [{k: str(v) for k, v in row.items()} for row in R.table4()])

    def test_table4_as_printed(self):
        columns = ('psii_inhibition_pct', 'dna_damage', 'protein_change_pct', 'lipid_change_pct', 'carb_change_pct')
        rows = {row['run']: row for row in read_csv('table4.csv')}
        self.assertEqual(list(rows), list(TABLE4))
        differing = [f'run {run} {column}: {rows[run][column]} against printed {text}'
                     for run, printed in TABLE4.items() for column, text in zip(columns, printed) if rows[run][column] != text]
        self.assertEqual(differing, [])

    def test_table3_file_is_current(self):
        self.assertEqual(read_csv('table3.csv'), [{k: str(v) for k, v in row.items()} for row in R.table3()])

    def test_table3_as_printed(self):
        rows = {int(row['wavelength_nm']): row for row in read_csv('table3.csv')}
        self.assertEqual(list(rows), list(TABLE3_MODEL))
        for wavelength, printed in TABLE3_MODEL.items():
            got = tuple(rows[wavelength][c] for c in ('protein_model', 'lipid_model', 'carb_model'))
            self.assertEqual(got, tuple(f'{v:.2f}' for v in printed), f'{wavelength} nm')

    def test_holdout_rmse_as_printed(self):
        rmse = R.holdout_rmse()
        self.assertEqual([f'{v:.2f}' for v in rmse[15]['rmse']], ['1.62', '1.11', '2.04'])
        self.assertEqual([f'{v:.2f}' for v in rmse[30]['rmse']], ['1.19', '0.56', '1.60'])
        self.assertEqual(rmse[15]['n'] + rmse[30]['n'], 37)


class Figures(unittest.TestCase):
    def test_three_figures_are_written(self):
        with tempfile.TemporaryDirectory() as folder:
            written = R.figures(folder)
            self.assertEqual([os.path.basename(p) for p in written], ['figure1.png', 'figure2.png', 'figure3.png'])
            for path in written:
                with open(path, 'rb') as f:
                    self.assertEqual(f.read(8), b'\x89PNG\r\n\x1a\n', path)
                self.assertGreater(os.path.getsize(path), 20000, path)


if __name__ == '__main__':
    unittest.main()
