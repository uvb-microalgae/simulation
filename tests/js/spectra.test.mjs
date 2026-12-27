// The simulated spectra in JavaScript against the Python module's values.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSpectra} from '../../site/static/js/spectra.js';

const read = path => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
const spectra = createSpectra(read('site/static/params.json').spectra);

test('simulated spectra equal the Python module\u2019s', () => {
  const cases = read('tests/golden_spectra.json');
  assert.equal(cases.length, 3);
  for (const {kind, input, x, y} of cases) {
    const got = spectra.spectrum(kind, ...input);
    assert.equal(got.x.length, x.length, kind);
    assert.equal(got.y.length, y.length, kind);
    x.forEach((value, i) => assert.ok(Math.abs(got.x[i] - value) <= 1e-9, `${kind} x[${i}]`));
    y.forEach((value, i) => assert.ok(Math.abs(got.y[i] - value) <= 1e-12 + 1e-12 * Math.abs(value), `${kind} y[${i}]: ${got.y[i]} against ${value}`));
  }
});

test('an unknown kind of spectrum is refused', () => {
  assert.throws(() => spectra.spectrum('raman', 0.5, 0.2, 0.3), /Unknown spectrum/);
});
