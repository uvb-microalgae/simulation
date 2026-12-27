// What the pages ask for, answered in the browser. Ported from the server's tests (tests/test_app.py),
// without the sign-in tests: there is no server and no sign-in any more.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createApi} from '../../site/static/js/api.js';

const root = new URL('../../', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const doc = read('site/static/params.json');
const paper = read('tests/paper_tables.json');
// The site's files are served from site/; until the data moves there it is read from the project folder.
const loadText = path => readFile(new URL((existsSync(new URL('site/' + path, root)) ? 'site/' : '') + path, root), 'utf8');
const {call} = createApi({params: doc, loadText});
const post = body => call('/api/experiment', body);
const refused = async (body, message) => assert.rejects(post(body), error => {
  assert.equal(error.message, message, JSON.stringify(body));
  return true;
});

test('meta has limits and version', async () => {
  const meta = await call('/api/experiment/meta');
  assert.equal(meta.max_lamp_irradiance, 100);
  assert.equal(meta.max_exposure_minutes, 72 * 60);
  assert.equal(meta.max_par_umol, 2000);
  assert.equal(meta.version, doc.version);
  assert.deepEqual(Object.keys(meta.filters), ['IF-280nm', 'IF-290nm', 'IF-300nm', 'IF-310nm', 'IF-320nm', 'IF-400nm', 'IF-420nm', 'WG-280nm']);
  assert.equal(meta.filters['IF-290nm'].wavelength, 290);
  for (const filter of Object.values(meta.filters)) assert.ok(!('transmission' in filter), 'no filter factor');
  assert.equal(meta.params.c_conv, 4.56);
});

test('one filter and the control', async () => {
  const data = await post({filters: ['WG-280nm'], lamp_power: 0.9, exposure_minutes: 960, spectra: false});
  assert.deepEqual(data.runs.map(r => r.filter), ['WG-280nm']);
  assert.equal(data.control.filter, 'Control (no UV)');
  const run = data.runs[0];
  assert.equal(run.effective_power, 0.9);            // the lamp setting is the irradiance at the sample
  assert.equal(run.dose, 0.9 * 960 * 60);
  assert.equal(run.filter_info.wavelength, 280);
  assert.ok(!('ftir' in run) && !('mass_spec' in run));
  assert.equal(data.control.dose, 0);
  assert.equal(data.par_umol, 0);
  for (const key of ['psii_inhibition', 'dna_damage', 'biomass_change', 'protein_change', 'lipid_change', 'carb_change'])
    assert.ok(Number.isFinite(run.summary[key]), key);
});

test('spectra on request', async () => {
  const run = (await post({filters: ['IF-290nm'], lamp_power: 0.9, exposure_minutes: 60})).runs[0];
  assert.equal(run.ftir.wavenumbers.length, 1000);
  assert.equal(run.ftir.final.length, 1000);
  assert.equal(run.mass_spec.m_z.length, 200);
  assert.equal(run.mass_spec.final.length, 200);
  run.ftir.difference.forEach((d, i) => assert.ok(Math.abs(d - (run.ftir.final[i] - run.ftir.initial[i])) < 1e-12));
});

test('control is the same for every lamp', async () => {
  const weak = (await post({filters: ['IF-290nm'], lamp_power: 0.5, exposure_minutes: 240, spectra: false})).control;
  const strong = (await post({filters: ['IF-290nm'], lamp_power: 50, exposure_minutes: 240, spectra: false})).control;
  assert.deepEqual(weak.simulation, strong.simulation);
  assert.deepEqual(weak.summary, strong.summary);
});

test('wattage mode divides by area', async () => {
  const data = await post({filters: ['WG-280nm'], lamp_mode: 'wattage', lamp_watts: 0.009, illum_area_m2: 0.01, exposure_minutes: 60, spectra: false});
  assert.ok(Math.abs(data.lamp_irradiance - 0.9) < 1e-12);
});

test('duplicate filters run once', async () => {
  const data = await post({filters: ['IF-290nm', 'IF-290nm', 'IF-300nm'], lamp_power: 0.9, exposure_minutes: 60, spectra: false});
  assert.deepEqual(data.runs.map(r => r.filter), ['IF-290nm', 'IF-300nm']);
});

test('bad settings are refused with today\u2019s sentences', async () => {
  const lamp = 'Lamp irradiance must be between 0 and 100 W/m\u00b2', time = 'Exposure must be between 0 and 72 hours';
  await refused({filters: ['IF-290nm'], lamp_power: 100.5, exposure_minutes: 60}, lamp);
  await refused({filters: ['IF-290nm'], lamp_power: -1, exposure_minutes: 60}, lamp);
  await refused({filters: ['IF-290nm'], lamp_power: NaN, exposure_minutes: 60}, lamp);
  await refused({filters: ['IF-290nm'], lamp_power: 'lots', exposure_minutes: 60}, lamp);
  await refused({filters: ['IF-290nm'], lamp_mode: 'wattage', lamp_watts: 200, illum_area_m2: 0.1, exposure_minutes: 60}, lamp);
  await refused({filters: ['IF-290nm'], lamp_mode: 'wattage', lamp_watts: 1, illum_area_m2: 0, exposure_minutes: 60}, 'Illuminated area must be greater than 0');
  await refused({filters: ['IF-290nm'], lamp_power: 0.9, exposure_minutes: 72 * 60 + 1}, time);
  await refused({filters: ['IF-290nm'], lamp_power: 0.9, exposure_minutes: -5}, time);
  await refused({filters: ['nope'], lamp_power: 0.9, exposure_minutes: 60}, "Unknown filter(s): ['nope']");
  await refused({filters: 'IF-290nm', lamp_power: 0.9, exposure_minutes: 60}, 'filters must be a list of filter names');
  await refused({filters: ['IF-290nm'], lamp_power: 0.9, exposure_minutes: 60, par_umol: 2001}, 'Visible light must be between 0 and 2000 \u00b5mol/m\u00b2/s');
  await refused({filters: ['IF-290nm'], lamp_power: 0.9, exposure_minutes: 60, par_umol: -1}, 'Visible light must be between 0 and 2000 \u00b5mol/m\u00b2/s');
  await refused([1, 2], 'Send the experiment settings as a JSON object');
  await refused('x', 'Send the experiment settings as a JSON object');
  await assert.rejects(call('/api/nothing'), /Unknown request/);
});

test('standard run matches Table 4', async () => {
  const run = (await post({filters: ['WG-280nm'], lamp_power: 0.9, exposure_minutes: 960, spectra: false})).runs[0];
  assert.equal(run.summary.psii_inhibition, 99.02);
  assert.equal(run.summary.dna_damage, 891.4957);
  assert.deepEqual(run.printed, {psii_inhibition: '99.0', dna_damage: '891.5', protein_change: '\u2212100', lipid_change: '\u2212100', carb_change: '\u2212100'});
});

test('every scenario, run the way the Scenarios page runs it, gives Table 4 as printed', async () => {
  const {scenarios, filters} = await call('/api/experiment/meta');
  assert.deepEqual(scenarios.map(s => s.id), ['1', '2', '3', '4', '5', '6a', '6b', '6c', '6d', '7']);
  assert.ok(scenarios.every(s => s.in_paper));
  for (const s of scenarios) {
    assert.match(s.label, /^Scenario \w+: .+ \(.+\)$/, s.label);
    if (s.lamp_power > 0) assert.ok(filters[s.filter], `${s.id}: ${s.filter}`);
    const data = await post({lamp_power: s.lamp_power, exposure_minutes: s.exposure_minutes, filters: [s.lamp_power > 0 ? s.filter : 'WG-280nm'], spectra: false});
    const run = s.lamp_power > 0 ? data.runs[0] : data.control;
    assert.deepEqual(paper.table4_columns.map(key => run.printed[key]), paper.table4[s.id], `scenario ${s.id}`);
  }
});

test('visible light 100 gives DNA damage between 0.17 and 0.19', async () => {
  const data = await post({filters: ['WG-280nm'], lamp_power: 0.9, exposure_minutes: 960, par_umol: 100, spectra: false});
  assert.equal(data.par_umol, 100);
  assert.ok(data.runs[0].summary.dna_damage > 0.17 && data.runs[0].summary.dna_damage < 0.19, String(data.runs[0].summary.dna_damage));
  const dark = await post({filters: ['WG-280nm'], lamp_power: 0.9, exposure_minutes: 960, spectra: false});
  assert.notDeepEqual(data.control.summary, dark.control.summary);   // the control gets the same visible light
});

test('shorter runs lie on the longer line, and every run ends at its exposure time', async () => {
  const at = async minutes => (await post({filters: ['WG-280nm'], lamp_power: 0.9, exposure_minutes: minutes, spectra: false})).runs[0].simulation;
  const short = await at(240), long = await at(960);
  assert.equal(short.t.at(-1), 4);
  assert.equal(long.t.at(-1), 16);
  assert.equal((await at(72 * 60)).t.at(-1), 72);
  assert.ok(long.t.length <= 400, `${long.t.length} points`);
  // The two grids share every third minute; there the two runs must agree, or the chart's "points on the longest line" would lie.
  let compared = 0;
  short.t.forEach((time, i) => {
    const j = long.t.findIndex(other => Math.abs(other - time) < 1e-9);
    if (j < 0) return;
    compared++;
    for (const key of ['P', 'D', 'B']) assert.ok(Math.abs(long[key][j] - short[key][i]) <= 1e-6 * Math.max(1, Math.abs(short[key][i])), `${key} at ${time} h`);
  });
  assert.ok(compared >= 80, `${compared} shared times`);
});

test('zero exposure is the unexposed start', async () => {
  const data = await post({filters: ['WG-280nm'], lamp_power: 0.9, exposure_minutes: 0, spectra: false});
  assert.equal(data.runs[0].summary.dna_damage, 0);
  assert.equal(data.runs[0].dose, 0);
});

test('a cancelled request is not answered', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(call('/api/experiment', {filters: ['WG-280nm']}, controller.signal), {name: 'AbortError'});
});

test('measured bands and spectra load', async () => {
  const {rows} = await call('/api/measured-bands');
  assert.equal(rows.length, 49);
  assert.equal(rows[0].sample, 'Control');
  assert.equal(rows[1].sample, 'Dark-15min');
  assert.deepEqual(Object.keys(rows[0].values), ['carbohydrate', 'nucleic_acid', 'amide_1', 'amide_2', 'lipid', 'amide_a', 'phospholipid']);
  assert.equal(rows[0].values.carbohydrate, 0.24);
  assert.equal(rows[1].values.nucleic_acid, null);
  const measured = await call('/api/real-ftir');
  assert.ok(Array.isArray(measured.wavenumbers) && measured.wavenumbers.length > 100);
  assert.equal(Object.keys(measured.spectra).length, 28);
});
