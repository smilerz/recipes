from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from django.contrib import auth
from django.test import override_settings
from django_scopes import scope, scopes_disabled

from cookbook.models import RecipeImport, Storage, Sync, SyncLog
from cookbook.provider.dropbox import Dropbox
from cookbook.provider.local import Local
from cookbook.provider.nextcloud import Nextcloud
from cookbook.tests.factories import RecipeFactory


def _monitor(space, user, method, path):
    with scopes_disabled():
        storage = Storage.objects.create(name='s', method=method, token='t', url='http://x.test', path=path, created_by=user, space=space)
        return Sync.objects.create(storage=storage, path=path, space=space)


def _import_all(provider, monitor):
    """How the sync view runs it: inside the scope of the monitor's space."""
    with scope(space=monitor.space):
        return provider.import_all(monitor)


def _reload(monitor):
    with scopes_disabled():
        monitor.refresh_from_db()


def _imports(monitor):
    with scopes_disabled():
        return {(i.name, i.file_path, i.file_uid) for i in RecipeImport.objects.filter(space=monitor.space)}


def _the_log(monitor):
    with scopes_disabled():
        return list(SyncLog.objects.filter(sync=monitor))


@pytest.fixture
def user(u1_s1):
    return auth.get_user(u1_s1)


def test_local_imports_pdf_and_image_files_and_ignores_other_files(space_1, user, tmp_path):
    for name in ('a.pdf', 'b.png', 'c.jpg', 'd.jpeg', 'e.gif', 'notes.txt', 'F.PDF'):
        (tmp_path / name).write_text('x')
    (tmp_path / 'sub.pdf').mkdir()
    monitor = _monitor(space_1, user, Storage.LOCAL, str(tmp_path))

    with override_settings(LOCAL_STORAGE_PATHS=[str(tmp_path)]):
        log = _import_all(Local, monitor)

    imported = {(n, p) for n, p, _ in _imports(monitor)}
    assert imported == {(n, f'{tmp_path}/{n}.{e}') for n, e in (('a', 'pdf'), ('b', 'png'), ('c', 'jpg'), ('d', 'jpeg'), ('e', 'gif'))}
    assert log.status == 'SUCCESS' and log.msg == 'Imported 5 recipes'
    assert _the_log(monitor) == [log]
    _reload(monitor)
    assert monitor.last_checked is not None


def test_local_refuses_a_path_that_is_not_allowed(space_1, user, tmp_path):
    (tmp_path / 'a.pdf').write_text('x')
    monitor = _monitor(space_1, user, Storage.LOCAL, str(tmp_path))

    with override_settings(LOCAL_STORAGE_PATHS=[]):
        assert _import_all(Local, monitor) is False

    assert _imports(monitor) == set() and _the_log(monitor) == []
    _reload(monitor)
    assert monitor.last_checked is None


def test_a_file_already_imported_or_already_a_recipe_is_not_imported_again(space_1, user, tmp_path):
    for name in ('a.pdf', 'b.pdf', 'c.pdf'):
        (tmp_path / name).write_text('x')
    monitor = _monitor(space_1, user, Storage.LOCAL, str(tmp_path))
    with scopes_disabled():
        RecipeFactory.create(space=space_1, file_path=f'{tmp_path}/A.PDF')  # the same path in other case counts as present
        RecipeImport.objects.create(name='b', file_path=f'{tmp_path}/b.pdf', storage=monitor.storage, space=space_1)

    with override_settings(LOCAL_STORAGE_PATHS=[str(tmp_path)]):
        log = _import_all(Local, monitor)

    assert {p for _, p, _ in _imports(monitor)} == {f'{tmp_path}/b.pdf', f'{tmp_path}/c.pdf'}
    assert log.msg == 'Imported 1 recipes'


def test_nextcloud_imports_every_listed_file_named_without_its_extension(space_1, user):
    monitor = _monitor(space_1, user, Storage.NEXTCLOUD, '/recipes')
    client = MagicMock()
    client.list.return_value = ['soup.pdf', 'pie.final.jpg']

    with patch.object(Nextcloud, 'get_client', return_value=client):
        log = _import_all(Nextcloud, monitor)

    assert _imports(monitor) == {('soup', '/recipes/soup.pdf', ''), ('pie.final', '/recipes/pie.final.jpg', '')}
    assert log.status == 'SUCCESS' and log.msg == 'Imported 2 recipes'
    assert _the_log(monitor) == [log]
    _reload(monitor)
    assert monitor.last_checked is not None


def test_nextcloud_does_not_import_a_listed_file_that_is_already_there(space_1, user):
    monitor = _monitor(space_1, user, Storage.NEXTCLOUD, '/recipes')
    with scopes_disabled():
        RecipeImport.objects.create(name='soup', file_path='/recipes/soup.pdf', storage=monitor.storage, space=space_1)
    client = MagicMock()
    client.list.return_value = ['soup.pdf', 'pie.pdf']

    with patch.object(Nextcloud, 'get_client', return_value=client):
        log = _import_all(Nextcloud, monitor)

    assert {p for _, p, _ in _imports(monitor)} == {'/recipes/soup.pdf', '/recipes/pie.pdf'}
    assert log.msg == 'Imported 1 recipes'


def test_dropbox_imports_each_entry_with_its_file_uid(space_1, user):
    monitor = _monitor(space_1, user, Storage.DROPBOX, '/recipes')
    reply = SimpleNamespace(json=lambda: {'entries': [
        {'path_lower': '/recipes/soup.pdf', 'name': 'Soup.pdf', 'id': 'id:1'},
        {'path_lower': '/recipes/pie.pdf', 'name': 'Pie.pdf', 'id': 'id:2'},
    ]})

    with patch('cookbook.provider.dropbox.safe_request', return_value=reply):
        log = _import_all(Dropbox, monitor)

    assert _imports(monitor) == {('Soup', '/recipes/soup.pdf', 'id:1'), ('Pie', '/recipes/pie.pdf', 'id:2')}
    assert log.status == 'SUCCESS' and log.msg == 'Imported 2 recipes'
    _reload(monitor)
    assert monitor.last_checked is not None


def test_dropbox_logs_an_error_and_imports_nothing_when_the_reply_is_not_json(space_1, user):
    monitor = _monitor(space_1, user, Storage.DROPBOX, '/recipes')

    def not_json():
        raise ValueError('no json')

    with patch('cookbook.provider.dropbox.safe_request', return_value=SimpleNamespace(json=not_json)):
        log = _import_all(Dropbox, monitor)

    assert log.status == 'ERROR' and _imports(monitor) == set()
    assert _the_log(monitor) == [log]
    _reload(monitor)
    assert monitor.last_checked is None
