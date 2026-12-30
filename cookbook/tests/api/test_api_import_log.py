import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import ImportLog

LIST_URL = 'api:importlog-list'
DETAIL_URL = 'api:importlog-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1, recipe_1_s1):
    return ImportLog.objects.create(type='test', created_by=auth.get_user(u1_s1), space=space_1)


@pytest.fixture
def obj_2(space_1, u1_s1, recipe_1_s1):
    return ImportLog.objects.create(type='test', created_by=auth.get_user(u1_s1), space=space_1)


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(obj_1, obj_2, u1_s1, u1_s2, space_2):
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 2
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0

    obj_1.space = space_2
    obj_1.created_by = auth.get_user(u1_s2)
    obj_1.save()

    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 1


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 404],
    ['a1_s2', 404],
], ids=str)
def test_update(arg, request, obj_1):
    c = request.getfixturevalue(arg[0])
    r = c.patch(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        ),
        {'msg': 'new'},
        content_type='application/json'
    )
    assert r.status_code == arg[1]
    with scopes_disabled():
        assert ImportLog.objects.get(pk=obj_1.pk).msg == ('new' if arg[1] == 200 else obj_1.msg)


def test_create_stamps_the_creator_and_space_and_ignores_a_forged_creator(u1_s1, u2_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), {'type': 'test', 'created_by': auth.get_user(u2_s1).id}, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        log = ImportLog.objects.get(pk=json.loads(r.content)['id'])
        assert (log.created_by, log.space) == (auth.get_user(u1_s1), space_1)


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )
    assert r.status_code == 404

    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )

    assert r.status_code == 204
    with scopes_disabled():
        assert ImportLog.objects.count() == 0


def test_a_user_does_not_see_the_import_log_of_another_user(obj_1, u2_s1):
    ids = [x['id'] for x in json.loads(u2_s1.get(reverse(LIST_URL)).content)['results']]

    assert obj_1.id not in ids


def test_a_user_cannot_read_change_or_delete_the_import_log_of_another_user(obj_1, u2_s1):
    assert u2_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).status_code == 404
    assert u2_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'msg': 'new'}, content_type='application/json').status_code == 404
    assert u2_s1.delete(reverse(DETAIL_URL, args=[obj_1.id])).status_code == 404
    with scopes_disabled():
        assert ImportLog.objects.filter(pk=obj_1.pk).exists()


def test_a_user_sees_their_own_import_log(obj_1, u1_s1):
    ids = [x['id'] for x in json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']]

    assert obj_1.id in ids


def test_a_space_admin_sees_the_import_logs_of_every_user_of_the_space(obj_1, a1_s1):
    ids = [x['id'] for x in json.loads(a1_s1.get(reverse(LIST_URL)).content)['results']]

    assert obj_1.id in ids


def test_a_space_admin_can_open_the_import_log_of_another_user(obj_1, a1_s1):
    r = a1_s1.get(reverse(DETAIL_URL, args=[obj_1.id]))

    assert r.status_code == 200
    assert json.loads(r.content)['id'] == obj_1.id
