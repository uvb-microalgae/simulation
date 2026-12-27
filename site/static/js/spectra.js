// Simulated FT-IR and mass spectra: fixed Gaussian peaks scaled by the protein, lipid and carbohydrate levels.
// The same sums as uvbmodel/spectra.py; the peaks come from params.json. They are an illustration, not a measurement.

// spec: the "spectra" object of params.json.
export function createSpectra(spec) {
  // The simulated spectrum of one kind ('ftir' or 'mass') for a composition: {x, y}.
  function spectrum(kind, prot, lip, carb) {
    const s = spec[kind];
    if (!s) throw new Error(`Unknown spectrum: ${kind}`);
    const step = (s.to - s.from) / (s.points - 1);
    const x = Array.from({length: s.points}, (_, i) => i === s.points - 1 ? s.to : s.from + i * step);
    const y = new Array(s.points).fill(s.baseline);
    for (const [name, level] of [['prot', prot], ['lip', lip], ['carb', carb]]) {
      for (const [centre, height, width] of s.peaks[name]) {
        for (let i = 0; i < s.points; i++) y[i] += level * height * Math.exp(-((x[i] - centre) ** 2) / (2 * width ** 2));
      }
    }
    return {x, y};
  }
  return {spectrum};
}
