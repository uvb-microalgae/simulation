// What the pages ask for, answered in the browser. These were the routes of a server; the pages still name them
// by their old paths, and nothing is sent anywhere: the model runs here.
// It touches no page element, so Node can import it; tests/js/api.test.mjs holds it to the answers of the server it replaced.
import {createModel, printed} from './model.js';
import {createSpectra} from './spectra.js';

const CONTROL = 'Control (no UV)';
const EXPOSURE_TIMES = [['Control (0 min)', 0], ['15 minutes', 15], ['30 minutes', 30], ['1 hour', 60], ['4 hours', 240],
  ['8 hours', 480], ['16 hours', 960], ['24 hours', 1440]].map(([label, minutes]) => ({label, minutes}));
// Column headings exactly as they are spelled in thesis_ftir_raw_data.csv.
const BAND_COLUMNS = {
  'Carbohydrates (1200-900)': 'carbohydrate', 'Nucliec acidPo2 (1270-1084)': 'nucleic_acid', 'Amid I (1690-1600)': 'amide_1',
  'Amid II (1575-1480)': 'amide_2', 'Lipid (2943-2902)': 'lipid', 'Amid A (3646-3026)': 'amide_a', 'Phospholipid (1708-1760/1735)': 'phospholipid',
};
const PRINTED = {psii_inhibition: 'psii', dna_damage: 'dna', protein_change: 'change', lipid_change: 'change', carb_change: 'change'};
const DIGITS = {psii_inhibition: 2, final_psii: 4, dna_damage: 4, biomass_change: 2, protein_change: 2, lipid_change: 2, carb_change: 2,
  final_biomass: 4, final_protein: 4, final_lipid: 4, final_carb: 4};
const CHART_POINTS = 300;

const round = (value, digits) => Number(value.toFixed(digits));
const hoursText = hours => hours < 1 ? `${hours * 60} min` : `${hours} h`;

// Rows of a CSV text as objects keyed by the header row. Quoted cells may hold commas, line breaks and doubled quotes.
function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const source = text.replace(/^\ufeff/, '');
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      rows.at(-1).push(cell); cell = '';
      rows.push([]);
    } else cell += c;
  }
  rows.at(-1).push(cell);
  const [header, ...body] = rows.filter(row => row.length > 1 || row[0] !== '');
  return body.map(row => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])));
}

