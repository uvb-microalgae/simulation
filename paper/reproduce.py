"""Regenerates what the manuscript reports from the model: the six fitted parameters of Table 2,
Tables 3 and 4, the held-out errors, and Figures 1 to 3.

Run from the project folder:

    python paper/reproduce.py

Outputs go to paper/out/. paper/requirements.txt lists the package versions that produced the
committed outputs.
"""
import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import least_squares

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from uvbmodel import model as M  # noqa: E402

OUT = ROOT / 'paper' / 'out'
FITTED = ('kuv_prot', 'kuv_lip', 'kuv_carb', 'kstress_prot', 'kstress_lip', 'kstress_carb')
THESIS_IRRADIANCE = 2.0  # W/m2. The thesis does not report it; the fitted UV-loss constants scale inversely with it.
# model array, column of the data file, key of the initial value, name in a figure
COMPONENTS = (('C_prot', 'Protein_Rel', 'prot0', 'Protein'), ('C_lip', 'Lipid_Rel', 'lip0', 'Lipid'),
              ('C_carb', 'Carb_Rel', 'carb0', 'Carbohydrate'))


def measurements(minutes):
    """The thesis values at one time point: {wavelength: [protein, lipid, carbohydrate]}, None where not measured."""
    with open(M.DATA_DIR / 'thesis_calibration_targets.csv', newline='', encoding='utf-8') as f:
        rows = [r for r in csv.DictReader(f) if int(r['Time']) == minutes]
    return {int(r['Wavelength']): [float(r[column]) if r[column] else None for _, column, _, _ in COMPONENTS] for r in rows}


def relative_model(wavelength, minutes, params=None, **solver):
    """Model protein, lipid and carbohydrate after the exposure, relative to their initial values."""
    p = M.PARAMS if params is None else params
    result = M.run_exposure(wavelength, THESIS_IRRADIANCE, minutes / 60.0, params=p, **solver)
    return [float(result[key][-1] / p[start]) for key, _, start, _ in COMPONENTS]


def fit(start=0.1):
    """Least-squares estimate of the six composition parameters from the 21 values at 60 minutes.

    Trust-region reflective, parameters on a log scale, residual = model minus measured relative band value.
    Standard errors come from the Jacobian at the optimum; on a log scale they are relative errors.
    """
    data = measurements(60)

    def residuals(log_values):
        params = dict(M.PARAMS, **{name: math.exp(v) for name, v in zip(FITTED, log_values)})
        out = []
        for wavelength, observed in data.items():
            model = relative_model(wavelength, 60, params, rtol=1e-11, atol=1e-13)
            out.extend(m - o for m, o in zip(model, observed) if o is not None)
        return np.array(out)

    result = least_squares(residuals, np.log([start] * len(FITTED)), method='trf', jac='3-point', diff_step=1e-4,
                           xtol=1e-14, ftol=1e-14, gtol=1e-14)
    n, k = result.jac.shape
    covariance = np.linalg.inv(result.jac.T @ result.jac) * (2 * result.cost / (n - k))
    return {
        'values': {name: float(math.exp(v)) for name, v in zip(FITTED, result.x)},
        'relative_standard_errors': {name: float(s) for name, s in zip(FITTED, np.sqrt(np.diag(covariance)))},
        'n_values': int(n),
        'assumed_irradiance_w_m2': THESIS_IRRADIANCE,
        'method': 'scipy.optimize.least_squares, trust-region reflective, parameters on a log scale, '
                  'residual = model minus measured relative band value, the values at 60 minutes',
    }


def holdout_rmse():
    """Root-mean-square error per component at each time point: {minutes: {'n': values, 'rmse': [p, l, c]}}."""
    out = {}
    for minutes in (15, 30, 60):
        squares, n = ([], [], []), 0
        for wavelength, observed in measurements(minutes).items():
            for i, (m, o) in enumerate(zip(relative_model(wavelength, minutes), observed)):
                if o is not None:
                    squares[i].append((m - o) ** 2)
                    n += 1
        out[minutes] = {'n': n, 'rmse': [math.sqrt(sum(s) / len(s)) for s in squares]}
    return out


def table3():
    """Table 3: relative band value after 60 minutes, measured and model, as printed (two decimals)."""
    rows = []
    for wavelength, observed in measurements(60).items():
        row = {'wavelength_nm': str(wavelength)}
        for name, o, m in zip(('protein', 'lipid', 'carb'), observed, relative_model(wavelength, 60)):
            row[name + '_observed'] = '' if o is None else f'{o:.2f}'
            row[name + '_model'] = f'{m:.2f}'
        rows.append(row)
    return rows


