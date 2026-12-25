"""Server tests. Run from the project folder:  python -m unittest discover tests"""
import math
import os
import sys
import time
import unittest

import numpy as np
from scipy.integrate import solve_ivp

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ['ACCESS_PASSWORD'] = 'test-key'
os.environ['FLASK_SECRET'] = 'test-secret'

import app as A  # noqa: E402
from uvb_sim import UVBSimulation  # noqa: E402


def signed_in():
    client = A.app.test_client()
    client.post('/login', data={'password': 'test-key'})
    return client


class SignIn(unittest.TestCase):
    def test_pages_and_api_need_the_key(self):
        client = A.app.test_client()
        self.assertEqual(client.get('/api/experiment/meta').status_code, 401)
        self.assertEqual(client.post('/api/experiment', json={}).status_code, 401)
        response = client.get('/')
        self.assertEqual(response.status_code, 302)
        self.assertIn('/login', response.headers['Location'])

    def test_wrong_key_is_refused(self):
        client = A.app.test_client()
        response = client.post('/login', data={'password': 'nope'})
        self.assertIn(b'Invalid access key', response.data)
        self.assertEqual(client.get('/api/meta').status_code, 401)

    def test_right_key_then_sign_out(self):
        client = signed_in()
        self.assertEqual(client.get('/').status_code, 200)
        self.assertEqual(client.get('/api/meta').status_code, 200)
        client.get('/logout')
        self.assertEqual(client.get('/api/meta').status_code, 401)


