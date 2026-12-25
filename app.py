import os
import csv
import json
import math
import logging
import secrets
from functools import lru_cache, wraps
import numpy as np
from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from uvb_sim import UVBSimulation, FTIRGenerator, MassSpecGenerator

APP_VERSION = '2.0'

app = Flask(__name__)
log = logging.getLogger(__name__)

# Set both on the server (Hugging Face Space: Settings > Variables and secrets).
# Without FLASK_SECRET every restart signs everyone out; the Dockerfile starts gunicorn with
# --preload so its workers at least share one key. Without ACCESS_PASSWORD the key is the
# one written here, which anyone reading this repository can see.
app.secret_key = os.environ.get('FLASK_SECRET') or secrets.token_hex(32)
ACCESS_PASSWORD = os.environ.get('ACCESS_PASSWORD') or '***REMOVED***'
if not os.environ.get('FLASK_SECRET'):
    log.warning('FLASK_SECRET is not set: sign-ins end whenever the app restarts.')
if not os.environ.get('ACCESS_PASSWORD'):
    log.warning('ACCESS_PASSWORD is not set: the default access key, which is public, is in use.')

_DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')

# ─── Thesis filter specifications ───
FILTERS = {
    "IF-280nm":  {"wavelength": 280, "type": "Interference Filter", "transmission": 1.0},
    "IF-290nm":  {"wavelength": 290, "type": "Interference Filter", "transmission": 0.12},
    "IF-300nm":  {"wavelength": 300, "type": "Interference Filter", "transmission": 0.06},
    "IF-310nm":  {"wavelength": 310, "type": "Interference Filter", "transmission": 0.04},
    "IF-320nm":  {"wavelength": 320, "type": "Interference Filter", "transmission": 0.01},
    "IF-400nm":  {"wavelength": 400, "type": "Interference Filter", "transmission": 0.001},
    "IF-420nm":  {"wavelength": 420, "type": "Interference Filter", "transmission": 0.001},
    "WG-280nm":  {"wavelength": 280, "type": "Cut-off (Schott WG)", "transmission": 0.85},
    "WG-295nm":  {"wavelength": 295, "type": "Cut-off (Schott WG)", "transmission": 0.08},
    "WG-305nm":  {"wavelength": 305, "type": "Cut-off (Schott WG)", "transmission": 0.05},
    "WG-315nm":  {"wavelength": 315, "type": "Cut-off (Schott WG)", "transmission": 0.02},
    "WG-320nm":  {"wavelength": 320, "type": "Cut-off (Schott WG)", "transmission": 0.01},
    "GG-400nm":  {"wavelength": 400, "type": "Cut-off (Schott GG)", "transmission": 0.001},
    "GG-420nm":  {"wavelength": 420, "type": "Cut-off (Schott GG)", "transmission": 0.001},
}

EXPOSURE_TIMES = [
    {"label": "Control (0 min)", "minutes": 0},
    {"label": "15 minutes",      "minutes": 15},
    {"label": "30 minutes",      "minutes": 30},
    {"label": "1 hour",          "minutes": 60},
    {"label": "4 hours",         "minutes": 240},
    {"label": "8 hours",         "minutes": 480},
    {"label": "16 hours",        "minutes": 960},
    {"label": "24 hours",        "minutes": 1440},
]

