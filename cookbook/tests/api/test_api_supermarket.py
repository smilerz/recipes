import json

import pytest
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Food, Supermarket, SupermarketCategory, SupermarketCategoryRelation

LIST_URL = 'api:supermarket-list'
DETAIL_URL = 'api:supermarket-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    return Supermarket.objects.get_or_create(name='test_1', space=space_1)[0]


@pytest.fixture
def obj_2(space_1, u1_s1):
    return Supermarket.objects.get_or_create(name='test_2', space=space_1)[0]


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


def test_list_filter(obj_1, obj_2, u1_s1):
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    response = json.loads(r.content)
    assert response['count'] == 2

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?limit=1').content)
    assert response['count'] == 1

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?query=chicken').content)
    assert response['count'] == 0

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?query={obj_1.name[4:]}').content)
    assert response['count'] == 1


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


def test_list_is_deterministically_ordered_by_name(u1_s1, space_1):
    with scopes_disabled():
        Supermarket.objects.get_or_create(name='Zinc', space=space_1)
        Supermarket.objects.get_or_create(name='Ash', space=space_1)
        Supermarket.objects.get_or_create(name='Magnesium', space=space_1)

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'page_size': 100}).content)['results']]

    assert names == sorted(names, key=str.lower)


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
        assert Supermarket.objects.count() == 0


def test_merging_two_categories_that_one_supermarket_lists_keeps_one_entry(space_1, obj_1):
    with scopes_disabled():
        source = SupermarketCategory.objects.create(name='merge source', space=space_1)
        target = SupermarketCategory.objects.create(name='merge target', space=space_1)
        SupermarketCategoryRelation.objects.create(supermarket=obj_1, category=source, order=1)
        SupermarketCategoryRelation.objects.create(supermarket=obj_1, category=target, order=2)
        food = Food.objects.create(name='merge food', space=space_1, supermarket_category=source)

        source.merge_into(target)

        assert not SupermarketCategory.objects.filter(id=source.id).exists()
        assert list(SupermarketCategoryRelation.objects.filter(supermarket=obj_1).values_list('category_id', flat=True)) == [target.id]
        assert Food.objects.get(id=food.id).supermarket_category_id == target.id


def test_merging_two_categories_through_the_api_when_one_supermarket_lists_both(u1_s1, space_1, obj_1):
    with scopes_disabled():
        source = SupermarketCategory.objects.create(name='api merge source', space=space_1)
        target = SupermarketCategory.objects.create(name='api merge target', space=space_1)
        SupermarketCategoryRelation.objects.create(supermarket=obj_1, category=source, order=1)
        SupermarketCategoryRelation.objects.create(supermarket=obj_1, category=target, order=2)

    r = u1_s1.put(reverse('api:supermarketcategory-merge', args=[source.id, target.id]))

    assert r.status_code == 200
    with scopes_disabled():
        assert not SupermarketCategory.objects.filter(id=source.id).exists()
        assert list(SupermarketCategoryRelation.objects.filter(supermarket=obj_1).values_list('category_id', flat=True)) == [target.id]


def test_reordering_a_category_of_a_supermarket_does_not_rename_the_category(u1_s1, space_1, obj_1):
    with scopes_disabled():
        category = SupermarketCategory.objects.create(name='current name', space=space_1)
        relation = SupermarketCategoryRelation.objects.create(supermarket=obj_1, category=category, order=1)

    r = u1_s1.put(reverse('api:supermarketcategoryrelation-detail', args=[relation.id]),
                  {'category': {'id': category.id, 'name': 'stale name'}, 'supermarket': obj_1.id, 'order': 3}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert SupermarketCategory.objects.get(id=category.id).name == 'current name'
        assert SupermarketCategoryRelation.objects.get(id=relation.id).order == 3