class Experiment(unittest.TestCase):
    def setUp(self):
        self.client = signed_in()

    def post(self, **body):
        return self.client.post('/api/experiment', json=body)

    def test_meta_has_limits_and_version(self):
        meta = self.client.get('/api/experiment/meta').get_json()
        self.assertEqual(meta['max_lamp_irradiance'], 100.0)
        self.assertEqual(meta['max_exposure_minutes'], 72 * 60)
        self.assertEqual(meta['lab_par'], 100)
        self.assertEqual(meta['version'], A.APP_VERSION)
        self.assertEqual(len(meta['filters']), 14)

    def test_one_filter_and_the_control(self):
        data = self.post(filters=['WG-280nm'], lamp_power=0.9, exposure_minutes=960, spectra=False).get_json()
        self.assertEqual([r['filter'] for r in data['runs']], ['WG-280nm'])
        self.assertEqual(data['control']['filter'], 'Control (no UV)')
        run = data['runs'][0]
        self.assertAlmostEqual(run['effective_power'], 0.9 * 0.85, places=6)
        self.assertAlmostEqual(run['dose'], round(0.9 * 0.85 * 960 * 60, 2), places=2)
        self.assertNotIn('ftir', run)
        self.assertEqual(data['control']['dose'], 0)
        for key in ('psii_inhibition', 'dna_damage', 'biomass_change', 'protein_change', 'lipid_change', 'carb_change'):
            self.assertTrue(math.isfinite(run['summary'][key]), key)

    def test_spectra_on_request(self):
        data = self.post(filters=['IF-290nm'], lamp_power=0.9, exposure_minutes=60).get_json()
        run = data['runs'][0]
        self.assertEqual(len(run['ftir']['wavenumbers']), len(run['ftir']['final']))
        self.assertEqual(len(run['mass_spec']['m_z']), len(run['mass_spec']['final']))

    def test_control_is_the_same_for_every_lamp(self):
        weak = self.post(filters=['IF-290nm'], lamp_power=0.5, exposure_minutes=240, spectra=False).get_json()['control']
        strong = self.post(filters=['IF-290nm'], lamp_power=50, exposure_minutes=240, spectra=False).get_json()['control']
        self.assertEqual(weak['simulation'], strong['simulation'])
        self.assertEqual(weak['summary'], strong['summary'])

    def test_wattage_mode_divides_by_area(self):
        data = self.post(filters=['WG-280nm'], lamp_mode='wattage', lamp_watts=0.009, illum_area_m2=0.01, exposure_minutes=60, spectra=False).get_json()
        self.assertAlmostEqual(data['lamp_irradiance'], 0.9)

    def test_duplicate_filters_run_once(self):
        data = self.post(filters=['IF-290nm', 'IF-290nm', 'IF-300nm'], lamp_power=0.9, exposure_minutes=60, spectra=False).get_json()
        self.assertEqual([r['filter'] for r in data['runs']], ['IF-290nm', 'IF-300nm'])

    def test_bad_settings_are_refused_with_a_reason(self):
        cases = [
            dict(filters=['IF-290nm'], lamp_power=100.5, exposure_minutes=60),
            dict(filters=['IF-290nm'], lamp_power=-1, exposure_minutes=60),
            dict(filters=['IF-290nm'], lamp_power=float('nan'), exposure_minutes=60),
            dict(filters=['IF-290nm'], lamp_mode='wattage', lamp_watts=200, illum_area_m2=0.1, exposure_minutes=60),
            dict(filters=['IF-290nm'], lamp_mode='wattage', lamp_watts=1, illum_area_m2=0, exposure_minutes=60),
            dict(filters=['IF-290nm'], lamp_power=0.9, exposure_minutes=72 * 60 + 1),
            dict(filters=['IF-290nm'], lamp_power=0.9, exposure_minutes=-5),
            dict(filters=['nope'], lamp_power=0.9, exposure_minutes=60),
            dict(filters='IF-290nm', lamp_power=0.9, exposure_minutes=60),
            dict(filters=['IF-290nm'], lamp_power='lots', exposure_minutes=60),
        ]
        for body in cases:
            response = self.post(**body)
            self.assertEqual(response.status_code, 400, body)
            self.assertTrue(response.get_json()['error'], body)
        self.assertEqual(self.client.post('/api/experiment', data='x', content_type='text/plain').status_code, 400)
        self.assertEqual(self.client.post('/api/experiment', json=[1, 2]).status_code, 400)

    def test_worst_case_is_quick(self):
        """Every filter, the strongest lamp allowed, the longest exposure, with spectra: once froze the server."""
        A._run_one.cache_clear()
        start = time.perf_counter()
        response = self.post(filters=list(A.FILTERS), lamp_power=100, exposure_minutes=72 * 60)
        self.assertEqual(response.status_code, 200)
        self.assertLess(time.perf_counter() - start, 10)

    def test_new_solver_matches_the_old_one(self):
        """Radau against the RK45 settings the app used before, at the paper's settings."""
        for filter_key, minutes in [('WG-280nm', 960), ('IF-290nm', 240), ('IF-420nm', 60), ('WG-305nm', 1440)]:
            spec = A.FILTERS[filter_key]
            power, hours = 0.9 * spec['transmission'], minutes / 60
            sim = UVBSimulation()
            now = sim.run_short_term_exposure(hours, A.LAB_PAR, power, spec['wavelength'])
            y0 = [1.0, 0.0, 1.0, 0.5, 0.2, 0.3]
            t_eval = np.linspace(0, hours, max(int(hours * 60), 100))
            old = solve_ivp(lambda t, y: sim.model(t, y, A.LAB_PAR, power, spec['wavelength']), (0, hours), y0,
                            t_eval=t_eval, method='RK45', rtol=1e-8, atol=1e-10, max_step=0.01)
            for i, key in enumerate(['P', 'D', 'B', 'C_prot', 'C_lip', 'C_carb']):
                self.assertLess(float(np.max(np.abs(now[key] - np.maximum(old.y[i], 0)))), 1e-6, (filter_key, key))


