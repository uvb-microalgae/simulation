// Growth over days: the full model under a day-and-night light cycle, with all 19 parameters.
// Run controls from the original Advanced Simulation (presets, Run Simulation, Compare Scenarios, Single Run / Compare);
// charts from the new design. Labels use the original app's words.
import {h, num, sig, api, load, save, numberField, segmented, folding, csv, fileName, toast, MINUS} from './util.js';
import {lineChart} from './chart.js';
import {icon} from './icons.js';
import {WAVE} from './lab.js';

const GROUPS = [['environment', 'sun', 'Environmental Conditions'], ['growth', 'heart-pulse', 'Growth & Repair'], ['damage', 'radioactive', 'Damage Parameters'], ['cellular', 'hexagon', 'Cellular Dynamics']];
const A = '#1c5fc9', B = '#1f8f5a';
// Environmental Forcing: the light that drives the model, PAR on the left scale and UV-B on the right.
const PAR = '#e09400', UVB = '#8b5fd6';
const STATS = [['final_biomass', 'Final Biomass'], ['max_dna_damage', 'Max DNA Damage'], ['min_psii', 'Min PSII'],
  ['final_protein', 'Final Protein'], ['final_lipid', 'Final Lipid'], ['final_carb', 'Final Carbs']];
const SERIES = ['PAR', 'UVB', 'P', 'D', 'B', 'C_prot', 'C_lip', 'C_carb'];
const signed = v => (v > 0 ? '+' : v < 0 ? MINUS : '') + Math.abs(v).toFixed(1);

