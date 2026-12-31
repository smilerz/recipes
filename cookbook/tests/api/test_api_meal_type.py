import datetime
import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import MealPlan, MealType

LIST_URL = 'api:mealtype-list'
DETAIL_URL = 'api:mealtype-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    return MealType.objects.get_or_create(name='test_1', created_by=auth.get_user(u1_s1), space=space_1)[0]


@pytest.fixture
def obj_2(space_1, u1_s1):
    return MealType.objects.get_or_create(name='test_2', created_by=auth.get_user(u1_s1), space=space_1)[0]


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
])
def test_update(arg, request, obj_1):
    c = request.getfixturevalue(arg[0])
    r = c.patch(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        ),
        {'name': 'new'},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert response['name'] == 'new'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2):
    c = request.getfixturevalue(arg[0])
    r = c.post(
        reverse(LIST_URL),
        {'name': 'test'},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['name'] == 'test'
        r = c.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 200
        r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404


def test_add_duplicate(u1_s1, u1_s2, obj_1):
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': obj_1.name},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 201
    assert response['id'] == obj_1.id

    r = u1_s2.post(
        reverse(LIST_URL),
        {'name': obj_1.name},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 201
    assert response['id'] != obj_1.id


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
        assert MealType.objects.count() == 0


def test_time_color_and_order_are_stored_and_returned(u1_s1, obj_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'time': '08:30:00', 'color': '#ff0000', 'order': 3}, content_type='application/json')

    assert r.status_code == 200
    stored = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).content)
    assert (stored['time'], stored['color'], stored['order']) == ('08:30:00', '#ff0000', 3)


def test_deleting_a_meal_type_deletes_its_meal_plans_and_clears_the_default(u1_s1, obj_1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        plan = MealPlan.objects.create(title='plan', meal_type=obj_1, from_date=datetime.date.today(), to_date=datetime.date.today(), created_by=user, space=space_1)
        preference = user.userpreference
        preference.default_meal_type = obj_1
        preference.save()

    r = u1_s1.delete(reverse(DETAIL_URL, args=[obj_1.id]))

    assert r.status_code == 204
    with scopes_disabled():
        assert not MealPlan.objects.filter(pk=plan.pk).exists()
        preference.refresh_from_db()
        assert preference.default_meal_type is None


def test_add_with_a_name_another_member_already_uses_returns_that_meal_type(u2_s1, obj_1):
    u2_s1.raise_request_exception = False

    r = u2_s1.post(reverse(LIST_URL), {'name': 'test_1'}, content_type='application/json')

    assert r.status_code in (200, 201)
    assert json.loads(r.content)['id'] == obj_1.id
    with scopes_disabled():
        assert MealType.objects.filter(name='test_1').count() == 1


def test_rename_to_a_name_that_is_taken_is_refused_and_keeps_the_name(u1_s1, obj_1, obj_2):
    u1_s1.raise_request_exception = False

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_2.id]), {'name': 'test_1'}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert MealType.objects.get(id=obj_2.id).name == 'test_2'
