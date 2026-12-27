"""The Python model against the manuscript's tables. Run from the project folder:
python -m unittest tests.test_model
"""
import csv
import importlib.util
import json
import math
import os
import shutil
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from uvbmodel import model as M  # noqa: E402

MINUS = '\u2212'

# The manuscript's printed tables, kept in one file that the JavaScript and browser tests read too.
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'paper_tables.json'), encoding='utf-8') as _f:
    _PRINTED = json.load(_f)
# Table 4 as printed: PSII inhibition %, DNA damage, protein %, lipid %, carbohydrate %.
TABLE4 = {run: tuple(cells) for run, cells in _PRINTED['table4'].items()}
# What "<0.1" stands for when a number is needed.
BELOW = 0.05
# Table 3, model column, after 60 minutes: protein, lipid, carbohydrate.
TABLE3_MODEL = {int(wavelength): tuple(values) for wavelength, values in _PRINTED['table3_model_60min'].items()}
INITIAL = (0.5, 0.2, 0.3)
THESIS_IRRADIANCE = 2.0  # W/m2, the value the fit assumes for the thesis exposures


def number(printed):
    if printed == '<0.1':
        return BELOW
    return float(printed.replace(MINUS, '-').replace('+', ''))


def run(scenario):
    return M.summary(M.run_exposure(scenario['wavelength_nm'], scenario['uvb_w_m2'], scenario['hours'], scenario['par_umol']))


def relative_after(wavelength, minutes):
    """Protein, lipid and carbohydrate relative to their start, under the thesis conditions."""
    r = M.run_exposure(wavelength, THESIS_IRRADIANCE, minutes / 60.0)
    return [r[k][-1] / start for k, start in zip(('C_prot', 'C_lip', 'C_carb'), INITIAL)]


class Scenarios(unittest.TestCase):
    def test_ten_runs(self):
        self.assertEqual(len(M.SCENARIOS), 10)
        self.assertEqual([s['id'] for s in M.SCENARIOS], ['1', '2', '3', '4', '5', '6a', '6b', '6c', '6d', '7'])
        self.assertTrue(all(s['par_umol'] == 0 for s in M.SCENARIOS))

    def test_each_run_names_a_filter_of_its_wavelength(self):
        filters = {f['name']: f['wavelength_nm'] for f in M.FILTERS}
        for s in M.SCENARIOS:
            if s['uvb_w_m2'] > 0:
                self.assertEqual(filters[s['filter']], s['wavelength_nm'], s['id'])
            else:
                self.assertIsNone(s['filter'], s['id'])
        # The standard run is the WG280 cut-off filter of the Nostoc experiment.
        self.assertEqual(M.SCENARIOS[0]['filter'], 'WG-280nm')


