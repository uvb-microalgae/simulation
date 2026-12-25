// FT-IR bands as the thesis measured them (the column headings of data/thesis_ftir_raw_data.csv), in cm⁻¹,
// from high wavenumber to low, the way the charts read left to right. Every page takes its bands from here.
// model: the predicted spectra have peaks in this band (see FTIRGenerator in uvb_sim.py).
export const BANDS = [
  {key: 'amide_a', name: 'Amide A', from: 3646, to: 3026},
  {key: 'lipid', name: 'Lipid', from: 2943, to: 2902, model: true},
  {key: 'phospholipid', name: 'Phospholipid', from: 1760, to: 1708, model: true},
  {key: 'amide_1', name: 'Amide I', from: 1690, to: 1600, model: true},
  {key: 'amide_2', name: 'Amide II', from: 1575, to: 1480, model: true},
  {key: 'nucleic_acid', name: 'Nucleic acid', from: 1270, to: 1084},
  {key: 'carbohydrate', name: 'Carbohydrate', from: 1200, to: 900, model: true},
];

export const bandRange = band => `${band.from}\u2013${band.to}`;
export const bandByKey = key => BANDS.find(band => band.key === key);
