# UV-B Microalgae Simulation

The model from the manuscript *Wavelength-Dependent Effects of UV-B Radiation on Microalgae: Computational Modelling, Multi-Scenario Analysis, and Application to Protective Compound Synthesis* (El-Sayed et al., in preparation). The repository holds the model, the script that regenerates the manuscript's tables and figures, and a web page that runs the model in the browser.

The page is at https://uvb-microalgae.github.io/simulation/ and the code at https://github.com/uvb-microalgae/simulation. Version 1.0.0 is archived on Zenodo at https://doi.org/10.5281/zenodo.25709721.

## Contents

| Path | What it holds |
|---|---|
| `uvbmodel/` | The model in Python: six ordinary differential equations, the parameter values of the manuscript's Table 2, and the ten runs of its Table 4. This is the reference version. |
| `paper/reproduce.py` | Fits the six composition parameters to the thesis data and writes Tables 3 and 4, the held-out errors and Figures 1 to 3 to `paper/out/`. |
| `site/` | The web page: HTML, CSS and JavaScript with no build step and no server. `site/static/js/model.js` is the model in JavaScript. |
| `site/data/` | The thesis FT-IR data used by the fit and by the page's Measured data tab. |
| `tools/write_golden.py` | Writes the page's parameters (`site/static/params.json`) and the values the JavaScript tests expect (`tests/golden.json`, `tests/golden_spectra.json`) from the Python model. |
| `tests/` | Python tests of the model against the manuscript's tables, JavaScript tests (`tests/js/`) of the JavaScript model against the Python one, and browser tests of the page (`tests/browser/`). |

## Open the page on your own computer

```bash
python -m http.server -d site
```

Then open http://localhost:8000/. The model runs in the browser, and the page requests nothing from outside its own folder.

## Regenerate the manuscript's numbers

With Python 3.11:

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r paper/requirements.txt
python paper/reproduce.py
```

The script prints the six fitted values with their standard errors, then Table 4 as the manuscript prints it. It writes `fit.json`, `table3.csv`, `table4.csv` and the three figures (`figure1.png`, `figure2.png`, `figure3.png`) into `paper/out/`. The committed files in `paper/out/` came from this command with the package versions in `paper/requirements.txt`.

## Use the model in Python

From the project folder:

```python
from uvbmodel import model

result = model.run_exposure(280, 0.9, 16)       # wavelength in nm, UV-B in W/m2, hours; visible light 0
print(model.summary(result)['dna_damage'])     # 891.49..., Table 4, Scenario 1
```

`run_exposure` also takes `par_umol`, the visible light in µmol/m²/s. It returns the time in hours and the six states, sampled each minute.

## Tests

```bash
python -m unittest discover tests                # the model against Tables 2, 3 and 4
node --test tests/js/                            # the JavaScript model against the Python one
pip install playwright==1.66.1 && playwright install chromium
python -m unittest tests.browser.test_site       # the page in a browser
```

The browser tests serve `site/` under a sub-path, as GitHub Pages does. Set `SITE_URL` to test a deployed copy instead. Tested with Python 3.11, Node 26 and Playwright 1.66.

## Changing the model

The Python model is the reference. After changing anything in `uvbmodel/`:

1. Run `python paper/reproduce.py` if the change can move the fit or the tables.
2. Run `python tools/write_golden.py` to rewrite the page's parameters and the expected values.
3. Run the three test commands above.

The JavaScript model reads every constant from `site/static/params.json`, so a new parameter value needs no JavaScript edit. A change to the equations has to be made in `site/static/js/model.js` as well; the JavaScript tests fail until it is.

## Data

All three files come from the Ph.D. thesis of A. A. El-Sayed (Cairo University, 2007): FT-IR measurements on *Chlorella kessleri* exposed through seven interference filters from 280 to 420 nm (UV-B to visible light) for 15, 30 and 60 minutes.

- `site/data/thesis_ftir_raw_data.csv`: band readings for each sample and the control, with the ratios between bands.
- `site/data/thesis_calibration_targets.csv`: protein, lipid and carbohydrate relative to the control, for each wavelength and time. The fit uses the 21 values at 60 minutes; the 37 values at 15 and 30 minutes are held out.
- `site/data/real_ftir_spectra.json`: the measured spectra drawn on the Measured data tab.

## Limits of use

The model has the manuscript's limits (its section 5.8):

- The six composition constants were fitted to the 21 values at 60 minutes. The model does not match the 37 held-out values at 15 and 30 minutes.
- The PSII, DNA and growth constants were set, not fitted: the thesis has no matching measurements.
- The thesis did not measure the irradiance at the sample. The fit assumes 2.0 W/m², and the fitted UV-loss constants and the 280 nm composition results depend on that choice.
- The step at 290 nm and the switched composition terms are built into the model. Above the step the stress term does not depend on irradiance or wavelength.
- Every run of the paper has no visible light. With visible light, photoreactivation keeps DNA damage far lower.
- Results for longer times, other lamp strengths or visible light extend a fit made on 60-minute data and show only the direction of change.

## How to cite

Please cite both the paper and the archived release of this code.

- El-Sayed, A. A., et al. Wavelength-dependent effects of UV-B radiation on microalgae: computational modelling, multi-scenario analysis, and application to protective compound synthesis. Manuscript in preparation.
- UV-B Microalgae Simulation, version 1.0.0. Zenodo. https://doi.org/10.5281/zenodo.25709721

`CITATION.cff` holds the same information for citation tools.

## Credits

Model, thesis experiments and manuscript: Ayman A. El-Sayed. Software, data curation, checking the program against the thesis data and the manuscript, and deployment: Sohaib Mohamed. Software, testing, and design and construction of the website: Youssef Ramadan.

Sohaib Mohamed and Youssef Ramadan developed and debugged the program from the model and equations designed by Ayman A. El-Sayed, wrote the JavaScript code that runs it in the browser and the tests, and built the website, using Claude Code (Anthropic) as a coding assistant. Sohaib Mohamed checked the program's output against the thesis data and the manuscript, and the tests check it against the manuscript's tables.

## Questions and problems

Report a problem with the code or the page as an issue at https://github.com/uvb-microalgae/simulation/issues. Questions about the science go to the corresponding author, Ayman A. El-Sayed.

## Licence

The code is under the MIT licence (`LICENSE`), copyright Sohaib Mohamed and Youssef Ramadan. The thesis FT-IR values in `site/data/` come from the Ph.D. thesis of Ayman A. El-Sayed (Cairo University, 2007) and are not covered by that licence: ask him before reusing them. The font in `site/static/fonts/` is Archivo, under the SIL Open Font License (`site/static/fonts/OFL.txt`).
