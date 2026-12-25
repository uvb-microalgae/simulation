// Growth over days: the full model under a day-and-night light cycle, with all 19 parameters.
// Layout from the earlier design; labels use the original app's words wherever it had them.
import {h, num, sig, api, load, save, numberField, toast, MINUS} from './util.js';
import {lineChart} from './chart.js';
import {icon} from './icons.js';
import {WAVE} from './lab.js';

const GROUPS = [['environment', 'sun', 'Environmental Conditions'], ['growth', 'heart-pulse', 'Growth & Repair'], ['damage', 'radioactive', 'Damage Parameters'], ['cellular', 'hexagon', 'Cellular Dynamics']];
const A = '#1c5fc9', B = '#1f8f5a';
const STATS = [['final_biomass', 'Final Biomass'], ['max_dna_damage', 'Max DNA Damage'], ['min_psii', 'Min PSII'],
  ['final_protein', 'Final Protein'], ['final_lipid', 'Final Lipid'], ['final_carb', 'Final Carbs']];
const signed = v => (v > 0 ? '+' : v < 0 ? MINUS : '') + Math.abs(v).toFixed(1);

export function growthView({params, defaults, presets}) {
  const values = {...defaults, ...load('growth', {})};
  const controls = {};
  let shown = null, busy = false;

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
  function refresh() {
    save('growth', values);
    const same = Object.keys(presets).find(k => Object.keys(defaults).every(p => values[p] === full(k)[p]));
    presetRow.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === same)));
    const stale = !shown || shown.key !== request().key;
    runButton.lastChild.textContent = busy ? 'Running simulation...' : 'Run Simulation';
    runButton.disabled = busy || !stale;
    status.replaceChildren(...(busy ? [] : stale && shown ? ['Adjust parameters and click ', h('strong', {text: 'Run Simulation'}), '.'] : stale ? [] : ['Charts match these settings.']));
    results.classList.toggle('stale', Boolean(shown) && stale && !busy);
  }
  const full = key => ({...defaults, ...presets[key]?.params});
  const label = key => presets[key].label;

  const presetRow = h('div', {class: 'chips'}, Object.keys(presets).map(key => h('button', {type: 'button', 'data-key': key, text: label(key), onclick: () => { set(full(key)); run(); }})));
  const compare = h('select', {onchange: () => { refresh(); run(); }, 'aria-label': 'Compare with'},
    h('option', {value: '', text: 'Nothing'}), Object.keys(presets).map(key => h('option', {value: key, text: label(key)})), h('option', {value: 'kept', text: 'The run I kept', disabled: true}));
  let kept = null;
  const keep = h('button', {type: 'button', class: 'quiet', onclick: () => {
    kept = {...values}; compare.lastChild.disabled = false; compare.value = 'kept'; toast('Kept. Change the settings and run again to see both.'); refresh();
  }}, icon('layout-split'), 'Keep this run to compare');
  const runButton = h('button', {type: 'button', class: 'primary', onclick: () => run()}, icon('play-fill'), h('span', {text: 'Run Simulation'}));
  const status = h('p', {class: 'hint', role: 'status'});

  function request() {
    const other = compare.value === 'kept' ? kept : compare.value ? full(compare.value) : null;
    return {a: {...values}, b: other, name: compare.value === 'kept' ? 'Kept run' : compare.value ? label(compare.value) : '', key: JSON.stringify([values, other])};
  }

  // ── Results ──
  const error = h('p', {class: 'error', role: 'alert', hidden: true});
  const stats = h('div', {class: 'stats'}), against = h('p', {class: 'against'});
  const chart = (title, note, extra) => lineChart({title, yLabel: note, height: 200, xLabel: 'Time (days)', xFormat: v => num(v / 24, 1), key: true,
    xTicks: ([, to], w) => { const days = Math.round(to / 24), step = Math.max(1, Math.ceil(days / Math.max(2, w / 45))); return Array.from({length: Math.floor(days / step) + 1}, (_, i) => i * step * 24); },
    xTip: v => `Day ${Math.floor(v / 24) + 1}, ${String(Math.floor(v % 24)).padStart(2, '0')}:${String(Math.floor(v * 60 % 60)).padStart(2, '0')}`, shade: nights, ...extra});
  function nights([, end]) {
    const out = [], dark = Math.min(24, 6 + (shown?.request.a.day_length ?? 12));
    for (let d = 0; d < end; d += 24) { out.push([d, Math.min(end, d + 6)]); if (dark < 24) out.push([Math.min(end, d + dark), Math.min(end, d + 24)]); }
    return out;
  }
  const CHARTS = [
    ['PAR', chart('PAR', 'Photosynthetically active radiation, \u00b5mol/m\u00b2/s. Grey bands are night')], ['UVB', chart('UV-B', 'W/m\u00b2')],
    ['P', chart('Photosynthetic Capacity', 'Functional PSII fraction, 1 is fully working', {yDomain: [0, 1.04]})], ['D', chart('DNA Integrity', 'Left after repair, model units')],
    ['B', chart('Microalgae Growth', 'Relative to 1 at the start')], ['C_prot', chart('Proteins', 'Starts at 0.5')],
    ['C_lip', chart('Lipids', 'Starts at 0.2')], ['C_carb', chart('Carbohydrates', 'Starts at 0.3')]];
  const ftir = lineChart({...WAVE, title: 'FT-IR Spectrum (Final State)', yLabel: 'Built from the final protein, lipid and carbohydrate levels, not measured', height: 300, key: true});
  const results = h('section', {class: 'results'}, error, h('p', {class: 'empty', text: 'Running simulation...'}));

  async function run() {
    if (busy) return;
    const ask = request();
    busy = true; refresh(); results.classList.add('busy');
    try {
      const data = ask.b ? await api('/api/compare', {scenario_a: ask.a, scenario_b: ask.b}) : {scenario_a: await api('/api/simulate', ask.a)};
      shown = {key: ask.key, request: ask, a: data.scenario_a, b: data.scenario_b};
      error.hidden = true;
      draw();
    } catch (e) {
      if (e.name === 'AbortError') return;
      error.textContent = 'Error: ' + e.message; error.hidden = false;
    } finally {
      busy = false; results.classList.remove('busy'); refresh();
    }
  }

  function draw() {
    const {a, b, request: ask} = shown;
    const pair = (xs, ys) => [{id: 'a', name: 'Current', color: A, x: a[xs], y: a[ys]}, ...(b ? [{id: 'b', name: ask.name, color: B, dash: true, x: b[xs], y: b[ys]}] : [])];
    stats.replaceChildren(...STATS.map(([k, text]) => {
      const v = a.summary[k], other = b?.summary[k];
      return h('div', {class: 'stat'}, h('span', {text}), h('strong', {text: num(v, 4)}),
        b && h('small', {text: `${num(other, 4)}${other ? ` (${signed((v - other) / other * 100)}%)` : ''}`}));
    }));
    against.replaceChildren(...(b ? [h('span', {text: 'Compare with: '}), h('strong', {text: ask.name})] : []));
    if (!results.contains(stats)) results.replaceChildren(error, against, stats, h('div', {class: 'chart-grid'}, CHARTS.map(c => c[1])), ftir);
    // One line needs no key; two lines get one on every chart.
    for (const [k, c] of CHARTS) c.update(pair('t', k));
    ftir.update(pair('ftir_wavenumbers', 'ftir_absorbance'));
    results.classList.toggle('one-line', !b);
  }

  for (const k of Object.keys(params)) changed(k, true);
  refresh();
  const root = h('div', null,
    h('div', {class: 'view-head'}, h('h1', {text: 'Advanced Simulation'}),
      h('p', {text: 'The same model under a daily light cycle, with PAR and UV-B rising and falling together. Start from a preset, then change any of its 19 parameters.'})),
    h('div', {class: 'split'},
      h('aside', {class: 'settings', 'aria-label': 'Simulation settings'},
        h('section', null, h('h2', null, icon('sliders'), 'Presets'), presetRow,
          h('label', {class: 'field compare-with'}, h('span', {text: 'Compare with'}), compare), keep),
        GROUPS.map(([group, mark, text], i) => h('details', {open: i < 1}, h('summary', null, icon(mark), text), slots.filter(x => x.group === group).map(x => x.node))),
        h('div', {class: 'runbar'}, runButton, status)),
      results));
  let opened = false;
  root.onshow = () => { if (!opened) { opened = true; run(); } };
  return root;
}
