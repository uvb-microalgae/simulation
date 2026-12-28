# Thesis data

These values come from the Ph.D. thesis of Ayman A. El-Sayed (Cairo University, 2007): FT-IR measurements on *Chlorella kessleri* after 15, 30 and 60 minutes of exposure through each filter. They are not covered by the MIT licence of the code; ask him before reusing them.

A blank cell means the thesis has no reading there.

## `thesis_ftir_raw_data.csv`

One row per sample. `Sample` is `Control`, or a filter and an exposure time, such as `IF280-15min` for 15 minutes through the 280 nm interference filter; `TR` is total radiation. The names and the column headings are spelled as in the thesis spreadsheet (`Dark -15min` with its space, `Nucliec acidPo2`, `Amid`), because the site reads the columns by those names.

The seven band columns hold the absorbance in each band, with its range in cm⁻¹ in the heading. Each ratio column is one band divided by Amide A, as the spreadsheet computed it:

| Column | Band over Amide A |
| --- | --- |
| `Ratio(1)` | Amide I |
| `Ratio(2)` | Amide II |
| `Ratio (3)` | Carbohydrates |
| `Ratio (4)` | Nucleic acid |
| `Ratio (5)` | Lipid |
| `Ratio (6)` | Phospholipid |

A ratio is blank where its band or Amide A is blank. The spreadsheet had written 0.0 in those 77 cells, because it divides an empty cell as zero; they were made blank on 28 December 2026. `IF310-15min` has no Amide A reading, so none of its ratios exist, and `IF420-30min` has no readings at all.

## `thesis_calibration_targets.csv`

Protein, lipid and carbohydrate for each interference filter and time, relative to the control. `Wavelength` is the filter's wavelength in nm and `Time` the exposure in minutes. Each value is the sample's band divided by the control's: Amide I for `Protein_Rel`, Lipid for `Lipid_Rel` and Carbohydrates for `Carb_Rel`. `paper/reproduce.py` fits the model to the 21 values at 60 minutes and holds out the 37 values at 15 and 30 minutes.

## `real_ftir_spectra.json`

The measured spectra drawn on the Measured data tab. `wavenumbers` lists 534 points from 400.16 to 3997.71 cm⁻¹, and `spectra` maps each of 28 sample names (the control and 27 exposed samples) to its 534 absorbance values at those points.