def table4():
    """Table 4: the state at the end of each of the ten runs, as printed, with the unrounded values beside it."""
    rows = []
    for s in M.SCENARIOS:
        r = M.summary(M.run_exposure(s['wavelength_nm'], s['uvb_w_m2'], s['hours'], s['par_umol']))
        rows.append({
            'run': s['id'], 'label': s['label'],
            'wavelength_nm': '' if s['wavelength_nm'] is None else str(s['wavelength_nm']),
            'uvb_w_m2': str(s['uvb_w_m2']), 'hours': str(s['hours']),
            'psii_inhibition_pct': M.printed(r['psii_inhibition'], 'psii'),
            'dna_damage': M.printed(r['dna_damage'], 'dna'),
            'protein_change_pct': M.printed(r['protein_change'], 'change'),
            'lipid_change_pct': M.printed(r['lipid_change'], 'change'),
            'carb_change_pct': M.printed(r['carb_change'], 'change'),
            'psii_inhibition_value': f"{r['psii_inhibition']:.4f}", 'dna_damage_value': f"{r['dna_damage']:.4f}",
            'protein_change_value': f"{r['protein_change']:.4f}", 'lipid_change_value': f"{r['lipid_change']:.4f}",
            'carb_change_value': f"{r['carb_change']:.4f}",
        })
    return rows


def _dense(wavelength, irradiance, hours, points=400):
    """The model's state on a fine time grid, for smooth curves (run_exposure samples each minute)."""
    p = M.PARAMS
    y0 = [p['p0'], p['d0'], p['b0'], p['prot0'], p['lip0'], p['carb0']]
    t = np.linspace(0.0, hours, points)
    sol = solve_ivp(lambda _, y: M.derivatives(y, wavelength, irradiance, 0.0, p), (0.0, hours), y0,
                    t_eval=t, method='LSODA', rtol=1e-8, atol=1e-10)
    return sol.t, sol.y


