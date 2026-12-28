"""The GitHub workflows: every action pinned to a commit, the site published only from the public repository, and nothing sent to the retired Hugging Face Space."""
import re
import unittest
from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parent.parent / '.github' / 'workflows'
USES = re.compile(r'^\s*(?:-\s+)?uses:\s*(\S+)', re.M)


class Workflows(unittest.TestCase):
    def test_every_action_is_pinned_to_a_commit(self):
        # A tag can be moved to different code; a commit cannot.
        files = sorted(WORKFLOWS.glob('*.yml'))
        self.assertTrue(files)
        for path in files:
            for action in USES.findall(path.read_text(encoding='utf-8')):
                with self.subTest(workflow=path.name, action=action):
                    self.assertRegex(action, r'^[\w.-]+/[\w.-]+@[0-9a-f]{40}$')

    def test_no_workflow_copies_the_repository_to_hugging_face(self):
        # The site is on GitHub Pages; the old Space is private and its sign-in belonged to the deleted repository.
        for path in sorted(WORKFLOWS.glob('*.yml')):
            with self.subTest(workflow=path.name):
                self.assertNotIn('huggingface', path.read_text(encoding='utf-8').lower())

    def test_site_is_published_only_from_the_public_repository(self):
        # Pages cannot serve a private repository on the free plan, so a push to main here would fail the deploy.
        text = (WORKFLOWS / 'pages.yml').read_text(encoding='utf-8')
        deploy = text.split('\n  deploy:\n', 1)[1]
        condition = re.search(r'^    if: (.+)$', deploy, re.M).group(1)
        self.assertIn("github.repository == 'uvb-microalgae/simulation'", condition)
        self.assertIn("github.ref == 'refs/heads/main'", condition)


if __name__ == '__main__':
    unittest.main()
