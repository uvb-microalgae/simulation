// Lab runs, shared by the Experiment and Scenarios pages: one cache, filter colours, the numbers each run is summed up by, and CSV exports.
import {api, csv, fileName, CONTROL} from './util.js';
import {INK} from './chart.js';

const COLORS = {'IF-280nm': '#dc2626', 'IF-290nm': '#ea580c', 'IF-300nm': '#f59e0b', 'IF-310nm': '#eab308', 'IF-320nm': '#84cc16', 'IF-400nm': '#10b981', 'IF-420nm': '#06b6d4',
  'WG-280nm': '#3b82f6', 'WG-295nm': '#6366f1', 'WG-305nm': '#8b5cf6', 'WG-315nm': '#a855f7', 'WG-320nm': '#d946ef', 'GG-400nm': '#ec4899', 'GG-420nm': '#f43f5e'};
export const filterColor = name => COLORS[name] || INK;

export const toLine = (run, x, y) => ({
  id: run.filter, name: run.filter, color: filterColor(run.filter), x, y,
  dash: run.filter === CONTROL, reference: run.filter === CONTROL,
});

// UV-B at the sample, W/m², from an Experiment setup: typed directly, or the UV-B power reaching the illuminated area.
export const lampOf = setup => setup.mode === 'wattage' ? Number((setup.watts / setup.area).toPrecision(12)) : setup.irradiance;

// ─── One cache for every page ───
// Runs are kept per lamp, exposure time and filter, so a run made on one page is ready on the other,
// and adding a filter fetches only that filter. The Control does not depend on the lamp, so it is kept per exposure time.
const light = new Map(), full = new Map();
const LIMITS = {light: 400, full: 60};
const keyOf = (lamp, minutes, filter) => filter === CONTROL ? `${minutes}|${CONTROL}` : `${lamp}|${minutes}|${filter}`;
const find = (key, spectra) => full.get(key) || (spectra ? null : light.get(key)) || null;
function keep(store, limit, key, run) {
  store.delete(key);
  store.set(key, run);
  // Oldest first, so the settings tried most recently stay.
  for (const old of store.keys()) { if (store.size <= limit) break; store.delete(old); }
}

// {lamp, minutes, runs: [one per filter, in order], control}; spectra adds the FT-IR and mass spectra.
export async function labRuns({lamp, minutes, filters, spectra = false}, signal) {
  const missing = filters.filter(f => !find(keyOf(lamp, minutes, f), spectra));
  if (missing.length || !find(keyOf(lamp, minutes, CONTROL), spectra)) {
    const data = await api('/api/experiment', {lamp_mode: 'irradiance', lamp_power: lamp, exposure_minutes: minutes, spectra,
      filters: missing.length ? missing : [filters[0] || 'WG-280nm']}, signal);
    const [store, limit] = spectra ? [full, LIMITS.full] : [light, LIMITS.light];
    for (const r of data.runs) keep(store, limit, keyOf(lamp, minutes, r.filter), r);
    keep(store, limit, keyOf(lamp, minutes, CONTROL), data.control);
  }
  return {lamp, minutes, runs: filters.map(f => find(keyOf(lamp, minutes, f), spectra)), control: find(keyOf(lamp, minutes, CONTROL), spectra)};
}

// ─── What a run is summed up by, in the original tables' words; every table and file takes them from here ───
export const METRICS = [
  {key: 'psii_inhibition', label: 'PSII Inh.', unit: '%', column: 'psii_inhibition_pct'},
  {key: 'dna_damage', label: 'DNA (a.u.)', unit: '', column: 'dna_damage_au'},
  {key: 'biomass_change', label: 'Biomass', change: 'Biomass \u0394', unit: '%', column: 'biomass_change_pct'},
  {key: 'protein_change', label: 'Protein', unit: '%', column: 'protein_change_pct'},
  {key: 'lipid_change', label: 'Lipid', change: 'Lipid \u0394', unit: '%', column: 'lipid_change_pct'},
  {key: 'carb_change', label: 'Carb', change: 'Carb \u0394', unit: '%', column: 'carb_change_pct'},
];
export const metricText = (metric, run) => run.summary[metric.key] + metric.unit;

// ─── CSV files. Each row carries the lamp and exposure time it was run with; file names carry them too ───
const lampTag = lamp => `${Number(lamp.toPrecision(6))}Wm2`, minutesTag = minutes => `${Number(minutes.toFixed(2))}min`;
const exposureMinutes = minutes => Number(minutes.toFixed(4));

export function exportSeries({lamp, minutes, runs}) {
  const out = [['filter', 'time_hours', 'PSII', 'DNA', 'Biomass', 'C_prot', 'C_lip', 'C_carb', 'lamp_irradiance_Wm2', 'exposure_min']];
  for (const {filter, simulation: sim} of runs) {
    sim.t.forEach((t, i) => out.push([filter, t, sim.P[i], sim.D[i], sim.B[i], sim.C_prot[i], sim.C_lip[i], sim.C_carb[i], lamp, exposureMinutes(minutes)]));
  }
  csv(fileName(['uvb_timeseries', lampTag(lamp), minutesTag(minutes)], 'csv'), out);
}

export const SUMMARY_COLUMNS = ['wavelength_nm', 'transmission', 'lamp_irradiance_Wm2', 'exposure_min', 'effective_power_Wm2', 'dose_Jm2', ...METRICS.map(m => m.column)];
export const summaryRow = (run, lamp, minutes) => [run.filter_info.wavelength, run.filter_info.transmission, lamp, exposureMinutes(minutes), run.effective_power, run.dose,
  ...METRICS.map(m => run.summary[m.key])];

export function exportSummary({lamp, minutes, runs}) {
  csv(fileName(['uvb_summary', lampTag(lamp), minutesTag(minutes)], 'csv'),
    [['filter', ...SUMMARY_COLUMNS], ...runs.map(run => [run.filter, ...summaryRow(run, lamp, minutes)])]);
}

export function exportFtir({lamp, minutes, runs}) {
  const out = [['wavenumber', ...runs.map(r => r.filter + '_initial'), ...runs.map(r => r.filter + '_final')]];
  runs[0].ftir.wavenumbers.forEach((x, i) => out.push([x, ...runs.map(r => r.ftir.initial[i]), ...runs.map(r => r.ftir.final[i])]));
  csv(fileName(['uvb_ftir', lampTag(lamp), minutesTag(minutes)], 'csv'), out);
}
