import json
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.contrib import auth, messages
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Storage, Sync, SyncLog
from cookbook.provider.dropbox import Dropbox
from cookbook.provider.local import Local
from cookbook.provider.nextcloud import Nextcloud
from cookbook.views.api import get_recipe_provider

LIST_URL = 'api:sync-list'
DETAIL_URL = 'api:sync-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    s = Storage.objects.create(
        name='Test Storage',
        username='test',
        password='password',
        token='token',
        url='url',
        created_by=auth.get_user(u1_s1),
        space=space_1,
    )
    return Sync.objects.create(
        storage=s,
        path='path',
        space=space_1,
    )


@pytest.fixture
def obj_2(space_1, u1_s1):
    s = Storage.objects.create(
        name='Test Storage',
        username='test',
        password='password',
        token='token',
        url='url',
        created_by=auth.get_user(u1_s1),
        space=space_1,
    )
    return Sync.objects.create(
        storage=s,
        path='path',
        space=space_1,
    )


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(obj_1, obj_2, a1_s1, a1_s2, space_2):
    assert json.loads(a1_s1.get(reverse(LIST_URL)).content)['count'] == 2
    assert json.loads(a1_s2.get(reverse(LIST_URL)).content)['count'] == 0

    obj_1.space = space_2
    obj_1.save()

    assert json.loads(a1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(a1_s2.get(reverse(LIST_URL)).content)['count'] == 1


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 403],
    ['a1_s2', 404],
])
def test_update(arg, request, obj_1):
    c = request.getfixturevalue(arg[0])
    r = c.patch(reverse(DETAIL_URL, args={obj_1.id}), {'path': 'new'},
                content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert response['path'] == 'new'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 201],
])
def test_add(arg, request, a1_s2, obj_1):
    c = request.getfixturevalue(arg[0])
    r = c.post(reverse(LIST_URL), {
        'storage': obj_1.storage.pk,
        'path': 'test'
    },
               content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['path'] == 'test'
        r = c.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 200
        r = a1_s2.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404


def test_delete(a1_s1, a1_s2, obj_1):
    r = a1_s2.delete(reverse(DETAIL_URL, args={obj_1.id}))
    assert r.status_code == 404

    r = a1_s1.delete(reverse(DETAIL_URL, args={obj_1.id}))

    assert r.status_code == 204
    with scopes_disabled():
        assert Sync.objects.count() == 0


@pytest.mark.parametrize('method, provider_name', [
    (Storage.DROPBOX, 'Dropbox'),
    (Storage.NEXTCLOUD, 'Nextcloud'),
    (Storage.LOCAL, 'Local'),
])
def test_query_synced_folder_asks_the_provider_of_the_storage_method(a1_s1, obj_1, method, provider_name):
    with scopes_disabled():
        obj_1.storage.method = method
        obj_1.storage.save()
        log = SyncLog.objects.create(sync=obj_1, status='SUCCESS', msg='Imported 3 recipes')
    providers = {name: patch(f'cookbook.views.api.{name}.import_all', return_value=log) for name in ('Dropbox', 'Nextcloud', 'Local')}
    mocks = {name: p.start() for name, p in providers.items()}
    try:
        r = a1_s1.post(reverse('api:sync-query-synced-folder', args=[obj_1.id]))
    finally:
        for p in providers.values():
            p.stop()

    assert r.status_code == 200
    assert json.loads(r.content)['id'] == log.id
    for name, mock in mocks.items():
        assert mock.call_count == (1 if name == provider_name else 0)
    assert mocks[provider_name].call_args.args[0].id == obj_1.id


def test_query_synced_folder_of_an_unknown_storage_method_runs_no_provider(a1_s1, obj_1):
    with scopes_disabled():
        obj_1.storage.method = 'SOMETHING_ELSE'
        obj_1.storage.save()
    with patch('cookbook.views.api.Dropbox.import_all') as dropbox, patch('cookbook.views.api.Nextcloud.import_all') as nextcloud, \
            patch('cookbook.views.api.Local.import_all') as local:
        r = a1_s1.post(reverse('api:sync-query-synced-folder', args=[obj_1.id]))

    assert r.status_code == 200
    assert dropbox.call_count == nextcloud.call_count == local.call_count == 0


@pytest.mark.parametrize('method, provider', [(Storage.DROPBOX, Dropbox), (Storage.NEXTCLOUD, Nextcloud), (Storage.LOCAL, Local)])
def test_get_recipe_provider_gives_the_provider_of_the_storage_method(method, provider):
    assert get_recipe_provider(SimpleNamespace(storage=SimpleNamespace(method=method))) is provider


def test_get_recipe_provider_refuses_an_unknown_storage_method():
    with pytest.raises(Exception, match='Provider not implemented'):
        get_recipe_provider(SimpleNamespace(storage=SimpleNamespace(method='SOMETHING_ELSE')))


def test_query_synced_folder_of_a_local_path_that_is_not_allowed_is_refused(a1_s1, obj_1):
    with scopes_disabled():
        obj_1.storage.method = Storage.LOCAL
        obj_1.storage.save()
        obj_1.path = '/etc'
        obj_1.save()

    r = a1_s1.post(reverse('api:sync-query-synced-folder', args=[obj_1.id]))

    assert r.status_code == 400
    assert json.loads(r.content)['error'] is True
    with scopes_disabled():
        assert SyncLog.objects.filter(sync=obj_1).count() == 0


def test_query_synced_folder_of_another_space_is_not_found_and_runs_no_provider(a1_s2, obj_1):
    with patch('cookbook.views.api.Dropbox.import_all') as dropbox, patch('cookbook.views.api.Nextcloud.import_all') as nextcloud, \
            patch('cookbook.views.api.Local.import_all') as local:
        r = a1_s2.post(reverse('api:sync-query-synced-folder', args=[obj_1.id]))

    assert r.status_code == 404
    assert dropbox.call_count == nextcloud.call_count == local.call_count == 0


@pytest.mark.parametrize('arg', [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
])
def test_query_synced_folder_needs_an_admin(arg, request, obj_1):
    c = request.getfixturevalue(arg[0])
    with patch('cookbook.views.api.Dropbox.import_all') as dropbox:
        r = c.post(reverse('api:sync-query-synced-folder', args=[obj_1.id]))

    assert r.status_code == arg[1]
    assert dropbox.call_count == 0


def test_add_refuses_a_storage_of_another_space(a1_s1, a1_s2, space_2):
    foreign = Storage.objects.create(name='Foreign', username='t', password='p', token='t', url='u', created_by=auth.get_user(a1_s2), space=space_2)

    r = a1_s1.post(reverse(LIST_URL), {'storage': foreign.pk, 'path': 'x'}, content_type='application/json')

    assert r.status_code == 400
    assert 'storage' in json.loads(r.content)
    with scopes_disabled():
        assert not Sync.objects.filter(storage=foreign).exists()
        assert Storage.objects.get(pk=foreign.pk).space_id == space_2.id


def test_query_synced_folder_is_refused_on_a_hosted_instance(a1_s1, obj_1):
    with scopes_disabled():
        obj_1.storage.method = Storage.LOCAL
        obj_1.storage.save()
    with patch('cookbook.views.api.settings.HOSTED', True), patch('cookbook.views.api.Local.import_all', return_value=False) as local:
        r = a1_s1.post(reverse('api:sync-query-synced-folder', args=[obj_1.id]))

    assert r.status_code == 403
    assert local.call_count == 0


def test_import_all_of_found_recipes_is_all_or_nothing(a1_s1, obj_1, space_1):
    from cookbook.models import Recipe, RecipeImport
    with scopes_disabled():
        for name in ('first', 'second'):
            RecipeImport.objects.create(name=name, storage=obj_1.storage, file_uid=name, file_path=f'/{name}', space=space_1)
    real = RecipeImport.convert_to_recipe
    calls = []

    def second_one_fails(self, user):
        calls.append(self.name)
        if len(calls) == 2:
            raise RuntimeError('cannot convert')
        return real(self, user)

    a1_s1.raise_request_exception = False
    with patch.object(RecipeImport, 'convert_to_recipe', second_one_fails):
        r = a1_s1.post(reverse('api:recipeimport-import-all'))

    assert r.status_code == 500
    with scopes_disabled():
        assert RecipeImport.objects.filter(space=space_1).count() == 2
        assert not Recipe.objects.filter(space=space_1, file_uid__in=['first', 'second']).exists()


def test_the_sync_of_all_folders_answers_405_to_a_get_and_imports_nothing(u1_s1, obj_1):
    with scopes_disabled():
        obj_1.storage.method = Storage.LOCAL
        obj_1.storage.save()

    with patch('cookbook.views.api.Local.import_all', return_value=True) as import_all:
        r = u1_s1.get(reverse('api_sync'))

    assert r.status_code == 405
    import_all.assert_not_called()


def test_the_sync_of_all_folders_by_post_imports_every_active_folder(u1_s1, obj_1):
    with scopes_disabled():
        obj_1.storage.method = Storage.LOCAL
        obj_1.storage.save()

    with patch('cookbook.views.api.Local.import_all', return_value=True) as import_all:
        r = u1_s1.post(reverse('api_sync'))

    assert r.status_code == 302
    import_all.assert_called_once()


def test_the_sync_of_all_folders_by_post_tells_the_user_when_a_folder_fails(u1_s1, obj_1):
    with scopes_disabled():
        obj_1.storage.method = Storage.LOCAL
        obj_1.storage.save()

    with patch('cookbook.views.api.Local.import_all', return_value=False):
        r = u1_s1.post(reverse('api_sync'), follow=True)

    assert r.status_code == 200
    assert [m.level for m in r.context['messages']] == [messages.ERROR]
