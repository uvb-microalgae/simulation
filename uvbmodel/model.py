"""The manuscript's model of UV-B effects on microalgae (its sections 3.2.1 to 3.2.6 and Table 2).

This file is the record: the paper's tables come from it, and it is the only place the
parameters, scenarios, filters and input limits are written. The site reads them from
site/static/params.json, which tools/write_golden.py writes from here.

Time is in hours, UV-B irradiance in W/m2 at the sample, visible light in umol/m2/s.
"""
import json
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / 'data'
FIT_FILE = ROOT / 'paper' / 'out' / 'fit.json'

# Table 2. The six fitted values (kuv_*, kstress_*) are written here as the table prints them;
# paper/out/fit.json, which paper/reproduce.py writes, replaces them with the fit's own digits.
PARAMS = {
    'mu_max': 0.05,           # maximum specific growth rate, 1/h
    'kd_p': 3.6e-3,           # PSII damage rate constant, m2 s / umol / h
    'alpha': 1500.0,          # weight of UV-B relative to visible light for PSII damage
    'c_conv': 4.56,           # W/m2 to photon flux, umol/J
    'kr_p': 0.55,             # PSII repair rate constant, 1/h
    'kd_d': 28.8,             # DNA damage rate constant, units m2 / W / h
    'kr_photo': 3.6,          # photoreactivation rate constant, m2 s / umol / h
    'kr_dark': 0.02,          # dark repair rate constant, 1/h
    'beta': 2.0,              # sensitivity of growth to DNA damage
    'bwf_a': 20.0,            # weighting function: 10 ** (a + b * wavelength)
    'bwf_b': -0.07,           # 1/nm
    'bwf_step_nm': 290.0,     # at and above this wavelength the weighting is multiplied by the step factor
    'bwf_step_factor': 0.01,
    'ksyn_prot': 0.15, 'ksyn_lip': 0.08, 'ksyn_carb': 0.12,              # growth-linked synthesis
    'kuv_prot': 0.266, 'kuv_lip': 0.315, 'kuv_carb': 0.239,              # UV-driven loss, m2 / W / h (fitted)
    'kstress_prot': 0.389, 'kstress_lip': 0.099, 'kstress_carb': 0.334,  # stress-induced accumulation, 1/h (fitted)
    'kloss_prot': 0.005, 'kloss_lip': 0.0, 'kloss_carb': 0.002,          # basal turnover, 1/h
    'p0': 1.0, 'd0': 0.0, 'b0': 1.0, 'prot0': 0.5, 'lip0': 0.2, 'carb0': 0.3,  # initial state
}

if FIT_FILE.exists():
    PARAMS.update(json.loads(FIT_FILE.read_text(encoding='utf-8'))['values'])

COMPONENTS = ('prot', 'lip', 'carb')
STATE = ('P', 'D', 'B', 'C_prot', 'C_lip', 'C_carb')

# The ten runs of the manuscript's Table 4, in its order and numbering. No run has visible light.
SCENARIOS = [
    {'id': '1', 'label': 'Standard', 'wavelength_nm': 280, 'uvb_w_m2': 0.9, 'hours': 16, 'par_umol': 0},
    {'id': '2', 'label': 'Reduced intensity', 'wavelength_nm': 280, 'uvb_w_m2': 0.5, 'hours': 16, 'par_umol': 0},
    {'id': '3', 'label': 'Increased intensity', 'wavelength_nm': 280, 'uvb_w_m2': 1.5, 'hours': 16, 'par_umol': 0},
    {'id': '4', 'label': 'Short exposure', 'wavelength_nm': 280, 'uvb_w_m2': 0.9, 'hours': 4, 'par_umol': 0},
    {'id': '5', 'label': 'Extended exposure', 'wavelength_nm': 280, 'uvb_w_m2': 0.9, 'hours': 24, 'par_umol': 0},
    {'id': '6a', 'label': 'Wavelength comparison, 290 nm', 'wavelength_nm': 290, 'uvb_w_m2': 0.9, 'hours': 16, 'par_umol': 0},
    {'id': '6b', 'label': 'Wavelength comparison, 300 nm', 'wavelength_nm': 300, 'uvb_w_m2': 0.9, 'hours': 16, 'par_umol': 0},
    {'id': '6c', 'label': 'Wavelength comparison, 310 nm', 'wavelength_nm': 310, 'uvb_w_m2': 0.9, 'hours': 16, 'par_umol': 0},
    {'id': '6d', 'label': 'Wavelength comparison, 320 nm', 'wavelength_nm': 320, 'uvb_w_m2': 0.9, 'hours': 16, 'par_umol': 0},
    {'id': '7', 'label': 'Control', 'wavelength_nm': None, 'uvb_w_m2': 0.0, 'hours': 16, 'par_umol': 0},
]

