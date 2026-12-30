import json
import uuid

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import UnitConversion
from cookbook.tests.conftest import get_random_food, get_random_unit
from cookbook.tests.factories import FoodFactory, UnitFactory

LIST_URL = 'api:unitconversion-list'
DETAIL_URL = 'api:unitconversion-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    return UnitConversion.objects.get_or_create(
        food=get_random_food(space_1, u1_s1),
        base_amount=100,
        base_unit=get_random_unit(space_1, u1_s1),
        converted_amount=100,
        converted_unit=get_random_unit(space_1, u1_s1),
        created_by=auth.get_user(u1_s1),
        space=space_1)[0]


@pytest.fixture
def obj_2(space_1, u1_s1):
    return UnitConversion.objects.get_or_create(
        food=get_random_food(space_1, u1_s1),
        base_amount=100,
        base_unit=get_random_unit(space_1, u1_s1),
        converted_amount=100,
        converted_unit=get_random_unit(space_1, u1_s1),
        created_by=auth.get_user(u1_s1),
        space=space_1)[0]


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
    r = c.patch(reverse(DETAIL_URL, args={obj_1.id}), {'base_amount': 1000},
                content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert response['base_amount'] == 1000


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2, space_1, u1_s1):
    with scopes_disabled():
        c = request.getfixturevalue(arg[0])
        random_unit_1 = get_random_unit(space_1, u1_s1)
        random_unit_2 = get_random_unit(space_1, u1_s1)
        random_food_1 = get_random_food(space_1, u1_s1)
        r = c.post(reverse(LIST_URL), {
            'food': {
                'id': random_food_1.id,
                'name': random_food_1.name
            },
            'base_amount': 100,
            'base_unit': {
                'id': random_unit_1.id,
                'name': random_unit_1.name
            },
            'converted_amount': 100,
            'converted_unit': {
                'id': random_unit_2.id,
                'name': random_unit_2.name
            }
        },
                   content_type='application/json')

        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 201:
            assert response['base_amount'] == 100
            assert response['food']['id'] == random_food_1.id
            r = c.get(reverse(DETAIL_URL, args={response['id']}))
            assert r.status_code == 200
            r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
            assert r.status_code == 404


