// Compare Scenarios: tick any of the paper's seven scenarios (and your own experiment) and read them side by side.
import {h, s, api, load, save, segmented} from './util.js';
import {lineChart} from './chart.js';
import {icon} from './icons.js';
import {CURVES, hourTicks, LAB_DEFAULTS} from './lab.js';

// One fixed colour per scenario (validated categorical order); the no-UV scenario keeps the control's dashed ink.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const INK = '#1f2a37';
const MINE = 'mine';
const hoursText = m => m < 60 ? `${m} min` : `${Number((m / 60).toFixed(2))}h`;
const pct = v => v + '%';
const ROWS = [
  ['Dose (J/m\u00b2)', r => r.run.dose.toFixed(2), r => r.run.dose],
  ['PSII Inh.', r => pct(r.run.summary.psii_inhibition), r => r.run.summary.psii_inhibition],
  ['DNA', r => String(r.run.summary.dna_damage), r => r.run.summary.dna_damage],
  ['Biomass', r => pct(r.run.summary.biomass_change), r => r.run.summary.biomass_change],
  ['Protein', r => pct(r.run.summary.protein_change), r => r.run.summary.protein_change],
  ['Lipid', r => pct(r.run.summary.lipid_change), r => r.run.summary.lipid_change],
  ['Carb', r => pct(r.run.summary.carb_change), r => r.run.summary.carb_change]];

// "Elsayed Scenario 1: Standard WG280 (0.9 W/m², 16h)" -> the same words on three lines.
function parts(label) {
  const [tag, rest = ''] = label.split(': ');
  const at = rest.lastIndexOf(' (');
  return at < 0 ? {tag, name: rest, detail: ''} : {tag, name: rest.slice(0, at), detail: rest.slice(at + 2, -1)};
}

