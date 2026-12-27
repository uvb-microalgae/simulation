// Lab runs, shared by the Experiment and Scenarios pages: one cache, filter colours, the numbers each run is summed up by, and CSV exports.
import {api, csv, fileName, CONTROL} from './util.js';
import {INK} from './chart.js';

const COLORS = {'IF-280nm': '#dc2626', 'IF-290nm': '#ea580c', 'IF-300nm': '#f59e0b', 'IF-310nm': '#eab308', 'IF-320nm': '#84cc16', 'IF-400nm': '#10b981', 'IF-420nm': '#06b6d4',
  'WG-280nm': '#3b82f6'};
export const filterColor = name => COLORS[name] || INK;

export const toLine = (run, x, y) => ({
  id: run.filter, name: run.filter, color: filterColor(run.filter), x, y,
  dash: run.filter === CONTROL, reference: run.filter === CONTROL,
});

// UV-B at the sample, W/m², from an Experiment setup: typed directly, or the UV-B power reaching the illuminated area.
export const lampOf = setup => setup.mode === 'wattage' ? Number((setup.watts / setup.area).toPrecision(12)) : setup.irradiance;

// ─── One cache for every page ───
// Runs are kept per lamp, visible light, exposure time and filter, so a run made on one page is ready on the other,
// and adding a filter runs only that filter. The Control does not depend on the lamp, so it is kept per visible light and exposure time.
const light = new Map(), full = new Map();
const LIMITS = {light: 400, full: 60};
const keyOf = (lamp, minutes, filter, par) => filter === CONTROL ? `${par}|${minutes}|${CONTROL}` : `${par}|${lamp}|${minutes}|${filter}`;
const find = (key, spectra) => full.get(key) || (spectra ? null : light.get(key)) || null;
function keep(store, limit, key, run) {
  store.delete(key);
  store.set(key, run);
  // Oldest first, so the settings tried most recently stay.
  for (const old of store.keys()) { if (store.size <= limit) break; store.delete(old); }
}

// {lamp, minutes, par, runs: [one per filter, in order], control}; par is the visible light; spectra adds the simulated FT-IR and mass spectra.
export async function labRuns({lamp, minutes, filters, par = 0, spectra = false}, signal) {
  const missing = filters.filter(f => !find(keyOf(lamp, minutes, f, par), spectra));
  if (missing.length || !find(keyOf(lamp, minutes, CONTROL, par), spectra)) {
    const data = await api('/api/experiment', {lamp_mode: 'irradiance', lamp_power: lamp, exposure_minutes: minutes, par_umol: par, spectra,
      filters: missing.length ? missing : [filters[0] || 'WG-280nm']}, signal);
    const [store, limit] = spectra ? [full, LIMITS.full] : [light, LIMITS.light];
    for (const r of data.runs) keep(store, limit, keyOf(lamp, minutes, r.filter, par), r);
    keep(store, limit, keyOf(lamp, minutes, CONTROL, par), data.control);
  }
  return {lamp, minutes, par, runs: filters.map(f => find(keyOf(lamp, minutes, f, par), spectra)), control: find(keyOf(lamp, minutes, CONTROL, par), spectra)};
}

// ─── What a run is summed up by, in the words of the paper's Table 4; every table and file takes them from here ───
export const METRICS = [
  {key: 'psii_inhibition', label: 'PSII inhibition', unit: '%', column: 'psii_inhibition_pct'},
  {key: 'dna_damage', label: 'DNA damage (units)', unit: '', column: 'dna_damage_units'},
  {key: 'biomass_change', label: 'Biomass', change: 'Biomass \u0394', unit: '%', column: 'biomass_change_pct'},
  {key: 'protein_change', label: 'Protein', unit: '%', column: 'protein_change_pct'},
  {key: 'lipid_change', label: 'Lipid', change: 'Lipid \u0394', unit: '%', column: 'lipid_change_pct'},
  {key: 'carb_change', label: 'Carbohydrate', change: 'Carb \u0394', unit: '%', column: 'carb_change_pct'},
];
export const metricText = (metric, run) => run.summary[metric.key] + metric.unit;
// The same figure as the paper's Table 4 prints it (99.0, 891.5, \u2212100, +1371, <0.1); biomass is not in that table.
export const printedText = (metric, run) => (run.printed[metric.key] ?? run.summary[metric.key]) + metric.unit;

// ─── CSV files. Each row carries the lamp and exposure time it was run with; file names carry them too ───
const lampTag = lamp => `${Number(lamp.toPrecision(6))}Wm2`, minutesTag = minutes => `${Number(minutes.toFixed(2))}min`;
const exposureMinutes = minutes => Number(minutes.toFixed(4));

export function exportSeries({lamp, minutes, runs}) {
  const out = [['filter', 'time_hours', 'PSII', 'DNA', 'Biomass', 'C_prot', 'C_lip', 'C_carb', 'lamp_irradiance_Wm2', 'visible_light_umol_m2_s', 'exposure_min']];
  for (const {filter, par_umol: par, simulation: sim} of runs) {
    sim.t.forEach((t, i) => out.push([filter, t, sim.P[i], sim.D[i], sim.B[i], sim.C_prot[i], sim.C_lip[i], sim.C_carb[i], lamp, par, exposureMinutes(minutes)]));
  }
  csv(fileName(['uvb_timeseries', lampTag(lamp), minutesTag(minutes)], 'csv'), out);
}

// uvb_at_sample_Wm2 is the lamp setting for a filter and 0 for the control.
export const SUMMARY_COLUMNS = ['wavelength_nm', 'lamp_irradiance_Wm2', 'visible_light_umol_m2_s', 'exposure_min', 'uvb_at_sample_Wm2', 'dose_Jm2', ...METRICS.map(m => m.column)];
export const summaryRow = (run, lamp, minutes) => [run.filter_info.wavelength, lamp, run.par_umol, exposureMinutes(minutes), run.effective_power, run.dose,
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
