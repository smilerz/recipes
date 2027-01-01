"""Files a test run writes are not kept in git.

pytest-html and the JUnit writer leave `pytest.xml`, `tests.html` and their `assets/style.css` under a `docs/reports` or `docs/tests`
folder. They were committed once by mistake (ten of them, from old runs), went stale at once and made every diff of them noise.
A tracked file like that fails here until it is removed from git (`git rm`); the `docs/reports` folders stay in .gitignore.
"""
import pathlib
import re
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[3]
GENERATED = re.compile(r'(^|/)docs/(reports|tests)/|(^|/)(pytest\.xml|tests\.html)$')


def generated_files(listing: str) -> list:
    return [line for line in listing.splitlines() if GENERATED.search(line)]


def test_detector_finds_reports_a_test_run_writes_and_ignores_other_files():
    listing = '\n'.join([
        'docs/tests/pytest.xml',
        'cookbook/tests/api/docs/reports/tests/tests.html',
        'cookbook/tests/docs/reports/tests/assets/style.css',
        'pytest.xml',
        'docs/design/overview.md',
        'cookbook/tests/api/test_api_recipe.py',
        'cookbook/static/docs/tests-help.html',
    ])
    assert generated_files(listing) == [
        'docs/tests/pytest.xml',
        'cookbook/tests/api/docs/reports/tests/tests.html',
        'cookbook/tests/docs/reports/tests/assets/style.css',
        'pytest.xml',
    ]


def test_no_file_a_test_run_writes_is_tracked_in_git():
    if shutil.which('git') is None or not (ROOT / '.git').exists():
        pytest.skip('not a git checkout')
    listing = subprocess.run(['git', 'ls-files'], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    assert generated_files(listing) == [], 'generated test reports are tracked in git; remove them with `git rm`'