class Scenarios(unittest.TestCase):
    def setUp(self):
        self.presets = signed_in().get('/api/experiment/meta').get_json()['elsayed_presets']

    def test_ids_are_unique(self):
        ids = [p['id'] for p in self.presets]
        self.assertEqual(len(ids), len(set(ids)))

    def test_paper_scenarios_match_the_paper(self):
        """Elsayed et al. (2015): WG280 cut-off filter, 0.9 W/m², 4, 8 and 16 h, and an unexposed control."""
        paper = [p for p in self.presets if p['in_paper']]
        exposed = sorted(p['exposure_minutes'] for p in paper if p['lamp_power'] > 0)
        self.assertEqual(exposed, [240, 480, 960])
        self.assertTrue(all(p['filter'] == 'WG-280nm' for p in paper))
        self.assertTrue(all(p['lamp_power'] in (0.9, 0.0) for p in paper))
        self.assertEqual(sum(p['lamp_power'] == 0 for p in paper), 1)
        for p in paper:
            self.assertTrue(p['label'].startswith('Elsayed Scenario'), p['label'])
        for p in self.presets:
            if not p['in_paper']:
                self.assertTrue(p['label'].startswith('Variation'), p['label'])

    def test_shorter_runs_lie_on_the_longer_line(self):
        """The Scenarios chart draws runs that differ only in time as one line; that holds only if they coincide."""
        short, long = A._run_one(0.9, 'WG-280nm', 240), A._run_one(0.9, 'WG-280nm', 960)
        t = np.array(short['simulation']['t'])
        later = t >= 0.5  # after the first half hour; the first minutes change too fast for a 4-minute grid
        for key in ('P', 'D', 'B'):
            on_long = np.interp(t[later], long['simulation']['t'], long['simulation'][key])
            self.assertLess(float(np.max(np.abs(on_long - np.array(short['simulation'][key])[later]))), 1e-6, key)


class GrowthOverDays(unittest.TestCase):
    def setUp(self):
        self.client = signed_in()

    def test_defaults_run(self):
        data = self.client.post('/api/simulate', json={}).get_json()
        self.assertEqual(len(data['t']), len(data['P']))
        self.assertIn('final_biomass', data['summary'])

    def test_out_of_range_and_bad_values_are_refused(self):
        for body in ({'sim_days': 200}, {'sim_days': 0}, {'alpha': 'x'}, {'I_uvb_max': float('inf')}, [1, 2]):
            response = self.client.post('/api/simulate', json=body)
            self.assertEqual(response.status_code, 400, body)
        message = self.client.post('/api/simulate', json={'sim_days': 200}).get_json()['error']
        self.assertEqual(message, 'Simulation Duration must be between 1 and 14')

    def test_unknown_names_are_ignored(self):
        self.assertEqual(self.client.post('/api/simulate', json={'colour': 'blue'}).status_code, 200)

    def test_longest_run_is_quick(self):
        A._run_days.cache_clear()
        start = time.perf_counter()
        self.assertEqual(self.client.post('/api/simulate', json={'sim_days': 14}).status_code, 200)
        self.assertLess(time.perf_counter() - start, 8)

    def test_compare(self):
        data = self.client.post('/api/compare', json={'scenario_a': {}, 'scenario_b': {'I_uvb_max': 5.0}}).get_json()
        self.assertGreater(data['scenario_b']['summary']['max_dna_damage'], data['scenario_a']['summary']['max_dna_damage'])
        self.assertEqual(self.client.post('/api/compare', json={'scenario_a': {'sim_days': 99}}).status_code, 400)

    def test_cached_spectrum_weight_is_the_same_sum(self):
        sim = UVBSimulation()
        by_hand = np.sum(sim.params['uvb_spectral_dist'] * np.array([sim.get_bwf(w) for w in sim.params['uvb_wavelengths']]))
        self.assertEqual(sim.get_effective_uvb(1.5), 1.5 * by_hand)


class Data(unittest.TestCase):
    def setUp(self):
        self.client = signed_in()

    def test_measured_bands_and_spectra(self):
        rows = self.client.get('/api/measured-bands').get_json()['rows']
        self.assertEqual(rows[0]['sample'], 'Control')
        spectra = self.client.get('/api/real-ftir').get_json()
        self.assertEqual(len(spectra['spectra']), 28)

    def test_unused_route_is_gone(self):
        self.assertEqual(self.client.get('/api/dose-response').status_code, 404)


if __name__ == '__main__':
    unittest.main()
