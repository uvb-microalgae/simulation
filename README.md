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