class Table4(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.got = {s['id']: run(s) for s in M.SCENARIOS}

    def test_table4(self):
        keys = ('psii_inhibition', 'dna_damage', 'protein_change', 'lipid_change', 'carb_change')
        for run_id, printed in TABLE4.items():
            for key, text in zip(keys, printed):
                want, got = number(text), self.got[run_id][key]
                tolerance = 0.05 if '.' in text else 0.5  # half a unit of the last printed digit
                self.assertLessEqual(abs(got - want), tolerance + 1e-9, f'run {run_id} {key}: {got} against printed {text}')

    def test_table4_as_printed(self):
        kinds = (('psii_inhibition', 'psii'), ('dna_damage', 'dna'), ('protein_change', 'change'),
                 ('lipid_change', 'change'), ('carb_change', 'change'))
        for run_id, printed in TABLE4.items():
            got = tuple(M.printed(self.got[run_id][key], kind) for key, kind in kinds)
            self.assertEqual(got, printed, f'run {run_id}')

    def test_printed_change_follows_the_table(self):
        self.assertEqual(M.printed(-99.99, 'change'), MINUS + '100')
        self.assertEqual(M.printed(-99.56, 'change'), MINUS + '99.6')
        self.assertEqual(M.printed(1370.6, 'change'), '+1371')
        self.assertEqual(M.printed(27.83, 'change'), '+27.8')
        self.assertEqual(M.printed(-99.98, 'change'), MINUS + '100')

    def test_printed_change_rounds_once(self):
        # 2436.5127 is +2437. Rounding to one decimal first and then to none would give +2436.
        self.assertEqual(M.printed(2436.5127, 'change'), '+2437')

    def test_dna_rises_with_time(self):
        self.assertLess(self.got['4']['dna_damage'], self.got['1']['dna_damage'])
        self.assertLess(self.got['1']['dna_damage'], self.got['5']['dna_damage'])

    def test_visible_light_removes_dna_damage(self):
        lit = M.summary(M.run_exposure(280, 0.9, 16, par_umol=100))
        self.assertGreater(lit['dna_damage'], 0.17)
        self.assertLess(lit['dna_damage'], 0.19)


class Table3(unittest.TestCase):
    def test_table3_60min(self):
        for wavelength, printed in TABLE3_MODEL.items():
            for name, got, want in zip(('protein', 'lipid', 'carbohydrate'), relative_after(wavelength, 60), printed):
                self.assertLessEqual(abs(got - want), 0.01 + 1e-9, f'{wavelength} nm {name}: {got:.4f} against printed {want}')

    def test_holdout(self):
        with open(M.DATA_DIR / 'thesis_calibration_targets.csv', newline='') as f:
            rows = list(csv.DictReader(f))
        columns = ('Protein_Rel', 'Lipid_Rel', 'Carb_Rel')
        expected = {15: (20, (1.617, 1.105, 2.039)), 30: (17, (1.186, 0.562, 1.597)), 60: (21, (0.025, 0.029, 0.016))}
        for minutes, (count, rmses) in expected.items():
            errors, present = ([], [], []), 0
            for row in (r for r in rows if int(r['Time']) == minutes):
                model = relative_after(int(row['Wavelength']), minutes)
                for i, column in enumerate(columns):
                    if row[column]:
                        present += 1
                        errors[i].append((model[i] - float(row[column])) ** 2)
            self.assertEqual(present, count, f'{minutes} min: values in the data file')
            for name, e, want in zip(columns, errors, rmses):
                self.assertAlmostEqual(math.sqrt(sum(e) / len(e)), want, delta=0.005, msg=f'{minutes} min {name}')


class DerivedFigures(unittest.TestCase):
    def test_derived_figures(self):
        dna = {h: M.summary(M.run_exposure(280, 0.9, h))['dna_damage'] for h in (4, 16, 24)}
        self.assertAlmostEqual(dna[16] / 0.9, 990.6, delta=0.1)
        for hours, rate in ((4, 62.6), (16, 55.7), (24, 51.7)):
            self.assertAlmostEqual(dna[hours] / hours, rate, delta=0.1)
        self.assertAlmostEqual(M.bwf(280) / M.bwf(290), 500, delta=5)
        self.assertAlmostEqual(10 ** (M.PARAMS['bwf_b'] * (280 - 290)), 5, delta=0.05)
        steady = M.run_exposure(280, 0.9, 1)['P'][-1] * 100
        self.assertAlmostEqual(steady, 1.0, delta=0.05)


class FittedValues(unittest.TestCase):
    def test_the_model_file_alone_holds_the_fitted_values(self):
        # Copied on its own, model.py must still give Table 4, so the six fitted values cannot come from a generated file.
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root, 'paper', 'out', 'fit.json'), encoding='utf-8') as f:
            fitted = json.load(f)['values']
        with tempfile.TemporaryDirectory() as folder:
            copy = shutil.copy(M.__file__, os.path.join(folder, 'model.py'))
            spec = importlib.util.spec_from_file_location('model_alone', copy)
            alone = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(alone)
        for name, value in fitted.items():
            self.assertEqual(alone.PARAMS[name], value, name)


class ExactSolutions(unittest.TestCase):
    def test_psii_and_dna_damage_follow_their_exact_solutions(self):
        # Under constant light, P and D obey linear equations whose solutions need no numerical solver.
        p = M.PARAMS
        for wavelength, uvb, hours, par in ((280, 0.9, 16, 0.0), (280, 100.0, 72, 2000.0), (290, 0.9, 16, 100.0)):
            with self.subTest(wavelength=wavelength, uvb=uvb, hours=hours, par=par):
                result = M.run_exposure(wavelength, uvb, hours, par)
                t = np.asarray(result['t'])
                i_eff = uvb * M.bwf(wavelength)
                p_rate = p['kd_p'] * (par + p['alpha'] * p['c_conv'] * i_eff) + p['kr_p']
                p_steady = p['kr_p'] / p_rate
                d_rate = p['kr_photo'] * par + p['kr_dark']
                d_steady = p['kd_d'] * i_eff / d_rate
                exact_p = p_steady + (p['p0'] - p_steady) * np.exp(-p_rate * t)
                exact_d = d_steady + (p['d0'] - d_steady) * np.exp(-d_rate * t)
                self.assertLess(np.max(np.abs(result['P'] - exact_p)), 1e-6)
                self.assertLess(np.max(np.abs(result['D'] - exact_d) / np.maximum(exact_d, 1.0)), 1e-6)


if __name__ == '__main__':
    unittest.main()
