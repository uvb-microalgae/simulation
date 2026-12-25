// Lab Experiment: one lamp setting and one exposure time, any number of filters compared with the control.
import {h, sig, latest, load, save, numberField, segmented, folding, toast, CONTROL} from './util.js';
import {lineChart, legend, swatch} from './chart.js';
import {icon} from './icons.js';
import {lampArt, beamArt, curveArt, sceneLamp, sceneDish} from './art.js';
import {BANDS} from './bands.js';
import {filterColor, toLine, lampOf, labRuns, METRICS, metricText, exportSeries, exportSummary, exportFtir} from './runs.js';

const FAMILIES = [['IF', 'Interference'], ['WG', 'Cut-off (Schott WG)'], ['GG', 'Cut-off (Schott GG)']];
export const PROTEIN = '#f97316', LIPID = '#eab308', CARB = '#14b8a6';

// The predicted spectra are drawn with the thesis bands they have peaks in.
export const WAVE = {xLabel: 'Wavenumber (cm\u207b\u00b9)', xUnit: 'cm\u207b\u00b9', reverseX: true, xDomain: [400, 4000], bands: BANDS.filter(band => band.model)};
const MASS = {xLabel: 'm/z', xUnit: 'm/z', xDomain: [100, 1000]};

export const hourTicks = ([, end], width) => {
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 12, 24].find(size => end / size <= width / 56) || 24;
  return Array.from({length: Math.floor(end / step + 0.05) + 1}, (_, i) => i * step);
};
const wavelength = r => r.filter_info.wavelength ?? '\u2014';
const power = r => r.effective_power.toFixed(4), dose = r => r.dose.toFixed(2);
// The Overview table leaves out Protein, as the original summary did; the Report shows every number.
const SUMMARY = [['\u03bb (nm)', wavelength], ['Eff. Power (W/m\u00b2)', power], ['Dose (J/m\u00b2)', dose],
  ...METRICS.filter(m => m.key !== 'protein_change').map(m => [m.change || m.label, r => metricText(m, r), true])];
const REPORT = [['\u03bb (nm)', wavelength], ['Trans.', r => r.filter_info.transmission], ['Eff. Power (W/m\u00b2)', power], ['Dose (J/m\u00b2)', dose],
  ...METRICS.map(m => [m.label, r => metricText(m, r)])];

// The Experiment page's starting settings. Lamp Wattage is the UV-B power that reaches the illuminated area:
// 0.009 W over 0.01 m² (the paper's 100 × 100 mm filter) gives the paper's 0.9 W/m².
export const LAB_DEFAULTS = {mode: 'irradiance', irradiance: 0.9, watts: 0.009, area: 0.01, minutes: 960, filters: ['IF-290nm', 'IF-300nm', 'WG-280nm'], tab: 'overview'};
const WATTS = {min: 0, max: 10}, AREA = {min: 0.001, max: 10};

// The saved Experiment settings, with anything outside today's limits put back to its default.
// The Scenarios page reads the same settings for "Your experiment".
export function labSetup({filters, max_lamp_irradiance: maxLamp, max_exposure_minutes: maxMinutes}) {
  const state = {...LAB_DEFAULTS, ...load('labSetup', {})};
  const within = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!['irradiance', 'wattage'].includes(state.mode)) state.mode = LAB_DEFAULTS.mode;
  if (!within(state.irradiance, 0, maxLamp)) state.irradiance = LAB_DEFAULTS.irradiance;
  // Settings saved before the lamp limit, such as 200 W over 0.1 m² (2,000 W/m²), go back to the defaults.
  if (!within(state.watts, WATTS.min, WATTS.max) || !within(state.area, AREA.min, AREA.max) || !within(state.watts / state.area, 0, maxLamp))
    Object.assign(state, {watts: LAB_DEFAULTS.watts, area: LAB_DEFAULTS.area});
  if (!within(state.minutes, 0, maxMinutes)) state.minutes = LAB_DEFAULTS.minutes;
  state.filters = Array.isArray(state.filters) ? Object.keys(filters).filter(key => state.filters.includes(key)) : [...LAB_DEFAULTS.filters];
  return state;
}

