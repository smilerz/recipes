import json

import pytest
from django.contrib import auth
from django.urls import reverse

from cookbook.models import UserSpace

LIST_URL = 'api:user-list'
DETAIL_URL = 'api:user-detail'


def test_forbidden_methods(u1_s1):
    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args=[auth.get_user(u1_s1).pk]
        )
    )
    assert r.status_code == 405
    assert auth.get_user_model().objects.filter(pk=auth.get_user(u1_s1).pk).exists()


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_filter(u1_s1, u2_s1, u1_s2, u2_s2):
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    response = json.loads(r.content)
    assert len(response) == 2

    obj_u2_s1 = auth.get_user(u2_s1)
    obj_u2_s2 = auth.get_user(u2_s2)

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?filter_list=[{obj_u2_s1.pk},{obj_u2_s2.pk}]').content)
    assert len(response) == 1

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?filter_list=[]').content)
    assert len(response) == 0


def test_list_filter_repeated_query_param(u1_s1, u2_s1, u1_s2, u2_s2):
    # feat-advanced-search-tc60: the OpenAPI-generated frontend client serializes an
    # array param as REPEATED keys (?filter_list=1&filter_list=2), not the JSON-array-
    # string shape (?filter_list=[1,2]) the hand-built query above uses. A single
    # repeated value (?filter_list=1) previously json.loads()'d to the bare int 1 ->
    # pk__in=1 raised an uncaught TypeError (500), not the caught ValueError.
    obj_u2_s1 = auth.get_user(u2_s1)
    obj_u2_s2 = auth.get_user(u2_s2)

    r = u1_s1.get(f'{reverse(LIST_URL)}?filter_list={obj_u2_s1.pk}')
    assert r.status_code == 200
    response = json.loads(r.content)
    assert len(response) == 1
    assert response[0]['id'] == obj_u2_s1.pk

    r = u1_s1.get(f'{reverse(LIST_URL)}?filter_list={obj_u2_s1.pk}&filter_list={obj_u2_s2.pk}')
    assert r.status_code == 200
    response = json.loads(r.content)
    assert len(response) == 1  # obj_u2_s2 is in a different space


def test_list_bad_filter_list_returns_400(u1_s1):
    r = u1_s1.get(f'{reverse(LIST_URL)}?filter_list=notanumber')
    assert r.status_code == 400
    assert json.loads(r.content)['detail'] == 'Parameter filter_list incorrectly formatted'


def test_list_space(u1_s1, u2_s1, u1_s2, space_2):
    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)) == 2
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)) == 1

    u = auth.get_user(u2_s1)
    u.userspace_set.first().delete()
    UserSpace.objects.create(user=u, space=space_2)

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)) == 1
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)) == 2


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 403],
    ['g1_s2', 404],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_user_retrieve(arg, request, u1_s1):
    c = request.getfixturevalue(arg[0])

    r = c.get(reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}), )
    assert r.status_code == arg[1]
    if arg[1] == 200:
        assert json.loads(r.content)['id'] == auth.get_user(u1_s1).id


@pytest.mark.parametrize("field, value", [
    ('is_staff', True),
    ('is_superuser', True),
    ('is_active', False),
    ('username', 'someone_else'),
])
def test_user_update_cannot_change_a_privilege_or_the_username(field, value, u1_s1):
    """The privilege flags and the username are read-only: the update succeeds but the stored value does not change (R2-AUTH, c1166)."""
    user = auth.get_user(u1_s1)
    before = getattr(user, field)

    r = u1_s1.patch(reverse(DETAIL_URL, args={user.id}), {field: value, 'first_name': 'kept'}, content_type='application/json')

    assert r.status_code == 200
    user.refresh_from_db()
    assert getattr(user, field) == before
    assert user.first_name == 'kept'


def test_user_update(u1_s1, u2_s1, u1_s2):
    # can update own user
    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u1_s1).id}
        ),
        {'first_name': 'test'},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 200
    assert response['first_name'] == 'test'

    # can't update another user
    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u2_s1).id}
        ),
        {'first_name': 'test'},
        content_type='application/json'
    )
    assert r.status_code == 403

    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u1_s2).id}
        ),
        {'first_name': 'test'},
        content_type='application/json'
    )
    assert r.status_code == 404

    # test can't update any read only fields (superuser/staff/active/...)
    user = auth.get_user(u1_s1)
    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u1_s1).id}
        ),
        {'first_name': 'test'},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 200
    assert response['is_staff'] == user.is_staff
    assert response['is_superuser'] == user.is_superuser
    assert response['is_active'] == user.is_active
