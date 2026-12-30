import json

import pytest
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Property, PropertyType

LIST_URL = 'api:property-list'
DETAIL_URL = 'api:property-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    pt = PropertyType.objects.get_or_create(name='test_1', space=space_1)[0]
    return Property.objects.get_or_create(property_amount=100,
                                          property_type=pt,
                                          space=space_1)[0]


@pytest.fixture
def obj_2(space_1, u1_s1):
    pt = PropertyType.objects.get_or_create(name='test_2', space=space_1)[0]
    return Property.objects.get_or_create(property_amount=100,
                                          property_type=pt,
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
    r = c.patch(reverse(DETAIL_URL, args={obj_1.id}), {'property_amount': 200},
                content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert response['property_amount'] == 200


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2, space_1):
    with scopes_disabled():
        pt = PropertyType.objects.get_or_create(name='test_1',
                                                space=space_1)[0]
        c = request.getfixturevalue(arg[0])
        r = c.post(reverse(LIST_URL), {
            'property_amount': 100,
            'property_type': {
                'id': pt.id,
                'name': pt.name
            }
        },
                   content_type='application/json')
        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 201:
            assert response['property_amount'] == 100
            r = c.get(reverse(DETAIL_URL, args={response['id']}))
            assert r.status_code == 200
            r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
            assert r.status_code == 404


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(reverse(DETAIL_URL, args={obj_1.id}))
    assert r.status_code == 404

    r = u1_s1.delete(reverse(DETAIL_URL, args={obj_1.id}))

    assert r.status_code == 204
    with scopes_disabled():
        assert not Property.objects.filter(pk=obj_1.pk).exists()


def _body(property_type, amount=5):
    return {'property_amount': amount, 'property_type': {'id': property_type.id, 'name': property_type.name}}


def test_add_refuses_an_amount_that_is_not_a_number(u1_s1, space_1):
    with scopes_disabled():
        pt = PropertyType.objects.create(name='mine', space=space_1)

    r = u1_s1.post(reverse(LIST_URL), _body(pt, 'abc'), content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Property.objects.filter(space=space_1).exists()


def test_add_needs_a_property_type(u1_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), {'property_amount': 5}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Property.objects.filter(space=space_1).exists()


def test_add_accepts_an_empty_amount(u1_s1, space_1):
    with scopes_disabled():
        pt = PropertyType.objects.create(name='mine', space=space_1)

    r = u1_s1.post(reverse(LIST_URL), _body(pt, None), content_type='application/json')

    assert r.status_code == 201
    assert json.loads(r.content)['property_amount'] is None


def test_add_puts_the_property_in_the_space_of_the_caller(u1_s1, space_1):
    with scopes_disabled():
        pt = PropertyType.objects.create(name='mine', space=space_1)

    created = json.loads(u1_s1.post(reverse(LIST_URL), _body(pt), content_type='application/json').content)

    with scopes_disabled():
        assert Property.objects.get(id=created['id']).space_id == space_1.id


def test_add_with_a_property_type_of_another_space_does_not_use_it(u1_s1, space_1, space_2):
    with scopes_disabled():
        foreign = PropertyType.objects.create(name='kept elsewhere', space=space_2)

    r = u1_s1.post(reverse(LIST_URL), _body(foreign), content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        used = Property.objects.get(id=json.loads(r.content)['id']).property_type
        assert used.id != foreign.id
        assert used.space_id == space_1.id
        assert PropertyType.objects.get(id=foreign.id).space_id == space_2.id