export const CURVES = [
    ['P', 'PSII', 'sun', {title: 'Photosystem II Function (PSII)', yLabel: 'Functional PSII Fraction', yDomain: [0, 1.05],
      caption: 'The fraction of working photosynthesis machinery (PSII) over time. 1.0 = fully functional, 0.0 = completely damaged. Each filter is a separate line; the dashed black line is the Control (no UV).'}],
    ['D', 'DNA Damage', 'exclamation-triangle', {title: 'DNA Damage Accumulation', yLabel: 'Damage Level (CPDs)',
      caption: 'Cumulative DNA damage (cyclobutane pyrimidine dimers). Higher = more damage. The Control should stay near zero. Filters that block more UV produce less damage.'}],
    ['B', 'Biomass', 'tree', {title: 'Microalgae Growth (Biomass)', yLabel: 'Biomass (relative)',
      caption: 'How much the algae population grew over the experiment. Control grows fastest; UV exposure suppresses growth.'}],
    ['cells', 'Cellular Components', 'hexagon', {title: 'Cellular Components', yLabel: 'Concentration', key: true,
      caption: 'Internal cell composition over time. Proteins (orange), Lipids (yellow), Carbohydrates (teal). UV stress shifts the balance \u2014 proteins degrade, lipids and carbs can accumulate as protective compounds.'}]];

