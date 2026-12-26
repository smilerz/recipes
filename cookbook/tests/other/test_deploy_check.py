"""`manage.py check --deploy` may only say what is listed here, each with the reason it is accepted.

A new message fails this test until it is fixed or listed with a reason; a listed message that no longer appears fails too,
so the list can only shrink. Messages are compared by id, not by text, so a library upgrade rewording one does not fail it.

The check runs the real settings (not the test settings) in a subprocess with a production-like environment, so the
developer's own .env does not change the result.
"""
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path

NOT_MOUNTED = 'django-oauth-toolkit is installed but its routes are not mounted (/o/ falls through to the app), so this describes unreachable configuration; removing the install is a separate finding'
DEPLOYMENT_SETS_IT = 'not set by default; the deployment sets it behind its proxy. To be turned into a default or a startup failure by the settings checks (roadmap P0 settings helper, A4)'

ACCEPTED = {
    'drf_spectacular.W001': 'one serializer method field has no type hint, so its schema type defaults to string',
    'drf_spectacular.W002': 'two plain APIViews (download_file, switch_active_space) have no serializer, so the schema leaves them out',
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
    'security.W019': 'X_FRAME_OPTIONS is not DENY. ' + DEPLOYMENT_SETS_IT,
    'security.W020': 'ALLOWED_HOSTS is empty by default. ' + DEPLOYMENT_SETS_IT,
}

ROOT = Path(__file__).resolve().parents[3]
MESSAGE_ID = re.compile(r'\(([a-z_0-9]+\.[A-Z]+\d+)\)')


def deploy_message_ids():
    env = {**os.environ, 'DEBUG': '0', 'SECRET_KEY': secrets.token_urlsafe(64), 'DJANGO_SETTINGS_MODULE': 'recipes.settings'}
    env.pop('TEST_DB_ENGINE', None)
    run = subprocess.run([sys.executable, 'manage.py', 'check', '--deploy'], cwd=ROOT, env=env, capture_output=True, text=True, timeout=300)
    return {m for line in (run.stdout + run.stderr).splitlines() if line.startswith('?:') or ': (' in line for m in MESSAGE_ID.findall(line)}


def compare(found, accepted):
    return sorted(found - set(accepted)), sorted(set(accepted) - found)


def test_deploy_check_says_nothing_new():
    new, stale = compare(deploy_message_ids(), ACCEPTED)
    assert not new, f'new deploy check messages, fix them or list them in ACCEPTED with a reason: {new}'
    assert not stale, f'listed but no longer reported, remove from ACCEPTED: {stale}'


def test_a_new_message_is_reported():
    assert compare({'security.W999'}, {}) == (['security.W999'], [])


def test_a_listed_message_that_is_gone_is_reported():
    assert compare(set(), {'security.W004': 'reason'}) == ([], ['security.W004'])