export function scenariosView({elsayed_presets: presets}) {
  const list = presets.map((p, i) => ({id: i, ...parts(p.label), lamp: p.lamp_power, filter: p.filter, minutes: p.exposure_minutes,
    color: p.lamp_power > 0 ? COLORS[i % COLORS.length] : INK, dash: !(p.lamp_power > 0)}));
  let picked = load('comparePicked', [0, 1, 2]).filter(i => list[i]);
  let metric = load('compareMetric', 'P');
  const runs = new Map(), mineCache = new Map();

  // ── Your experiment: the settings last used on the Experiment page, one filter at a time ──
  const mine = {on: true, filter: null, ...load('compareMine', {})};
  let setup = null, mineRun = null, mineKey = '';
  const readSetup = () => ({...LAB_DEFAULTS, ...load('labSetup', {})});
  const mineLamp = () => setup.mode === 'wattage' ? setup.watts / setup.area : setup.irradiance;
  const mineFilter = () => setup.filters.includes(mine.filter) ? mine.filter : setup.filters[0];
  const mineBody = () => ({filters: [mineFilter()], exposure_minutes: setup.minutes, lamp_mode: setup.mode, spectra: false,
    ...(setup.mode === 'wattage' ? {lamp_watts: setup.watts, illum_area_m2: setup.area} : {lamp_power: setup.irradiance})});
  const mineRow = () => ({id: MINE, tag: 'Your experiment', name: mineFilter(), color: INK, dash: false, run: mineRun});

  const swatch = r => s('svg', {class: 'swatch', width: 16, height: 10, 'aria-hidden': 'true'},
    s('line', {x1: 1, x2: 15, y1: 5, y2: 5, stroke: r.color, 'stroke-width': 2.5, 'stroke-dasharray': r.dash ? '4 3' : null}));

  // ── Left: the scenarios to tick ──
  const boxes = list.map(r => h('input', {type: 'checkbox', class: 'sr', value: r.id, onchange: () => toggle(r.id)}));
  const cards = list.map((r, i) => h('label', {class: 'scen'}, boxes[i], swatch(r),
    h('span', null, h('small', {text: r.tag}), h('strong', {text: r.name}), h('span', {text: r.detail}))));
  const hint = h('p', {class: 'scen-hint'});
  const pickAll = h('div', {class: 'row all scen-all'}, hint,
    h('button', {type: 'button', class: 'text', text: 'Select all', onclick: () => setPicked(list.map(r => r.id))}),
    h('button', {type: 'button', class: 'text', text: 'Clear', onclick: () => setPicked([])}));
  const mineBox = h('input', {type: 'checkbox', class: 'sr', onchange: () => { mine.on = mineBox.checked; save('compareMine', mine); draw(); }});
  const mineName = h('strong'), mineDetail = h('span');
  const mineCard = h('label', {class: 'scen mine'}, mineBox, swatch({color: INK}), h('span', null, h('small', {text: 'Your experiment'}), mineName, mineDetail));
  const minePick = h('select', {'aria-label': 'Filter', onchange: () => { mine.filter = minePick.value; save('compareMine', mine); refreshMine(); }});
  const minePickRow = h('label', {class: 'mine-pick'}, h('span', {text: 'Filter'}), minePick);
  function drawMineCard() {
    const has = setup.filters.length > 0;
    mineBox.disabled = !has;
    mineBox.checked = has && mine.on;
    mineCard.classList.toggle('locked', !has);
    mineName.textContent = has ? mineFilter() : 'Select at least one filter';
    mineDetail.textContent = `${Number(mineLamp().toFixed(2))} W/m\u00b2, ${hoursText(setup.minutes)}`;
    minePick.replaceChildren(...setup.filters.map(f => h('option', {value: f, text: f, selected: f === mineFilter()})));
    minePickRow.hidden = setup.filters.length < 2;
  }
  async function refreshMine() {
    setup = readSetup();
    drawMineCard();
    if (!setup.filters.length) { mineRun = null; mineKey = ''; draw(); return; }
    const key = JSON.stringify(mineBody());
    if (key === mineKey && mineRun) { draw(); return; }
    mineKey = key;
    if (mineCache.has(key)) { mineRun = mineCache.get(key); draw(); return; }
    mineRun = null; draw();
    const data = await api('/api/experiment', mineBody());
    mineCache.set(key, data.runs[0]);
    if (key === mineKey) { mineRun = data.runs[0]; draw(); }
  }
  function toggle(id) {
    setPicked(picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]);
  }
  function setPicked(next) {
    // Kept in the paper's order, so columns do not jump around as boxes are ticked.
    picked = list.map(r => r.id).filter(i => next.includes(i));
    save('comparePicked', picked);
    draw();
    fetchPicked().catch(fail);
  }

  // ── Right: columns, then one chart ──
  const table = h('div', {class: 'table-wrap'});
  const charts = Object.fromEntries(CURVES.filter(([id]) => id !== 'cells').map(([id, , mark, o]) =>
    [id, lineChart({xLabel: 'Time (hours)', xUnit: 'hours', xTicks: hourTicks, ...o, icon: mark, height: 300, key: true})]));
  const tabs = segmented('Chart', CURVES.filter(([id]) => id !== 'cells').map(([id, name, mark]) => [id, [icon(mark), name]]), metric,
    v => { metric = v; save('compareMetric', metric); draw(); }, 'tabs');
  const chartHost = h('div', null, Object.values(charts));
  const empty = h('p', {class: 'empty', text: 'Tick at least two scenarios to compare them side by side.'});
  const results = h('section', {class: 'results compare', 'aria-label': 'Comparison'}, empty, h('div', {class: 'summary'}, table), tabs, chartHost);

  // Only the ticked scenarios are fetched; ticking another fetches just that one.
  async function fetchPicked() {
    await Promise.all(picked.map(i => list[i]).map(async r => {
      if (runs.has(r.id)) return;
      const data = await api('/api/experiment', {filters: [r.filter], lamp_mode: 'irradiance', lamp_power: r.lamp, exposure_minutes: r.minutes, spectra: false});
      runs.set(r.id, data.runs[0]);
    }));
    draw();
  }

  function draw() {
    boxes.forEach((box, i) => {
      box.checked = picked.includes(i);
    });
    hint.textContent = `${picked.length} of ${list.length} picked`;
    if (setup) mineBox.checked = setup.filters.length > 0 && mine.on;
    const withMine = !!setup && setup.filters.length > 0 && mine.on;
    const wanted = picked.length + (withMine ? 1 : 0);
    const shown = [...(withMine ? [mineRow()] : []), ...picked.map(i => ({...list[i], run: runs.get(i)}))].filter(r => r.run);
    const enough = wanted >= 2;
    empty.hidden = enough;
    // A column still loading joins when it arrives; the others stay on screen meanwhile.
    for (const node of [table.parentNode, tabs, chartHost]) node.hidden = !enough || shown.length < 2;
    if (!enough || shown.length < 2) return;

    table.replaceChildren(h('table', {class: 'compare-table' + (shown.length > 5 ? ' many' : '')},
      h('thead', null, h('tr', null, h('th', {scope: 'col'}),
        shown.map(r => h('th', {scope: 'col'}, h('div', {class: 'col-head'},
          h('span', null, h('small', null, swatch(r), h('span', {text: r.tag})), h('strong', {text: r.name})),
          h('button', {type: 'button', class: 'col-x', 'aria-label': `Remove ${r.tag}`, title: 'Remove from comparison', onclick: () => r.id === MINE ? (mine.on = false, save('compareMine', mine), draw()) : toggle(r.id)}, icon('x-lg'))))))),
      h('tbody', null, ROWS.map(([label, text, value]) => {
        const nums = value ? shown.map(value) : [];
        const hi = Math.max(...nums), lo = Math.min(...nums), mark = value && hi !== lo;
        return h('tr', null, h('th', {scope: 'row', text: label}),
          shown.map((r, k) => h('td', {class: value ? 'value' : ''}, text(r),
            mark && nums[k] === hi ? h('span', {class: 'rank', title: 'Highest in this row'}, icon('arrow-up-short')) : null,
            mark && nums[k] === lo ? h('span', {class: 'rank', title: 'Lowest in this row'}, icon('arrow-down-short')) : null)));
      })),
      h('caption', null, icon('arrow-up-short'), 'highest', icon('arrow-down-short'), 'lowest in each row')));

    for (const [id, chart] of Object.entries(charts)) {
      chart.hidden = id !== metric;
      if (id === metric) chart.update(shown.map(r => ({id: String(r.id), name: `${r.tag}: ${r.name}`, color: r.color, dash: r.dash, x: r.run.simulation.t, y: r.run.simulation[id]})));
    }
  }

  const root = h('div', {class: 'split'},
    h('h1', {class: 'sr', text: 'Compare Scenarios'}),
    h('aside', {class: 'settings', 'aria-label': 'Scenarios to compare'},
      h('section', null, h('h2', null, icon('layout-split'), 'Compare Scenarios'), h('div', {class: 'mine-wrap'}, mineCard, minePickRow), pickAll, h('div', {class: 'scen-list'}, cards))),
    results);
  setup = readSetup();
  drawMineCard();
  draw();
  const fail = e => { if (e.name !== 'AbortError') { empty.hidden = false; empty.textContent = e.message; } };
  // Opening the page again picks up any change made on the Experiment page.
  root.onshow = () => { refreshMine().catch(fail); };
  fetchPicked().catch(fail);
  return root;
}