// params: the whole of params.json. loadText(relativePath) returns a promise of a file's text.
export function createApi({params: doc, loadText}) {
  const model = createModel(doc.params), spectra = createSpectra(doc.spectra);
  const filters = Object.fromEntries(doc.filters.map(({name, wavelength_nm: wavelength, ...rest}) => [name, {wavelength, ...rest}]));
  const limits = doc.limits;
  const scenarios = doc.scenarios.map(s => ({
    id: s.id, in_paper: true, lamp_power: s.uvb_w_m2, filter: s.filter, exposure_minutes: s.hours * 60, wavelength_nm: s.wavelength_nm,
    label: `Scenario ${s.id}: ${s.label} (${s.uvb_w_m2 > 0 ? `${s.wavelength_nm} nm, ${s.uvb_w_m2} W/m\u00b2` : 'no UV-B'}, ${hoursText(s.hours)})`,
  }));

  const meta = () => ({
    filters, exposure_times: EXPOSURE_TIMES, scenarios,
    max_exposure_minutes: limits.max_exposure_minutes, max_lamp_irradiance: limits.max_lamp_irradiance, max_par_umol: limits.max_par_umol,
    version: doc.version, params: doc.params,
  });

  // One filter (or the control, when filterName is null) for one exposure, packaged as the pages read it.
  function runOne(lamp, filterName, minutes, par, withSpectra) {
    const filter = filterName == null ? null : filters[filterName];
    const exposed = filter && minutes > 0 && lamp > 0;
    const power = filter ? lamp : 0;
    const result = model.runExposure({wavelengthNm: exposed ? filter.wavelength : null, uvbWm2: exposed ? lamp : 0, hours: Math.max(minutes / 60, 0.01), parUmol: par});
    const summary = model.summary(result), last = result.t.length - 1;
    // The charts get about 300 points, always with the last one, so every curve ends at the exposure time.
    const stride = Math.max(1, Math.floor(result.t.length / CHART_POINTS));
    const thin = values => values.filter((_, i) => i % stride === 0 || i === last);
    const out = {
      filter: filterName ?? 'Control',
      filter_info: filter ? {wavelength: filter.wavelength, type: filter.type} : {wavelength: null, type: 'Control (no UV)'},
      effective_power: power,
      exposure_minutes: minutes,
      par_umol: par,
      dose: round(power * minutes * 60, 2),   // J/m²
      simulation: Object.fromEntries(Object.entries(result).map(([name, values]) => [name, thin(values)])),
      summary: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, round(value, DIGITS[key])])),
      printed: Object.fromEntries(Object.entries(PRINTED).map(([key, kind]) => [key, printed(summary[key], kind)])),
    };
    if (withSpectra) {
      const composition = i => [result.C_prot[i], result.C_lip[i], result.C_carb[i]];
      for (const [field, kind, axis] of [['ftir', 'ftir', 'wavenumbers'], ['mass_spec', 'mass', 'm_z']]) {
        const before = spectra.spectrum(kind, ...composition(0)), after = spectra.spectrum(kind, ...composition(last));
        out[field] = {[axis]: before.x, initial: before.y, final: after.y, difference: after.y.map((v, i) => v - before.y[i])};
      }
    }
    return out;
  }

  function experiment(body) {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('Send the experiment settings as a JSON object');
    const mode = body.lamp_mode ?? 'irradiance';
    let lamp, watts = null, area = null;
    if (mode === 'wattage') {
      watts = Number(body.lamp_watts ?? 200);
      area = Number(body.illum_area_m2 ?? 0.1);
      if (!(area > 0)) throw new Error('Illuminated area must be greater than 0');
      lamp = watts / area;
    } else lamp = typeof body.lamp_power === 'string' ? Number(body.lamp_power || NaN) : Number(body.lamp_power ?? 0.9);
    let names = body.filters;
    if (names == null || (Array.isArray(names) && !names.length)) names = [body.filter ?? 'IF-290nm'];
    if (!Array.isArray(names)) throw new Error('filters must be a list of filter names');
    const minutes = Number(body.exposure_minutes ?? 60), par = Number(body.par_umol ?? 0);
    const unknown = names.filter(name => !Object.hasOwn(filters, name));
    if (unknown.length) throw new Error(`Unknown filter(s): [${unknown.map(name => `'${name}'`).join(', ')}]`);
    names = [...new Set(names)];
    if (!(Number.isFinite(lamp) && lamp >= 0 && lamp <= limits.max_lamp_irradiance))
      throw new Error(`Lamp irradiance must be between 0 and ${limits.max_lamp_irradiance} W/m\u00b2`);
    if (!(minutes >= 0 && minutes <= limits.max_exposure_minutes))
      throw new Error(`Exposure must be between 0 and ${limits.max_exposure_minutes / 60} hours`);
    if (!(par >= 0 && par <= limits.max_par_umol))
      throw new Error(`Visible light must be between 0 and ${limits.max_par_umol} \u00b5mol/m\u00b2/s`);
    const withSpectra = body.spectra ?? true;
    // A control run (no UV-B, the same visible light and time) always comes with the filters.
    const control = {...runOne(0, null, minutes, par, withSpectra), filter: CONTROL};
    return {lamp_irradiance: lamp, lamp_watts: watts, illum_area_m2: area, lamp_mode: mode, exposure_minutes: minutes, par_umol: par,
      control, runs: names.map(name => runOne(lamp, name, minutes, par, withSpectra))};
  }

  async function measuredBands() {
    const rows = parseCsv(await loadText('data/thesis_ftir_raw_data.csv'));
    return {rows: rows.map(row => ({
      sample: row.Sample.replaceAll(' ', ''),
      values: Object.fromEntries(Object.entries(BAND_COLUMNS).map(([column, key]) => {
        const text = (row[column] ?? '').trim();
        return [key, text ? Number(text) : null];
      })),
    }))};
  }

  async function call(path, body, signal) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (path === '/api/experiment/meta') return meta();
    if (path === '/api/experiment') return experiment(body);
    if (path === '/api/real-ftir') return JSON.parse(await loadText('data/real_ftir_spectra.json'));
    if (path === '/api/measured-bands') return measuredBands();
    throw new Error(`Unknown request: ${path}`);
  }

  return {call};
}
