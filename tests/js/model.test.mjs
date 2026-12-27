// The JavaScript model against the Python model's values and the paper's printed table.
// Run from the project folder:  node --test tests/js/
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {integrate, createModel, printed} from '../../site/static/js/model.js';

const read = path => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
const doc = read('site/static/params.json');
const golden = read('tests/golden.json');
const paper = read('tests/paper_tables.json');
const model = createModel(doc.params);
const STATE = ['P', 'D', 'B', 'C_prot', 'C_lip', 'C_carb'];
const run = input => model.runExposure({wavelengthNm: input.wavelength_nm, uvbWm2: input.uvb_w_m2, hours: input.hours, parUmol: input.par_umol});

// Within 1e-6 relative for values above 0.001, within 1e-9 absolute below.
function close(got, want, label) {
  const limit = Math.abs(want) > 1e-3 ? 1e-6 * Math.abs(want) : 1e-9;
  assert.ok(Math.abs(got - want) <= limit, `${label}: got ${got}, want ${want}`);
}

test('the solver follows an exact solution and returns the samples asked for', () => {
  const {t, y} = integrate((state, out) => { out[0] = -state[0]; out[1] = 1; }, [1, 0], 2, {sampleEvery: 0.5});
  assert.deepEqual(t, [0, 0.5, 1, 1.5, 2]);
  t.forEach((time, i) => {
    assert.ok(Math.abs(y[i][0] - Math.exp(-time)) < 1e-8, `exp at ${time}`);
    assert.ok(Math.abs(y[i][1] - time) < 1e-12, `line at ${time}`);
  });
});

test('golden: every setting ends where the Python model ends', () => {
  assert.ok(golden.length >= 50);
  for (const {input, output, after_one_minute: early} of golden) {
    const result = run(input), label = JSON.stringify(input);
    const last = result.t.length - 1;
    assert.equal(last, Math.max(Math.round(input.hours * 60), 1), `${label}: one sample per minute`);
    close(result.t[last], input.hours, `${label} end time`);
    STATE.forEach((name, i) => {
      close(result[name][last], output[i], `${label} ${name}`);
      close(result[name][1], early[i], `${label} ${name} after one minute`);
    });
  }
});

test('table 4 as printed: the ten scenarios format to the paper\u2019s strings', () => {
  const kinds = {psii_inhibition: 'psii', dna_damage: 'dna', protein_change: 'change', lipid_change: 'change', carb_change: 'change'};
  // Sorted, because JavaScript lists an object's number-like keys first.
  assert.deepEqual(doc.scenarios.map(s => s.id).sort(), Object.keys(paper.table4).sort());
  for (const scenario of doc.scenarios) {
    const summary = model.summary(run(scenario));
    const got = paper.table4_columns.map(key => printed(summary[key], kinds[key]));
    assert.deepEqual(got, paper.table4[scenario.id], `run ${scenario.id}`);
  }
});

test('printed rounds once and follows the table\u2019s style', () => {
  assert.equal(printed(2436.5127, 'change'), '+2437');
  assert.equal(printed(-99.98, 'change'), '\u2212100');
  assert.equal(printed(-99.56, 'change'), '\u221299.6');
  assert.equal(printed(27.83, 'change'), '+27.8');
  assert.equal(printed(0.0708, 'dna'), '<0.1');
  assert.equal(printed(0, 'dna'), '0.0');
  assert.equal(printed(99.0217, 'psii'), '99.0');
});

test('summary has the keys the pages read', () => {
  const summary = model.summary(run(doc.scenarios[0]));
  assert.deepEqual(Object.keys(summary), ['psii_inhibition', 'final_psii', 'dna_damage', 'biomass_change', 'protein_change',
    'lipid_change', 'carb_change', 'final_biomass', 'final_protein', 'final_lipid', 'final_carb']);
});

test('the weighting function has the step at 290 nm', () => {
  close(model.bwf(280) / model.bwf(289.999), 10 ** (0.07 * 9.999), 'below the step');
  close(model.bwf(289.999) / model.bwf(290), 100 * 10 ** (0.07 * 0.001), 'across the step');
});

test('stiffest setting is quick', () => {
  const started = performance.now();
  const result = model.runExposure({wavelengthNm: 280, uvbWm2: 100, hours: 72, parUmol: 2000});
  const took = performance.now() - started;
  assert.equal(result.t.length, 72 * 60 + 1);
  assert.ok(took < 500, `took ${took.toFixed(0)} ms`);
});
