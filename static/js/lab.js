// Lab Experiment: one lamp setting and one exposure time, any number of filters compared with the control.
import {h, s, api, latest, load, save, numberField, segmented, toast, CONTROL} from './util.js';
import {lineChart, legend} from './chart.js';
import {icon} from './icons.js';
import {lampArt, beamArt, curveArt, sceneLamp, sceneDish} from './art.js';
import {filterColor, toLine, exportSeries, exportSummary, exportFtir} from './runs.js';

const FAMILIES = [['IF', 'Interference'], ['WG', 'Cut-off (Schott WG)'], ['GG', 'Cut-off (Schott GG)']];
export const PROTEIN = '#f97316', LIPID = '#eab308', CARB = '#14b8a6';

export const WAVE = {xLabel: 'Wavenumber (cm\u207b\u00b9)', xUnit: 'cm\u207b\u00b9', reverseX: true, xDomain: [400, 4000], bands: [
  {name: 'C-H Stretch (2925)', from: 2960, to: 2890}, {name: 'Amide I (1650)', from: 1685, to: 1615}, {name: 'C-O Stretch (1050)', from: 1085, to: 1015}]};
const MASS = {xLabel: 'm/z', xUnit: 'm/z', xDomain: [100, 1000]};

export const hourTicks = ([, end], width) => {
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 12, 24].find(size => end / size <= width / 56) || 24;
  return Array.from({length: Math.floor(end / step + 0.05) + 1}, (_, i) => i * step);
};
const percent = key => r => r.summary[key] + '%';
const wavelength = r => r.filter_info.wavelength ?? '\u2014';
const power = r => r.effective_power.toFixed(4), dose = r => r.dose.toFixed(2);
const SUMMARY = [['\u03bb (nm)', wavelength], ['Eff. Power (W/m\u00b2)', power], ['Dose (J/m\u00b2)', dose],
  ['PSII Inh.', percent('psii_inhibition'), 'psii_inhibition', 'sun'], ['DNA', r => r.summary.dna_damage, 'dna_damage', 'exclamation-triangle'], ['Biomass \u0394', percent('biomass_change'), 'biomass_change', 'tree'],
  ['Lipid \u0394', percent('lipid_change'), 'lipid_change', 'moisture'], ['Carb \u0394', percent('carb_change'), 'carb_change', 'hexagon']];
const REPORT = [['\u03bb (nm)', wavelength], ['Trans.', r => r.filter_info.transmission], ['Eff. Power (W/m\u00b2)', power], ['Dose (J/m\u00b2)', dose],
  ['PSII Inh.', percent('psii_inhibition')], ['DNA', r => r.summary.dna_damage], ['Biomass', percent('biomass_change')], ['Protein', percent('protein_change')], ['Lipid', percent('lipid_change')], ['Carb', percent('carb_change')]];

// The Experiment page's starting settings; the Scenarios page reads the same saved settings.
export const LAB_DEFAULTS = {mode: 'irradiance', irradiance: 0.9, watts: 200, area: 0.1, minutes: 960, filters: ['IF-290nm', 'IF-300nm', 'WG-280nm'], tab: 'overview'};

export const CURVES = [
    ['P', 'PSII', 'sun', {title: 'Photosystem II Function (PSII)', yLabel: 'Functional PSII Fraction', yDomain: [0, 1.05],
      caption: 'The fraction of working photosynthesis machinery (PSII) over time. 1.0 = fully functional, 0.0 = completely damaged. Each filter is a separate line; the dashed black line is the Control (no UV).'}],
    ['D', 'DNA Damage', 'exclamation-triangle', {title: 'DNA Damage Accumulation', yLabel: 'Damage Level (CPDs)',
      caption: 'Cumulative DNA damage (cyclobutane pyrimidine dimers). Higher = more damage. The Control should stay near zero. Filters that block more UV produce less damage.'}],
    ['B', 'Biomass', 'tree', {title: 'Microalgae Growth (Biomass)', yLabel: 'Biomass (relative)',
      caption: 'How much the algae population grew over the experiment. Control grows fastest; UV exposure suppresses growth.'}],
    ['cells', 'Cellular Components', 'hexagon', {title: 'Cellular Components', yLabel: 'Concentration', key: true,
      caption: 'Internal cell composition over time. Proteins (orange), Lipids (yellow), Carbohydrates (teal). UV stress shifts the balance \u2014 proteins degrade, lipids and carbs can accumulate as protective compounds.'}]];