# ─── Elsayed et al. (2015) scenarios ───
# The paper (static/elsayed2015.pdf, Materials and Methods and Results) exposed Nostoc commune
# under a WG280 cut-off filter at 0.9 W/m² for 4, 8 and 16 h, next to an unexposed control.
# Those four are marked in_paper. The others change one setting and are labelled as variations,
# so nobody cites them as results from the paper. A lamp power of 0 means the control.
SAYED_PRESETS = [
    {"id": "paper-16h", "in_paper": True, "label": "Elsayed Scenario 1: Standard WG280 (0.9 W/m\u00b2, 16h)",
     "lamp_power": 0.9, "filter": "WG-280nm", "exposure_minutes": 960},
    {"id": "paper-8h", "in_paper": True, "label": "Elsayed Scenario 2: Medium Exposure (0.9 W/m\u00b2, 8h)",
     "lamp_power": 0.9, "filter": "WG-280nm", "exposure_minutes": 480},
    {"id": "paper-4h", "in_paper": True, "label": "Elsayed Scenario 3: Short Exposure (0.9 W/m\u00b2, 4h)",
     "lamp_power": 0.9, "filter": "WG-280nm", "exposure_minutes": 240},
    {"id": "paper-control", "in_paper": True, "label": "Elsayed Scenario 4: Control - No UV (16h)",
     "lamp_power": 0.0, "filter": "WG-280nm", "exposure_minutes": 960},
    {"id": "var-0.5", "in_paper": False, "label": "Variation: Reduced Intensity (0.5 W/m\u00b2, 16h)",
     "lamp_power": 0.5, "filter": "WG-280nm", "exposure_minutes": 960},
    {"id": "var-1.5", "in_paper": False, "label": "Variation: Increased Intensity (1.5 W/m\u00b2, 16h)",
     "lamp_power": 1.5, "filter": "WG-280nm", "exposure_minutes": 960},
    {"id": "var-24h", "in_paper": False, "label": "Variation: Extended Exposure (0.9 W/m\u00b2, 24h)",
     "lamp_power": 0.9, "filter": "WG-280nm", "exposure_minutes": 1440},
    {"id": "var-if290", "in_paper": False, "label": "Variation: IF-290nm Wavelength (0.9 W/m\u00b2, 16h)",
     "lamp_power": 0.9, "filter": "IF-290nm", "exposure_minutes": 960},
]

MAX_EXPOSURE_MINUTES = 72 * 60
# UV-B at the sample, in W/m². Sunlight brings about 1-2; the paper used 0.9.
MAX_LAMP_IRRADIANCE = 100.0
# Light the cultures get during a lab exposure, µmol/m²/s. Fixed in the model; shown in Model and sources.
LAB_PAR = 100

# Column headings exactly as they are spelled in thesis_ftir_raw_data.csv.
BAND_COLUMNS = {
    'Carbohydrates (1200-900)': 'carbohydrate',
    'Nucliec acidPo2 (1270-1084)': 'nucleic_acid',
    'Amid I (1690-1600)': 'amide_1',
    'Amid II (1575-1480)': 'amide_2',
    'Lipid (2943-2902)': 'lipid',
    'Amid A (3646-3026)': 'amide_a',
    'Phospholipid (1708-1760/1735)': 'phospholipid',
}

