// Measured data (thesis readings) and Model and sources (the paper's model, as a page).
import {h, num, api, load, save, segmented, toast, csv, fileName} from './util.js';
import {lineChart, INK} from './chart.js';
import {icon} from './icons.js';
import {BANDS, bandRange, bandByKey} from './bands.js';

const fromTemplate = id => document.getElementById(id).content.cloneNode(true);

// Measured data: the thesis FT-IR work. A grid of conditions doubles as the picker for full spectra.
// The chart shades every thesis band but Nucleic acid, which lies inside the Carbohydrate band.
const CHART_BANDS = BANDS.filter(band => band.key !== 'nucleic_acid');
const ORDER = ['Dark', 'IF280', 'IF290', 'IF300', 'IF310', 'IF320', 'IF400', 'IF420', 'WG280', 'WG295', 'WG305', 'WG320', 'GG400', 'GG420', 'TR', 'GS'];
const NAMES = {Dark: 'Dark', TR: 'TR, total radiation', GS: 'GS'};
const TIMES = [15, 30, 60];
const PICK_COLORS = ['#1c5fc9', '#2fa36b', '#f47230'];
// The original app's colours for showing every spectrum at once, in the same order.
const ALL_COLORS = ['#e11d48', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f59e0b', '#6366f1', '#84cc16', '#ef4444', '#0ea5e9',
  '#a855f7', '#d946ef', '#10b981', '#f43f5e', '#0891b2', '#7c3aed', '#64748b', '#059669', '#dc2626', '#2563eb', '#9333ea', '#c026d3', '#0d9488', '#ea580c'];
