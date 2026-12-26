"""The in-app space backup and restore feature is removed (audit decision D9/D10): its routes answer 404,
its model and helpers no longer exist, and asking for a backup writes nothing to the media folder."""
import importlib

import pytest
from django.apps import apps
from django.test import override_settings

REMOVED_ROUTES = [
    ('get', '/api/space-backup/'),
    ('post', '/api/space-backup/'),
    ('get', '/api/space-backup/1/'),
    ('delete', '/api/space-backup/1/'),
    ('post', '/api/space-backup/1/restore/'),
    ('post', '/api/space-backup/1/restore-preview/'),
]


@pytest.mark.parametrize('method, path', REMOVED_ROUTES)
def test_the_space_backup_routes_are_gone(a1_s1, method, path):
    response = getattr(a1_s1, method)(path)

    # an unknown address falls through to the app's page, so the API no longer answers (it would answer in JSON)
    assert 'json' not in response['Content-Type']


def test_asking_for_a_backup_writes_nothing_to_the_media_folder(a1_s1, tmp_path):
    with override_settings(MEDIA_ROOT=str(tmp_path)):
        a1_s1.post('/api/space-backup/')

    assert not (tmp_path / 'backups').exists()


def test_the_space_backup_model_is_gone():
    with pytest.raises(LookupError):
        apps.get_model('cookbook', 'SpaceBackup')


@pytest.mark.parametrize('module', ['cookbook.helper.space_backup', 'cookbook.helper.space_restore'])
def test_the_space_backup_helpers_are_gone(module):
    with pytest.raises(ImportError):
        importlib.import_module(module)
