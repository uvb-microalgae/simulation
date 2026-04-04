import os
import secrets
import numpy as np
from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from uvb_sim import UVBSimulation, FTIRGenerator

app = Flask(__name__)
app.secret_key = os.environ.get('FLASK_SECRET', secrets.token_hex(32))

# Access password — set via HF Space secret or env var; fallback for local dev
ACCESS_PASSWORD = os.environ.get('ACCESS_PASSWORD', '***REMOVED***')

# Parameters exposed to the UI with metadata
PARAM_META = {
    'I_par_max':      {'label': 'Peak PAR',                  'unit': 'umol/m²/s', 'min': 50,    'max': 2000,  'step': 10,    'group': 'environment'},
    'I_uvb_max':      {'label': 'Peak UV-B Irradiance',      'unit': 'W/m²',      'min': 0,     'max': 10,    'step': 0.1,   'group': 'environment'},
    'day_length':     {'label': 'Day Length',                 'unit': 'hours',     'min': 4,     'max': 20,    'step': 1,     'group': 'environment'},
    'sim_days':       {'label': 'Simulation Duration',        'unit': 'days',      'min': 1,     'max': 14,    'step': 1,     'group': 'environment'},
    'mu_max':         {'label': 'Max Growth Rate',            'unit': 'h⁻¹',      'min': 0.01,  'max': 0.2,   'step': 0.005, 'group': 'growth'},
    'kr_p':           {'label': 'PSII Repair Rate',           'unit': 'h⁻¹',      'min': 0.05,  'max': 2.0,   'step': 0.05,  'group': 'growth'},
    'kr_photo':       {'label': 'Photoreactivation Rate',     'unit': 'm²/umol',   'min': 0.0001,'max': 0.01,  'step': 0.0001,'group': 'growth', 'log': True},
    'kr_dark':        {'label': 'Dark Repair Rate',           'unit': 'h⁻¹',      'min': 0.001, 'max': 0.1,   'step': 0.001, 'group': 'growth'},
    'kd_par':         {'label': 'PSII Damage Rate (PAR)',     'unit': 'm²/umol',   'min': 1e-7,  'max': 1e-4,  'step': 1e-7,  'group': 'damage', 'log': True},
    'alpha':          {'label': 'UV-B Enhancement Factor',    'unit': '',          'min': 100,   'max': 5000,  'step': 50,    'group': 'damage'},
    'kd_dna':         {'label': 'DNA Damage Rate',            'unit': 'm²/W',     'min': 0.001, 'max': 0.05,  'step': 0.001, 'group': 'damage'},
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
    """Convert simulation results to JSON-serializable dict, downsampled."""
    out = {}
    for k, v in results.items():
        if isinstance(v, np.ndarray):
            out[k] = v[::downsample].tolist()
        else:
            out[k] = v
    return out


def get_defaults():
    """Get default parameter values (only the UI-exposed ones)."""
    sim = UVBSimulation()
    return {k: sim.params[k] for k in PARAM_META}


def require_auth(f):
    """Decorator to require authentication on routes."""
    from functools import wraps
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get('authenticated'):
            if request.is_json or request.path.startswith('/api/'):
                return jsonify({'error': 'Unauthorized'}), 401
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated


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


@app.route('/api/meta')
@require_auth
def api_meta():
    """Return parameter metadata, defaults, and presets."""
    return jsonify({
        'params': PARAM_META,
        'defaults': get_defaults(),
        'presets': PRESETS,
    })


@app.route('/api/simulate', methods=['POST'])
@require_auth
def api_simulate():
    """Run a simulation with the given parameters."""
    try:
        user_params = request.json or {}
        # Only pass known params
        clean = {k: float(v) for k, v in user_params.items() if k in PARAM_META}
        sim = UVBSimulation(clean)
        results = sim.run()

        # FTIR from final state
        ftir_gen = FTIRGenerator()
        spectrum = ftir_gen.generate_spectrum(
            results['C_prot'][-1], results['C_lip'][-1], results['C_carb'][-1]
        )

        data = results_to_json(results)
        data['ftir_wavenumbers'] = ftir_gen.params['wavenumbers'].tolist()
        data['ftir_absorbance'] = spectrum.tolist()

        # Summary stats
        data['summary'] = {
            'final_biomass': round(float(results['B'][-1]), 4),
            'max_dna_damage': round(float(np.max(results['D'])), 4),
            'min_psii': round(float(np.min(results['P'])), 4),
            'final_protein': round(float(results['C_prot'][-1]), 4),
            'final_lipid': round(float(results['C_lip'][-1]), 4),
            'final_carb': round(float(results['C_carb'][-1]), 4),
        }
        return jsonify(data)
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 422
    except Exception as e:
        return jsonify({'error': f'Simulation failed: {str(e)}'}), 500


@app.route('/api/compare', methods=['POST'])
@require_auth
def api_compare():
    """Run two scenarios and return both results."""
    try:
        body = request.json or {}
        results = {}
        for key in ['scenario_a', 'scenario_b']:
            params = body.get(key, {})
            clean = {k: float(v) for k, v in params.items() if k in PARAM_META}
            sim = UVBSimulation(clean)
            res = sim.run()

            ftir_gen = FTIRGenerator()
            spectrum = ftir_gen.generate_spectrum(
                res['C_prot'][-1], res['C_lip'][-1], res['C_carb'][-1]
            )

            data = results_to_json(res)
            data['ftir_wavenumbers'] = ftir_gen.params['wavenumbers'].tolist()
            data['ftir_absorbance'] = spectrum.tolist()
            data['summary'] = {
                'final_biomass': round(float(res['B'][-1]), 4),
                'max_dna_damage': round(float(np.max(res['D'])), 4),
                'min_psii': round(float(np.min(res['P'])), 4),
                'final_protein': round(float(res['C_prot'][-1]), 4),
                'final_lipid': round(float(res['C_lip'][-1]), 4),
                'final_carb': round(float(res['C_carb'][-1]), 4),
            }
            results[key] = data

        return jsonify(results)
    except RuntimeError as e:
        return jsonify({'error': str(e)}), 422
    except Exception as e:
        return jsonify({'error': f'Comparison failed: {str(e)}'}), 500


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=7860, debug=True)
