import json
from unittest import mock

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import ImportLog

URL = 'view_import'


class _SyncThread:
    def __init__(self, target=None, args=(), kwargs=None, **other):
        self.target, self.args, self.kwargs = target, args, kwargs or {}
        self.daemon = True

    def start(self):
        self.target(*self.args, **self.kwargs)


def _post(client, data, integration):
    with mock.patch('cookbook.views.api.get_integration', return_value=integration), mock.patch('cookbook.views.api.threading.Thread', _SyncThread):
        return client.post(reverse(URL), data)


def _file(name='recipe.txt'):
    return SimpleUploadedFile(name, b'content')


@pytest.mark.parametrize('arg', [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_import_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    r = _post(c, {'type': 'DEFAULT', 'files': _file()}, mock.Mock())

    assert r.status_code == arg[1]


def test_import_hands_the_files_and_every_option_to_the_importer(u1_s1, space_1):
    integration = mock.Mock()
    r = _post(u1_s1, {'type': 'DEFAULT', 'files': [_file('a.txt'), _file('b.txt')], 'duplicates': 'on', 'meal_plans': 'on', 'shopping_lists': 'on', 'nutrition_per_serving': 'on'}, integration)

    assert r.status_code == 200
    with scopes_disabled():
        log = ImportLog.objects.get(pk=json.loads(r.content)['import_id'])
    assert log.space == space_1
    files, import_log, duplicates = integration.do_import.call_args.args
    assert [f['name'] for f in files] == ['a.txt', 'b.txt']
    assert import_log.pk == log.pk
    assert duplicates is True
    assert integration.do_import.call_args.kwargs == {'meal_plans': True, 'shopping_lists': True, 'nutrition_per_serving': True}


def test_import_log_belongs_to_the_space_of_the_user(u1_s2, space_1, space_2):
    r = _post(u1_s2, {'type': 'DEFAULT', 'files': _file()}, mock.Mock())

    assert r.status_code == 200
    with scopes_disabled():
        assert ImportLog.objects.get(pk=json.loads(r.content)['import_id']).space == space_2


def test_import_options_default_to_off(u1_s1):
    integration = mock.Mock()
    r = _post(u1_s1, {'type': 'DEFAULT', 'files': _file()}, integration)

    assert r.status_code == 200
    assert integration.do_import.call_args.args[2] is False
    assert integration.do_import.call_args.kwargs == {'meal_plans': False, 'shopping_lists': False, 'nutrition_per_serving': False}


def test_import_without_a_file_is_refused_and_starts_nothing(u1_s1):
    integration = mock.Mock()
    r = _post(u1_s1, {'type': 'DEFAULT'}, integration)

    assert r.status_code == 400
    assert json.loads(r.content)['error'] is True
    assert integration.do_import.call_count == 0


def test_import_of_a_type_without_an_importer_is_refused(u1_s1):
    with mock.patch('cookbook.views.api.get_integration', side_effect=NotImplementedError):
        r = u1_s1.post(reverse(URL), {'type': 'DEFAULT', 'files': _file()})

    assert r.status_code == 400
    assert json.loads(r.content)['error'] is True


def test_import_above_the_space_limit_is_refused(u1_s1):
    integration = mock.Mock()
    with mock.patch('cookbook.views.api.above_space_limit', return_value=(True, 'limit')):
        r = _post(u1_s1, {'type': 'DEFAULT', 'files': _file()}, integration)

    assert r.status_code == 400
    assert integration.do_import.call_count == 0