export function labView({filters, exposure_times: times, max_exposure_minutes: maxMinutes}) {
  const state = {...LAB_DEFAULTS, filters: [...LAB_DEFAULTS.filters], ...load('labSetup', {})};
  let result = null, focus = null;
  // Results are kept per filter, so adding a filter fetches only that filter and removing one fetches nothing.
  const runs = new Map(), spectraRuns = new Map();
  const prefix = () => `${lamp()}|${state.minutes}|`;
  function assemble(store) {
    const at = prefix(), list = state.filters.map(f => store.get(at + f)), control = store.get(at + CONTROL);
    return list.every(Boolean) && control ? {lamp_irradiance: lamp(), exposure_minutes: state.minutes, runs: list, control} : null;
  }
  async function fill(store, withSpectra, signal, limit) {
    const at = prefix(), missing = state.filters.filter(f => !store.has(at + f));
    if (!missing.length && store.has(at + CONTROL)) return;
    const data = await api('/api/experiment', {...body(withSpectra), filters: missing.length ? missing : state.filters.slice(0, 1)}, signal);
    for (const r of data.runs) store.set(at + r.filter, r);
    store.set(at + CONTROL, data.control);
    // Oldest first, so the settings tried most recently stay.
    for (const old of store.keys()) { if (store.size <= limit) break; store.delete(old); }
  }

  const lamp = () => state.mode === 'wattage' ? state.watts / state.area : state.irradiance;
  const body = withSpectra => ({filters: state.filters, exposure_minutes: state.minutes, lamp_mode: state.mode, spectra: withSpectra,
    ...(state.mode === 'wattage' ? {lamp_watts: state.watts, illum_area_m2: state.area} : {lamp_power: state.irradiance})});

  // ── Lamp Setup ──
  const buttons = () => [icon('dash-lg'), icon('plus-lg')];
  const irradiance = numberField({label: 'Lamp Power', value: state.irradiance, min: 0, max: 20000, step: 0.1, unit: 'W/m\u00b2', cls: 'big stepped', stepper: buttons(),
    oninput: v => { state.irradiance = v; changed(); }});
  // Logarithmic, so the low settings used in the paper have as much travel as the high ones.
  const slider = h('input', {type: 'range', min: -1, max: 1.302, step: 0.001, 'aria-label': 'Lamp Power, W/m\u00b2',
    oninput: () => { state.irradiance = Number((10 ** Number(slider.value)).toPrecision(2)); irradiance.set(state.irradiance); changed(); }});
  const watts = numberField({label: 'Lamp Wattage', value: state.watts, min: 0, max: 2000, step: 10, unit: 'W', cls: 'big stepped', stepper: buttons(), oninput: v => { state.watts = v; changed(); }});
  const area = numberField({label: 'Illuminated Area', value: state.area, min: 0.001, max: 10, step: 0.01, unit: 'm\u00b2', cls: 'big stepped', stepper: buttons(), oninput: v => { state.area = v; changed(); }});
  const direct = h('div', {class: 'stack'}, irradiance, slider), wattage = h('div', {class: 'stack'}, watts, area);
  const choices = [['wattage', lampArt, 'Lamp Wattage'], ['irradiance', beamArt, 'Direct Irradiance']].map(([id, drawing, text]) =>
    h('label', {class: 'choice'}, h('input', {type: 'radio', name: 'lampMode', value: id, class: 'sr', onchange: () => { state.mode = id; changed(); }}), drawing(), text));
  const mode = h('div', {class: 'choices', role: 'radiogroup', 'aria-label': 'Lamp Setup'}, choices);

  // ── Filter Selection ──
  const boxes = {};
  const all = h('div', {class: 'row all'}, h('button', {type: 'button', class: 'text', text: 'Select all', onclick: () => setFilters(Object.keys(filters))}), h('button', {type: 'button', class: 'text', text: 'Clear', onclick: () => setFilters([])}));
  const list = h('div', {class: 'filter-list'}, all, FAMILIES.map(([code, name]) => h('fieldset', null, h('legend', null, curveArt(code), name),
    h('div', {class: 'checks'}, Object.keys(filters).filter(key => key.startsWith(code + '-')).map(key => {
      boxes[key] = h('input', {type: 'checkbox', class: 'sr', value: key, onchange: () => setFilters(Object.keys(boxes).filter(k => boxes[k].checked))});
      // The same short line the charts use for this filter.
      const swatch = s('svg', {class: 'swatch', width: 16, height: 10, 'aria-hidden': 'true'}, s('line', {x1: 1, x2: 15, y1: 5, y2: 5, stroke: filterColor(key), 'stroke-width': 2.5}));
      return h('label', {class: 'check', style: `--c:${filterColor(key)}`}, boxes[key], swatch, h('span', {text: key}));
    })))));
  // "First selected" always means first in the list on the left.
  const ordered = chosen => Object.keys(boxes).filter(key => chosen.includes(key));
  function setFilters(chosen) {
    state.filters = ordered(chosen);
    if (!state.filters.includes(focus)) focus = null;
    changed();
  }
  state.filters = ordered(state.filters);

  // ── Exposure Time ──
  const hours = numberField({label: 'Exposure Time', hideLabel: true, value: state.minutes / 60, min: 0, max: maxMinutes / 60, step: 1, unit: 'hours', cls: 'big stepped', stepper: buttons(),
    oninput: v => { state.minutes = v * 60; changed(); }});
  const stops = h('div', {class: 'stops'}, times.map(t => h('button', {type: 'button', 'data-minutes': t.minutes, text: t.label,
    onclick: () => { setMinutes(t.minutes); changed(); }})));
  function setMinutes(minutes) { state.minutes = minutes; hours.set(Number((minutes / 60).toPrecision(6))); }

  // ── Calculated Lamp Irradiance: the lamp, the light each filter lets through, the dish ──
  const doseValue = h('strong'), lampHost = h('span');
  const calcBox = h('div', null, h('span', {text: 'Calculated Lamp Irradiance'}), doseValue);
  const scene = h('section', {class: 'scene-card', 'aria-label': 'Calculated Lamp Irradiance'},
    h('div', null, lampHost, calcBox),
    h('div', null, sceneDish(), h('p', null, 'A ', h('strong', {text: 'Control (no UV)'}), ' run is automatically included in every experiment as the baseline.')));
  function drawDose() {
    doseValue.textContent = `${lamp().toFixed(2)} W/m\u00b2`;
    lampHost.replaceChildren(sceneLamp(lamp()));
    // In Direct Irradiance mode this would only repeat the Lamp Power typed in the sidebar.
    calcBox.hidden = state.mode !== 'wattage';
    scene.classList.toggle('no-calc', calcBox.hidden);
  }

  // ── Results ──
  const about = h('p', {class: 'about'});
  const error = h('p', {class: 'error', role: 'alert', hidden: true});
  const table = h('div', {class: 'table-wrap'});
  const exporter = (name, text, fn) => h('button', {type: 'button', class: 'quiet', onclick: async () => {
    if (!result) return toast('Please select at least one filter', true);
    try { await fn(); } catch (e) { toast(e.message, true); }
  }}, icon(name), text);
  const exportBar = h('div', {class: 'export'}, h('span', null, icon('download'), 'Export:'),
    exporter('filetype-csv', 'Time-Series CSV', () => exportSeries([...result.runs, result.control])),
    exporter('table', 'Summary CSV', () => exportSummary([...result.runs, result.control])),
    exporter('graph-up', 'FT-IR CSV', async () => { const d = await getSpectra(); exportFtir([...d.runs, d.control]); }),
    h('span', {text: '(use camera icon on each chart for PNG)'}));

  const time = {xLabel: 'Time (hours)', xUnit: 'hours', xTicks: hourTicks};
  // The Simulation tab shows all four charts, each with its note.
  const charts = Object.fromEntries(CURVES.map(([id, , mark, o]) => [id, lineChart({...time, ...o, icon: mark, height: id === 'cells' ? 220 : 250})]));
  charts.cells.classList.add('cells');
  const ftir = lineChart({...WAVE, title: 'Predicted FT-IR Spectra (Final State)', yLabel: 'Absorbance (a.u.)', height: 290,
    caption: 'Predicted FT-IR absorbance spectrum (400\u20134000 cm\u207b\u00b9) at the end of each experiment. Peaks correspond to chemical bonds (proteins ~1650, lipids ~2925, carbs ~1050). Compare the filter spectra against the Control (dashed) to see UV-induced biochemical changes.'});
  const ftirDiff = lineChart({...WAVE, title: 'FT-IR Difference (Final \u2212 Initial)', yLabel: 'Absorbance Change', height: 230, zeroLine: true, fill: 'line',
    caption: 'Difference between the final and initial FT-IR spectrum (Final \u2212 Initial) for the first selected filter. Positive peaks = compound increased, negative peaks = compound decreased.'});
  const mass = lineChart({...MASS, title: 'Predicted Mass Spectra (Final State)', yLabel: 'Intensity (a.u.)', height: 290,
    caption: 'Predicted mass spectrum (m/z 100\u20131000). Peaks correspond to fragment masses of proteins (300, 450), lipids (200, 550), and carbohydrates (180, 360). Compare each filter\u2019s final spectrum to the Control (dashed).'});
  const massDiff = lineChart({...MASS, title: 'Mass Spec Difference (Final \u2212 Initial)', yLabel: 'Intensity Change', height: 230, zeroLine: true, fill: 'sign',
    caption: 'Difference between final and initial mass spectra for the first selected filter. Green = increased, red = decreased.'});
  const bandCards = cards => h('div', {class: 'band-cards'}, cards.map(([name, what]) => h('div', null, h('strong', {text: name}), h('span', {text: what}))));

  const keys = {};
  const key = name => keys[name] = h('div');
  const report = h('div', {class: 'report'});
  const panels = {
    // Overview: the experiment at a glance, so the summary and exports sit right under the tabs.
    overview: h('div', {class: 'overview'}, about, scene, h('div', {class: 'summary'}, table), exportBar),
    sim: h('div', null, key('sim'), h('div', {class: 'chart-grid'}, Object.values(charts))),
    ftir: h('div', {class: 'stacked'}, key('ftir'), ftir, ftirDiff,
      bandCards([['Amide I (1650) cm\u207b\u00b9', 'Protein C=O stretch', '#a855f7'], ['C-H Stretch (2925) cm\u207b\u00b9', 'Lipid content', LIPID], ['C-O Stretch (1050) cm\u207b\u00b9', 'Carbohydrate content', CARB]])),
    ms: h('div', {class: 'stacked'}, key('ms'), mass, massDiff,
      bandCards([['Protein Fragments', 'm/z 300-450', '#a855f7'], ['Lipid Fragments', 'm/z 200-550', LIPID], ['Carbohydrate Fragments', 'm/z 180-360', CARB]])),
    report,
  };
  const panel = h('div', {class: 'panel'}, Object.values(panels));
  if (!panels[state.tab]) state.tab = 'overview';
  const tabs = segmented('Results', [['overview', [icon('grid'), 'Overview']], ['sim', [icon('graph-up'), 'Simulation']], ['ftir', [icon('soundwave'), 'FT-IR Analysis']], ['ms', [icon('bar-chart'), 'Mass Spectrometry']], ['report', [icon('file-earmark-text'), 'Report']]], state.tab, v => { state.tab = v; save('labSetup', state); showTab(); }, 'tabs');
  const results = h('section', {class: 'results', 'aria-label': 'Results'}, tabs, error, panel);

  // ── Keeping everything in step ──
  function changed() {
    save('labSetup', state);
    direct.hidden = state.mode !== 'irradiance';
    wattage.hidden = state.mode !== 'wattage';
    choices.forEach(choice => { choice.firstChild.checked = choice.firstChild.value === state.mode; });
    slider.value = String(Math.log10(Math.max(0.1, state.irradiance)));
    for (const [name, box] of Object.entries(boxes)) box.checked = state.filters.includes(name);
    stops.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.minutes) === state.minutes)));
    drawDose();
    run();
  }

  const run = latest(async signal => {
    if (!state.filters.length) { result = null; error.hidden = true; render(); return; }
    const ready = assemble(runs);
    if (ready) { result = ready; error.hidden = true; render(); return; }
    // Only a slow answer dims the results; very strong lamps take the model several seconds.
    const slow = setTimeout(() => { results.classList.add('busy'); about.textContent = 'Running experiment...'; }, 400);
    try {
      await fill(runs, false, signal, 400);
      result = assemble(runs);
      error.hidden = true;
      render();
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      render();
      error.textContent = e.message;
      error.hidden = false;
    } finally { clearTimeout(slow); results.classList.remove('busy'); }
  }, 60);

  async function getSpectra() {
    await fill(spectraRuns, true, undefined, 60);
    return assemble(spectraRuns);
  }

  function pick(id) { focus = focus === id ? null : id; render(); }

  function grid(columns, all, interactive) {
    return h('table', {class: interactive ? 'outcomes' : 'outcomes full'},
      h('thead', null, h('tr', null, h('th', {scope: 'col', text: 'Filter'}), columns.map(([text]) => h('th', {scope: 'col', text})))),
      h('tbody', null, all.map(r => {
        const control = r.filter === CONTROL, dot = null;
        return h('tr', {class: (control ? 'control' : '') + (interactive && focus === r.filter ? ' focused' : ''),
          ...(interactive && !control && {onmouseenter: () => preview(r.filter), onmouseleave: () => preview(focus)})},
          h('th', {scope: 'row'}, control || !interactive ? h('span', null, dot, r.filter)
            : h('button', {type: 'button', 'aria-pressed': String(focus === r.filter), title: 'Highlight in the charts', onclick: () => pick(r.filter)}, dot, r.filter)),
          columns.map(([, get, field]) => h('td', {class: field ? 'value' : null}, String(get(r)))));
      })));
  }

  function render() {
    tabs.hidden = about.hidden = !result;
    if (!result) {
      results.classList.remove('busy');
      table.replaceChildren(h('p', {class: 'empty', text: 'Please select at least one filter'}));
      // With nothing to show, only the overview (and its message) stays.
      for (const [name, node] of Object.entries(panels)) node.hidden = name !== 'overview';
      return;
    }
    const all = [...result.runs, result.control], count = result.runs.length;
    const lampText = (state.mode === 'wattage' ? `${state.watts} W lamp / ${state.area} m\u00b2 = ` : '') + `${result.lamp_irradiance.toFixed(2)} W/m\u00b2`;
    const minutes = Number(result.exposure_minutes.toFixed(2));
    about.replaceChildren(h('strong', {text: 'Experiment: '}), `${lampText} \u2022 ${minutes} min \u2022 ${count} filter(s)`);
    table.replaceChildren(grid(SUMMARY, all, true));
    report.replaceChildren(h('h3', {text: 'Experiment Report'}),
      h('p', {text: `Lamp: ${lampText}  |  Exposure: ${minutes} min  |  Filters tested: ${count} + Control`}), h('div', {class: 'table-wrap'}, grid(REPORT, all, false)));
    showTab();
  }

  const overlays = () => ({sim: [charts.P, charts.D, charts.B], ftir: [ftir], ms: [mass]})[state.tab] || [];
  const preview = id => overlays().forEach(chart => chart.focus(id));

  async function showTab() {
    for (const [name, node] of Object.entries(panels)) node.hidden = name !== state.tab;
    if (!result || state.tab === 'report' || state.tab === 'overview') return;
    const all = [...result.runs, result.control], first = result.runs[0];
    keys[state.tab]?.replaceChildren(legend(all.map(r => toLine(r)), focus, id => preview(id ?? focus), pick));
    const time = state.tab === 'sim' ? charts : null;
    if (time) {
      for (const [name, chart] of Object.entries(time)) if (name !== 'cells') chart.update(all.map(r => toLine(r, r.simulation.t, r.simulation[name])), focus);
      const cells = time.cells;
      if (!cells) return;
      cells.rename(`Cellular Components: ${first.filter} vs Control`);
      cells.update([[first, first.filter, false], [result.control, 'Control', true]].flatMap(([r, name, dash]) =>
        [['C_prot', 'Proteins', PROTEIN], ['C_lip', 'Lipids', LIPID], ['C_carb', 'Carbs', CARB]].map(([field, label, color]) =>
          ({id: field + dash, name: `${label} (${name})`, color, dash, x: r.simulation.t, y: r.simulation[field]}))));
      return;
    }
    const tab = state.tab;
    let data;
    try { data = await getSpectra(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, true); return; }
    if (state.tab !== tab || !data || !result) return;
    const [kind, axis, final, change, label] = tab === 'ms' ? ['mass_spec', 'm_z', mass, massDiff, 'Mass Spec'] : ['ftir', 'wavenumbers', ftir, ftirDiff, 'FT-IR'];
    const one = data.runs[0];
    final.update([...data.runs, data.control].map(r => toLine(r, r[kind][axis], r[kind].final)), focus);
    change.rename(`${label} Difference (Final \u2212 Initial) for ${one.filter}`);
    change.update([{...toLine(one, one[kind][axis], one[kind].difference), name: 'Difference'}]);
  }

  const part = (name, title, ...children) => h('section', null, h('h2', null, icon(name), title), ...children);
  // Filter Selection and Exposure Time can be folded away; the choice is remembered.
  const folding = (id, name, title, ...children) => {
    const body = h('div', {class: 'fold-body', id: 'fold-' + id}, children);
    const section = h('section', {class: 'fold'});
    const toggle = h('button', {type: 'button', class: 'fold-toggle', 'aria-controls': body.id, onclick: () => set(!section.classList.contains('folded'))}, icon('chevron-up'));
    function set(folded) {
      section.classList.toggle('folded', folded);
      body.hidden = folded;
      toggle.setAttribute('aria-expanded', String(!folded));
      toggle.setAttribute('aria-label', (folded ? 'Show ' : 'Hide ') + id.replace('-', ' '));
      state.folded = {...state.folded, [id]: folded};
      save('labSetup', state);
    }
    section.append(h('h2', null, icon(name), title, toggle), body);
    set(Boolean(state.folded?.[id]));
    return section;
  };
  const root = h('div', {class: 'split'},
    h('h1', {class: 'sr', text: 'Lab Experiment'}),
    h('aside', {class: 'settings', 'aria-label': 'Experiment settings', tabindex: -1},
      part('lightbulb', 'Lamp Setup', mode, direct, wattage),
      folding('Filter-Selection', 'funnel', 'Filter Selection', list),
      folding('Exposure-Time', 'clock', 'Exposure Time', h('div', {class: 'time'}, hours), stops)),
    results);
  root.apply = preset => {
    Object.assign(state, {mode: 'irradiance', irradiance: preset.lamp_power});
    irradiance.set(preset.lamp_power); setMinutes(preset.exposure_minutes);
    focus = null;
    setFilters([preset.filter]);
  };
  changed();
  return root;
}