# The manuscript's Table 1, plus the WG280 cut-off filter of the Nostoc experiment, which the
# manuscript represents by its cut-on wavelength. The model uses only the nominal wavelength.
FILTERS = [
    {'name': 'IF-280nm', 'type': 'Interference filter', 'wavelength_nm': 280, 'centre_nm': 281.3, 'bandwidth_nm': 10.3, 'peak_transmission_pct': 17.9},
    {'name': 'IF-290nm', 'type': 'Interference filter', 'wavelength_nm': 290, 'centre_nm': 289.5, 'bandwidth_nm': 9.9, 'peak_transmission_pct': 16.5},
    {'name': 'IF-300nm', 'type': 'Interference filter', 'wavelength_nm': 300, 'centre_nm': 302.0, 'bandwidth_nm': 12.0, 'peak_transmission_pct': 18.6},
    {'name': 'IF-310nm', 'type': 'Interference filter', 'wavelength_nm': 310, 'centre_nm': 311.1, 'bandwidth_nm': 11.6, 'peak_transmission_pct': 16.3},
    {'name': 'IF-320nm', 'type': 'Interference filter', 'wavelength_nm': 320, 'centre_nm': 322.0, 'bandwidth_nm': 11.0, 'peak_transmission_pct': 27.0},
    {'name': 'IF-400nm', 'type': 'Interference filter', 'wavelength_nm': 400, 'centre_nm': 400.9, 'bandwidth_nm': 10.5, 'peak_transmission_pct': 49.5},
    {'name': 'IF-420nm', 'type': 'Interference filter', 'wavelength_nm': 420, 'centre_nm': 421.2, 'bandwidth_nm': 9.8, 'peak_transmission_pct': 45.3},
    {'name': 'WG-280nm', 'type': 'Cut-off filter (Schott WG280), treated as 280 nm', 'wavelength_nm': 280,
     'centre_nm': None, 'bandwidth_nm': None, 'peak_transmission_pct': None},
]

LIMITS = {'max_lamp_irradiance': 100.0, 'max_exposure_minutes': 72 * 60, 'max_par_umol': 2000.0}

MINUS = '\u2212'


def bwf(wavelength_nm, params=None):
    """Biological weighting function (section 3.2.5): an exponential with a step at 290 nm."""
    p = PARAMS if params is None else params
    step = 1.0 if wavelength_nm < p['bwf_step_nm'] else p['bwf_step_factor']
    return step * 10 ** (p['bwf_a'] + p['bwf_b'] * wavelength_nm)


def derivatives(y, wavelength_nm, uvb_w_m2, par_umol, p):
    """Right-hand side of the six equations, for constant light."""
    P, D, B = y[0], y[1], y[2]
    uv = uvb_w_m2 > 0 and wavelength_nm is not None
    i_eff = uvb_w_m2 * bwf(wavelength_nm, p) if uv else 0.0
    below_step = uv and wavelength_nm < p['bwf_step_nm']   # UV-driven loss acts only here
    above_step = uv and not below_step                     # stress accumulation acts only here
    mu = p['mu_max'] * P * np.exp(-p['beta'] * D)
    out = [
        -p['kd_p'] * (par_umol + p['alpha'] * p['c_conv'] * i_eff) * P + p['kr_p'] * (1 - P),
        p['kd_d'] * i_eff - (p['kr_photo'] * par_umol + p['kr_dark']) * D,
        mu * B,
    ]
    for i, name in enumerate(COMPONENTS):
        c = y[3 + i]
        out.append(p['ksyn_' + name] * mu * B
                   - (p['kuv_' + name] * i_eff * c if below_step else 0.0)
                   + (p['kstress_' + name] * B if above_step else 0.0)
                   - p['kloss_' + name] * c)
    return out


def run_exposure(wavelength_nm, uvb_w_m2, hours, par_umol=0.0, params=None, *, method='LSODA', rtol=1e-8, atol=1e-10):
    """Integrate one constant exposure. Returns t and the six state arrays, sampled each minute."""
    p = PARAMS if params is None else params
    y0 = [p['p0'], p['d0'], p['b0'], p['prot0'], p['lip0'], p['carb0']]
    t_eval = np.linspace(0.0, hours, max(int(round(hours * 60)), 1) + 1)
    sol = solve_ivp(lambda t, y: derivatives(y, wavelength_nm, uvb_w_m2, par_umol, p),
                    (0.0, hours), y0, t_eval=t_eval, method=method, rtol=rtol, atol=atol)
    if not sol.success:
        raise RuntimeError(f'ODE solver failed: {sol.message}')
    result = {'t': sol.t}
    for name, row in zip(STATE, sol.y):
        result[name] = np.clip(row, 0, 1) if name == 'P' else np.maximum(row, 0)
    return result


def summary(result):
    """End-of-run figures, as the pages and the paper's Table 4 report them."""
    def change(key):
        return float((result[key][-1] / max(result[key][0], 1e-10) - 1) * 100)
    return {
        'psii_inhibition': float((1 - result['P'][-1]) * 100),
        'final_psii': float(result['P'][-1]),
        'dna_damage': float(result['D'][-1]),
        'biomass_change': change('B'),
        'protein_change': change('C_prot'),
        'lipid_change': change('C_lip'),
        'carb_change': change('C_carb'),
        'final_biomass': float(result['B'][-1]),
        'final_protein': float(result['C_prot'][-1]),
        'final_lipid': float(result['C_lip'][-1]),
        'final_carb': float(result['C_carb'][-1]),
    }


def printed(value, kind):
    """Format a figure the way the manuscript's Table 4 prints it.

    kind 'psii': one decimal. kind 'dna': one decimal, '<0.1' for a value above 0 and below 0.1.
    kind 'change': signed, one decimal, and no decimal once the rounded value reaches 100.
    """
    if kind == 'psii':
        return f'{value:.1f}'
    if kind == 'dna':
        return '<0.1' if 0 < value < 0.1 else f'{value:.1f}'
    if kind == 'change':
        # Rounded once, from the value itself: 99.95 and above print without a decimal.
        text = f'{abs(value):.0f}' if abs(value) >= 99.95 else f'{abs(value):.1f}'
        return (MINUS if value < 0 else '+') + text
    raise ValueError(f'unknown kind: {kind}')