def figures(folder):
    """Write Figures 1 to 3 as PNG files into folder and return their paths."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt

    ink, muted, grid = '#191919', '#666666', '#e3e3e3'
    observed_colour, model_colour = '#3b6ea5', '#c8a24c'        # checked as a colour-blind-safe pair
    ramp = {0.5: '#6aabf1', 0.9: '#257de0', 1.5: '#0e3d7e'}     # one hue, light to dark with irradiance
    plt.rcParams.update({
        'font.family': 'DejaVu Sans', 'font.size': 9, 'text.color': ink, 'axes.labelcolor': muted,
        'axes.edgecolor': '#b5b5b5', 'axes.linewidth': 0.8, 'xtick.color': muted, 'ytick.color': muted,
        'axes.spines.top': False, 'axes.spines.right': False, 'axes.titlesize': 10, 'axes.titleweight': 'bold',
        'axes.titlelocation': 'left', 'axes.grid': True, 'axes.grid.axis': 'y', 'grid.color': grid, 'grid.linewidth': 0.6,
        'axes.axisbelow': True, 'savefig.dpi': 300, 'figure.dpi': 100,
    })
    folder = Path(folder)
    written = []

    def save(fig, name):
        path = folder / name
        fig.savefig(path, facecolor='white')
        plt.close(fig)
        written.append(str(path))

    # Figure 1: thesis values and the fitted model after 60 minutes, per filter wavelength.
    data = measurements(60)
    wavelengths = list(data)
    model = {w: relative_model(w, 60) for w in wavelengths}
    fig, axes = plt.subplots(1, 3, figsize=(7.2, 2.7), sharey=True, layout='constrained')
    x = np.arange(len(wavelengths))
    for i, (ax, (_, _, _, title)) in enumerate(zip(axes, COMPONENTS)):
        ax.bar(x - 0.2, [data[w][i] or 0 for w in wavelengths], 0.38, color=observed_colour, edgecolor='white', linewidth=0.6,
               label='Thesis (observed)')
        ax.bar(x + 0.2, [model[w][i] for w in wavelengths], 0.38, color=model_colour, edgecolor='white', linewidth=0.6,
               label='Fitted model')
        ax.axhline(1.0, color=muted, linewidth=0.8, linestyle='--', label='No change')
        ax.set_title(title)
        ax.set_xticks(x, [str(w) for w in wavelengths])
        ax.set_xlabel('Filter wavelength (nm)')
    axes[0].set_ylabel('Relative content (60 min / control)')
    handles, labels = axes[0].get_legend_handles_labels()
    order = [labels.index(name) for name in ('Thesis (observed)', 'Fitted model', 'No change')]
    fig.legend([handles[i] for i in order], [labels[i] for i in order], frameon=False, fontsize=8, ncols=3,
               loc='outside upper right')
    save(fig, 'figure1.png')

    # Figure 2: DNA damage over 24 h and PSII inhibition over the first 15 minutes, at 280 nm.
    fig, (a, b) = plt.subplots(1, 2, figsize=(7.2, 2.7), layout='constrained')
    for irradiance, colour in ramp.items():
        t, y = _dense(280, irradiance, 24)
        a.plot(t, y[1], color=colour, linewidth=2)
        a.annotate(f'{irradiance} W m$^{{-2}}$', (t[-1], y[1][-1]), xytext=(4, 0), textcoords='offset points',
                   va='center', fontsize=8, color=ink)
        t, y = _dense(280, irradiance, 0.25)
        b.plot(t * 60, (1 - y[0]) * 100, color=colour, linewidth=2, label=f'{irradiance} W m$^{{-2}}$')
    a.set_title('A  DNA damage at 280 nm')
    a.set_xlabel('Time (h)')
    a.set_ylabel('DNA damage (units)')
    a.set_xlim(0, 29.5)
    a.set_xticks(range(0, 25, 6))
    b.set_title('B  PSII inhibition, first 15 min')
    b.set_xlabel('Time (min)')
    b.set_ylabel('PSII inhibition (%)')
    b.set_xticks(range(0, 16, 3))
    b.legend(frameon=False, fontsize=8, loc='lower right')
    save(fig, 'figure2.png')

    # Figure 3: PSII inhibition and DNA damage after 16 h at 0.9 W/m2, per wavelength.
    runs = [s for s in M.SCENARIOS if s['uvb_w_m2'] == 0.9 and s['hours'] == 16 and s['wavelength_nm']]
    ends = [M.summary(M.run_exposure(s['wavelength_nm'], s['uvb_w_m2'], s['hours'])) for s in runs]
    lam = [s['wavelength_nm'] for s in runs]
    fig, (a, b) = plt.subplots(1, 2, figsize=(7.2, 2.7), layout='constrained')
    a.bar(lam, [e['psii_inhibition'] for e in ends], 6.5, color=observed_colour)
    for w, e in zip(lam, ends):
        a.annotate(M.printed(e['psii_inhibition'], 'psii'), (w, e['psii_inhibition']), xytext=(0, 2),
                   textcoords='offset points', ha='center', va='bottom', fontsize=8, color=ink)
    a.set_ylim(0, 112)
    a.set_yticks(range(0, 101, 20))
    a.set_ylabel('PSII inhibition (%)')
    a.set_title('A')
    b.plot(lam, [e['dna_damage'] for e in ends], linestyle='none', marker='o', markersize=6, color=observed_colour)
    for w, e in zip(lam, ends):
        text = f"{e['dna_damage']:.1f}" if e['dna_damage'] >= 0.1 else f"{e['dna_damage']:.2f}"
        above = w < 285  # the label of the 280 nm point goes above it, clear of the dotted line
        b.annotate(text, (w, e['dna_damage']), xytext=(0, 6) if above else (7, 0), textcoords='offset points',
                   ha='center' if above else 'left', va='bottom' if above else 'center', fontsize=8, color=ink)
    b.set_yscale('log')
    b.set_ylim(0.005, 8000)
    b.set_ylabel('DNA damage (units, log scale)')
    b.set_title('B')
    for ax in (a, b):
        ax.axvline(285, color=muted, linewidth=0.8, linestyle=':')
        ax.set_xticks(lam)
        ax.set_xlim(274, 328)
        ax.set_xlabel('Wavelength (nm)')
    a.annotate('290 nm step', (285, 70), xytext=(4, 0), textcoords='offset points', va='center', fontsize=7.5, color=muted)
    save(fig, 'figure3.png')
    return written


def write_csv(path, rows):
    with open(path, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    result = fit()
    # Six significant digits: far finer than the fit's own uncertainty, and the same on any machine.
    result['values'] = {name: float(f'{v:.6g}') for name, v in result['values'].items()}
    result['relative_standard_errors'] = {name: float(f'{v:.4g}') for name, v in result['relative_standard_errors'].items()}
    M.PARAMS.update(result['values'])
    result['rmse'] = {str(minutes): {'n': r['n'], 'rmse': [float(f'{v:.6g}') for v in r['rmse']]}
                      for minutes, r in holdout_rmse().items()}
    (OUT / 'fit.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    write_csv(OUT / 'table3.csv', table3())
    write_csv(OUT / 'table4.csv', table4())
    figures(OUT)
    for name in FITTED:
        print(f"{name:14s} {result['values'][name]:.6g}  (±{100 * result['relative_standard_errors'][name]:.1f} %)")
    for row in table4():
        print(f"{row['run']:3s} {row['psii_inhibition_pct']:>6s} {row['dna_damage']:>8s} {row['protein_change_pct']:>7s} "
              f"{row['lipid_change_pct']:>7s} {row['carb_change_pct']:>7s}")
    print(f'written to {OUT}')


if __name__ == '__main__':
    main()
