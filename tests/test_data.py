"""The thesis data files: a ratio is blank where its band was not recorded, and the folder says what each file holds."""
import csv
import unittest
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'site' / 'data'
AMIDE_A = 'Amid A (3646-3026)'
# Each ratio column is one band over Amide A, as the thesis spreadsheet computed it.
RATIOS = {'Ratio(1)': 'Amid I (1690-1600)', 'Ratio(2)': 'Amid II (1575-1480)', 'Ratio (3)': 'Carbohydrates (1200-900)',
          'Ratio (4)': 'Nucliec acidPo2 (1270-1084)', 'Ratio (5)': 'Lipid (2943-2902)',
          'Ratio (6)': 'Phospholipid (1708-1760/1735)'}


def raw_rows():
    with open(DATA / 'thesis_ftir_raw_data.csv', newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


class ThesisData(unittest.TestCase):
    def test_a_ratio_is_blank_where_its_band_was_not_recorded(self):
        # A spreadsheet divides an empty cell as zero; a missing reading has no ratio, not a ratio of 0.
        for row in raw_rows():
            for ratio, band in RATIOS.items():
                if not row[band].strip() or not row[AMIDE_A].strip():
                    with self.subTest(sample=row['Sample'], ratio=ratio):
                        self.assertEqual(row[ratio].strip(), '')

    def test_every_ratio_is_its_band_over_amide_a(self):
        for row in raw_rows():
            for ratio, band in RATIOS.items():
                if row[ratio].strip():
                    with self.subTest(sample=row['Sample'], ratio=ratio):
                        self.assertAlmostEqual(float(row[ratio]), float(row[band]) / float(row[AMIDE_A]), places=9)

    def test_the_data_folder_says_what_each_file_holds(self):
        note = (DATA / 'README.md').read_text(encoding='utf-8')
        for path in sorted(DATA.iterdir()):
            if path.name != 'README.md':
                with self.subTest(file=path.name):
                    self.assertIn(f'`{path.name}`', note)
        self.assertIn('blank', note)
        self.assertIn('not covered by the MIT licence', note)


if __name__ == '__main__':
    unittest.main()