export function labView(meta) {
  const {filters, exposure_times: times, max_exposure_minutes: maxMinutes, max_lamp_irradiance: maxLamp} = meta;
  const state = labSetup(meta);
  let result = null, focus = null;

  const lamp = () => lampOf(state);
  const lampOk = () => Number.isFinite(lamp()) && lamp() >= 0 && lamp() <= maxLamp;

  // ── Lamp Setup ──
  const buttons = () => [icon('dash-lg'), icon('plus-lg')];
  const irradiance = numberField({label: 'Lamp Power', value: state.irradiance, min: 0, max: maxLamp, step: 0.1, unit: 'W/m\u00b2', cls: 'big stepped', stepper: buttons(),
    oninput: v => { state.irradiance = v; changed(); }});
  // Logarithmic, so the low settings used in the paper have as much travel as the high ones.
  const slider = h('input', {type: 'range', min: -1, max: Math.log10(maxLamp), step: 0.001, 'aria-label': 'Lamp Power, W/m\u00b2',
    oninput: () => { state.irradiance = Number((10 ** Number(slider.value)).toPrecision(2)); irradiance.set(state.irradiance); changed(); }});
  const watts = numberField({label: 'Lamp Wattage', value: state.watts, ...WATTS, step: 0.001, unit: 'W', cls: 'big stepped', stepper: buttons(), oninput: v => { state.watts = v; changed(); }});
  const area = numberField({label: 'Illuminated Area', value: state.area, ...AREA, step: 0.001, unit: 'm\u00b2', cls: 'big stepped', stepper: buttons(), oninput: v => { state.area = v; changed(); }});
  const lampNote = h('p', {class: 'field-note', role: 'alert'});
  const wattHint = h('p', {class: 'hint', text: `The UV-B power that reaches the illuminated area, not the lamp\u2019s electrical rating: Elsayed et al. (2015) used a 200 W lamp and measured 0.9 W/m\u00b2 at the sample.`});
  const direct = h('div', {class: 'stack'}, irradiance, slider), wattage = h('div', {class: 'stack'}, watts, area, lampNote, wattHint);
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
      return h('label', {class: 'check'}, boxes[key], swatch({color: filterColor(key)}), h('span', {text: key}));
    })))));
  // "First selected" always means first in the list on the left.
  function setFilters(chosen) {
    state.filters = Object.keys(boxes).filter(key => chosen.includes(key));
    if (!state.filters.includes(focus)) focus = null;
    changed();
  }

  // ── Exposure Time ──
  const hours = numberField({label: 'Exposure Time', hideLabel: true, value: state.minutes / 60, min: 0, max: maxMinutes / 60, step: 1, unit: 'hours', cls: 'big stepped', stepper: buttons(),
    oninput: v => { state.minutes = v * 60; changed(); }});
  const stops = h('div', {class: 'stops'}, times.map(t => h('button', {type: 'button', 'data-minutes': t.minutes, text: t.label,
    onclick: () => { state.minutes = t.minutes; hours.set(Number((t.minutes / 60).toPrecision(6))); changed(); }})));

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
  const withControl = data => ({...data, runs: [...data.runs, data.control]});
  const exportBar = h('div', {class: 'export'}, h('span', null, icon('download'), 'Export:'),
    exporter('filetype-csv', 'Time-Series CSV', () => exportSeries(withControl(result))),
    exporter('table', 'Summary CSV', () => exportSummary(withControl(result))),
    exporter('graph-up', 'FT-IR CSV', async () => exportFtir(withControl(await getSpectra()))));

  const time = {xLabel: 'Time (hours)', xUnit: 'hours', xTicks: hourTicks};
  // The Simulation tab shows all four charts, each with its note.
  const charts = Object.fromEntries(CURVES.map(([id, , mark, o]) => [id, lineChart({...time, ...o, icon: mark, height: id === 'cells' ? 220 : 250})]));
  charts.cells.classList.add('cells');
  const ftir = lineChart({...WAVE, title: 'Predicted FT-IR Spectra (Final State)', yLabel: 'Absorbance (a.u.)', height: 290,
    caption: 'Predicted FT-IR absorbance spectrum (400\u20134000 cm\u207b\u00b9) at the end of each experiment. Peaks correspond to chemical bonds (proteins ~1650, lipids ~2925, carbs ~1050). Compare the filter spectra against the Control (dashed) to see UV-induced biochemical changes.'});
  const ftirDiff = lineChart({...WAVE, title: 'FT-IR Difference (Final \u2212 Initial)', yLabel: 'Absorbance Change', height: 230, zeroLine: true, fill: 'line',
    caption: 'Difference between the final and initial FT-IR spectrum (Final \u2212 Initial) for the highlighted filter, or the first selected one. Positive peaks = compound increased, negative peaks = compound decreased.'});
  const mass = lineChart({...MASS, title: 'Predicted Mass Spectra (Final State)', yLabel: 'Intensity (a.u.)', height: 290,
    caption: 'Predicted mass spectrum (m/z 100\u20131000). Peaks correspond to fragment masses of proteins (300, 450), lipids (200, 550), and carbohydrates (180, 360). Compare each filter\u2019s final spectrum to the Control (dashed).'});
  const massDiff = lineChart({...MASS, title: 'Mass Spec Difference (Final \u2212 Initial)', yLabel: 'Intensity Change', height: 230, zeroLine: true, fill: 'sign',
    caption: 'Difference between final and initial mass spectra for the highlighted filter, or the first selected one. Green = increased, red = decreased.'});
  const bandCards = cards => h('div', {class: 'band-cards'}, cards.map(([name, what]) => h('div', null, h('strong', {text: name}), h('span', {text: what}))));

  const keys = {};
  const key = name => keys[name] = h('div');
  const report = h('div', {class: 'report'});
  const panels = {
    // Overview: the experiment at a glance, so the summary and exports sit right under the tabs.
    overview: h('div', {class: 'overview'}, about, scene, h('div', {class: 'summary'}, table), exportBar),
    sim: h('div', null, key('sim'), h('div', {class: 'chart-grid'}, Object.values(charts))),
    ftir: h('div', {class: 'stacked'}, key('ftir'), ftir, ftirDiff,
      bandCards([['Amide I (1650) cm\u207b\u00b9', 'Protein C=O stretch'], ['C-H Stretch (2925) cm\u207b\u00b9', 'Lipid content'], ['C-O Stretch (1050) cm\u207b\u00b9', 'Carbohydrate content']])),
    ms: h('div', {class: 'stacked'}, key('ms'), mass, massDiff,
      bandCards([['Protein Fragments', 'm/z 300-450'], ['Lipid Fragments', 'm/z 200-550'], ['Carbohydrate Fragments', 'm/z 180-360']])),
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
    lampNote.textContent = lampOk() ? '' : `That is ${sig(lamp())} W/m\u00b2 at the sample; the most the model allows is ${maxLamp} W/m\u00b2.`;
    for (const [name, box] of Object.entries(boxes)) box.checked = state.filters.includes(name);
    stops.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.minutes) === state.minutes)));
    drawDose();
    run();
  }

  const run = latest(async signal => {
    if (!state.filters.length) { result = null; error.hidden = true; render(); return; }
    // The note under Lamp Wattage says what is wrong; the last results stay until it is fixed.
    if (!lampOk()) return;
    const asked = {mode: state.mode, watts: state.watts, area: state.area};
    // Only a slow answer dims the results.
    const slow = setTimeout(() => { results.classList.add('busy'); about.textContent = 'Running experiment...'; }, 400);
    try {
      result = {...await labRuns({lamp: lamp(), minutes: state.minutes, filters: state.filters}, signal), ...asked};
      error.hidden = true;
      render();
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      render();
      error.textContent = e.message;
      error.hidden = false;
    } finally { clearTimeout(slow); results.classList.remove('busy'); }
  }, 60);

  // The spectra of the runs on screen, fetched the first time a spectrum is needed.
  const getSpectra = () => labRuns({lamp: result.lamp, minutes: result.minutes, filters: result.runs.map(r => r.filter), spectra: true});

  function pick(id) { focus = focus === id ? null : id; render(); }

  function grid(columns, all, interactive) {
    return h('table', {class: interactive ? 'outcomes' : 'outcomes full'},
      h('thead', null, h('tr', null, h('th', {scope: 'col', text: 'Filter'}), columns.map(([text]) => h('th', {scope: 'col', text})))),
      h('tbody', null, all.map(r => {
        const control = r.filter === CONTROL;
        return h('tr', {class: (control ? 'control' : '') + (interactive && focus === r.filter ? ' focused' : ''),
          ...(interactive && !control && {onmouseenter: () => preview(r.filter), onmouseleave: () => preview(focus)})},
          h('th', {scope: 'row'}, control || !interactive ? h('span', {text: r.filter})
            : h('button', {type: 'button', 'aria-pressed': String(focus === r.filter), title: 'Highlight in the charts', onclick: () => pick(r.filter)}, r.filter)),
          columns.map(([, get, value]) => h('td', {class: value ? 'value' : null}, String(get(r)))));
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
    const lampText = (result.mode === 'wattage' ? `${result.watts} W / ${result.area} m\u00b2 = ` : '') + `${result.lamp.toFixed(2)} W/m\u00b2`;
    const minutes = Number(result.minutes.toFixed(2));
    about.replaceChildren(h('strong', {text: 'Experiment: '}), `${lampText} \u2022 ${minutes} min \u2022 ${count} filter(s)`);
    table.replaceChildren(grid(SUMMARY, all, true));
    report.replaceChildren(h('h3', {text: 'Experiment Report'}),
      h('p', {text: `Lamp: ${lampText}  |  Exposure: ${minutes} min  |  Filters tested: ${count} + Control`}), h('div', {class: 'table-wrap'}, grid(REPORT, all, false)));
    showTab();
  }

  const overlays = () => ({sim: [charts.P, charts.D, charts.B], ftir: [ftir], ms: [mass]})[state.tab] || [];
  const preview = id => overlays().forEach(chart => chart.focus(id));
  // The Cellular Components and difference charts show one filter: the highlighted one, else the first.
  const chosen = runs => runs.find(r => r.filter === focus) || runs[0];

  async function showTab() {
    for (const [name, node] of Object.entries(panels)) node.hidden = name !== state.tab;
    if (!result || state.tab === 'report' || state.tab === 'overview') return;
    const all = [...result.runs, result.control];
    keys[state.tab]?.replaceChildren(legend(all.map(r => toLine(r)), focus, id => preview(id ?? focus), pick));
    if (state.tab === 'sim') {
      for (const name of ['P', 'D', 'B']) charts[name].update(all.map(r => toLine(r, r.simulation.t, r.simulation[name])), focus);
      const one = chosen(result.runs);
      charts.cells.rename(`Cellular Components: ${one.filter} vs Control`);
      charts.cells.update([[one, one.filter, false], [result.control, 'Control', true]].flatMap(([r, name, dash]) =>
        [['C_prot', 'Proteins', PROTEIN], ['C_lip', 'Lipids', LIPID], ['C_carb', 'Carbs', CARB]].map(([field, label, color]) =>
          ({id: field + dash, name: `${label} (${name})`, color, dash, x: r.simulation.t, y: r.simulation[field]}))));
      return;
    }
    const tab = state.tab, shown = result;
    let data;
    const slow = setTimeout(() => results.classList.add('busy'), 200);
    try { data = await getSpectra(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, true); return; }
    finally { clearTimeout(slow); results.classList.remove('busy'); }
    if (state.tab !== tab || result !== shown) return;
    const [kind, axis, final, change, label] = tab === 'ms' ? ['mass_spec', 'm_z', mass, massDiff, 'Mass Spec'] : ['ftir', 'wavenumbers', ftir, ftirDiff, 'FT-IR'];
    const one = chosen(data.runs);
    final.update([...data.runs, data.control].map(r => toLine(r, r[kind][axis], r[kind].final)), focus);
    change.rename(`${label} Difference (Final \u2212 Initial) for ${one.filter}`);
    change.update([{...toLine(one, one[kind][axis], one[kind].difference), name: 'Difference'}]);
  }

  const part = (name, title, ...children) => h('section', null, h('h2', null, icon(name), title), ...children);
  // Filter Selection and Exposure Time can be folded away; the choice is remembered.
  const fold = (id, mark, title, ...children) => folding({mark, title, folded: Boolean(state.folded?.[id]),
    onfold: folded => { state.folded = {...state.folded, [id]: folded}; save('labSetup', state); }}, ...children);
  const root = h('div', {class: 'split'},
    h('h1', {class: 'sr', text: 'Lab Experiment'}),
    h('aside', {class: 'settings', 'aria-label': 'Experiment settings', tabindex: -1},
      part('lightbulb', 'Lamp Setup', mode, direct, wattage),
      fold('Filter-Selection', 'funnel', 'Filter Selection', list),
      fold('Exposure-Time', 'clock', 'Exposure Time', h('div', {class: 'time'}, hours), stops)),
    results);
  changed();
  return root;
}
