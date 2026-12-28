"""The code is under the MIT licence; the thesis values are not, until their author decides."""
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def readme_licence_section():
    readme = (ROOT / 'README.md').read_text(encoding='utf-8')
    return readme.split('## Licence', 1)[1].split('\n## ', 1)[0]


class LicenceTest(unittest.TestCase):
    def test_the_code_is_under_the_mit_licence(self):
        text = (ROOT / 'LICENSE').read_text(encoding='utf-8')
        self.assertTrue(text.startswith('MIT License\n'))
        self.assertIn('Copyright (c) 2026 Sohaib Mohamed and Youssef Ramadan', text)
        self.assertIn('Permission is hereby granted, free of charge', text)

    def test_the_citation_file_names_the_licence(self):
        self.assertRegex((ROOT / 'CITATION.cff').read_text(encoding='utf-8'), r'(?m)^license: MIT$')

    def test_the_readme_keeps_the_thesis_values_out_of_the_code_licence(self):
        section = readme_licence_section()
        self.assertIn('MIT', section)
        self.assertIn('`site/data/`', section)
        self.assertIn('not covered by that licence', section)
        self.assertNotIn('before the repository is made public', section)


if __name__ == '__main__':
    unittest.main()
