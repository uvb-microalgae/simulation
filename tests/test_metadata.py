"""The README, the citation file and the page name the paper and the release the same way."""
import json
import os
import re
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import uvbmodel  # noqa: E402

FILES = ('README.md', 'CITATION.cff', os.path.join('site', 'index.html'))


def read(path):
    with open(os.path.join(ROOT, path), encoding='utf-8') as f:
        return f.read()


class Metadata(unittest.TestCase):
    def test_the_paper_title_is_spelled_as_the_manuscript_spells_it(self):
        for path in FILES:
            with self.subTest(path=path):
                text = read(path)
                self.assertRegex(text, r'[Cc]omputational [Mm]odelling')
                self.assertNotRegex(text, r'(?i)\bmodeling\b')

    def test_the_version_is_the_same_everywhere(self):
        version = uvbmodel.__version__
        self.assertRegex(read('CITATION.cff'), rf'(?m)^version: {re.escape(version)}$')
        self.assertEqual(json.loads(read(os.path.join('site', 'static', 'params.json')))['version'], version)
        self.assertIn(f'version {version}', read('README.md'))

    def test_the_citation_file_dates_the_release(self):
        self.assertRegex(read('CITATION.cff'), r'(?m)^date-released: "?\d{4}-\d{2}-\d{2}"?$')

    def test_the_archive_doi_is_the_same_everywhere(self):
        # The DOI is reserved on Zenodo before the release is published, so the paper can carry it from the start.
        found = re.search(r'(?m)^doi: "?(10\.5281/zenodo\.\d+)"?$', read('CITATION.cff'))
        self.assertIsNotNone(found, 'CITATION.cff has no Zenodo DOI')
        for path in ('README.md', os.path.join('site', 'index.html')):
            with self.subTest(path=path):
                text = read(path)
                self.assertIn(f'https://doi.org/{found.group(1)}', text)
                self.assertNotRegex(text, r'DOI[^.]*will be added')


if __name__ == '__main__':
    unittest.main()