export function growthView({params, defaults, presets}) {
  // Saved values outside today's ranges (or no longer used) are left out, so the server never refuses a run.
  const saved = load('growth', {}), values = {...defaults};
  for (const [key, p] of Object.entries(params)) {
    const v = saved[key];
    if (typeof v === 'number' && Number.isFinite(v) && v >= p.min && v <= p.max) values[key] = v;
  }
  const folded = {environment: false, growth: true, damage: true, cellular: true, ...load('growthFolded', {})};
  const controls = {};

  // ── Parameters ──
  const slots = Object.entries(params).map(([key, p]) => {
    const toPos = v => p.log ? (Math.log10(v) - Math.log10(p.min)) / (Math.log10(p.max) - Math.log10(p.min)) * 1000 : v;
    const fromPos = v => p.log ? Number((10 ** (Math.log10(p.min) + v / 1000 * (Math.log10(p.max) - Math.log10(p.min)))).toPrecision(3)) : v;
    const range = h('input', {type: 'range', 'aria-label': p.label, min: p.log ? 0 : p.min, max: p.log ? 1000 : p.max, step: p.log ? 1 : p.step,
      oninput: () => { values[key] = fromPos(Number(range.value)); field.set(values[key]); changed(key); }});
    const field = numberField({label: p.label, value: values[key], min: p.min, max: p.max, step: p.log ? Number((p.min).toPrecision(1)) : p.step, unit: p.unit.replace('umol', '\u00b5mol'),
      oninput: v => { values[key] = v; range.value = String(toPos(v)); changed(key); }});
    const reset = h('button', {type: 'button', class: 'reset', onclick: () => set({[key]: defaults[key]}), text: `Default ${sig(defaults[key])}`});
    controls[key] = {field, range, reset, toPos};
    range.value = String(toPos(values[key]));
    return {group: p.group, node: h('div', {class: 'param'}, field, range, reset)};
  });
  function set(next) {
    for (const [key, v] of Object.entries(next)) { values[key] = v; controls[key].field.set(v); controls[key].range.value = String(controls[key].toPos(v)); changed(key, true); }
    refresh();
  }
  function changed(key, quiet) { controls[key].reset.hidden = values[key] === defaults[key]; if (!quiet) refresh(); }
  const full = key => ({...defaults, ...presets[key]?.params});
  const options = () => Object.keys(presets).map(key => h('option', {value: key, text: presets[key].label}));
  const same = other => other && Object.keys(params).every(key => values[key] === other[key]);
  function refresh() {
    save('growth', values);
    preset.value = Object.keys(presets).find(key => same(full(key))) || '';
    const stale = !same(ranWith);
    runButton.lastChild.textContent = busy ? 'Running simulation...' : 'Run Simulation';
    runButton.disabled = compareButton.disabled = busy;
    runButton.classList.toggle('loading', busy);
    status.replaceChildren(...(busy ? [] : stale && ranWith ? ['Adjust parameters and click ', h('strong', {text: 'Run Simulation'}), '.'] : []));
    results.classList.toggle('stale', Boolean(ranWith) && stale && !busy);
  }

  // ── Presets and runs, as in the original Advanced Simulation ──
  const preset = h('select', {'aria-label': 'Presets', onchange: () => preset.value && set(full(preset.value))}, h('option', {value: '', text: '-- Presets --'}), options());
  const resetAll = h('button', {type: 'button', class: 'quiet', title: 'Reset', 'aria-label': 'Reset', onclick: () => set(defaults)}, icon('arrow-counterclockwise'));
  const runButton = h('button', {type: 'button', class: 'primary', onclick: () => run()}, icon('play-fill'), h('span', {text: 'Run Simulation'}));
  const compareButton = h('button', {type: 'button', class: 'quiet', onclick: () => dialog.showModal()}, icon('layout-split'), 'Compare Scenarios');
  const status = h('p', {class: 'hint', role: 'status'});
  const other = h('select', {'aria-label': 'Scenario B'}, options());
  const dialog = h('dialog', {class: 'small-dialog', 'aria-labelledby': 'compareTitle', onclick: e => { if (e.target === dialog) dialog.close(); }},
    h('div', {class: 'dialog-head'}, h('h2', {id: 'compareTitle'}, icon('layout-split'), 'Compare Scenarios'), h('button', {type: 'button', class: 'plain-icon', 'aria-label': 'Close', onclick: () => dialog.close()}, icon('x-lg'))),
    h('div', {class: 'dialog-body stack'}, h('p', null, 'Current sliders = ', h('strong', {text: 'Scenario A'}), '. Pick a preset for ', h('strong', {text: 'Scenario B'}), '.'), other,
      h('button', {type: 'button', class: 'primary', onclick: () => { dialog.close(); run(other.value); }}, icon('play-fill'), 'Run Comparison')));
  let single = null, pair = null, mode = 'single', ranWith = null, busy = false;
  const tabs = segmented('Results', [['single', 'Single Run'], ['compare', 'Compare']], mode, v => { mode = v; draw(); }, 'tabs');
  const compareTab = tabs.lastChild;

  // ── Results ──
  const error = h('p', {class: 'error', role: 'alert', hidden: true});
  const stats = h('div', {class: 'stats'}), against = h('p', {class: 'against'});
  const chart = (title, note, extra) => lineChart({title, yLabel: note, height: 200, xLabel: 'Time (days)', xFormat: v => num(v / 24, 1), key: true,
    xTicks: ([, to], w) => { const days = Math.round(to / 24), step = Math.max(1, Math.ceil(days / Math.max(2, w / 45))); return Array.from({length: Math.floor(days / step) + 1}, (_, i) => i * step * 24); },
    xTip: v => `Day ${Math.floor(v / 24) + 1}, ${String(Math.floor(v % 24)).padStart(2, '0')}:${String(Math.floor(v * 60 % 60)).padStart(2, '0')}`, shade: nights, ...extra});
  function nights([, end]) {
    const out = [], dark = Math.min(24, 6 + (ranWith?.day_length ?? 12));
    for (let d = 0; d < end; d += 24) { out.push([d, Math.min(end, d + 6)]); if (dark < 24) out.push([Math.min(end, d + dark), Math.min(end, d + 24)]); }
    return out;
  }
  const forcing = chart('Environmental Forcing', 'PAR in \u00b5mol/m\u00b2/s on the left scale, UV-B in W/m\u00b2 on the right. Grey bands are night');
  const CHARTS = [
    ['P', chart('Photosynthetic Capacity', 'Functional PSII fraction, 1 is fully working', {yDomain: [0, 1.04]})], ['D', chart('DNA Integrity', 'Left after repair, model units')],
    ['B', chart('Microalgae Growth', 'Relative to 1 at the start')], ['C_prot', chart('Proteins', 'Starts at 0.5')],
    ['C_lip', chart('Lipids', 'Starts at 0.2')], ['C_carb', chart('Carbohydrates', 'Starts at 0.3')]];
  const ftir = lineChart({...WAVE, title: 'FT-IR Spectrum (Final State)', yLabel: 'Built from the final protein, lipid and carbohydrate levels, not measured', height: 260, key: true});
  const exporter = (name, text, fn) => h('button', {type: 'button', class: 'quiet', onclick: () => single ? fn() : toast('Run the simulation first.', true)}, icon(name), text);
  const exportBar = h('div', {class: 'export'}, h('span', null, icon('download'), 'Export:'),
    exporter('filetype-csv', 'Time-Series CSV', exportSeries), exporter('table', 'Summary CSV', exportSummary));
  const results = h('section', {class: 'results'}, error, h('p', {class: 'empty loading', text: 'Running simulation...'}));

  async function run(key) {
    if (busy) return;
    const asked = {...values};
    busy = true; refresh(); results.classList.add('busy');
    try {
      if (key) {
        const data = await api('/api/compare', {scenario_a: asked, scenario_b: full(key)});
        single = data.scenario_a; pair = {b: data.scenario_b, name: presets[key].label, params: full(key)}; mode = 'compare';
      } else {
        single = await api('/api/simulate', asked); pair = null; mode = 'single';
      }
      ranWith = asked; error.hidden = true;
      draw();
    } catch (e) {
      if (e.name === 'AbortError') return;
      error.textContent = e.message; error.hidden = false;
    } finally {
      busy = false; results.classList.remove('busy'); refresh();
    }
  }

  // The runs on screen: A is the sliders as they were run, B the preset compared with them.
  const shownRuns = () => [{name: 'Current', data: single, params: ranWith}, ...(mode === 'compare' && pair ? [{name: pair.name, data: pair.b, params: pair.params}] : [])];

  function draw() {
    const a = single, b = mode === 'compare' && pair?.b, name = pair?.name;
    tabs.set(mode);
    compareTab.hidden = !pair;
    tabs.hidden = !pair;
    const pairOf = (xs, ys) => [{id: 'a', name: 'Current', color: A, x: a[xs], y: a[ys]}, ...(b ? [{id: 'b', name, color: B, dash: true, x: b[xs], y: b[ys]}] : [])];
    stats.className = 'stats' + (b ? ' compare' : '');
    stats.replaceChildren(...STATS.map(([k, text]) => {
      const va = a.summary[k], vb = b && b.summary[k];
      return h('div', {class: 'stat'}, h('span', {text}), b
        ? [h('p', null, 'A: ', h('strong', {text: num(va, 4)})), h('p', null, 'B: ', h('strong', {text: num(vb, 4)})), h('small', {text: vb ? `${signed((va - vb) / vb * 100)}%` : 'N/A'})]
        : h('strong', {text: num(va, 4)}));
    }));
    against.replaceChildren(...(b ? [h('span', {text: 'A: '}), h('strong', {text: 'Current sliders'}), h('span', {text: '  \u00b7  B: '}), h('strong', {text: name})] : []));
    if (!results.contains(stats)) results.replaceChildren(error, tabs, against, stats, exportBar, h('div', {class: 'chart-grid'}, forcing, CHARTS.map(c => c[1])), ftir);
    // The original's names: PAR and UV-B for one run; PAR-Current, UVB-Current and so on for two.
    forcing.update(b
      ? [{id: 'par-a', name: 'PAR-Current', color: PAR, x: a.t, y: a.PAR}, {id: 'par-b', name: `PAR-${name}`, color: PAR, dash: true, x: b.t, y: b.PAR},
        {id: 'uvb-a', name: 'UVB-Current', color: UVB, axis: 'right', x: a.t, y: a.UVB}, {id: 'uvb-b', name: `UVB-${name}`, color: UVB, dash: true, axis: 'right', x: b.t, y: b.UVB}]
      : [{id: 'par-a', name: 'PAR', color: PAR, x: a.t, y: a.PAR}, {id: 'uvb-a', name: 'UV-B', color: UVB, axis: 'right', x: a.t, y: a.UVB}]);
    for (const [k, c] of CHARTS) c.update(pairOf('t', k));
    ftir.rename(b ? 'FT-IR Comparison' : 'FT-IR Spectrum (Final State)');
    ftir.update(pairOf('ftir_wavenumbers', 'ftir_absorbance'));
  }

  function exportSeries() {
    const out = [['run', 'time_hours', 'day', ...SERIES]];
    for (const {name, data} of shownRuns()) data.t.forEach((t, i) => out.push([name, t, Math.floor(t / 24) + 1, ...SERIES.map(k => data[k][i])]));
    csv(fileName(['uvb_growth_timeseries'], 'csv'), out);
  }

  function exportSummary() {
    const keys = Object.keys(params);
    csv(fileName(['uvb_growth_summary'], 'csv'), [['run', ...STATS.map(([k]) => k), ...keys],
      ...shownRuns().map(({name, data, params: used}) => [name, ...STATS.map(([k]) => data.summary[k]), ...keys.map(k => used[k])])]);
  }

  for (const k of Object.keys(params)) changed(k, true);
  refresh();
  const root = h('div', null, h('h1', {class: 'sr', text: 'Advanced Simulation'}),
    h('div', {class: 'split'},
      h('aside', {class: 'settings', 'aria-label': 'Simulation settings'},
        h('section', {class: 'preset-row'}, preset, resetAll),
        GROUPS.map(([group, mark, title]) => folding({mark, title, folded: folded[group], onfold: v => { folded[group] = v; save('growthFolded', folded); }},
          slots.filter(x => x.group === group).map(x => x.node))),
        h('div', {class: 'runbar'}, runButton, compareButton, status)),
      results),
    dialog);
  let opened = false;
  root.onshow = () => { if (!opened) { opened = true; run(); } };
  return root;
}