const TITLE = 'Real FT-IR Spectra from Thesis Experiments';
// Light to dark green, one hue: more absorbance is darker. The darkest green keeps the ink-coloured numbers at 4.7:1 or more (WCAG AA asks 4.5:1).
const shade = f => { const a = [236, 243, 238], b = [111, 155, 133]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(',')})`; };

export function measuredView() {
  // Raw absorbance is the default since version 2; a choice saved before then is not carried over.
  const saved = load('measured', {});
  if (saved.v !== 2) delete saved.scaled;
  const state = {band: 'amide_1', picked: ['IF280-30min', 'IF320-30min'], scaled: false, all: false, ...saved, v: 2};
  if (!bandByKey(state.band)) state.band = 'amide_1';
  const grid = h('div'), clipped = h('p', {class: 'warn-note'}), bandNote = h('p', {class: 'hint'});
  const chart = lineChart({title: TITLE, yLabel: 'Absorbance (a.u.)', height: 380, xLabel: 'Wavenumber (cm\u207b\u00b9)', xUnit: 'cm\u207b\u00b9',
    reverseX: true, xDomain: [400, 4000], key: true, bands: CHART_BANDS,
    caption: '28 actual FT-IR spectra measured in the thesis lab using a JASCO spectrometer. Use this to compare simulation predictions with real experimental data.'});
  let spectra, table, colorOf = {}, show;

  function toggle(id) {
    if (state.picked.includes(id)) state.picked = state.picked.filter(x => x !== id);
    else {
      if (state.picked.length === 3) toast('Three spectra plus the control is the most that stays readable. The oldest pick was replaced.');
      state.picked = [...state.picked.slice(-2), id];
    }
    state.all = false;
    draw();
  }

  function draw() {
    save('measured', state);
    // A spectrum keeps its colour for as long as it stays picked.
    colorOf = Object.fromEntries(Object.entries(colorOf).filter(([id]) => state.picked.includes(id)));
    for (const id of state.picked) colorOf[id] ??= PICK_COLORS.find(c => !Object.values(colorOf).includes(c));

    const value = id => table.get(id)?.[state.band];
    // One entry in the source table is thousands of times the rest; a band reading cannot exceed a few units.
    const ok = v => v != null && v <= 5;
    const all = [...table.keys()].map(value).filter(ok), max = Math.max(...all);
    const control = value('Control'), band = bandByKey(state.band);
    bandNote.textContent = `Absorbance at ${bandRange(band)} cm\u207b\u00b9. Control: ${control == null ? 'not recorded' : num(control, 3)}.`;
    grid.replaceChildren(h('table', {class: 'heat'},
      h('thead', null, h('tr', null, h('th', {scope: 'col', text: 'Condition'}), TIMES.map(t => h('th', {scope: 'col', text: `${t} min`})))),
      h('tbody', null, ORDER.map(c => h('tr', null, h('th', {scope: 'row', text: NAMES[c] || c.replace(/(\d)/, '-$1')}), TIMES.map(t => {
        const id = `${c}-${t}min`, v = value(id), has = Boolean(spectra.spectra[id]), f = ok(v) ? v / max : 0;
        const text = v == null ? '\u2014' : ok(v) ? num(v, 3) : `${num(v, 0)}?`;
        const style = ok(v) ? `background:${shade(f)};color:${INK}` : '';
        return h('td', null, has ? h('button', {type: 'button', style: style + (colorOf[id] && !state.all ? `;--pick:${colorOf[id]}` : ''), 'aria-pressed': String(!state.all && state.picked.includes(id)),
          'aria-label': `${id}, ${text}. Show its spectrum`, title: v != null && !ok(v) ? 'Recorded as ' + v + ' in the source table, probably a typing slip' : null, onclick: () => toggle(id)}, text)
          : h('span', {style, text}));
      }))))));
    show.set(state.all);
    const ids = state.all ? Object.keys(spectra.spectra).sort() : ['Control', ...state.picked];
    const high = ids.filter(id => Math.max(...spectra.spectra[id]) >= 5);
    clipped.textContent = !high.length ? '' : state.all ? `${high.length} of the ${ids.length} spectra reach 5.0, the ceiling in the recorded data, so their tallest peaks are cut off.`
      : `${high.join(' and ')} ${high.length > 1 ? 'reach' : 'reaches'} 5.0, the ceiling in the recorded data, so the tallest peaks are cut off.`;
    // Lines are named with the original data names, as in the original legend.
    const line = (id, color, dash) => { const y = spectra.spectra[id], top = Math.max(...y); return {id, name: id, color, dash, reference: dash, x: spectra.wavenumbers, y: state.scaled ? y.map(v => v / top) : y}; };
    chart.rename(state.all ? `${TITLE} (${ids.length} conditions)` : TITLE);
    chart.update(state.all ? ids.map((id, i) => line(id, ALL_COLORS[i % ALL_COLORS.length]))
      : [...state.picked.map(id => line(id, colorOf[id])), line('Control', INK, true)]);
  }

  // Files hold the recorded values: every band for every condition, and the spectra on the chart, never scaled.
  function exportBands() {
    if (!table) return toast('The measured data has not loaded yet.', true);
    csv(fileName(['thesis_ftir_bands'], 'csv'), [['sample', ...BANDS.map(b => `${b.key}_${b.from}-${b.to}`)],
      ...[...table].map(([sample, values]) => [sample, ...BANDS.map(b => values[b.key])])]);
  }
  function exportSpectra() {
    if (!spectra) return toast('The measured data has not loaded yet.', true);
    const ids = state.all ? Object.keys(spectra.spectra).sort() : ['Control', ...state.picked];
    csv(fileName(['thesis_ftir_spectra', state.all ? 'all' : 'picked'], 'csv'), [['wavenumber', ...ids],
      ...spectra.wavenumbers.map((x, i) => [x, ...ids.map(id => spectra.spectra[id][i])])]);
  }

  function bandSelect() {
    const select = h('select', {'aria-label': 'Band', onchange: () => { state.band = select.value; draw(); }}, BANDS.map(band => h('option', {value: band.key, text: `${band.name} (${bandRange(band)} cm\u207b\u00b9)`})));
    select.value = state.band;
    return select;
  }
  let results;
  const root = h('div', null, h('h1', {class: 'sr', text: 'Real Thesis FT-IR Spectra (Experimental Data)'}),
    h('div', {class: 'split wide'},
      h('aside', {class: 'settings'}, h('section', null, h('h2', null, icon('table'), 'Band strength by condition'),
        h('label', {class: 'field'}, h('span', {text: 'Band'}), bandSelect()), bandNote, grid,
        h('p', {class: 'hint', text: 'Underlined cells have a full spectrum. Click up to three to plot them, or show all 28.'}),
        h('p', {class: 'hint', text: 'IF: interference filter. WG, GG: Schott cut-off filters. TR: total radiation.'}))),
      results = h('section', {class: 'results'}, h('div', {class: 'row end'}, show = segmented('Spectra', [[false, 'Picked'], [true, 'All 28']], state.all, v => { state.all = v; draw(); }),
        segmented('Vertical scale', [[true, 'Scaled to own peak'], [false, 'Raw absorbance']], state.scaled, v => { state.scaled = v; draw(); })), clipped, chart,
        h('div', {class: 'export'}, h('span', null, icon('download'), 'Export:'),
          h('button', {type: 'button', class: 'quiet', onclick: exportBands}, icon('table'), 'Summary CSV'),
          h('button', {type: 'button', class: 'quiet', onclick: exportSpectra}, icon('graph-up'), 'FT-IR CSV')))));
  root.onshow = async () => {
    if (spectra) return;
    results.classList.add('busy');
    if (!grid.firstChild) grid.replaceChildren(h('p', {class: 'empty loading', text: 'Loading...'}));
    try {
      const [a, b] = await Promise.all([api('/api/real-ftir'), api('/api/measured-bands')]);
      spectra = a; table = new Map(b.rows.map(r => [r.sample, r.values]));
      state.picked = state.picked.filter(id => spectra.spectra[id]);
      draw();
    } catch (e) { if (e.name !== 'AbortError') grid.replaceChildren(h('p', {class: 'error', text: e.message})); }
    finally { results.classList.remove('busy'); }
  };
  return root;
}

// The paper's Table 2, with the constants its text gives outside the table: name, symbol, keys in params.json, unit, source.
// Every value shown is read from params.json, which the Python model writes.
const PARAMETERS = [
  ['Maximum specific growth rate', '\u03bc_max', ['mu_max'], 'h\u207b\u00b9', 'Set'],
  ['PSII damage rate constant', 'k_d,P', ['kd_p'], 'm\u00b2 s \u00b5mol\u207b\u00b9 h\u207b\u00b9', 'Set'],
  ['UV-B weighting for PSII', '\u03b1', ['alpha'], '', 'Set'],
  ['Photon conversion factor', 'c', ['c_conv'], '\u00b5mol J\u207b\u00b9', 'Set'],
  ['PSII repair rate constant', 'k_r,P', ['kr_p'], 'h\u207b\u00b9', 'Set'],
  ['DNA damage rate constant', 'k_d,D', ['kd_d'], 'units m\u00b2 W\u207b\u00b9 h\u207b\u00b9', 'Set'],
  ['Photoreactivation rate constant', 'k_r,photo', ['kr_photo'], 'm\u00b2 s \u00b5mol\u207b\u00b9 h\u207b\u00b9', 'Set'],
  ['Dark repair rate constant', 'k_r,dark', ['kr_dark'], 'h\u207b\u00b9', 'Set'],
  ['Growth sensitivity to DNA damage', '\u03b2', ['beta'], '', 'Set'],
  ['Weighting function constants a, b', 'a, b', ['bwf_a', 'bwf_b'], 'b in nm\u207b\u00b9', 'Set'],
  ['Weighting function step: wavelength, factor', 'f', ['bwf_step_nm', 'bwf_step_factor'], 'nm, \u2014', 'Set'],
  ['Growth-linked synthesis (protein, lipid, carbohydrate)', 'k_syn,i', ['ksyn_prot', 'ksyn_lip', 'ksyn_carb'], '', 'Set'],
  ['UV-driven loss (protein, lipid, carbohydrate)', 'k_UV,i', ['kuv_prot', 'kuv_lip', 'kuv_carb'], 'm\u00b2 W\u207b\u00b9 h\u207b\u00b9', 'Fitted'],
  ['Stress-induced accumulation (protein, lipid, carbohydrate)', 'k_stress,i', ['kstress_prot', 'kstress_lip', 'kstress_carb'], 'h\u207b\u00b9', 'Fitted'],
  ['Basal turnover (protein, lipid, carbohydrate)', 'k_loss,i', ['kloss_prot', 'kloss_lip', 'kloss_carb'], 'h\u207b\u00b9', 'Set'],
  ['Initial state (P, D, B, C_prot, C_lip, C_carb)', '', ['p0', 'd0', 'b0', 'prot0', 'lip0', 'carb0'], '', 'Set'],
];
// "k_d,P" -> k with d,P below it.
const symbol = text => { const [base, sub] = text.split('_'); return sub ? h('span', null, base, h('sub', {text: sub})) : text; };
// Fitted values to three decimals, as the paper's Table 2 prints them; set values as written.
const valueText = (value, source) => (source === 'Fitted' ? value.toPrecision(3) : String(value)).replace('-', '\u2212');
const dash = value => value == null ? '\u2014' : String(value);

export function sourcesView({filters, params, version}) {
  const doc = fromTemplate('sourcesDoc');
  doc.getElementById('filterRows').append(...Object.entries(filters).map(([name, f]) => h('tr', null, h('td', {text: name}), h('td', {text: f.type}),
    h('td', {text: `${f.wavelength} nm`}), h('td', {text: dash(f.centre_nm)}), h('td', {text: dash(f.bandwidth_nm)}), h('td', {text: dash(f.peak_transmission_pct)}))));
  doc.getElementById('paramRows').append(...PARAMETERS.map(([name, mark, keys, unit, source]) => h('tr', null, h('td', {text: name}), h('td', null, symbol(mark)),
    h('td', {text: keys.map(key => valueText(params[key], source)).join(', ')}), h('td', {text: unit || '\u2014'}), h('td', {text: source}))));
  for (const cell of doc.querySelectorAll('[data-band]')) { const band = bandByKey(cell.dataset.band); cell.textContent = `${band.name} (${bandRange(band)})`; }
  for (const cell of doc.querySelectorAll('[data-param]')) cell.textContent = valueText(params[cell.dataset.param], 'Set');
  for (const cell of doc.querySelectorAll('[data-version]')) cell.textContent = version;
  return h('div', {class: 'page'}, h('section', {class: 'page-card'}, doc));
}
