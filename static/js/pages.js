// Measured data (thesis readings) and Model and sources (the original documentation, as a page).
import {h, num, api, load, save, segmented, toast} from './util.js';
import {lineChart, INK} from './chart.js';
import {icon} from './icons.js';

const fromTemplate = id => document.getElementById(id).content.cloneNode(true);

// Measured data: the thesis FT-IR work. A grid of conditions doubles as the picker for full spectra.
const BANDS = [['amide_1', 'Amide I', '1690\u20131600'], ['amide_2', 'Amide II', '1575\u20131480'], ['amide_a', 'Amide A', '3646\u20133026'], ['lipid', 'Lipid', '2943\u20132902'],
  ['carbohydrate', 'Carbohydrate', '1200\u2013900'], ['nucleic_acid', 'Nucleic acid', '1270\u20131084'], ['phospholipid', 'Phospholipid', '1760\u20131708']];
const ORDER = ['Dark', 'IF280', 'IF290', 'IF300', 'IF310', 'IF320', 'IF400', 'IF420', 'WG280', 'WG295', 'WG305', 'WG320', 'GG400', 'GG420', 'TR', 'GS'];
const NAMES = {Dark: 'Dark', TR: 'TR, total radiation', GS: 'GS'};
const TIMES = [15, 30, 60];
const PICK_COLORS = ['#1c5fc9', '#2fa36b', '#f47230'];
// The original app's colours for showing every spectrum at once, in the same order.
const ALL_COLORS = ['#e11d48', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f59e0b', '#6366f1', '#84cc16', '#ef4444', '#0ea5e9',
  '#a855f7', '#d946ef', '#10b981', '#f43f5e', '#0891b2', '#7c3aed', '#64748b', '#059669', '#dc2626', '#2563eb', '#9333ea', '#c026d3', '#0d9488', '#ea580c'];
const TITLE = 'Real FT-IR Spectra from Thesis Experiments';
// Light to dark green, one hue: more absorbance is darker.
const shade = f => { const a = [236, 243, 238], b = [22, 92, 58]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(',')})`; };

export function measuredView() {
  const state = {band: 'amide_1', picked: ['IF280-30min', 'IF320-30min'], scaled: true, all: false, ...load('measured', {})};
  const grid = h('div'), clipped = h('p', {class: 'warn-note'}), bandNote = h('p', {class: 'hint'});
  const chart = lineChart({title: TITLE, yLabel: 'Absorbance (a.u.)', height: 380, xLabel: 'Wavenumber (cm\u207b\u00b9)', xUnit: 'cm\u207b\u00b9',
    reverseX: true, xDomain: [400, 4000], key: true, bandSpace: 40,
    bands: [{name: 'Amide A', from: 3646, to: 3026}, {name: 'Lipid', from: 2943, to: 2902}, {name: 'Amide I', from: 1690, to: 1600}, {name: 'Amide II', from: 1575, to: 1480}, {name: 'Carbohydrate', from: 1200, to: 900}],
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
    const control = value('Control'), band = BANDS.find(b => b[0] === state.band);
    bandNote.textContent = `Absorbance at ${band[2]} cm\u207b\u00b9. Control: ${control == null ? 'not recorded' : num(control, 3)}.`;
    grid.replaceChildren(h('table', {class: 'heat'},
      h('thead', null, h('tr', null, h('th', {scope: 'col', text: 'Condition'}), TIMES.map(t => h('th', {scope: 'col', text: `${t} min`})))),
      h('tbody', null, ORDER.map(c => h('tr', null, h('th', {scope: 'row', text: NAMES[c] || c.replace(/(\d)/, '-$1')}), TIMES.map(t => {
        const id = `${c}-${t}min`, v = value(id), has = Boolean(spectra.spectra[id]), f = ok(v) ? v / max : 0;
        const text = v == null ? '\u2014' : ok(v) ? num(v, 3) : `${num(v, 0)}?`;
        const style = ok(v) ? `background:${shade(f)};color:${f > 0.72 ? '#fff' : INK}` : '';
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

  function bandSelect() {
    const select = h('select', {'aria-label': 'Band', onchange: () => { state.band = select.value; draw(); }}, BANDS.map(([k, name, range]) => h('option', {value: k, text: `${name} (${range} cm\u207b\u00b9)`})));
    select.value = state.band;
    return select;
  }
  const root = h('div', null, h('h1', {class: 'sr', text: 'Real Thesis FT-IR Spectra (Experimental Data)'}),
    h('div', {class: 'split wide'},
      h('aside', {class: 'settings'}, h('section', null, h('h2', null, icon('table'), 'Band strength by condition'),
        h('label', {class: 'field'}, h('span', {text: 'Band'}), bandSelect()), bandNote, grid,
        h('p', {class: 'hint', text: 'Underlined cells have a full spectrum. Click up to three to plot them, or show all 28.'}))),
      h('section', {class: 'results'}, h('div', {class: 'row end'}, show = segmented('Spectra', [[false, 'Picked'], [true, 'All 28']], state.all, v => { state.all = v; draw(); }),
        segmented('Vertical scale', [[true, 'Scaled to own peak'], [false, 'Raw absorbance']], state.scaled, v => { state.scaled = v; draw(); })), clipped, chart)));
  root.onshow = async () => {
    if (spectra) return;
    try {
      const [a, b] = await Promise.all([api('/api/real-ftir'), api('/api/measured-bands')]);
      spectra = a; table = new Map(b.rows.map(r => [r.sample, r.values]));
      state.picked = state.picked.filter(id => spectra.spectra[id]);
      draw();
    } catch (e) { if (e.name !== 'AbortError') grid.replaceChildren(h('p', {class: 'error', text: e.message})); }
  };
  return root;
}

export function sourcesView({filters}) {
  const doc = fromTemplate('sourcesDoc');
  doc.getElementById('filterRows').append(...Object.entries(filters).map(([name, f]) => h('tr', null, h('td', {text: name}), h('td', {text: f.type.replace(' Filter', '')}),
    h('td', {text: `${f.wavelength} nm`}), h('td', {text: f.transmission === 1 && name === 'IF-280nm' ? '1.00 (reference)' : String(f.transmission)}))));
  return h('div', {class: 'page'}, h('section', {class: 'page-card'}, doc));
}