def test_add_duplicate(u1_s1, u1_s2, obj_1):
    r = u1_s1.post(reverse(LIST_URL), {
        'food': {
            'id': obj_1.food.id,
            'name': obj_1.food.name
        },
        'base_amount': 100,
        'base_unit': {
            'id': obj_1.base_unit.id,
            'name': obj_1.base_unit.name
        },
        'converted_amount': 100,
        'converted_unit': {
            'id': obj_1.converted_unit.id,
            'name': obj_1.converted_unit.name
        }
    },
                   content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == 201
    assert response['id'] == obj_1.id

    r = u1_s2.post(reverse(LIST_URL), {
        'food': {
            'id': obj_1.food.id,
            'name': obj_1.food.name
        },
        'base_amount': 100,
        'base_unit': {
            'id': obj_1.base_unit.id,
            'name': obj_1.base_unit.name
        },
        'converted_amount': 100,
        'converted_unit': {
            'id': obj_1.converted_unit.id,
            'name': obj_1.converted_unit.name
        }
    },
                   content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == 201
    assert response['id'] != obj_1.id


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(reverse(DETAIL_URL, args={obj_1.id}))
    assert r.status_code == 404

    r = u1_s1.delete(reverse(DETAIL_URL, args={obj_1.id}))

    assert r.status_code == 204
    with scopes_disabled():
        assert not UnitConversion.objects.filter(pk=obj_1.pk).exists()


def _conversion(space, user, *, food_name=None, base_unit_name=None, converted_unit_name=None):
    # a name left out is made up and unique, so two conversions never share a food or a unit
    food_name = food_name or f'food {uuid.uuid4()}'
    base_unit_name = base_unit_name or f'base {uuid.uuid4()}'
    converted_unit_name = converted_unit_name or f'converted {uuid.uuid4()}'
    with scopes_disabled():
        return UnitConversion.objects.create(
            food=FoodFactory(space=space, name=food_name),
            base_amount=1,
            base_unit=UnitFactory(space=space, name=base_unit_name),
            converted_amount=2,
            converted_unit=UnitFactory(space=space, name=converted_unit_name),
            created_by=auth.get_user(user),
            space=space)


def _listed_ids(client, **params):
    return [row['id'] for row in json.loads(client.get(reverse(LIST_URL), params).content)['results']]


def test_food_id_narrows_the_list_to_the_conversions_of_one_food(u1_s1, space_1):
    mine = _conversion(space_1, u1_s1)
    other = _conversion(space_1, u1_s1)

    assert _listed_ids(u1_s1, food_id=mine.food_id) == [mine.id]
    assert other.id in _listed_ids(u1_s1)


def test_query_matches_the_name_of_the_food(u1_s1, space_1):
    match = _conversion(space_1, u1_s1, food_name='Basmati Rice')
    other = _conversion(space_1, u1_s1)

    ids = _listed_ids(u1_s1, query='basmati')

    assert ids == [match.id]
    assert other.id not in ids


def test_query_matches_the_name_of_the_base_unit(u1_s1, space_1):
    match = _conversion(space_1, u1_s1, base_unit_name='Heaped Scoop')
    other = _conversion(space_1, u1_s1)

    assert _listed_ids(u1_s1, query='heaped') == [match.id]
    assert other.id in _listed_ids(u1_s1)


def test_query_matches_the_name_of_the_converted_unit(u1_s1, space_1):
    match = _conversion(space_1, u1_s1, converted_unit_name='Level Spoonful')
    other = _conversion(space_1, u1_s1)

    assert _listed_ids(u1_s1, query='spoonful') == [match.id]
    assert other.id in _listed_ids(u1_s1)


def test_query_without_a_match_lists_nothing(u1_s1, space_1):
    _conversion(space_1, u1_s1)

    assert _listed_ids(u1_s1, query='no such thing anywhere') == []


def test_food_id_and_query_must_both_match(u1_s1, space_1):
    match = _conversion(space_1, u1_s1, food_name='Rice Flour')
    other = _conversion(space_1, u1_s1, food_name='Rice Noodles')

    assert _listed_ids(u1_s1, food_id=match.food_id, query='rice') == [match.id]
    assert _listed_ids(u1_s1, food_id=other.food_id, query='flour') == []


def test_query_never_lists_a_conversion_of_another_space(u1_s1, u1_s2, space_1, space_2):
    # two different foods, so each space really owns its own, whose names both match the search
    mine = _conversion(space_1, u1_s1, food_name='Shared Soup')
    theirs = _conversion(space_2, u1_s2, food_name='Shared Stew')

    assert _listed_ids(u1_s1, query='shared') == [mine.id]
    assert _listed_ids(u1_s2, query='shared') == [theirs.id]


def test_add_without_a_food_makes_a_conversion_that_holds_for_every_food(u1_s1, space_1):
    with scopes_disabled():
        unit_1 = get_random_unit(space_1, u1_s1)
        unit_2 = get_random_unit(space_1, u1_s1)

    r = u1_s1.post(reverse(LIST_URL), {
        'food': None,
        'base_amount': 1000,
        'base_unit': {'id': unit_1.id, 'name': unit_1.name},
        'converted_amount': 1,
        'converted_unit': {'id': unit_2.id, 'name': unit_2.name},
    }, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        made = UnitConversion.objects.get(id=json.loads(r.content)['id'])
    assert (made.food, made.base_amount, made.converted_amount) == (None, 1000, 1)


def test_filtering_by_a_food_id_that_is_no_number_is_empty_not_a_500(u1_s1, obj_1):
    r = u1_s1.get(reverse(LIST_URL), {'food_id': 'abc'})

    assert r.status_code == 200
    assert json.loads(r.content)['results'] == []
