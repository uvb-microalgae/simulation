---
title: UV-B Microalgae Simulation
emoji: 🔬
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---

# UV-B Radiation Effects on Microalgae — Interactive Simulation

An interactive web application for simulating the effects of UV-B radiation on microalgae growth, photosynthetic capacity, DNA integrity, and cellular composition.

## Features

- **Experiment** — Set the lamp (up to 100 W/m² of UV-B at the sample), pick any of 14 filters and an exposure time (up to 72 h). Results update as you change them, always next to a no-UV control. Tabs: Overview, Simulation, FT-IR Analysis, Mass Spectrometry, Report
- **Scenarios** — Reproduce Elsayed et al. (2015): the paper's WG280 runs at 0.9 W/m² for 4, 8 and 16 h and its control, plus four variations marked as not in the paper, side by side with your own experiment
- **Growth over days** — The multi-day model with all 19 parameters, five presets, Single Run / Compare (current sliders against a preset)
- **Measured data** — FT-IR band readings and the full spectra from the thesis: pick up to three, or show all 28
- **Model and sources** — The model's equations as the code solves them, its assumptions, all parameters, filters, FT-IR bands, the laboratory, references and the paper
- **Export** — CSV files on every page (named with the settings and date, and carrying the settings in their columns), and a PNG or SVG of every chart

## Front end

Plain HTML, CSS and JavaScript modules with no build step: `templates/index.html`, `static/style.css` and `static/js/`. The charts are drawn by `static/js/chart.js`, lab runs are fetched and cached by `static/js/runs.js`, and the FT-IR bands every page shades are in `static/js/bands.js`. The paper's scenarios are the `SAYED_PRESETS` list in `app.py`.

## Model

The simulation solves a system of 6 coupled ODEs:
- **PSII dynamics** — D1 protein damage/repair cycle
- **DNA damage** — CPD formation with photoreactivation and dark repair
- **Biomass growth** — Modified by PSII function and DNA damage
- **Cellular components** — Protein, lipid, and carbohydrate dynamics under UV stress

Based on the Kok photoinhibition model and Cullen & Neale biological weighting functions.

## Running Locally

```bash
pip install -r requirements.txt
python app.py
```

Open http://localhost:7860

The web app does not need matplotlib; only `UVBSimulation._plot_results`, which nothing in the app calls, does.

Tests: `python -m unittest discover tests` (about 6 seconds).

The login page asks for an access key. When `ACCESS_PASSWORD` is not set, it is the default in `app.py`.

The PDF and photos in `static/` are stored with Git LFS. Install it once before cloning (`brew install git-lfs` or your system's package, then `git lfs install`), otherwise those files arrive as small text pointers.

## Deployment

The app runs as a Docker Space on Hugging Face: https://huggingface.co/spaces/sohaybmelgendy/uvb-microalgae-simulation

GitHub is the source of truth. Every push to `main` runs `.github/workflows/deploy.yml`, which copies the repo's files to the Space. The Space then rebuilds the image from the `Dockerfile` and restarts the app, which takes a few minutes.

- No Hugging Face token is stored in GitHub. The Space's Settings > Trusted Publishers lists this GitHub repo, the `main` branch and `deploy.yml`. Each run proves it is that workflow and gets a token that lasts an hour and can write only to the Space. If the repo, the branch or the workflow file is renamed, update that entry or deploys fail.
- The app reads two secrets that are set in the Space's settings, not in this repo: `ACCESS_PASSWORD` (the access key for the login page) and `FLASK_SECRET` (signs the session cookies).
- Do not commit to the Space directly. The next deploy replaces the Space's files with what is on `main` and deletes files that are not in this repo.
- The Space's history shows one "Sync from ..." commit per deploy, not the commits from GitHub.