# ─── Growth over days: the 19 adjustable parameters ───
PARAM_META = {
    'I_par_max':      {'label': 'Peak PAR',                  'unit': 'umol/m\u00b2/s', 'min': 50,    'max': 2000,  'step': 10,    'group': 'environment'},
    'I_uvb_max':      {'label': 'Peak UV-B Irradiance',      'unit': 'W/m\u00b2',      'min': 0,     'max': 10,    'step': 0.1,   'group': 'environment'},
    'day_length':     {'label': 'Day Length',                 'unit': 'hours',     'min': 4,     'max': 20,    'step': 1,     'group': 'environment'},
    'sim_days':       {'label': 'Simulation Duration',        'unit': 'days',      'min': 1,     'max': 14,    'step': 1,     'group': 'environment'},
    'mu_max':         {'label': 'Max Growth Rate',            'unit': 'h\u207b\u00b9',  'min': 0.01,  'max': 0.2,   'step': 0.005, 'group': 'growth'},
    'kr_p':           {'label': 'PSII Repair Rate',           'unit': 'h\u207b\u00b9',  'min': 0.05,  'max': 2.0,   'step': 0.05,  'group': 'growth'},
    'kr_photo':       {'label': 'Photoreactivation Rate',     'unit': 'm\u00b2/umol',   'min': 0.0001,'max': 0.01,  'step': 0.0001,'group': 'growth', 'log': True},
    'kr_dark':        {'label': 'Dark Repair Rate',           'unit': 'h\u207b\u00b9',  'min': 0.001, 'max': 0.1,   'step': 0.001, 'group': 'growth'},
    'kd_par':         {'label': 'PSII Damage Rate (PAR)',     'unit': 'm\u00b2/umol',   'min': 1e-7,  'max': 1e-4,  'step': 1e-7,  'group': 'damage', 'log': True},
    'alpha':          {'label': 'UV-B Enhancement Factor',    'unit': '',          'min': 100,   'max': 5000,  'step': 50,    'group': 'damage'},
    'kd_dna':         {'label': 'DNA Damage Rate',            'unit': 'm\u00b2/W',     'min': 0.001, 'max': 0.05,  'step': 0.001, 'group': 'damage'},
    'beta':           {'label': 'DNA Damage Inhibition',      'unit': '',          'min': 0.1,   'max': 10.0,  'step': 0.1,   'group': 'damage'},
    'k_deg_prot_uv':  {'label': 'UV Protein Degradation',    'unit': '',          'min': 0.05,  'max': 2.0,   'step': 0.05,  'group': 'damage'},
    'k_syn_prot':     {'label': 'Protein Synthesis Rate',     'unit': '',          'min': 0.01,  'max': 0.5,   'step': 0.01,  'group': 'cellular'},
    'k_syn_lip':      {'label': 'Lipid Synthesis Rate',       'unit': '',          'min': 0.01,  'max': 0.3,   'step': 0.01,  'group': 'cellular'},
    'k_syn_carb':     {'label': 'Carbohydrate Synthesis Rate','unit': '',          'min': 0.01,  'max': 0.5,   'step': 0.01,  'group': 'cellular'},
    'k_stress_lip':   {'label': 'Stress Lipid Accumulation',  'unit': '',          'min': 0.01,  'max': 0.5,   'step': 0.01,  'group': 'cellular'},
    'k_metab_carb':   {'label': 'Carbohydrate Metabolism',    'unit': '',          'min': 0.0005,'max': 0.01,  'step': 0.0005,'group': 'cellular'},
    'k_deg_prot_base':{'label': 'Base Protein Degradation',   'unit': '',          'min': 0.001, 'max': 0.05,  'step': 0.001, 'group': 'cellular'},
}

PRESETS = {
    'default': {'label': 'Default / Standard'},
    'high_uvb': {'label': 'High UV-B Stress', 'params': {'I_uvb_max': 5.0, 'alpha': 2500}},
    'no_uvb': {'label': 'No UV-B (Control)', 'params': {'I_uvb_max': 0.0}},
    'impaired_repair': {'label': 'Impaired Repair', 'params': {'kr_p': 0.1, 'kr_dark': 0.005, 'kr_photo': 0.0002}},
    'enhanced_repair': {'label': 'Enhanced Repair', 'params': {'kr_p': 1.2, 'kr_dark': 0.06, 'kr_photo': 0.004}},
}


def results_to_json(results, downsample=5):
    out = {}
    for k, v in results.items():
        if isinstance(v, np.ndarray):
            out[k] = v[::downsample].tolist()
        else:
            out[k] = v
    return out


def get_defaults():
    sim = UVBSimulation()
    return {k: sim.params[k] for k in PARAM_META}


