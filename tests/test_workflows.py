"""The GitHub workflows: every action pinned to a commit, the Hugging Face copy kept from breaking the Space, and the site published only from the public repository."""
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

    def test_space_copy_runs_only_by_hand_and_not_without_a_dockerfile(self):
        # The Space builds a Docker image; a copy of this repository without a Dockerfile would take it down.
        text = (WORKFLOWS / 'deploy.yml').read_text(encoding='utf-8')
        triggers = text.split('\non:', 1)[1].split('\njobs:', 1)[0]
        self.assertNotIn('push:', triggers)
        self.assertIn('test -f Dockerfile', text)
        guard = text.index('test -f Dockerfile')
        self.assertLess(guard, text.index('huggingface/hub-sync@'))

    def test_site_is_published_only_from_the_public_repository(self):
        # Pages cannot serve a private repository on the free plan, so a push to main here would fail the deploy.
        text = (WORKFLOWS / 'pages.yml').read_text(encoding='utf-8')
        deploy = text.split('\n  deploy:\n', 1)[1]
        condition = re.search(r'^    if: (.+)$', deploy, re.M).group(1)
        self.assertIn("github.repository == 'uvb-microalgae/simulation'", condition)
        self.assertIn("github.ref == 'refs/heads/main'", condition)


if __name__ == '__main__':
    unittest.main()
