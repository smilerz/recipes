import json

import pytest
from django.contrib import auth
from django_scopes import scopes_disabled
from django.urls import reverse

from cookbook.models import Storage, Sync, SyncLog

LIST_URL = 'api:synclog-list'
DETAIL_URL = 'api:synclog-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    s = Storage.objects.create(name='Test Storage 1', username='test', password='password', token='token', url='url', created_by=auth.get_user(u1_s1), space=space_1, )
    sy = Sync.objects.create(storage=s, path='path', space=space_1, )
    return SyncLog.objects.create(sync=sy, status=1)


@pytest.fixture
def obj_2(space_1, u1_s1):
    s = Storage.objects.create(name='Test Storage 2', username='test', password='password', token='token', url='url', created_by=auth.get_user(u1_s1), space=space_1, )
    sy = Sync.objects.create(storage=s, path='path', space=space_1, )
    return SyncLog.objects.create(sync=sy, status=1)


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

    obj_1.sync.space = space_2
    obj_1.sync.save()

    assert json.loads(a1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(a1_s2.get(reverse(LIST_URL)).content)['count'] == 1


@pytest.mark.parametrize("client_name, expected", [
    ('a_u', 403),
    ('g1_s1', 403),
    ('u1_s1', 403),
    ('a1_s1', 405),
    ('g1_s2', 403),
    ('u1_s2', 403),
    ('a1_s2', 405),
])
@pytest.mark.parametrize("verb", ['patch', 'put', 'post', 'delete'])
def test_a_sync_log_cannot_be_written_through_the_api(client_name, expected, verb, request, obj_1):
    """The sync log is read-only: whoever may open it gets 405 for every write verb, everyone else 403, and nothing changes."""
    c = request.getfixturevalue(client_name)
    url = reverse(LIST_URL) if verb == 'post' else reverse(DETAIL_URL, args=[obj_1.id])

    r = getattr(c, verb)(url, {'msg': 'new'}, content_type='application/json') if verb != 'delete' else c.delete(url)

    assert r.status_code == expected
    with scopes_disabled():
        assert list(SyncLog.objects.values_list('id', 'msg')) == [(obj_1.id, obj_1.msg)]


@pytest.mark.parametrize("client_name, expected", [('a_u', 403), ('g1_s1', 403), ('u1_s1', 403), ('a1_s1', 200), ('a1_s2', 404)])
def test_retrieve(client_name, expected, request, obj_1):
    c = request.getfixturevalue(client_name)

    r = c.get(reverse(DETAIL_URL, args=[obj_1.id]))

    assert r.status_code == expected
    if expected == 200:
        body = json.loads(r.content)
        assert body['id'] == obj_1.id
        assert body['status'] == str(obj_1.status)


def test_list_names_the_logs_of_the_space(obj_1, obj_2, a1_s1):
    ids = [x['id'] for x in json.loads(a1_s1.get(reverse(LIST_URL)).content)['results']]

    assert sorted(ids) == sorted([obj_1.id, obj_2.id])
