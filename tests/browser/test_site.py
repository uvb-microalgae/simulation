"""The site in a real browser. Run from the project folder:

    python -m unittest tests.browser.test_site -v

It serves site/ on a local port, under a sub-path as GitHub Pages does, unless SITE_URL names a
deployed copy to test instead. Needs Playwright:  pip install playwright && playwright install chromium
"""
import functools
import http.server
import json
import os
import threading
import time
import unittest
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SUB_PATH = '/some/sub-path/'
MINUS = '\u2212'

with open(os.path.join(ROOT, 'tests', 'paper_tables.json'), encoding='utf-8') as _f:
    PAPER = json.load(_f)


class _SubPathHandler(http.server.SimpleHTTPRequestHandler):
    """Serves the folder only under SUB_PATH, so a path that starts at the host's root is not found."""

    def translate_path(self, path):
        if not path.startswith(SUB_PATH):
            return os.path.join(self.directory, 'no-such-file-outside-the-sub-path')
        return super().translate_path('/' + path[len(SUB_PATH):])

    def log_message(self, *args):
        pass


def setUpModule():
    global server, base, playwright, browser
    server = None
    base = os.environ.get('SITE_URL')
    if not base:
        handler = functools.partial(_SubPathHandler, directory=os.path.join(ROOT, 'site'))
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_address[1]}{SUB_PATH}'
    if not base.endswith('/'):
        base += '/'
    playwright = sync_playwright().start()
    browser = playwright.chromium.launch()


def tearDownModule():
    browser.close()
    playwright.stop()
    if server:
        server.shutdown()


