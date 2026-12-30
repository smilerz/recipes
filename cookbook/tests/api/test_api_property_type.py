import json

import pytest
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Property, PropertyType

LIST_URL = 'api:propertytype-list'
DETAIL_URL = 'api:propertytype-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    return PropertyType.objects.get_or_create(name='test_1', space=space_1)[0]


@pytest.fixture
def obj_2(space_1, u1_s1):
    return PropertyType.objects.get_or_create(name='test_2', space=space_1)[0]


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


# get_queryset() had no query-param handling at all (fuzzy-matching UAT batch).
def test_query_param_filters_by_name(u1_s1, space_1):
    with scopes_disabled():
        match = PropertyType.objects.get_or_create(name='Sodium', space=space_1)[0]
        other = PropertyType.objects.get_or_create(name='Fiber', space=space_1)[0]

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'query': 'Sodium'}).content)['results']]

    assert match.name in names
    assert other.name not in names


# PropertyType.order is a user-controlled manual sort field (drag-to-reorder), not alphabetical —
# unlike InventoryLocation, default listing must keep respecting it, not switch to name ordering.
def test_list_default_order_respects_order_field(u1_s1, space_1):
    with scopes_disabled():
        PropertyType.objects.get_or_create(name='Zinc', space=space_1, defaults={'order': 2})
        PropertyType.objects.get_or_create(name='Ash', space=space_1, defaults={'order': 0})
        PropertyType.objects.get_or_create(name='Magnesium', space=space_1, defaults={'order': 1})

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'page_size': 100}).content)['results']]

    assert names == ['Ash', 'Magnesium', 'Zinc']


# get_queryset() called `self.queryset.filter(category__in=category)` without reassigning the
# result, so the category filter was a silent no-op.
def test_category_filter(u1_s1, space_1):
    with scopes_disabled():
        match = PropertyType.objects.get_or_create(name='Sodium', space=space_1, defaults={'category': PropertyType.NUTRITION})[0]
        other = PropertyType.objects.get_or_create(name='Peanuts', space=space_1, defaults={'category': PropertyType.ALLERGEN})[0]

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'category': PropertyType.NUTRITION}).content)['results']]

    assert match.name in names
    assert other.name not in names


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
        assert not PropertyType.objects.filter(pk=obj_1.pk).exists()


def test_a_property_type_that_a_property_uses_cannot_be_deleted(u1_s1, space_1, obj_1):
    with scopes_disabled():
        used = Property.objects.create(property_type=obj_1, property_amount=1, space=space_1)

    r = u1_s1.delete(reverse(DETAIL_URL, args=[obj_1.id]))

    assert r.status_code == 403
    with scopes_disabled():
        assert PropertyType.objects.filter(id=obj_1.id).exists()
        assert Property.objects.filter(id=used.id).exists()
