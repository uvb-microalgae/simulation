"""Writes the two files that tie the site to the Python model:

    site/static/params.json     parameters, scenarios, filters, limits and spectrum peaks, read by the site
    tests/golden.json           inputs with the state the model reaches, which the JavaScript model must match
    tests/golden_spectra.json   three simulated spectra, which the JavaScript spectra must match

Run from the project folder after any change to uvbmodel/model.py or paper/out/fit.json:

    python tools/write_golden.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import uvbmodel  # noqa: E402
from uvbmodel import model as M  # noqa: E402
from uvbmodel import spectra as S  # noqa: E402

PARAMS_FILE = ROOT / 'site' / 'static' / 'params.json'
GOLDEN_FILE = ROOT / 'tests' / 'golden.json'
SPECTRA_FILE = ROOT / 'tests' / 'golden_spectra.json'
REFERENCE_SOLVER = {'method': 'Radau', 'rtol': 1e-11, 'atol': 1e-13}


def inputs():
    """The ten scenarios, then settings across every wavelength and the whole range of each control."""
    cases = [(s['wavelength_nm'], s['uvb_w_m2'], s['hours'], s['par_umol']) for s in M.SCENARIOS]
    wavelengths = sorted({f['wavelength_nm'] for f in M.FILTERS})
    for wavelength in wavelengths:                       # the thesis exposures: 15, 30 and 60 minutes at 2.0 W/m2
        cases += [(wavelength, 2.0, hours, 0) for hours in (0.25, 0.5, 1)]
    for wavelength in (300, 310, 320, 400, 420):         # a full day at each wavelength the scenarios do not cover
        cases.append((wavelength, 0.9, 24, 0))
    cases += [(280, lamp, 16, 0) for lamp in (0.1, 5, 25, 100)]
    cases += [(wavelength, 0.9, hours, 0) for wavelength in (280, 300) for hours in (0.25, 48, 72)]
    cases += [(280, 0.9, 16, par) for par in (50, 100, 500, 2000)]
    cases += [(300, 0.9, 16, 100), (300, 0.9, 16, 2000), (None, 0, 16, 100), (None, 0, 72, 2000)]
    cases += [(280, 100, 72, 2000), (280, 100, 72, 0), (290, 100, 72, 0), (320, 100, 72, 0), (420, 100, 72, 2000)]
    return [{'wavelength_nm': w, 'uvb_w_m2': lamp, 'hours': hours, 'par_umol': par} for w, lamp, hours, par in cases]


def build():
    """What the two files should hold now: (params document, golden cases)."""
    params = {
        'version': uvbmodel.__version__,
        'params': dict(M.PARAMS),
        'scenarios': [dict(s) for s in M.SCENARIOS],
        'filters': [dict(f) for f in M.FILTERS],
        'limits': dict(M.LIMITS),
        'spectra': S.SPEC,
    }
    golden = []
    for case in inputs():
        r = M.run_exposure(case['wavelength_nm'], case['uvb_w_m2'], case['hours'], case['par_umol'], **REFERENCE_SOLVER)
        golden.append({
            'input': case,
            'after_one_minute': [float(r[name][1]) for name in M.STATE],
            'output': [float(r[name][-1]) for name in M.STATE],
        })
    return params, golden


def build_spectra():
    """Three simulated spectra: both kinds at the starting composition, and FT-IR after a change."""
    cases = []
    for kind, composition in (('ftir', (0.5, 0.2, 0.3)), ('ftir', (0.13, 0.31, 0.65)), ('mass', (0.5, 0.2, 0.3))):
        x, y = S.spectrum(kind, *composition)
        cases.append({'kind': kind, 'input': list(composition), 'x': [float(v) for v in x], 'y': [float(v) for v in y]})
    return cases


def main():
    params, golden = build()
    PARAMS_FILE.parent.mkdir(parents=True, exist_ok=True)
    PARAMS_FILE.write_text(json.dumps(params, indent=2) + '\n', encoding='utf-8')
    lines = ',\n'.join('  ' + json.dumps(case) for case in golden)
    GOLDEN_FILE.write_text('[\n' + lines + '\n]\n', encoding='utf-8')
    print(f'{PARAMS_FILE.relative_to(ROOT)}: {len(params["params"])} parameters, {len(params["scenarios"])} scenarios')
    spectra = build_spectra()
    SPECTRA_FILE.write_text('[\n' + ',\n'.join('  ' + json.dumps(case) for case in spectra) + '\n]\n', encoding='utf-8')
    print(f'{GOLDEN_FILE.relative_to(ROOT)}: {len(golden)} cases')
    print(f'{SPECTRA_FILE.relative_to(ROOT)}: {len(spectra)} spectra')


if __name__ == '__main__':
    main()
