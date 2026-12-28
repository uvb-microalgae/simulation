// Scenarios: the ten runs of the paper's Table 4. Tick any of them and your own experiment, and read them side by side.
// The table shows each figure the way the paper prints it.
import {h, load, save, segmented, csv, fileName, toast} from './util.js';
import {lineChart, swatch, INK} from './chart.js';
import {icon} from './icons.js';
import {CURVES, hourTicks, labSetup} from './lab.js';
import {lampOf, labRuns, METRICS, printedText, SUMMARY_COLUMNS, summaryRow} from './runs.js';

// One fixed colour per curve, in the paper's order: runs that differ only in exposure time lie on one curve and share its colour.
// The no-UV scenario keeps the control's dashed ink.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#8b5fd6'];
const MINE = 'mine';
const hoursText = m => m < 60 ? `${m} min` : `${Number((m / 60).toFixed(2))}h`;
const ROWS = [['Dose (J/m\u00b2)', r => r.run.dose.toFixed(2), r => r.run.dose],
  ...METRICS.map(m => [m.label, r => printedText(m, r.run), r => r.run.summary[m.key]])];

// "Scenario 1: Standard (280 nm, 0.9 W/m², 16 h)" -> the same words on three lines.
function parts(label) {
  const [tag, rest = ''] = label.split(': ');
  const at = rest.lastIndexOf(' (');
  return at < 0 ? {tag, name: rest, detail: ''} : {tag, name: rest.slice(0, at), detail: rest.slice(at + 2, -1)};
}

// Runs that differ only in exposure time lie on one curve, so the longest is drawn as a line and the others as dots on it.
const sameCurve = (a, b) => a.lamp === b.lamp && a.par === b.par && (a.lamp === 0 || a.filter === b.filter);
function chartSeries(rows, metric) {
  return rows.map((r, i) => {
    const longer = rows.some((o, k) => k !== i && sameCurve(o, r) && (o.minutes > r.minutes || (o.minutes === r.minutes && k < i)));
    const sim = r.run.simulation, last = sim.t.length - 1;
    const line = {id: String(r.id), name: `${r.tag}: ${r.name}`, color: r.color, dash: r.dash};
    return longer ? {...line, marker: true, x: [sim.t[last]], y: [sim[metric][last]]} : {...line, x: sim.t, y: sim[metric]};
  });
}

