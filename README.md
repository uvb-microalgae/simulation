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

- **Interactive Parameter Controls** — Adjust 19 simulation parameters via sliders
- **Real-time Simulation** — ODE-based model solves in ~2 seconds
- **6 Interactive Charts** — Environmental forcing, PSII dynamics, DNA damage, biomass growth, cellular components, and FT-IR spectra
- **Scenario Comparison** — Compare two parameter sets side-by-side
- **Quick Presets** — Standard, High UV-B, No UV-B, Impaired/Enhanced Repair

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

The login page asks for an access key. When `ACCESS_PASSWORD` is not set, it is the default in `app.py`.

The PDF and photos in `static/` are stored with Git LFS. Install it once before cloning (`brew install git-lfs` or your system's package, then `git lfs install`), otherwise those files arrive as small text pointers.

## Deployment

The app runs as a Docker Space on Hugging Face: https://huggingface.co/spaces/sohaybmelgendy/uvb-microalgae-simulation

GitHub is the source of truth. Every push to `main` runs `.github/workflows/deploy.yml`, which copies the repo's files to the Space. The Space then rebuilds the image from the `Dockerfile` and restarts the app, which takes a few minutes.

- No Hugging Face token is stored in GitHub. The Space's Settings > Trusted Publishers lists this GitHub repo, the `main` branch and `deploy.yml`. Each run proves it is that workflow and gets a token that lasts an hour and can write only to the Space. If the repo, the branch or the workflow file is renamed, update that entry or deploys fail.
- The app reads two secrets that are set in the Space's settings, not in this repo: `ACCESS_PASSWORD` (the access key for the login page) and `FLASK_SECRET` (signs the session cookies).
- Do not commit to the Space directly. The next deploy replaces the Space's files with what is on `main` and deletes files that are not in this repo.
- The Space's history shows one "Sync from ..." commit per deploy, not the commits from GitHub.
