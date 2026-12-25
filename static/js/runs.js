// What one lab run looks like in charts and files: filter colours, chart lines, CSV exports.
import {csv, CONTROL} from './util.js';
import {INK} from './chart.js';

const COLORS = {'IF-280nm': '#dc2626', 'IF-290nm': '#ea580c', 'IF-300nm': '#f59e0b', 'IF-310nm': '#eab308', 'IF-320nm': '#84cc16', 'IF-400nm': '#10b981', 'IF-420nm': '#06b6d4',
  'WG-280nm': '#3b82f6', 'WG-295nm': '#6366f1', 'WG-305nm': '#8b5cf6', 'WG-315nm': '#a855f7', 'WG-320nm': '#d946ef', 'GG-400nm': '#ec4899', 'GG-420nm': '#f43f5e'};
export const filterColor = name => COLORS[name] || INK;

export const toLine = (run, x, y) => ({
  id: run.filter, name: run.filter, color: filterColor(run.filter), x, y,
  dash: run.filter === CONTROL, reference: run.filter === CONTROL,
});

export function exportSeries(runs) {
  const out = [['filter', 'time_hours', 'PSII', 'DNA', 'Biomass', 'C_prot', 'C_lip', 'C_carb']];
  for (const {filter, simulation: sim} of runs) {
    sim.t.forEach((t, i) => out.push([filter, t, sim.P[i], sim.D[i], sim.B[i], sim.C_prot[i], sim.C_lip[i], sim.C_carb[i]]));
  }
  csv(`uvb_timeseries_${Date.now()}.csv`, out);
}

export function exportSummary(runs) {
  csv(`uvb_summary_${Date.now()}.csv`, [
    ['filter', 'wavelength_nm', 'transmission', 'effective_power_Wm2', 'dose_Jm2', 'psii_inhibition_pct', 'dna_damage',
      'biomass_change_pct', 'protein_change_pct', 'lipid_change_pct', 'carb_change_pct'],
    ...runs.map(({filter, filter_info: info, effective_power: power, dose, summary: r}) => [filter, info.wavelength, info.transmission, power, dose,
      r.psii_inhibition, r.dna_damage, r.biomass_change, r.protein_change, r.lipid_change, r.carb_change])]);
}

export function exportFtir(runs) {
  const out = [['wavenumber', ...runs.map(r => r.filter + '_initial'), ...runs.map(r => r.filter + '_final')]];
  runs[0].ftir.wavenumbers.forEach((x, i) => out.push([x, ...runs.map(r => r.ftir.initial[i]), ...runs.map(r => r.ftir.final[i])]));
  csv(`uvb_ftir_${Date.now()}.csv`, out);
}
