// The paper's model of UV-B effects on microalgae, in JavaScript.
// It is the same six equations as uvbmodel/model.py, and tests/js/model.test.mjs holds the two together.
// It holds no number of its own: every parameter comes from params.json, which the Python model writes.
// It touches no page element, so Node can import it.
// Time is in hours, UV-B irradiance in W/m² at the sample, visible light in µmol/m²/s.

const MINUS = '\u2212';

// Dormand-Prince 5(4) coefficients.
const A = [[], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9], [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656], [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]];
const E = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40];
// The stiffest setting the site allows takes about 160,000 steps; this only stops a run that cannot finish.
const MAX_STEPS = 5e6;

// Solves y' = f(y) from t = 0 to t1 with an adaptive Dormand-Prince 5(4) method. f(y, out) fills out with the derivatives.
// Returns {t, y}: the start and the end, or with sampleEvery every sample time from 0 to t1, and the state at each.
export function integrate(f, y0, t1, {rtol = 1e-9, atol = 1e-12, sampleEvery} = {}) {
  const n = y0.length;
  const count = sampleEvery ? Math.max(Math.round(t1 / sampleEvery), 1) : 1;
  const sampleAt = i => i === count ? t1 : i * (t1 / count);
  const times = [0], states = [Array.from(y0)];
  const k = Array.from({length: 7}, () => new Float64Array(n)), trial = new Float64Array(n);
  let y = Float64Array.from(y0), t = 0, next = 1, h = Math.min(1e-3, t1 / count);
  f(y, k[0]);
  for (let steps = 0; next <= count; steps++) {
    if (steps > MAX_STEPS) throw new Error('The equations could not be solved for these settings');
    const target = sampleAt(next);
    const lands = t + h >= target;   // a step never passes a sample time
    const step = lands ? target - t : h;
    for (let s = 1; s < 7; s++) {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = 0; j < s; j++) sum += A[s][j] * k[j][i];
        trial[i] = y[i] + step * sum;
      }
      f(trial, k[s]);
    }
    let error = 0;
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (let s = 0; s < 7; s++) e += E[s] * k[s][i];
      const scale = atol + rtol * Math.max(Math.abs(y[i]), Math.abs(trial[i]));
      error += (step * e / scale) ** 2;
    }
    error = Math.sqrt(error / n);
    if (!Number.isFinite(error)) throw new Error('The equations could not be solved for these settings');
    if (error <= 1) {
      t = lands ? target : t + step;
      y.set(trial);
      k[0].set(k[6]);   // the last stage is the derivative at the new point
      if (lands) { times.push(t); states.push(Array.from(y)); next++; }
    }
    // A step cut short to land on a sample time says nothing about the step the solver could take, so h only grows from it.
    const proposed = step * Math.min(5, Math.max(0.2, 0.9 * (error || 1e-10) ** -0.2));
    h = lands && error <= 1 ? Math.max(h, proposed) : proposed;
  }
  return {t: times, y: states};
}

// params: the "params" object of params.json.
export function createModel(p) {
  const components = ['prot', 'lip', 'carb'];
  const synthesis = components.map(c => p['ksyn_' + c]), uvLoss = components.map(c => p['kuv_' + c]);
  const stress = components.map(c => p['kstress_' + c]), turnover = components.map(c => p['kloss_' + c]);

  // Biological weighting function: an exponential with a step at 290 nm.
  const bwf = wavelengthNm => (wavelengthNm < p.bwf_step_nm ? 1 : p.bwf_step_factor) * 10 ** (p.bwf_a + p.bwf_b * wavelengthNm);

  // One constant exposure. Returns t and the six state arrays, sampled each minute. wavelengthNm null means no UV-B.
  function runExposure({wavelengthNm, uvbWm2, hours, parUmol = 0}) {
    const uv = uvbWm2 > 0 && wavelengthNm != null;
    const effective = uv ? uvbWm2 * bwf(wavelengthNm) : 0;
    const belowStep = uv && wavelengthNm < p.bwf_step_nm;   // UV-driven loss acts only here
    const aboveStep = uv && !belowStep;                     // stress accumulation acts only here
    const psiiDamage = p.kd_p * (parUmol + p.alpha * p.c_conv * effective);
    const dnaDamage = p.kd_d * effective, dnaRepair = p.kr_photo * parUmol + p.kr_dark;
    const derivatives = (y, out) => {
      const P = y[0], D = y[1], B = y[2];
      const growth = p.mu_max * P * Math.exp(-p.beta * D);
      out[0] = -psiiDamage * P + p.kr_p * (1 - P);
      out[1] = dnaDamage - dnaRepair * D;
      out[2] = growth * B;
      for (let i = 0; i < 3; i++) {
        const c = y[3 + i];
        out[3 + i] = synthesis[i] * growth * B - (belowStep ? uvLoss[i] * effective * c : 0) + (aboveStep ? stress[i] * B : 0) - turnover[i] * c;
      }
    };
    const minutes = Math.max(Math.round(hours * 60), 1);
    const {t, y} = integrate(derivatives, [p.p0, p.d0, p.b0, p.prot0, p.lip0, p.carb0], hours, {sampleEvery: hours / minutes});
    const column = (i, clamp) => y.map(state => clamp(state[i]));
    const positive = v => Math.max(v, 0);
    return {t, P: column(0, v => Math.min(Math.max(v, 0), 1)), D: column(1, positive), B: column(2, positive),
      C_prot: column(3, positive), C_lip: column(4, positive), C_carb: column(5, positive)};
  }

  // End-of-run figures, as the pages and the paper's Table 4 report them.
  function summary(result) {
    const last = result.t.length - 1;
    const change = key => (result[key][last] / Math.max(result[key][0], 1e-10) - 1) * 100;
    return {
      psii_inhibition: (1 - result.P[last]) * 100,
      final_psii: result.P[last],
      dna_damage: result.D[last],
      biomass_change: change('B'),
      protein_change: change('C_prot'),
      lipid_change: change('C_lip'),
      carb_change: change('C_carb'),
      final_biomass: result.B[last],
      final_protein: result.C_prot[last],
      final_lipid: result.C_lip[last],
      final_carb: result.C_carb[last],
    };
  }

  return {bwf, runExposure, summary};
}

// A figure formatted the way the paper's Table 4 prints it.
// 'psii': one decimal. 'dna': one decimal, '<0.1' for a value above 0 and below 0.1.
// 'change': signed, one decimal, and no decimal from 99.95 up.
export function printed(value, kind) {
  if (kind === 'psii') return value.toFixed(1);
  if (kind === 'dna') return value > 0 && value < 0.1 ? '<0.1' : value.toFixed(1);
  if (kind === 'change') return (value < 0 ? MINUS : '+') + Math.abs(value).toFixed(Math.abs(value) >= 99.95 ? 0 : 1);
  throw new Error(`unknown kind: ${kind}`);
}
