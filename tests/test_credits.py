"""The credit line is written twice, in the README and on the site; both give the manuscript's roles."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def site_credits():
    html = (ROOT / 'site' / 'index.html').read_text(encoding='utf-8')
    match = re.search(r'<p class="hint">(Model, thesis experiments[^<]*)</p>', html)
    return match.group(1)


def readme_credits():
    lines = (ROOT / 'README.md').read_text(encoding='utf-8').splitlines()
    start = lines.index('## Credits')
    return next(line for line in lines[start + 1:] if line.strip())


class CreditsTest(unittest.TestCase):
    def test_site_and_readme_give_the_same_credits(self):
        self.assertEqual(site_credits(), readme_credits())

    def test_credits_give_the_manuscripts_roles(self):
        credits = site_credits()
        sohaib = credits.split('Sohaib Mohamed.')[0].split('Ayman A. El-Sayed.')[1]
        youssef = credits.split('Sohaib Mohamed.')[1]
        self.assertIn('data curation', sohaib)
        self.assertIn('checking the program against the thesis data and the manuscript', sohaib)
        self.assertIn('testing', youssef)
        self.assertIn('design and construction of the website: Youssef Ramadan.', youssef)
        self.assertNotIn('interface', credits)


if __name__ == '__main__':
    unittest.main()