export function scenariosView(meta) {
  const curves = [];
  const colorOf = p => { const key = `${p.lamp_power}|${p.filter}`; if (!curves.includes(key)) curves.push(key); return COLORS[curves.indexOf(key) % COLORS.length]; };
  const list = meta.scenarios.map(p => ({id: p.id, inPaper: p.in_paper, label: p.label, ...parts(p.label), lamp: p.lamp_power, filter: p.filter, minutes: p.exposure_minutes, par: 0,
    color: p.lamp_power > 0 ? colorOf(p) : INK, dash: !(p.lamp_power > 0)}));
  const byId = Object.fromEntries(list.map(r => [r.id, r]));
  // Saved by id, so the picks survive changes to the list. The paper's own runs are ticked to start with.
  let picked = load('scenarioPicks', list.filter(r => r.inPaper).map(r => r.id)).filter(id => byId[id]);
  let metric = load('compareMetric', 'P');
  const runs = new Map(), loading = new Set();

  // ── Your experiment: the settings last used on the Experiment page, one filter at a time ──
  const mine = {on: true, filter: null, ...load('compareMine', {})};
  let setup = labSetup(meta), mineRun = null, mineKey = '', mineLoading = false;
  const mineFilter = () => setup.filters.includes(mine.filter) ? mine.filter : setup.filters[0];
  const mineRow = () => ({id: MINE, tag: 'Your experiment', name: mineFilter(), label: `Your experiment: ${mineFilter()}`, color: INK, dash: false,
    lamp: lampOf(setup), filter: mineFilter(), minutes: setup.minutes, par: setup.par, run: mineRun, busy: mineLoading});

  // ── Left: the scenarios to tick ──
  const boxes = {};
  const card = r => {
    boxes[r.id] = h('input', {type: 'checkbox', class: 'sr', value: r.id, onchange: () => toggle(r.id)});
    return h('label', {class: 'scen'}, boxes[r.id], swatch(r), h('span', null, h('small', {text: r.tag}), h('strong', {text: r.name}), h('span', {text: r.detail})));
  };
  const group = (title, rows) => rows.length ? h('div', {class: 'scen-group'}, h('h3', {text: title}), h('div', {class: 'scen-list'}, rows.map(card))) : null;
  const hint = h('p', {class: 'scen-hint'});
  const pickAll = h('div', {class: 'row all scen-all'}, hint,
    h('button', {type: 'button', class: 'text', text: 'Select all', onclick: () => setPicked(list.map(r => r.id))}),
    h('button', {type: 'button', class: 'text', text: 'Clear', onclick: () => setPicked([])}));
  const mineBox = h('input', {type: 'checkbox', class: 'sr', onchange: () => { mine.on = mineBox.checked; save('compareMine', mine); draw(); }});
  const mineName = h('strong'), mineDetail = h('span');
  const mineCard = h('label', {class: 'scen mine'}, mineBox, swatch({color: INK}), h('span', null, h('small', {text: 'Your experiment'}), mineName, mineDetail));
  const minePick = h('select', {'aria-label': 'Filter', onchange: () => { mine.filter = minePick.value; save('compareMine', mine); refreshMine().catch(fail); }});
  const minePickRow = h('label', {class: 'mine-pick'}, h('span', {text: 'Filter'}), minePick);
  function drawMineCard() {
    const has = setup.filters.length > 0;
    mineBox.disabled = !has;
    mineBox.checked = has && mine.on;
    mineCard.classList.toggle('locked', !has);
    mineName.textContent = has ? mineFilter() : 'Select at least one filter';
    mineDetail.textContent = `${Number(lampOf(setup).toFixed(2))} W/m\u00b2, ${hoursText(setup.minutes)}` + (setup.par > 0 ? `, visible light ${setup.par}` : '');
    minePick.replaceChildren(...setup.filters.map(f => h('option', {value: f, text: f, selected: f === mineFilter()})));
    minePickRow.hidden = setup.filters.length < 2;
  }
  async function refreshMine() {
    setup = labSetup(meta);
    drawMineCard();
    if (!setup.filters.length) { mineRun = null; mineKey = ''; draw(); return; }
    const ask = {lamp: lampOf(setup), minutes: setup.minutes, filters: [mineFilter()], par: setup.par}, key = JSON.stringify(ask);
    if (key === mineKey && mineRun) { draw(); return; }
    mineKey = key; mineRun = null; mineLoading = true; draw();
    try {
      const data = await labRuns(ask);
      if (key === mineKey) mineRun = data.runs[0];
    } finally {
      if (key === mineKey) { mineLoading = false; draw(); }
    }
  }
  function toggle(id) {
    setPicked(picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id]);
  }
  function setPicked(next) {
    // Kept in the paper's order, so columns do not jump around as boxes are ticked.
    picked = list.map(r => r.id).filter(id => next.includes(id));
    save('scenarioPicks', picked);
    fetchPicked();
  }

  // ── Right: columns, then one chart ──
  const error = h('p', {class: 'error', role: 'alert', hidden: true});
  const table = h('div', {class: 'table-wrap'}), summary = h('div', {class: 'summary'}, table);
  const exportBar = h('div', {class: 'export'}, h('span', null, icon('download'), 'Export:'),
    h('button', {type: 'button', class: 'quiet', onclick: exportSummary}, icon('table'), 'Summary CSV'));
  const metrics = CURVES.filter(([id]) => id !== 'cells');
  const charts = Object.fromEntries(metrics.map(([id, , mark, o]) =>
    [id, lineChart({xLabel: 'Time (hours)', xUnit: 'hours', xTicks: hourTicks, ...o, icon: mark, height: 300, key: true})]));
  const tabs = segmented('Chart', metrics.map(([id, name, mark]) => [id, [icon(mark), name]]), metric,
    v => { metric = v; save('compareMetric', metric); draw(); }, 'tabs');
  const chartHost = h('div', null, Object.values(charts));
  const note = h('p', {class: 'hint scen-note'});
  const empty = h('p', {class: 'empty', text: 'Tick at least two scenarios to compare them side by side.'});
  const results = h('section', {class: 'results compare', 'aria-label': 'Comparison'}, error, empty, summary, exportBar, tabs, note, chartHost);
  const fail = e => { if (e.name !== 'AbortError') { error.textContent = e.message; error.hidden = false; } };

  // Only the ticked scenarios are fetched, and a run already made on either page is not fetched again.
  async function fetchPicked() {
    const wanted = picked.map(id => byId[id]).filter(r => !runs.has(r.id) && !loading.has(r.id));
    wanted.forEach(r => loading.add(r.id));
    draw();
    await Promise.all(wanted.map(async r => {
      try {
        const data = await labRuns({lamp: r.lamp, minutes: r.minutes, filters: r.lamp > 0 ? [r.filter] : []});
        runs.set(r.id, r.lamp > 0 ? data.runs[0] : data.control);
        error.hidden = true;
      } catch (e) { fail(e); }
      finally { loading.delete(r.id); }
    }));
    if (wanted.length) draw();
  }

  const shownRows = () => [...(setup.filters.length && mine.on ? [mineRow()] : []), ...picked.map(id => ({...byId[id], run: runs.get(id), busy: loading.has(id)}))];

  function draw() {
    for (const [id, box] of Object.entries(boxes)) box.checked = picked.includes(id);
    hint.textContent = `${picked.length} of ${list.length} picked`;
    mineBox.checked = setup.filters.length > 0 && mine.on;
    const rows = shownRows(), loaded = rows.filter(r => r.run);
    results.classList.toggle('busy', rows.some(r => r.busy));
    const enough = rows.length >= 2;
    empty.hidden = enough;
    for (const node of [summary, exportBar, tabs, note, chartHost]) node.hidden = !enough;
    if (!enough) return;

    // A column still loading shows its heading at once and its numbers when they arrive.
    table.replaceChildren(h('table', {class: 'compare-table' + (rows.length > 5 ? ' many' : '')},
      h('thead', null, h('tr', null, h('th', {scope: 'col'}, h('span', {class: 'sr', text: 'Quantity'})),
        rows.map(r => h('th', {scope: 'col', 'aria-busy': r.busy ? 'true' : null}, h('div', {class: 'col-head'},
          h('span', null, h('small', null, swatch(r), h('span', {text: r.tag})), h('strong', {text: r.name})),
          h('button', {type: 'button', class: 'col-x', 'aria-label': `Remove ${r.tag}`, title: 'Remove from comparison', onclick: () => r.id === MINE ? (mine.on = false, save('compareMine', mine), draw()) : toggle(r.id)}, icon('x-lg'))))))),
      h('tbody', null, ROWS.map(([label, text, value]) => {
        const nums = loaded.map(value), hi = Math.max(...nums), lo = Math.min(...nums), mark = loaded.length > 1 && hi !== lo;
        return h('tr', null, h('th', {scope: 'row', text: label}),
          rows.map(r => {
            if (!r.run) return h('td', {class: 'value pending'}, r.busy ? h('span', {class: 'skeleton', role: 'img', 'aria-label': 'Loading'}) : '\u2014');
            const v = value(r);
            return h('td', {class: 'value'}, text(r),
              mark && v === hi ? h('span', {class: 'rank', title: 'Highest in this row'}, icon('arrow-up-short')) : null,
              mark && v === lo ? h('span', {class: 'rank', title: 'Lowest in this row'}, icon('arrow-down-short')) : null);
          }));
      })),
      h('caption', null, icon('arrow-up-short'), 'highest', icon('arrow-down-short'), 'lowest in each row')));

    const series = chartSeries(loaded, metric);
    note.textContent = series.some(line => line.marker) ? 'Runs that differ only in exposure time follow the same curve, so the shorter ones are shown as points on the longest.' : '';
    for (const [id, chart] of Object.entries(charts)) {
      chart.hidden = id !== metric;
      if (id === metric) chart.update(series);
    }
  }

  function exportSummary() {
    const rows = shownRows().filter(r => r.run);
    if (!rows.length) return toast('Tick at least two scenarios to compare them side by side.', true);
    csv(fileName(['uvb_scenarios'], 'csv'), [['scenario', 'in_paper', 'filter', ...SUMMARY_COLUMNS],
      ...rows.map(r => [r.label, r.id === MINE ? '' : r.inPaper ? 'yes' : 'no', r.lamp > 0 ? r.filter : 'none (control)', ...summaryRow(r.run, r.lamp, r.minutes)])]);
  }

  const root = h('div', {class: 'split'},
    h('h1', {class: 'sr', text: 'Compare Scenarios'}),
    h('aside', {class: 'settings', 'aria-label': 'Scenarios to compare'},
      h('section', null, h('h2', {class: 'wrap'}, icon('layout-split'), 'The Paper\u2019s Ten Runs (Table 4)'),
        h('div', {class: 'mine-wrap'}, mineCard, minePickRow), pickAll,
        group('Table 4 of the paper', list.filter(r => r.inPaper)), group('Not in the paper', list.filter(r => !r.inPaper)),
        h('p', {class: 'hint', text: 'Scenario 1 has the conditions of Elsayed et al. (2015): 0.9 W/m\u00b2 through a WG280 cut-off filter for 16 h. The figures are shown as the paper prints them.'}))),
    results);
  drawMineCard();
  // Opening the page again picks up any change made on the Experiment page.
  root.onshow = () => { refreshMine().catch(fail); };
  fetchPicked();
  return root;
}
