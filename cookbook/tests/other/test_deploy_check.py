"""`manage.py check --deploy` may only say what is listed here, each with the reason it is accepted.

A new message fails this test until it is fixed or listed with a reason; a listed message that no longer appears fails too,
so the list can only shrink. Messages are compared by id and by how many times the id is reported (the schema generator
reports every problem it finds under the same two ids), not by text, so a library upgrade rewording one does not fail it.

The check runs the real settings (not the test settings) in a subprocess. It sets the variables that change the result
(DEBUG, SECRET_KEY, ALLOWED_HOSTS) itself, and a variable that is already set is never overridden by a .env file.
"""
import collections
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path

NOT_MOUNTED = 'django-oauth-toolkit is installed but its routes are not mounted (/o/ falls through to the app), so this describes unreachable configuration; the install stays because its AccessToken model backs the API tokens, and whether to mount the routes is a roadmap decision'
DEPLOYMENT_SETS_IT = 'not set by default; the deployment sets it behind its proxy. To be turned into a default or a startup failure by the settings checks (roadmap P0 settings helper, A4)'

# id -> reason
ACCEPTED = {
    'drf_spectacular.W001': 'a serializer method field has no type hint, so its schema type defaults to string',
    'drf_spectacular.W002': 'plain APIViews without a serializer (download_file, switch_active_space), which the schema leaves out',
    'oauth2_provider.W001': NOT_MOUNTED,
    'oauth2_provider.W002': NOT_MOUNTED,
    'oauth2_provider.W003': NOT_MOUNTED,
    'oauth2_provider.W004': NOT_MOUNTED,
    'oauth2_provider.W005': NOT_MOUNTED,
    'oauth2_provider.W006': NOT_MOUNTED,
    'oauth2_provider.W007': NOT_MOUNTED,
    'oauth2_provider.W008': NOT_MOUNTED,
    'security.W004': 'SECURE_HSTS_SECONDS is not set. ' + DEPLOYMENT_SETS_IT,
    'security.W008': 'SECURE_SSL_REDIRECT is not set. ' + DEPLOYMENT_SETS_IT,
    'security.W012': 'SESSION_COOKIE_SECURE is not set. ' + DEPLOYMENT_SETS_IT,
    'security.W016': 'CSRF_COOKIE_SECURE is not set. ' + DEPLOYMENT_SETS_IT,
    'security.W019': 'X_FRAME_OPTIONS is SAMEORIGIN (recipes/settings.py) and the check wants DENY; whether Tandoor can use DENY is for the settings checks to decide',
    'security.W020': 'ALLOWED_HOSTS is empty by default. ' + DEPLOYMENT_SETS_IT,
}
# how many times an id is reported when that is not once
EXPECTED_COUNTS = {'drf_spectacular.W002': 2}

ROOT = Path(__file__).resolve().parents[3]
MESSAGE = re.compile(r'^\S+: \(([a-z_0-9]+\.[A-Z]+\d+)\)', re.MULTILINE)


def message_counts(output):
    return collections.Counter(MESSAGE.findall(output))


def deploy_check_output():
    env = {**os.environ, 'DEBUG': '0', 'SECRET_KEY': secrets.token_urlsafe(64), 'ALLOWED_HOSTS': '', 'DJANGO_SETTINGS_MODULE': 'recipes.settings'}
    run = subprocess.run([sys.executable, 'manage.py', 'check', '--deploy'], cwd=ROOT, env=env, capture_output=True, text=True, timeout=300)
    assert run.returncode == 0, f'manage.py check --deploy failed ({run.returncode}):\n{run.stdout}\n{run.stderr}'
    return run.stdout + run.stderr


def compare(found, accepted, expected_counts=None):
    expected_counts = expected_counts or {}
    expected = {i: expected_counts.get(i, 1) for i in accepted}
    new = sorted(i for i, n in found.items() if n > expected.get(i, 0))
    stale = sorted(i for i, n in expected.items() if found.get(i, 0) < n)
    return new, stale


def test_deploy_check_says_nothing_new():
    new, stale = compare(message_counts(deploy_check_output()), ACCEPTED, EXPECTED_COUNTS)
    assert not new, f'new deploy check messages (or more of a listed one), fix them or list them in ACCEPTED with a reason: {new}'
    assert not stale, f'listed but no longer reported, remove from ACCEPTED or lower EXPECTED_COUNTS: {stale}'


def test_a_new_message_is_reported():
    assert compare({'security.W999': 1}, {}) == (['security.W999'], [])


def test_another_report_of_a_listed_message_is_reported():
    assert compare({'drf_spectacular.W002': 3}, {'drf_spectacular.W002': 'r'}, {'drf_spectacular.W002': 2}) == (['drf_spectacular.W002'], [])


def test_a_listed_message_that_is_gone_is_reported():
    assert compare({}, {'security.W004': 'reason'}) == ([], ['security.W004'])


def test_messages_are_read_from_the_check_output():
    output = (
        "System check identified some issues:\n\nWARNINGS:\n"
        "?: (security.W004) You have not set a value for the SECURE_HSTS_SECONDS setting.\n"
        "/x/api.py: (drf_spectacular.W002) Error [download_file]: unable to guess serializer.\n"
        "/x/api.py: (drf_spectacular.W002) Error [switch_active_space]: unable to guess serializer.\n"
        "System check identified 3 issues (0 silenced).\n"
    )
    assert message_counts(output) == {'security.W004': 1, 'drf_spectacular.W002': 2}
