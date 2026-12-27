"""Simulated FT-IR and mass spectra: fixed Gaussian peaks scaled by the protein, lipid and carbohydrate levels.

They illustrate what a composition would look like in a spectrum. They are not measured, not fitted to
any spectrum, and not part of the paper's results. The site labels them "simulated illustration".
"""
import numpy as np

# For each kind: the axis, a flat baseline, and per component a list of [centre, height per unit, width].
SPEC = {
    'ftir': {
        'from': 400.0, 'to': 4000.0, 'points': 1000, 'baseline': 0.1,   # wavenumber, 1/cm
        'peaks': {
            'prot': [[1650, 1.0, 10], [1545, 0.7, 10]],
            'lip': [[2925, 1.2, 15], [2850, 1.0, 15], [1740, 0.8, 10]],
            'carb': [[1050, 0.9, 20], [1020, 0.8, 20]],
        },
    },
    'mass': {
        'from': 100.0, 'to': 1000.0, 'points': 200, 'baseline': 0.0,    # m/z
        'peaks': {
            'prot': [[300, 5.0, 50], [450, 3.0, 60]],
            'lip': [[200, 8.0, 40], [550, 6.0, 70]],
            'carb': [[180, 4.0, 30], [360, 3.0, 50]],
        },
    },
}


def spectrum(kind, prot, lip, carb):
    """The simulated spectrum of one kind ('ftir' or 'mass') for a composition: (x, y) arrays."""
    spec = SPEC[kind]
    x = np.linspace(spec['from'], spec['to'], spec['points'])
    y = np.full_like(x, spec['baseline'])
    for name, level in (('prot', prot), ('lip', lip), ('carb', carb)):
        for centre, height, width in spec['peaks'][name]:
            y += level * height * np.exp(-((x - centre) ** 2) / (2 * width ** 2))
    return x, y