class Site(unittest.TestCase):
    def setUp(self):
        # A new context each time: the pages remember settings in the browser's storage.
        self.context = browser.new_context(viewport={'width': 1440, 'height': 900})
        self.page = self.context.new_page()
        self.requests, self.problems = [], []
        self.page.on('request', lambda request: self.requests.append(request.url))
        self.page.on('console', lambda message: self.problems.append(message.text) if message.type == 'error' else None)
        self.page.on('pageerror', lambda error: self.problems.append(str(error)))
        self.page.on('requestfailed', lambda request: self.problems.append(f'failed: {request.url}'))

    def tearDown(self):
        self.context.close()

    def open(self, name):
        self.page.goto(base + '#' + name)
        self.page.wait_for_selector('#view > div:not([hidden])')

    def number_box(self, label):
        return self.page.locator(f'input[type=number][aria-label="{label}"]')

    def scenario_columns(self):
        """The Scenarios table as {column tag: {row label: cell text}}, once no column is still loading."""
        self.page.wait_for_selector('table.compare-table')
        self.page.wait_for_function("!document.querySelector('table.compare-table .pending')")
        return self.page.evaluate('''() => {
            const table = document.querySelector('table.compare-table');
            const heads = [...table.querySelectorAll('thead th')].slice(1).map(th => th.querySelector('small').textContent.trim());
            const out = Object.fromEntries(heads.map(tag => [tag, {}]));
            for (const row of table.querySelectorAll('tbody tr')) {
                const label = row.querySelector('th').textContent.trim();
                [...row.querySelectorAll('td')].forEach((cell, i) => { out[heads[i]][label] = cell.firstChild.textContent.trim(); });
            }
            return out;
        }''')

    def experiment_rows(self):
        """The Experiment page's overview table as {filter: {column heading: cell text}}."""
        self.page.wait_for_selector('table.outcomes')
        return self.page.evaluate('''() => {
            const table = document.querySelector('table.outcomes');
            const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
            return Object.fromEntries([...table.querySelectorAll('tbody tr')].map(row => {
                const cells = [...row.children].map(cell => cell.textContent.trim());
                return [cells[0], Object.fromEntries(heads.map((head, i) => [head, cells[i]]))];
            }));
        }''')

    def test_scenario_1(self):
        self.open('scenarios')
        column = self.scenario_columns()['Scenario 1']
        self.assertEqual(column['PSII inhibition'], '99.0%')
        self.assertEqual(column['DNA damage (units)'], '891.5')
        self.assertEqual(column['Lipid'], MINUS + '100%')

    def test_all_ten_scenarios(self):
        self.open('scenarios')
        columns = self.scenario_columns()
        rows = ('PSII inhibition', 'DNA damage (units)', 'Protein', 'Lipid', 'Carbohydrate')
        self.assertEqual(sum(tag.startswith('Scenario ') for tag in columns), 10)
        for run_id, printed in PAPER['table4'].items():
            got = [columns[f'Scenario {run_id}'][row].rstrip('%') for row in rows]
            self.assertEqual(got, printed, f'scenario {run_id}')

    def test_visible_light_control(self):
        self.open('experiment')
        dark = float(self.experiment_rows()['WG-280nm']['DNA damage (units)'])
        self.assertAlmostEqual(dark, 891.4957, places=3)
        self.number_box('Visible Light, \u00b5mol/m\u00b2/s').fill('100')
        self.page.wait_for_function("document.querySelector('.about').textContent.includes('visible light 100')")
        lit = float(self.experiment_rows()['WG-280nm']['DNA damage (units)'])
        self.assertGreater(lit, 0.17)
        self.assertLess(lit, 0.19)

    def test_no_outside_requests(self):
        for name in ('experiment', 'scenarios', 'measured', 'sources'):
            self.open(name)
        self.page.wait_for_load_state('networkidle')
        self.assertGreater(len(self.requests), 10)
        origin = '{0.scheme}://{0.netloc}'.format(urlsplit(base))
        for url in self.requests:
            if url.startswith('data:') or url.startswith('blob:'):
                continue
            self.assertTrue(url.startswith(base), f'{url} is outside {base}')
            path = url[len(origin):]
            self.assertNotIn('/api/', path, url)
            self.assertNotIn('/login', path, url)

    def test_a_lamp_value_out_of_range_is_refused(self):
        self.open('experiment')
        before = self.experiment_rows()
        box = self.number_box('Lamp Power, W/m\u00b2')
        box.fill('101')
        self.assertEqual(box.get_attribute('aria-invalid'), 'true')
        note = self.page.locator('label.field', has=box).locator('.field-note')
        self.assertEqual(note.text_content(), 'Enter 0 to 100')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.experiment_rows(), before)   # the last valid results stay

    def test_stiff_run_is_quick(self):
        self.open('experiment')
        self.experiment_rows()
        self.number_box('Exposure Time, hours').fill('72')
        self.page.wait_for_function("document.querySelector('.about').textContent.includes('4320 min')")
        started = time.perf_counter()
        self.number_box('Lamp Power, W/m\u00b2').fill('100')
        self.page.wait_for_function("document.querySelector('.about').textContent.includes('100.00 W/m')", timeout=2000)
        self.assertLess(time.perf_counter() - started, 2.0)
        self.assertEqual(self.experiment_rows()['WG-280nm']['UV-B (W/m\u00b2)'], '100.0000')

    def test_measured_data_page(self):
        self.open('measured')
        self.page.wait_for_selector('table.heat tbody tr')
        self.assertEqual(self.page.locator('table.heat tbody tr').count(), 16)
        self.assertEqual(self.page.locator('table.heat button').count(), 27)   # 27 exposed conditions have a full spectrum; the control is always drawn
        self.page.get_by_role('button', name='All 28').click()
        self.page.wait_for_function("document.body.textContent.includes('(28 conditions)')")

    def test_model_page_shows_the_papers_values(self):
        self.open('sources')
        text = self.page.locator('.docs').text_content()
        for expected in ('c = 4.56', '0.266, 0.315, 0.239', '0.389, 0.0988, 0.334', 'Photon conversion factor', '0.005, 0, 0.002', 'f(\u03bb) = 1 below 290 nm, 0.01 at 290 nm and above',
                         'Simulation version 1.0.0', 'How to cite', '[14] Cullen, J. J., & Neale, P. J. (1994)'):
            self.assertIn(expected, text)
        self.assertEqual(self.page.locator('#filterRows tr').count(), 8)
        self.assertEqual(self.page.locator('#filterRows tr').first.text_content(), 'IF-280nmInterference filter280 nm281.310.317.9')
        nav = self.page.locator('header nav').text_content()
        self.assertNotIn('Growth', nav)
        self.assertEqual(self.page.get_by_text('Sign out').count(), 0)

    def test_lab_photos_are_not_on_the_page(self):
        # The laboratory photos wait for the first author's permission to publish them.
        self.open('sources')
        self.page.locator('.docs').scroll_into_view_if_needed()
        self.assertEqual(self.page.locator('img[src*="photos/"]').count(), 0)
        self.assertNotIn('Laboratory setup', self.page.locator('body').text_content())
        self.assertEqual([url for url in self.requests if 'photos/' in url], [])

    def test_simulated_spectra_are_labelled(self):
        self.open('experiment')
        self.experiment_rows()
        self.page.get_by_role('button', name='Simulated FT-IR').click()
        self.page.wait_for_function("document.body.textContent.includes('Simulated FT-IR Spectra, Final State (illustration)')")
        self.assertIn('not a measurement and not a result of the paper', self.page.locator('.panel').text_content())
        self.assertNotIn('Predicted', self.page.locator('body').text_content())

    def test_dna_damage_is_in_the_papers_units(self):
        # The manuscript gives D in arbitrary units; it names CPDs only as a measurement for later work.
        self.open('experiment')
        self.experiment_rows()
        self.page.get_by_role('button', name='Simulation').click()
        self.page.wait_for_function("document.body.textContent.includes('DNA Damage Accumulation')")
        text = self.page.locator('.panel').text_content()
        self.assertIn('DNA damage (units)', text)
        self.assertNotIn('CPD', text)
        self.assertNotIn('pyrimidine', text)

    def test_table_labels_fit(self):
        self.open('scenarios')
        self.scenario_columns()
        cut_off = self.page.evaluate('''() => [...document.querySelectorAll('table.compare-table tbody th')]
            .filter(th => th.scrollWidth > th.clientWidth).map(th => th.textContent.trim())''')
        self.assertEqual(cut_off, [], 'row labels wider than their column')
        self.open('sources')
        self.page.wait_for_selector('#filterRows tr')
        wrapped = self.page.evaluate('''() => [...document.querySelectorAll('#filterRows td:first-child')].filter(td => {
            const range = document.createRange();
            range.selectNodeContents(td);
            return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1;
        }).map(td => td.textContent.trim())''')
        self.assertEqual(wrapped, [], 'filter names broken over two lines')

    def test_no_console_errors(self):
        for name in ('experiment', 'scenarios', 'measured', 'sources'):
            self.open(name)
        self.page.get_by_role('link', name='Experiment').first.click()
        for tab in ('Simulation', 'Simulated FT-IR', 'Simulated Mass Spectrum', 'Report'):
            self.page.get_by_role('button', name=tab).click()
        self.page.wait_for_load_state('networkidle')
        self.assertEqual(self.problems, [])


if __name__ == '__main__':
    unittest.main()