def require_auth(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get('authenticated'):
            if request.is_json or request.path.startswith('/api/'):
                return jsonify({'error': 'Unauthorized'}), 401
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated


# ─── Auth routes ───

@app.route('/login', methods=['GET', 'POST'])
def login():
    error = None
    if request.method == 'POST':
        password = request.form.get('password', '')
        if secrets.compare_digest(password, ACCESS_PASSWORD):
            session['authenticated'] = True
            return redirect(url_for('index'))
        error = 'Invalid access key. Please try again.'
    return render_template('login.html', error=error)


@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


@app.route('/')
@require_auth
def index():
    return render_template('index.html')


# ─── Lab Experiment API ───

@app.route('/api/experiment/meta')
@require_auth
def api_experiment_meta():
    """Return filter specs, exposure times, Elsayed scenarios and the input limits."""
    return jsonify({
        'filters': FILTERS,
        'exposure_times': EXPOSURE_TIMES,
        'elsayed_presets': SAYED_PRESETS,
        'max_exposure_minutes': MAX_EXPOSURE_MINUTES,
        'max_lamp_irradiance': MAX_LAMP_IRRADIANCE,
        'lab_par': LAB_PAR,
        'version': APP_VERSION,
    })


@app.route('/api/real-ftir')
@require_auth
def api_real_ftir():
    """Return real FTIR spectra from thesis experiments."""
    path = os.path.join(_DATA_DIR, 'real_ftir_spectra.json')
    if not os.path.exists(path):
        return jsonify({'error': 'Real FTIR data not available'}), 404
    with open(path) as f:
        return jsonify(json.load(f))


@app.route('/api/measured-bands')
@require_auth
def api_measured_bands():
    """Return the thesis FT-IR band absorbances, one row per condition and exposure time."""
    path = os.path.join(_DATA_DIR, 'thesis_ftir_raw_data.csv')
    if not os.path.exists(path):
        return jsonify({'error': 'Measured band data not available'}), 404
    rows = []
    with open(path, newline='', encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            values = {}
            for column, key in BAND_COLUMNS.items():
                text = (row.get(column) or '').strip()
                values[key] = float(text) if text else None
            rows.append({'sample': row['Sample'].replace(' ', ''), 'values': values})
    return jsonify({'rows': rows})


@lru_cache(maxsize=128)
def _run_one(lamp_irradiance, filter_key, exposure_minutes):
    """Run simulation for one filter + duration combination, return packaged result.

    The model is deterministic, so results are cached. Callers must copy, not mutate.
    """
    filt = FILTERS.get(filter_key)
    if filt is None:
        # Treat as Control if filter is missing or None
        wavelength = None
        transmission = 0.0
        effective_power = 0.0
    else:
        wavelength = filt['wavelength']
        transmission = filt['transmission']
        effective_power = lamp_irradiance * transmission

    duration_hours = max(exposure_minutes / 60.0, 0.01)
    dose = effective_power * exposure_minutes * 60  # J/m²

    sim = UVBSimulation()
    if exposure_minutes == 0 or effective_power == 0:
        res = sim.run_short_term_exposure(duration_hours, LAB_PAR, 0, None)
    else:
        res = sim.run_short_term_exposure(duration_hours, LAB_PAR, effective_power, wavelength)

    ftir_gen = FTIRGenerator()
    ftir_initial = ftir_gen.generate_spectrum(res['C_prot'][0], res['C_lip'][0], res['C_carb'][0])
    ftir_final = ftir_gen.generate_spectrum(res['C_prot'][-1], res['C_lip'][-1], res['C_carb'][-1])

    ms_gen = MassSpecGenerator()
    ms_initial = ms_gen.generate_spectrum(res['C_prot'][0], res['C_lip'][0], res['C_carb'][0])
    ms_final = ms_gen.generate_spectrum(res['C_prot'][-1], res['C_lip'][-1], res['C_carb'][-1])

    ds = max(1, len(res['t']) // 300)

    return {
        'filter': filter_key if filter_key else 'Control',
        'filter_info': filt or {'wavelength': None, 'type': 'Control (no UV)', 'transmission': 0.0},
        'effective_power': round(effective_power, 6),
        'exposure_minutes': exposure_minutes,
        'dose': round(dose, 2),
        'simulation': {
            't': res['t'][::ds].tolist(),
            'P': np.clip(res['P'], 0, 1)[::ds].tolist(),
            'D': np.maximum(res['D'], 0)[::ds].tolist(),
            'B': np.maximum(res['B'], 0)[::ds].tolist(),
            'C_prot': np.maximum(res['C_prot'], 0)[::ds].tolist(),
            'C_lip': np.maximum(res['C_lip'], 0)[::ds].tolist(),
            'C_carb': np.maximum(res['C_carb'], 0)[::ds].tolist(),
        },
        'summary': {
            'psii_inhibition': round(float((1 - res['P'][-1]) * 100), 2),
            'final_psii': round(float(res['P'][-1]), 4),
            'dna_damage': round(float(res['D'][-1]), 4),
            'biomass_change': round(float((res['B'][-1] / res['B'][0] - 1) * 100), 2),
            'protein_change': round(float((res['C_prot'][-1] / max(res['C_prot'][0], 1e-10) - 1) * 100), 2),
            'lipid_change': round(float((res['C_lip'][-1] / max(res['C_lip'][0], 1e-10) - 1) * 100), 2),
            'carb_change': round(float((res['C_carb'][-1] / max(res['C_carb'][0], 1e-10) - 1) * 100), 2),
            'final_biomass': round(float(res['B'][-1]), 4),
            'final_protein': round(float(res['C_prot'][-1]), 4),
            'final_lipid': round(float(res['C_lip'][-1]), 4),
            'final_carb': round(float(res['C_carb'][-1]), 4),
        },
        'ftir': {
            'wavenumbers': ftir_gen.params['wavenumbers'].tolist(),
            'initial': ftir_initial.tolist(),
            'final': ftir_final.tolist(),
            'difference': (ftir_final - ftir_initial).tolist(),
        },
        'mass_spec': {
            'm_z': ms_gen.m_z.tolist(),
            'initial': ms_initial.tolist(),
            'final': ms_final.tolist(),
            'difference': (ms_final - ms_initial).tolist(),
        },
    }


@app.route('/api/experiment', methods=['POST'])
@require_auth
def api_experiment():
    """Run experiment(s): lamp power + one or more filters + exposure time. Always includes Control."""
    try:
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify({'error': 'Send the experiment settings as a JSON object'}), 400

        # Lamp configuration
        # Supports both wattage (W) with area (m²) OR direct irradiance (W/m²)
        lamp_input_mode = body.get('lamp_mode', 'irradiance')  # 'irradiance' or 'wattage'
        if lamp_input_mode == 'wattage':
            lamp_watts = float(body.get('lamp_watts', 200))
            illum_area_m2 = float(body.get('illum_area_m2', 0.1))  # default 0.1 m²
            if not illum_area_m2 > 0:
                return jsonify({'error': 'Illuminated area must be greater than 0'}), 400
            lamp_irradiance = lamp_watts / illum_area_m2
        else:
            lamp_irradiance = float(body.get('lamp_power', 0.9))
            lamp_watts = None
            illum_area_m2 = None

        # Filter selection — supports single 'filter' or list 'filters'
        filters_arg = body.get('filters')
        if not filters_arg:
            single = body.get('filter', 'IF-290nm')
            filters_arg = [single]
        if not isinstance(filters_arg, list):
            return jsonify({'error': 'filters must be a list of filter names'}), 400

        exposure_minutes = float(body.get('exposure_minutes', 60))

        # Validate filters; each is run once, in the order given.
        invalid = [f for f in filters_arg if f not in FILTERS]
        if invalid:
            return jsonify({'error': f'Unknown filter(s): {invalid}'}), 400
        filters_arg = list(dict.fromkeys(filters_arg))

        if not (math.isfinite(lamp_irradiance) and 0 <= lamp_irradiance <= MAX_LAMP_IRRADIANCE):
            return jsonify({'error': f'Lamp irradiance must be between 0 and {MAX_LAMP_IRRADIANCE:g} W/m\u00b2'}), 400
        if not 0 <= exposure_minutes <= MAX_EXPOSURE_MINUTES:
            return jsonify({'error': f'Exposure must be between 0 and {MAX_EXPOSURE_MINUTES // 60} hours'}), 400

        # The spectra are most of the payload; live updates leave them out.
        skip = () if body.get('spectra', True) else ('ftir', 'mass_spec')

        def run(filter_key):
            result = _run_one(lamp_irradiance, filter_key, exposure_minutes)
            return {k: v for k, v in result.items() if k not in skip}

        # Run all selected filters
        runs = [run(fk) for fk in filters_arg]

        # Always include a Control run (no UV) at same duration. It does not depend on the lamp,
        # so it is worked out (and cached) once per exposure time.
        def control():
            result = _run_one(0.0, None, exposure_minutes)
            return {k: v for k, v in result.items() if k not in skip}
        control_run = control()
        control_run['filter'] = 'Control (no UV)'

        return jsonify({
            'lamp_irradiance': lamp_irradiance,
            'lamp_watts': lamp_watts,
            'illum_area_m2': illum_area_m2,
            'lamp_mode': lamp_input_mode,
            'exposure_minutes': exposure_minutes,
            'control': control_run,
            'runs': runs,
        })
    except (TypeError, ValueError) as e:
        return jsonify({'error': f'Settings could not be read: {e}'}), 400
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 422
    except Exception as e:
        return jsonify({'error': f'Experiment failed: {str(e)}'}), 500


# ─── Growth over days API ───

@app.route('/api/meta')
@require_auth
def api_meta():
    return jsonify({
        'params': PARAM_META,
        'defaults': get_defaults(),
        'presets': PRESETS,
        'version': APP_VERSION,
    })


@lru_cache(maxsize=32)
def _run_days(params):
    """Run the multi-day model for a tuple of (name, value) overrides, return packaged result."""
    results = UVBSimulation(dict(params)).run()
    ftir_gen = FTIRGenerator()
    spectrum = ftir_gen.generate_spectrum(
        results['C_prot'][-1], results['C_lip'][-1], results['C_carb'][-1]
    )
    data = results_to_json(results)
    data['ftir_wavenumbers'] = ftir_gen.params['wavenumbers'].tolist()
    data['ftir_absorbance'] = spectrum.tolist()
    data['summary'] = {
        'final_biomass': round(float(results['B'][-1]), 4),
        'max_dna_damage': round(float(np.max(results['D'])), 4),
        'min_psii': round(float(np.min(results['P'])), 4),
        'final_protein': round(float(results['C_prot'][-1]), 4),
        'final_lipid': round(float(results['C_lip'][-1]), 4),
        'final_carb': round(float(results['C_carb'][-1]), 4),
    }
    return data


def _clean_params(params):
    """Keep the known parameters, each a number inside its range; anything else is an error."""
    if params is None:
        return ()
    if not isinstance(params, dict):
        raise ValueError('Send the parameters as a JSON object')
    clean = []
    for key, value in params.items():
        meta = PARAM_META.get(key)
        if meta is None:
            continue
        try:
            number = float(value)
        except (TypeError, ValueError):
            raise ValueError(f"{meta['label']} must be a number")
        if not (math.isfinite(number) and meta['min'] <= number <= meta['max']):
            raise ValueError(f"{meta['label']} must be between {meta['min']:g} and {meta['max']:g}")
        clean.append((key, number))
    return tuple(sorted(clean))


@app.route('/api/simulate', methods=['POST'])
@require_auth
def api_simulate():
    try:
        return jsonify(_run_days(_clean_params(request.get_json(silent=True))))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 422
    except Exception as e:
        return jsonify({'error': f'Simulation failed: {str(e)}'}), 500


@app.route('/api/compare', methods=['POST'])
@require_auth
def api_compare():
    try:
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            raise ValueError('Send scenario_a and scenario_b as a JSON object')
        return jsonify({key: _run_days(_clean_params(body.get(key)))
                        for key in ('scenario_a', 'scenario_b')})
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 422
    except Exception as e:
        return jsonify({'error': f'Comparison failed: {str(e)}'}), 500


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=7860, debug=True)
