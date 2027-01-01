import json
import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest import mock

import pytest
from django.contrib import auth
from django.db import connection, transaction
from django.urls import reverse
from django_scopes import scope, scopes_disabled
from pytest_factoryboy import LazyFixture, register

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Food, Ingredient, InventoryEntry, Property, PropertyType, Recipe, ShoppingListEntry, Step, Household, SupermarketCategory, Unit, UserSpace, UserFile
from cookbook.serializer import FoodSerializer
from cookbook.tests.conftest import _forget_household_cache, _stock_food, _stock_food_other_household
from cookbook.tests.factories import (FoodFactory, HouseholdFactory, IngredientFactory, InventoryEntryFactory,
                                      InventoryLocationFactory, RecipeFactory,
                                      ShoppingListEntryFactory,
                                      SupermarketCategoryFactory)

#    ------------------ IMPORTANT -------------------
#
#  if changing any capabilities associated with food
#  you will need to ensure that it is tested against both
#  SqlLite and PostgresSQL
#  adding load_env() to settings.py will enable Postgress access
#
#    ------------------ IMPORTANT -------------------

LIST_URL = 'api:food-list'
DETAIL_URL = 'api:food-detail'
MOVE_URL = 'api:food-move'
MERGE_URL = 'api:food-merge'
STATS_URL = 'api:food-stats'
if (Food.node_order_by):
    node_location = 'sorted-child'
else:
    node_location = 'last-child'

register(FoodFactory, 'obj_1', space=LazyFixture('space_1'))
register(FoodFactory, 'obj_2', space=LazyFixture('space_1'))
register(FoodFactory, 'obj_3', space=LazyFixture('space_2'))
register(SupermarketCategoryFactory, 'cat_1', space=LazyFixture('space_1'))
register(SupermarketCategoryFactory, 'cat_2', space=LazyFixture('space_1'))


def test_food_list_schema_declares_filter_params():
    """The /api/food/ list operation MUST declare its filter query params in the
    OpenAPI schema. drf-spectacular only emits params it knows about, and the
    generated TS client forwards only declared params — so an undeclared filter
    is silently dropped (the client sends just page/page_size) and never reaches
    the backend. Guards against the food-filters feature being non-functional
    server-side."""
    from drf_spectacular.generators import SchemaGenerator

    schema = SchemaGenerator().get_schema(request=None, public=True)
    params = schema['paths']['/api/food/']['get'].get('parameters', [])
    names = {p['name'] for p in params}

    expected = {
        'query', 'ordering', 'root', 'tree', 'tree_search', 'onhand',
        'has_substitute', 'in_shopping_list', 'has_children', 'has_recipe',
        'used_in_recipes', 'ignore_shopping', 'supermarket_category',
        'has_inventory', 'inventory_location', 'expired', 'expiring_soon', 'recipe',
    }
    missing = expected - names
    assert not missing, f'/api/food/ list is missing OpenAPI query params: {sorted(missing)}'


@pytest.fixture
def false():
    return False


@pytest.fixture
def non_exist():
    return {}


@pytest.fixture()
def obj_tree_1(request, space_1):
    # copied: request.param is one dict shared by every test case using it, so changing it would leak into later cases
    params = dict(getattr(request, 'param', {}))
    inherit = params.pop('inherit', False)
    # the three foods made here, and not the first three in the table, which holds every food any other test left behind
    child_id, obj_id, parent_id = (food.id for food in FoodFactory.create_batch(3, space=space_1, **params))

    # set all foods to inherit everything
    if inherit:
        inherit = Food.inheritable_fields
        Through = Food.objects.filter(
            space=space_1).first().inherit_fields.through
        for i in inherit:
            Through.objects.bulk_create([
                Through(food_id=x, foodinheritfield_id=i.id)
                for x in Food.objects.filter(space=space_1).values_list('id', flat=True)
            ])

    Food.objects.get(id=child_id).move(
        Food.objects.get(id=obj_id), node_location)

    Food.objects.get(id=obj_id).move(
        Food.objects.get(id=parent_id), node_location)

    # whenever you move/merge a tree it's safest to re-get the object
    return Food.objects.get(id=obj_id)


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(obj_1, obj_2, u1_s1, u1_s2, space_2):
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 2
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0

    with scopes_disabled():
        # for some reason the 'path' attribute changes between the factory and the test
        obj_1 = Food.objects.get(id=obj_1.id)
        obj_2 = Food.objects.get(id=obj_2.id)
        obj_1.space = space_2
        obj_1.save()

    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 1


@pytest.fixture
def apple_and_banana(obj_1, obj_2):
    """Two foods whose names sort differently by case-insensitive and by plain string order (apple, Banana / Banana, apple)."""
    with scopes_disabled():
        Food.objects.filter(id=obj_1.id).update(name='Banana')
        Food.objects.filter(id=obj_2.id).update(name='apple')
    return obj_1, obj_2


def test_list_returns_the_foods_of_the_space_by_name_without_regard_to_case(apple_and_banana, u1_s1):
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    response = json.loads(r.content)
    assert response['count'] == 2
    assert [x['name'] for x in response['results']] == ['apple', 'Banana']


@pytest.mark.parametrize('cut', ['page_size=1', 'limit=1', 'query=&limit=1'])
def test_list_page_size_and_limit_cut_the_page(apple_and_banana, u1_s1, cut):
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?{cut}').content)
    assert [x['name'] for x in response['results']] == ['apple']


@pytest.mark.parametrize('query, names', [('', ['apple', 'Banana']), ('chicken', []), ('anan', ['Banana'])])
def test_list_query_finds_foods_by_part_of_their_name(apple_and_banana, u1_s1, query, names):
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?query={query}').content)
    assert response['count'] == len(names)
    assert [x['name'] for x in response['results']] == names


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


def test_food_image_set_and_read(u1_s1, obj_1, space_1):
    """food_image (#42 restoration: dropped during a chain rebaseline) is
    writable via a nested {id} write and read back with a preview link."""
    from django.core.files.uploadedfile import SimpleUploadedFile
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        uf = UserFile.objects.create(name='food_photo', file=SimpleUploadedFile('f.txt', b'x'), created_by=user, space=space_1)

    r = u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_image': {'id': uf.id}}, content_type='application/json')
    assert r.status_code == 200
    assert json.loads(r.content)['food_image']['id'] == uf.id

    fetched = json.loads(u1_s1.get(reverse(DETAIL_URL, args={obj_1.id})).content)
    assert fetched['food_image']['id'] == uf.id
    assert 'preview' in fetched['food_image']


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


def test_add_duplicate(u1_s1, u1_s2, obj_1, obj_3):
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 1
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': obj_1.name},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 201
    assert response['id'] == obj_1.id
    assert response['name'] == obj_1.name
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1

    r = u1_s2.post(
        reverse(LIST_URL),
        {'name': obj_1.name},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 201
    assert response['id'] != obj_1.id
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 2


def test_delete(u1_s1, u1_s2, obj_1, obj_tree_1):
    with scopes_disabled():
        before = Food.objects.count()

    r = u1_s2.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )
    assert r.status_code == 404
    with scopes_disabled():
        assert Food.objects.count() == before

    # should delete self and child, leaving parent
    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={obj_tree_1.id}
        )
    )

    assert r.status_code == 204
    with scopes_disabled():
        assert Food.objects.count() == before - 2
        assert Food.find_problems() == ([], [], [], [], [])


def test_move(u1_s1, obj_tree_1, obj_2, obj_3, space_1):
    with scope(space=space_1):
        # for some reason the 'path' attribute changes between the factory and the test when using both obj_tree and obj
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        parent = obj_tree_1.get_parent()
        assert parent.get_num_children() == 1
        assert parent.get_descendant_count() == 2
        assert Food.get_root_nodes().filter(space=space_1).count() == 2

    url = reverse(MOVE_URL, args=[obj_tree_1.id, obj_2.id])

    # move child to new parent, only HTTP put method should work
    r = u1_s1.get(url)
    assert r.status_code == 405
    r = u1_s1.post(url)
    assert r.status_code == 405
    r = u1_s1.delete(url)
    assert r.status_code == 405
    r = u1_s1.put(url)
    assert r.status_code == 200
    # The frontend OpenAPI client expects the move endpoint to return the
    # updated Food (per the schema). Returning a generic {msg: ...} body
    # makes FoodFromJSON crash on `.map(undefined)` for required nested
    # arrays, surfacing as a generic "Error while updating" toast even
    # though the move succeeded server-side. Assert the response is a
    # serialized Food.
    body = json.loads(r.content)
    assert body.get('id') == obj_tree_1.id, f"move response should be the moved Food: {body}"
    assert body.get('name') == obj_tree_1.name
    with scopes_disabled():
        # django-treebeard bypasses django ORM so object needs retrieved again
        parent = Food.objects.get(pk=parent.id)
        obj_2 = Food.objects.get(pk=obj_2.id)
        assert parent.get_num_children() == 0
        assert parent.get_descendant_count() == 0
        assert obj_2.get_num_children() == 1
        assert obj_2.get_descendant_count() == 2

    # run diagnostic to find problems - none should be found
    with scopes_disabled():
        assert Food.find_problems() == ([], [], [], [], [])


def test_move_errors(u1_s1, obj_tree_1, obj_3, space_1):
    with scope(space=space_1):
        # for some reason the 'path' attribute changes between the factory and the test when using both obj_tree and obj
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        parent = obj_tree_1.get_parent()
    # move child to root
    r = u1_s1.put(reverse(MOVE_URL, args=[obj_tree_1.id, 0]))
    assert r.status_code == 200
    with scopes_disabled():
        assert Food.get_root_nodes().filter(space=space_1).count() == 2

    # attempt to move to non-existent parent
    r = u1_s1.put(
        reverse(MOVE_URL, args=[parent.id, 9999])
    )
    assert r.status_code == 404

    # attempt to move non-existent mode to parent
    r = u1_s1.put(
        reverse(MOVE_URL, args=[9999, parent.id])
    )
    assert r.status_code == 404

    # attempt to move to wrong space
    r = u1_s1.put(
        reverse(MOVE_URL, args=[obj_tree_1.id, obj_3.id])
    )
    assert r.status_code == 404


# TODO: figure out how to generalize this to be all related objects
def test_merge_ingredients(obj_tree_1, u1_s1, space_1):
    with scope(space=space_1):
        parent = obj_tree_1.get_parent()
        child = obj_tree_1.get_descendants()[0]
        IngredientFactory.create(food=parent, space=space_1)
        IngredientFactory.create(food=child, space=space_1)
        assert parent.get_num_children() == 1
        assert parent.get_descendant_count() == 2
        assert Ingredient.objects.count() == 2
        assert parent.ingredient_set.count() == 1
        assert obj_tree_1.ingredient_set.count() == 0
        assert child.ingredient_set.count() == 1

    # merge a food with an ingredient (it has no children) into another food
    r = u1_s1.put(reverse(MERGE_URL, args=[child.id, obj_tree_1.id]))
    assert r.status_code == 200
    with scope(space=space_1):
        # django-treebeard bypasses django ORM so object needs retrieved again
        with pytest.raises(Food.DoesNotExist):
            Food.objects.get(pk=child.id)
        obj_tree_1 = Food.objects.get(pk=obj_tree_1.id)
        assert obj_tree_1.ingredient_set.count() == 1  # now has child's ingredient


def test_merge_shopping_entries(obj_tree_1, u1_s1, space_1):
    with scope(space=space_1):
        parent = obj_tree_1.get_parent()
        child = obj_tree_1.get_descendants()[0]
        ShoppingListEntryFactory.create(food=parent, space=space_1)
        ShoppingListEntryFactory.create(food=child, space=space_1)
        assert parent.get_num_children() == 1
        assert parent.get_descendant_count() == 2
        assert ShoppingListEntry.objects.count() == 2
        assert parent.shopping_entries.count() == 1
        assert obj_tree_1.shopping_entries.count() == 0
        assert child.shopping_entries.count() == 1

    # merge a food with a shopping list entry (it has no children) into another food
    r = u1_s1.put(reverse(MERGE_URL, args=[child.id, obj_tree_1.id]))
    assert r.status_code == 200
    with scope(space=space_1):
        # django-treebeard bypasses django ORM so object needs retrieved again
        with pytest.raises(Food.DoesNotExist):
            Food.objects.get(pk=child.id)
        obj_tree_1 = Food.objects.get(pk=obj_tree_1.id)
        assert obj_tree_1.shopping_entries.count() == 1  # now has child's ingredient


def test_merge_a_food_with_children_moves_its_children_and_its_ingredients(obj_tree_1, obj_1, u1_s1, space_1):
    with scope(space=space_1):
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        parent = obj_tree_1.get_parent()
        child = obj_tree_1.get_descendants()[0]
        IngredientFactory.create(food=parent, space=space_1)
        assert parent.get_descendant_count() == 2
        obj_1 = Food.objects.get(id=obj_1.id)
        assert obj_1.get_num_children() == 0

    r = u1_s1.put(reverse(MERGE_URL, args=[parent.id, obj_1.id]))
    assert r.status_code == 200

    with scope(space=space_1):
        assert not Food.objects.filter(pk=parent.id).exists()
        obj_1 = Food.objects.get(id=obj_1.id)
        assert obj_1.ingredient_set.count() == 1
        assert [f.id for f in obj_1.get_children()] == [obj_tree_1.id]
        assert [f.id for f in Food.objects.get(id=obj_tree_1.id).get_children()] == [child.id]
    with scopes_disabled():
        assert Food.find_problems() == ([], [], [], [], [])


def test_merge_inventory_entries(obj_tree_1, space_1):
    """Food.merge_into reassigns inventory lots to the target instead of cascade-deleting them.

    The Open Data importer (open_data_importer.py) merges duplicate foods via this model method,
    where InventoryEntry.food CASCADE would otherwise silently delete the source's lots.
    """
    with scope(space=space_1):
        child = obj_tree_1.get_descendants()[0]
        location = InventoryLocationFactory(space=space_1)
        entry = InventoryEntryFactory(space=space_1, food=child, inventory_location=location, amount=2)
        assert InventoryEntry.objects.filter(food=child).count() == 1

        child.merge_into(obj_tree_1)

        # the lot survives, reassigned to the target — not cascade-deleted with the source
        assert InventoryEntry.objects.filter(food=obj_tree_1).count() == 1
        entry.refresh_from_db()
        assert entry.food_id == obj_tree_1.id


def test_merge_into_moves_the_children_of_the_source_to_the_target_and_keeps_their_data(space_1):
    with scope(space=space_1):
        target, source, child, grandchild = FoodFactory.create_batch(4, space=space_1)
        child.move(source, 'last-child')
        grandchild.move(Food.objects.get(id=child.id), 'last-child')
        ingredient = IngredientFactory(food=Food.objects.get(id=child.id), space=space_1)

        Food.objects.get(id=source.id).merge_into(Food.objects.get(id=target.id))

        assert not Food.objects.filter(id=source.id).exists()
        assert [f.id for f in Food.objects.get(id=target.id).get_children()] == [child.id]
        assert [f.id for f in Food.objects.get(id=child.id).get_children()] == [grandchild.id]
        ingredient.refresh_from_db()
        assert ingredient.food_id == child.id
        assert Food.find_problems() == ([], [], [], [], [])


def test_merge_copies_pantry_fields_when_empty(obj_tree_1, space_1):
    """merge_into carries shelf_life_days/shopping_amount to the target when the target has none."""
    with scope(space=space_1):
        child = obj_tree_1.get_descendants()[0]
        child.shelf_life_days = 14
        child.save()
        assert obj_tree_1.shelf_life_days is None

        child.merge_into(obj_tree_1)

        assert Food.objects.get(id=obj_tree_1.id).shelf_life_days == 14


def test_merge_keeps_the_pantry_fields_the_target_already_has(obj_tree_1, space_1):
    with scope(space=space_1):
        child = obj_tree_1.get_descendants()[0]
        child.shelf_life_days = 14
        child.shopping_amount = Decimal('9')
        child.save()
        obj_tree_1.shelf_life_days = 5
        obj_tree_1.shopping_amount = Decimal('2')
        obj_tree_1.save()

        child.merge_into(obj_tree_1)

        target = Food.objects.get(id=obj_tree_1.id)
        assert (target.shelf_life_days, target.shopping_amount) == (5, Decimal('2'))


def test_merge(u1_s1, obj_tree_1, obj_1, obj_3, space_1):
    with scope(space=space_1):
        # for some reason the 'path' attribute changes between the factory and the test when using both obj_tree and obj
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        parent = obj_tree_1.get_parent()
        child = obj_tree_1.get_descendants()[0]
        assert parent.get_num_children() == 1
        assert parent.get_descendant_count() == 2
        assert Food.get_root_nodes().filter(space=space_1).count() == 2
        assert Food.objects.count() == 4

    # merge food with no children with another food, only HTTP put method should work
    url = reverse(MERGE_URL, args=[child.id, obj_tree_1.id])
    r = u1_s1.get(url)
    assert r.status_code == 405
    r = u1_s1.post(url)
    assert r.status_code == 405
    r = u1_s1.delete(url)
    assert r.status_code == 405
    r = u1_s1.put(url)
    assert r.status_code == 200
    with scope(space=space_1):
        # django-treebeard bypasses django ORM so object needs retrieved again
        with pytest.raises(Food.DoesNotExist):
            Food.objects.get(pk=child.id)
        obj_tree_1 = Food.objects.get(pk=obj_tree_1.id)
        assert parent.get_num_children() == 1
        assert parent.get_descendant_count() == 1

    # merge food with children with another food
    r = u1_s1.put(reverse(MERGE_URL, args=[parent.id, obj_1.id]))
    assert r.status_code == 200
    with scope(space=space_1):
        # django-treebeard bypasses django ORM so object needs retrieved again
        with pytest.raises(Food.DoesNotExist):
            Food.objects.get(pk=parent.id)
        obj_1 = Food.objects.get(pk=obj_1.id)
        assert obj_1.get_num_children() == 1
        assert obj_1.get_descendant_count() == 1

    # run diagnostic to find problems - none should be found
    with scopes_disabled():
        assert Food.find_problems() == ([], [], [], [], [])


def test_merge_errors(u1_s1, obj_tree_1, obj_3, space_1):
    with scope(space=space_1):
        # for some reason the 'path' attribute changes between the factory and the test when using both obj_tree and obj
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        parent = obj_tree_1.get_parent()

    # attempt to merge with non-existent parent
    r = u1_s1.put(
        reverse(MERGE_URL, args=[obj_tree_1.id, 9999])
    )
    assert r.status_code == 404
    assert json.loads(r.content)['msg'] == 'No food with id 9999 exists'

    # attempt to merge non-existent node to parent
    r = u1_s1.put(
        reverse(MERGE_URL, args=[9999, obj_tree_1.id])
    )
    assert r.status_code == 404
    assert json.loads(r.content)['msg'] == 'No food with id 9999 exists'
    # attempt to move to wrong space
    r = u1_s1.put(
        reverse(MERGE_URL, args=[obj_tree_1.id, obj_3.id])
    )
    assert r.status_code == 404
    assert json.loads(r.content)['msg'] == f'No food with id {obj_3.id} exists'

    # attempt to merge with child
    r = u1_s1.put(
        reverse(MERGE_URL, args=[parent.id, obj_tree_1.id])
    )
    assert r.status_code == 403
    assert json.loads(r.content)['msg'] == 'Cannot merge with child object!'

    # attempt to merge with self
    r = u1_s1.put(
        reverse(MERGE_URL, args=[obj_tree_1.id, obj_tree_1.id])
    )
    assert r.status_code == 403
    assert json.loads(r.content)['msg'] == 'Cannot merge with the same object!'

    # none of the refused merges removed a food
    with scopes_disabled():
        assert Food.objects.filter(id__in=[obj_tree_1.id, parent.id, obj_3.id]).count() == 3


def test_root_filter(obj_tree_1, obj_2, obj_3, u1_s1):
    with scope(space=obj_tree_1.space):
        # for some reason the 'path' attribute changes between the factory and the test when using both obj_tree and obj
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        obj_2 = Food.objects.get(id=obj_2.id)
        parent = obj_tree_1.get_parent()

    # should return root objects in the space (obj_1, obj_2), ignoring query filters
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?root=0').content)
    assert len(response['results']) == 2

    # django_tree bypasses ORM - best to retrieve all changed objects
    with scopes_disabled():
        obj_2.move(parent, node_location)
        obj_2 = Food.objects.get(id=obj_2.id)
        parent = Food.objects.get(id=parent.id)
    # should return direct children of parent (obj_tree_1, obj_2), ignoring query filters
    response = json.loads(
        u1_s1.get(f'{reverse(LIST_URL)}?root={parent.id}').content)
    assert response['count'] == 2
    response = json.loads(u1_s1.get(
        f'{reverse(LIST_URL)}?root={parent.id}&query={obj_2.name[4:]}').content)
    assert response['count'] == 2


def test_tree_filter(obj_tree_1, obj_2, obj_3, u1_s1):
    with scope(space=obj_tree_1.space):
        # for some reason the 'path' attribute changes between the factory and the test when using both obj_tree and obj
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        obj_2 = Food.objects.get(id=obj_2.id)
        parent = obj_tree_1.get_parent()
        obj_2.move(parent, node_location)
        obj_2 = Food.objects.get(id=obj_2.id)

    # should return full tree starting at, but excluding parent (obj_tree_1, obj_2), ignoring query filters
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?tree={parent.id}').content)
    assert response['count'] == 4
    # filtering is ignored - should return identical results as ?tree=x
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?tree={parent.id}&query={obj_2.name[4:]}').content)
    assert response['count'] == 4


# This is more about the model than the API - should this be moved to a different test?
@pytest.mark.parametrize("obj_tree_1, field, inherit, new_val", [
    ({'has_category': True, 'inherit': True},
     'supermarket_category', True, 'cat_1'),
    ({'has_category': True, 'inherit': False},
     'supermarket_category', False, 'cat_1'),
    ({'ignore_shopping': True, 'inherit': True}, 'ignore_shopping', True, 'false'),
    ({'ignore_shopping': True, 'inherit': False},
     'ignore_shopping', False, 'false'),
    ({'substitute_children': True, 'inherit': True},
     'substitute_children', True, 'false'),
    ({'substitute_children': True, 'inherit': False},
     'substitute_children', False, 'false'),
    ({'substitute_siblings': True, 'inherit': True},
     'substitute_siblings', True, 'false'),
    ({'substitute_siblings': True, 'inherit': False},
     'substitute_siblings', False, 'false'),
], indirect=['obj_tree_1'])  # indirect=True populates magic variable request.param of obj_tree_1 with the parameter
def test_inherit(request, obj_tree_1, field, inherit, new_val, u1_s1):
    with scope(space=obj_tree_1.space):
        parent = obj_tree_1.get_parent()
        child = obj_tree_1.get_descendants()[0]

    new_val = request.getfixturevalue(new_val)
    # if this test passes it demonstrates that inheritance works
    #  when moving to a parent as each food is created with a different category
    assert (getattr(parent, field) == getattr(
        obj_tree_1, field)) in [inherit, True]
    assert (getattr(obj_tree_1, field) == getattr(
        child, field)) in [inherit, True]
    # change parent to a new value
    setattr(parent, field, new_val)
    with scope(space=parent.space):
        parent.save()  # trigger post-save signal
        # get the objects again because values are cached
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        child = Food.objects.get(id=child.id)
    # when changing parent value the obj value should be same if inherited
    assert (getattr(obj_tree_1, field) == new_val) == inherit
    assert (getattr(child, field) == new_val) == inherit


# TODO add test_inherit with child_inherit


@pytest.mark.parametrize("obj_tree_1", [
    ({
        'has_category': True,
        'inherit': False,
        'ignore_shopping': True,
        'substitute_children': True,
        'substitute_siblings': True,
    }),
], indirect=['obj_tree_1'])
@pytest.mark.parametrize("global_reset", [True, False])
@pytest.mark.parametrize("field", ['ignore_shopping', 'substitute_children', 'substitute_siblings', 'supermarket_category'])
def test_reset_inherit_space_fields(obj_tree_1, space_1, global_reset, field):
    with scope(space=space_1):
        parent = obj_tree_1.get_parent()
        child = obj_tree_1.get_descendants()[0]

        if field == 'supermarket_category':
            assert parent.supermarket_category != child.supermarket_category
            assert parent.supermarket_category != obj_tree_1.supermarket_category
        else:
            setattr(obj_tree_1, field, False)
            obj_tree_1.save()
            assert getattr(parent, field) == getattr(child, field)
            assert getattr(parent, field) != getattr(obj_tree_1, field)

        if global_reset:
            # set default inherit fields
            space_1.food_inherit.add(*Food.inheritable_fields.values_list('id', flat=True))
            parent.reset_inheritance(space=space_1)
        else:
            obj_tree_1.child_inherit_fields.set(Food.inheritable_fields.values_list('id', flat=True))
            obj_tree_1.save()
            parent.reset_inheritance(space=space_1, food=obj_tree_1)
        # djangotree bypasses ORM and need to be retrieved again
        obj_tree_1 = Food.objects.get(id=obj_tree_1.id)
        parent = Food.objects.get(id=parent.id)
        child = Food.objects.get(id=child.id)

        assert (getattr(parent, field) == getattr(obj_tree_1, field)) == global_reset
        assert getattr(obj_tree_1, field) == getattr(child, field)


def test_reset_inherit_on_a_space_without_foods_leaves_other_spaces_alone(space_1, space_2):
    """Resetting a space that has no foods must not touch the inherit fields of another space's foods."""
    with scopes_disabled():
        other_food = FoodFactory(space=space_2)
        other_food.inherit_fields.set(Food.inheritable_fields.filter(field='ignore_shopping'))
        space_1.food_inherit.add(*Food.inheritable_fields.values_list('id', flat=True))

        Food.reset_inheritance(space=space_1)

        assert list(other_food.inherit_fields.values_list('field', flat=True)) == ['ignore_shopping']


def test_food_pantry_fields_roundtrip(obj_1, u1_s1, space_1):
    """shelf_life_days, shopping_amount, and the shopping-pack units round-trip on the food serializer."""
    with scopes_disabled():
        Unit.objects.create(name='pack-lb', space=space_1)
        Unit.objects.create(name='recipe-g', space=space_1)

    r = u1_s1.patch(
        reverse(DETAIL_URL, args=[obj_1.id]),
        {
            'shelf_life_days': 7,
            'shopping_amount': '5.0',
            'preferred_shopping_unit': {'name': 'pack-lb'},
            'preferred_unit': {'name': 'recipe-g'},
        },
        content_type='application/json',
    )
    assert r.status_code == 200

    body = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).content)
    assert body['shelf_life_days'] == 7
    assert float(body['shopping_amount']) == 5.0
    assert body['preferred_shopping_unit']['name'] == 'pack-lb'
    assert body['preferred_unit']['name'] == 'recipe-g'


def test_food_substitute_roundtrip(obj_1, u1_s1, space_1):
    """Direct substitutes can be set, replaced and cleared through the food serializer."""
    with scopes_disabled():
        sub_a = Food.objects.create(name='sub-a', space=space_1)
        sub_b = Food.objects.create(name='sub-b', space=space_1)

    def patch_substitutes(foods):
        r = u1_s1.patch(
            reverse(DETAIL_URL, args=[obj_1.id]),
            {'substitute': [{'id': f.id, 'name': f.name} for f in foods]},
            content_type='application/json',
        )
        assert r.status_code == 200
        body = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).content)
        return {s['id'] for s in body['substitute']}

    assert patch_substitutes([sub_a, sub_b]) == {sub_a.id, sub_b.id}
    assert patch_substitutes([sub_a]) == {sub_a.id}
    assert patch_substitutes([]) == set()


def test_onhand(obj_1, u1_s1, u2_s1, space_1):
    """The food_onhand toggle writes household inventory, not onhand_users (P1.3-B)."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    # both users share a household — pantry inventory is household-scoped
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
        obj_1.onhand_users.add(user1)  # legacy onhand data that the toggle must retire on OFF
    _forget_household_cache()

    # user1 marks on-hand -> creates exactly one inventory lot in the household default location
    r = u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_onhand': True}, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        assert InventoryEntry.objects.filter(food=obj_1, inventory_location__household=household, amount__gt=0).count() == 1

    # both household members see it — via inventory, not onhand_users
    assert json.loads(u1_s1.get(reverse(DETAIL_URL, args={obj_1.id})).content)['food_onhand'] is True
    assert json.loads(u2_s1.get(reverse(DETAIL_URL, args={obj_1.id})).content)['food_onhand'] is True

    # idempotent: toggling on again does not add a second lot
    u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_onhand': True}, content_type='application/json')
    with scopes_disabled():
        assert InventoryEntry.objects.filter(food=obj_1, inventory_location__household=household, amount__gt=0).count() == 1

    # user1 marks off-hand -> zeroes the household lots AND clears legacy onhand_users
    r = u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_onhand': False}, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=obj_1, inventory_location__household=household, amount__gt=0).exists()
        assert not obj_1.onhand_users.filter(id=user1.id).exists()
    assert json.loads(u1_s1.get(reverse(DETAIL_URL, args={obj_1.id})).content)['food_onhand'] is False
    assert json.loads(u2_s1.get(reverse(DETAIL_URL, args={obj_1.id})).content)['food_onhand'] is False


def test_onhand_requires_household(obj_1, u1_s1, space_1):
    """Marking a food on-hand with no household fails with a clear message (P1.3-B decision)."""
    r = u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_onhand': True}, content_type='application/json')
    assert r.status_code == 400
    assert 'household' in json.dumps(r.json()).lower()
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=obj_1).exists()


def test_onhand_autofills_expiry_from_shelf_life(u1_s1, space_1):
    """FR-D1: marking a shelf-life food on-hand auto-dates the created lot (add_food_to_pantry path)."""
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        invalidate_household_cache(UserSpace.objects.get(user=user, space=space_1))
        food = FoodFactory(space=space_1, shelf_life_days=5)

    r = u1_s1.patch(reverse(DETAIL_URL, args={food.id}), {'food_onhand': True}, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        lot = InventoryEntry.objects.get(food=food, inventory_location__household=household, amount__gt=0)
        assert lot.expires == date.today() + timedelta(days=5)


def test_batch_onhand_household(u1_s1, u2_s1, space_1):
    """batch_update on_hand writes household inventory, visible to all members (P1.4)."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    with scopes_disabled():
        food1 = FoodFactory(space=space_1)
        food2 = FoodFactory(space=space_1)

        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
    _forget_household_cache()

    # batch mark on_hand=True via user1 -> one inventory lot per food in the household
    r = u1_s1.put(
        reverse('api:food-batch-update'),
        {'foods': [food1.id, food2.id], 'on_hand': True},
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        for f in (food1, food2):
            assert InventoryEntry.objects.filter(food=f, inventory_location__household=household, amount__gt=0).count() == 1

    # both household members see them on-hand (via inventory)
    assert json.loads(u1_s1.get(reverse(DETAIL_URL, args={food1.id})).content)['food_onhand'] is True
    assert json.loads(u2_s1.get(reverse(DETAIL_URL, args={food1.id})).content)['food_onhand'] is True

    # batch mark on_hand=False via user1 -> lots zeroed
    r = u1_s1.put(
        reverse('api:food-batch-update'),
        {'foods': [food1.id, food2.id], 'on_hand': False},
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        for f in (food1, food2):
            assert not InventoryEntry.objects.filter(food=f, inventory_location__household=household, amount__gt=0).exists()
    assert json.loads(u2_s1.get(reverse(DETAIL_URL, args={food1.id})).content)['food_onhand'] is False


def test_batch_onhand_requires_household(u1_s1, space_1):
    """batch_update on_hand with no household fails with a clear message (P1.4)."""
    with scopes_disabled():
        food1 = FoodFactory(space=space_1)
    r = u1_s1.put(
        reverse('api:food-batch-update'),
        {'foods': [food1.id], 'on_hand': True},
        content_type='application/json',
    )
    assert r.status_code == 400
    assert 'household' in json.dumps(r.json()).lower()
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=food1).exists()


def test_batch_onhand_no_household_does_not_partial_write(u1_s1, space_1, cat_1):
    """A no-household on_hand batch fails before committing sibling fields — no partial write."""
    with scopes_disabled():
        food1 = FoodFactory(space=space_1)
    r = u1_s1.put(
        reverse('api:food-batch-update'),
        {'foods': [food1.id], 'category': cat_1.id, 'on_hand': True},
        content_type='application/json',
    )
    assert r.status_code == 400
    with scopes_disabled():
        food1.refresh_from_db()
        # the category in the same request must NOT have been persisted
        assert food1.supermarket_category_id is None


def test_shopping_status_scoped_to_household(u1_s1, u2_s1, space_1):
    """shopping_status annotation should only reflect entries from household members, not all space users."""
    user1 = auth.get_user(u1_s1)
    auth.get_user(u2_s1)

    with scopes_disabled():
        food = FoodFactory(space=space_1)
        # user1 adds food to their shopping list
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user1, checked=False)

    # user1 sees shopping=True (their own entry)
    r1 = json.loads(u1_s1.get(reverse(DETAIL_URL, args={food.id})).content)
    assert str(r1['shopping']) == 'True'

    # user2 is NOT in user1's household — should NOT see shopping=True
    r2 = json.loads(u2_s1.get(reverse(DETAIL_URL, args={food.id})).content)
    assert str(r2['shopping']) == 'False', "shopping status should be scoped to household, not entire space"


def test_shopping_status_household_shared(u1_s1, u2_s1, space_1):
    """shopping_status annotation should be True for household members when any member has an entry."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
        food = FoodFactory(space=space_1)
        # user1 adds food to their shopping list
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user1, checked=False)

    # clear cached household user ids
    _forget_household_cache()

    # user1 sees shopping=True (their own entry)
    r1 = json.loads(u1_s1.get(reverse(DETAIL_URL, args={food.id})).content)
    assert str(r1['shopping']) == 'True'

    # user2 IS in user1's household — should also see shopping=True
    r2 = json.loads(u2_s1.get(reverse(DETAIL_URL, args={food.id})).content)
    assert str(r2['shopping']) == 'True'


def test_shopping_status_checked_excluded(u1_s1, space_1):
    """Checked shopping list entries should NOT set shopping_status=True."""
    user1 = auth.get_user(u1_s1)

    with scopes_disabled():
        food = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user1, checked=True)

    r = json.loads(u1_s1.get(reverse(DETAIL_URL, args={food.id})).content)
    assert str(r['shopping']) == 'False'


def test_available_substitutes_empty_when_none_onhand(u1_s1, space_1):
    """When a food has substitutes but none are on-hand, the field is empty."""
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        sub1 = FoodFactory(space=space_1)
        sub2 = FoodFactory(space=space_1)
        food.substitute.add(sub1, sub2)

    r = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[food.id])).content)
    assert r['available_substitutes'] == []


def test_available_substitutes_only_onhand_returned(u1_s1, space_1):
    """Only substitutes on hand in the caller's household are returned. Off-hand
    substitutes are filtered out."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        onhand_sub = FoodFactory(space=space_1)
        offhand_sub = FoodFactory(space=space_1)
        food.substitute.add(onhand_sub, offhand_sub)
        _stock_food(onhand_sub, user, space_1)

    r = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[food.id])).content)
    ids = [s['id'] for s in r['available_substitutes']]
    assert onhand_sub.id in ids
    assert offhand_sub.id not in ids


def test_available_substitutes_empty_without_any_substitute(u1_s1, space_1):
    """A food with no substitute set returns an empty list."""
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[food.id])).content)
    assert r['available_substitutes'] == []


def test_available_substitutes_empty_on_list_endpoint(u1_s1, space_1):
    """available_substitutes is detail-only. The list endpoint returns [] for
    every food regardless of on-hand substitutes — populating it on list would
    issue one query per food (N+1)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        onhand_sub = FoodFactory(space=space_1)
        food.substitute.add(onhand_sub)
        _stock_food(onhand_sub, user, space_1)

    r = json.loads(u1_s1.get(reverse(LIST_URL)).content)
    target = next(f for f in r['results'] if f['id'] == food.id)
    assert target['available_substitutes'] == []


# ==================== tree_search expansion (E-8) ====================

def _tree_search(client, **params):
    """Helper: GET food list with tree_search=true plus the given filter params."""
    qs = '&'.join([f'{k}={v}' for k, v in params.items()])
    r = client.get(f'{reverse(LIST_URL)}?tree_search=true&{qs}')
    assert r.status_code == 200
    return json.loads(r.content)


def test_tree_search_without_filter_returns_unchanged(u1_s1, space_1):
    """tree_search=true is a no-op when no filter is active — the flat list
    is returned untouched, no matched_filter annotation."""
    with scopes_disabled():
        f1 = FoodFactory(space=space_1)
        f2 = FoodFactory(space=space_1)

    r = _tree_search(u1_s1)
    ids = [f['id'] for f in r['results']]
    assert f1.id in ids and f2.id in ids
    # matched_filter is present but null when no expansion occurred
    for food in r['results']:
        assert food['matched_filter'] is None


def test_tree_search_includes_ancestors_of_matched_descendant(u1_s1, space_1):
    """With tree_search=true + a filter that matches only a descendant,
    the response includes that descendant AND every ancestor on its path.
    Ancestors are annotated matched_filter=False; the descendant is True."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        root = FoodFactory(space=space_1)
        middle = FoodFactory(space=space_1)
        leaf = FoodFactory(space=space_1)
        middle.move(root, 'first-child')
        leaf.move(Food.objects.get(id=middle.id), 'first-child')
        # leaf is on-hand; ancestors are not
        _stock_food(Food.objects.get(id=leaf.id), user, space_1)

    _forget_household_cache()

    r = _tree_search(u1_s1, onhand='true')
    by_id = {f['id']: f for f in r['results']}
    assert leaf.id in by_id
    assert middle.id in by_id
    assert root.id in by_id
    assert by_id[leaf.id]['matched_filter'] is True
    assert by_id[middle.id]['matched_filter'] is False
    assert by_id[root.id]['matched_filter'] is False


def test_tree_search_excludes_unrelated_siblings(u1_s1, space_1):
    """Filter expansion adds ancestors only — siblings on unrelated
    branches are NOT pulled in."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        root = FoodFactory(space=space_1)
        branch_a = FoodFactory(space=space_1)
        branch_b = FoodFactory(space=space_1)
        leaf_a = FoodFactory(space=space_1)
        leaf_b = FoodFactory(space=space_1)
        branch_a.move(root, 'first-child')
        branch_b.move(root, 'first-child')
        leaf_a.move(Food.objects.get(id=branch_a.id), 'first-child')
        leaf_b.move(Food.objects.get(id=branch_b.id), 'first-child')
        # only leaf_a is on-hand
        _stock_food(Food.objects.get(id=leaf_a.id), user, space_1)

    _forget_household_cache()

    r = _tree_search(u1_s1, onhand='true')
    ids = {f['id'] for f in r['results']}
    assert leaf_a.id in ids
    assert branch_a.id in ids
    assert root.id in ids
    assert leaf_b.id not in ids  # unrelated leaf
    assert branch_b.id not in ids  # unrelated ancestor branch


# --- C2: FoodViewSet.shopping add path (regression: create+return were dropped
#     when the substitutes action was added, so the non-delete PUT fell off the
#     end returning None -> 500). ---

def test_shopping_action_adds_food_to_list(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]),
                  {'amount': 2}, content_type='application/json')
    assert r.status_code == 204
    with scopes_disabled():
        entries = ShoppingListEntry.objects.filter(food=food, space=space_1)
        assert entries.count() == 1
        assert entries.first().amount == 2


def test_shopping_action_unit_not_found_returns_400(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]),
                  {'amount': 1, 'unit': 999999}, content_type='application/json')
    assert r.status_code == 400
    assert json.loads(r.content)['error'] == 'Unit not found in current space'
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(food=food).exists()


def test_shopping_action_bad_amount_returns_400(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]),
                  {'amount': 'notanumber'}, content_type='application/json')
    assert r.status_code == 400
    assert 'Invalid amount' in json.loads(r.content)['error']
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(food=food).exists()


# ==================== create_from_recipe action ====================

def test_create_from_recipe_creates_and_links_food(u1_s1, space_1):
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1)

    r = u1_s1.post(reverse('api:food-create-from-recipe'),
                   {'recipe': recipe.id, 'name': 'Sourdough Bread'},
                   content_type='application/json')
    assert r.status_code == 201
    with scopes_disabled():
        food = Food.objects.get(recipe=recipe)
        assert food.name == 'Sourdough Bread'
    assert json.loads(r.content)['id'] == food.id


def test_create_from_recipe_is_idempotent(u1_s1, space_1):
    """get_or_create semantics: calling it again for the same recipe returns the
    existing food rather than creating a second one linked to the same recipe."""
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1)

    first = u1_s1.post(reverse('api:food-create-from-recipe'),
                       {'recipe': recipe.id, 'name': 'Sourdough Bread'},
                       content_type='application/json')
    second = u1_s1.post(reverse('api:food-create-from-recipe'),
                        {'recipe': recipe.id, 'name': 'Sourdough Bread'},
                        content_type='application/json')
    assert second.status_code == 200
    assert json.loads(first.content)['id'] == json.loads(second.content)['id']
    with scopes_disabled():
        assert Food.objects.filter(recipe=recipe).count() == 1


def test_create_from_recipe_requires_recipe(u1_s1, space_1):
    r = u1_s1.post(reverse('api:food-create-from-recipe'),
                   {'name': 'Sourdough Bread'}, content_type='application/json')
    assert r.status_code == 400
    assert 'recipe is required' in json.loads(r.content)['error']
    with scopes_disabled():
        assert not Food.objects.filter(name='Sourdough Bread').exists()


def test_create_from_recipe_recipe_must_be_in_space(u1_s1, space_2):
    with scopes_disabled():
        other_space_recipe = RecipeFactory(space=space_2)

    r = u1_s1.post(reverse('api:food-create-from-recipe'),
                   {'recipe': other_space_recipe.id, 'name': 'Sourdough Bread'},
                   content_type='application/json')
    assert r.status_code == 400
    assert 'must exist in the current space' in json.loads(r.content)['error']
    with scopes_disabled():
        assert not Food.objects.filter(name='Sourdough Bread').exists()
        assert not Food.objects.filter(recipe=other_space_recipe).exists()


def test_create_from_recipe_name_collision_with_different_recipe_is_rejected(u1_s1, space_1):
    """Food.recipe is a single-valued FK — a food can only ever point to one recipe. Before
    the fix, a name collision with a food already linked to a DIFFERENT recipe silently
    reassigned that food's recipe FK (get_or_create finds the existing row, then the view
    unconditionally overwrote food.recipe), orphaning the original recipe's link with no
    warning. Must now refuse with 400 instead, leaving the original link untouched."""
    with scopes_disabled():
        recipe_a = RecipeFactory(space=space_1)
        recipe_b = RecipeFactory(space=space_1)
        first = u1_s1.post(reverse('api:food-create-from-recipe'),
                           {'recipe': recipe_a.id, 'name': 'Milk'},
                           content_type='application/json')
        assert first.status_code == 201
        food_id = json.loads(first.content)['id']

    r = u1_s1.post(reverse('api:food-create-from-recipe'),
                   {'recipe': recipe_b.id, 'name': 'Milk'},
                   content_type='application/json')
    assert r.status_code == 400
    with scopes_disabled():
        food = Food.objects.get(id=food_id)
        assert food.recipe_id == recipe_a.id


@pytest.fixture
def recipe_with_food(space_1, u1_s1):
    """Create a recipe with a single ingredient whose food we can test."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='test-household', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)

        food = Food.objects.create(name=f'test-food-{uuid.uuid4()}', space=space_1)
        substitute = Food.objects.create(name=f'test-sub-{uuid.uuid4()}', space=space_1)
        food.substitute.add(substitute)

        recipe = Recipe.objects.create(
            name='test-recipe', working_time=10, waiting_time=10,
            servings=4, created_by=user, space=space_1, internal=True,
        )
        step = Step.objects.create(name='step1', instruction='do stuff', space=space_1)
        recipe.steps.add(step)
        unit = Unit.objects.create(name=f'unit-{uuid.uuid4()}', space=space_1)
        ingredient = Ingredient.objects.create(
            amount=1, food=food, unit=unit, space=space_1,
        )
        step.ingredients.add(ingredient)

        location = InventoryLocationFactory(
            household=household, space=space_1, created_by=user,
        )

    return recipe, food, substitute, household, location


def test_food_onhand(recipe_with_food, u1_s1, space_1):
    """food_onhand is True when the food has a household inventory lot."""
    recipe, food, _, household, location = recipe_with_food
    user = auth.get_user(u1_s1)

    response = u1_s1.get(reverse(DETAIL_URL, args=[food.id]))
    assert json.loads(response.content)['food_onhand'] is False

    with scopes_disabled():
        InventoryEntryFactory(
            food=food, amount=1, inventory_location=location,
            space=space_1, created_by=user,
        )

    response = u1_s1.get(reverse(DETAIL_URL, args=[food.id]))
    assert json.loads(response.content)['food_onhand'] is True


def test_onhand_users_without_inventory_not_available(recipe_with_food, u1_s1, space_1):
    """Legacy onhand_users no longer confers availability — only household inventory does (P1.7)."""
    recipe, food, _, household, location = recipe_with_food
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food.onhand_users.add(user)  # legacy data, no inventory lot

    response = u1_s1.get(reverse(DETAIL_URL, args=[food.id]))
    assert json.loads(response.content)['food_onhand'] is False


def test_substitute_onhand(recipe_with_food, u1_s1, space_1):
    """substitute_onhand is True when a substitute has a household inventory lot."""
    recipe, food, substitute, household, location = recipe_with_food
    user = auth.get_user(u1_s1)

    response = u1_s1.get(reverse(DETAIL_URL, args=[food.id]))
    assert json.loads(response.content)['substitute_onhand'] is False

    with scopes_disabled():
        InventoryEntryFactory(
            food=substitute, amount=1, inventory_location=location,
            space=space_1, created_by=user,
        )

    response = u1_s1.get(reverse(DETAIL_URL, args=[food.id]))
    assert json.loads(response.content)['substitute_onhand'] is True


def test_substitute_inventory_retrieve_is_household_scoped(u1_s1, u2_s1, space_1):
    """substitute_inventory on the retrieve/single-object path must match the batch
    list path: only inventory in the CALLER's household counts. A substitute stocked
    solely in another household's location must NOT report substitute_inventory=True."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)
    with scopes_disabled():
        hh_a = Household.objects.create(name=f'hh-a-{uuid.uuid4()}', space=space_1)
        hh_b = Household.objects.create(name=f'hh-b-{uuid.uuid4()}', space=space_1)
        UserSpace.objects.filter(user=user1, space=space_1).update(household=hh_a)
        UserSpace.objects.filter(user=user2, space=space_1).update(household=hh_b)

        food = Food.objects.create(name=f'f-{uuid.uuid4()}', space=space_1)
        substitute = Food.objects.create(name=f's-{uuid.uuid4()}', space=space_1)
        food.substitute.add(substitute)

        # substitute is stocked ONLY in household B's location
        loc_b = InventoryLocationFactory(household=hh_b, space=space_1, created_by=user2)
        InventoryEntryFactory(food=substitute, amount=1, inventory_location=loc_b,
                              space=space_1, created_by=user2)

    # caller is in household A → their household has no such inventory
    response = u1_s1.get(reverse(DETAIL_URL, args=[food.id]))
    assert json.loads(response.content)['substitute_inventory'] is False


def _foreign_space_objects(space_2):
    """A category, a food and a shopping list that live in another space."""
    from cookbook.models import ShoppingList
    foreign_cat = SupermarketCategoryFactory(space=space_2)
    foreign_food = FoodFactory(space=space_2)
    foreign_list = ShoppingList.objects.create(name='foreign', space=space_2)
    return foreign_cat, foreign_food, foreign_list


def test_batch_update_rejects_category_from_another_space(u1_s1, space_1, space_2):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        foreign_cat, _, _ = _foreign_space_objects(space_2)

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [food.id], 'category': foreign_cat.id}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        food.refresh_from_db()
        assert food.supermarket_category_id != foreign_cat.id


def test_batch_update_sets_category_from_the_same_space(u1_s1, space_1, cat_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1, supermarket_category=None)

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [food.id], 'category': cat_1.id}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        food.refresh_from_db()
        assert food.supermarket_category_id == cat_1.id


def test_batch_update_null_category_clears_it(u1_s1, space_1, cat_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1, supermarket_category=cat_1)

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [food.id], 'category': None}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        food.refresh_from_db()
        assert food.supermarket_category_id is None


@pytest.mark.parametrize('field', ['substitute_add', 'substitute_set'])
def test_batch_update_ignores_substitute_from_another_space(u1_s1, space_1, space_2, field):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        own_food = FoodFactory(space=space_1)
        _, foreign_food, _ = _foreign_space_objects(space_2)

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [food.id], field: [foreign_food.id, own_food.id]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert set(food.substitute.values_list('id', flat=True)) == {own_food.id}


@pytest.mark.parametrize('field', ['shopping_lists_add', 'shopping_lists_set'])
def test_batch_update_ignores_shopping_list_from_another_space(u1_s1, space_1, space_2, field):
    from cookbook.models import ShoppingList
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        own_list = ShoppingList.objects.create(name='own', space=space_1)
        _, _, foreign_list = _foreign_space_objects(space_2)

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [food.id], field: [foreign_list.id, own_list.id]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert set(food.shopping_lists.values_list('id', flat=True)) == {own_list.id}


def test_reset_inheritance_leaves_other_spaces_untouched(space_1, space_2):
    with scopes_disabled():
        inheritable = list(Food.inheritable_fields.values_list('id', flat=True))
        space_1.food_inherit.add(*inheritable)
        other_space_food = FoodFactory(space=space_2)
        other_space_food.inherit_fields.set(inheritable)

    with scope(space=space_1):
        Food.reset_inheritance(space=space_1)

    with scopes_disabled():
        assert set(other_space_food.inherit_fields.values_list('id', flat=True)) == set(inheritable)


def test_reset_inheritance_for_one_food_leaves_unrelated_foods_untouched(space_1):
    with scopes_disabled():
        inheritable = list(Food.inheritable_fields.values_list('id', flat=True))
        parent = FoodFactory(space=space_1)
        unrelated = FoodFactory(space=space_1)
        unrelated.inherit_fields.set(inheritable)

    with scope(space=space_1):
        Food.reset_inheritance(space=space_1, food=Food.objects.get(id=parent.id))

    with scopes_disabled():
        assert set(unrelated.inherit_fields.values_list('id', flat=True)) == set(inheritable)


# Regression coverage (not test-first): the food list is serialized for a whole page at once, and these lock in
# what each row carries, so the list can be made cheaper without changing one value in it.
def _list_rows(client, **params):
    r = client.get(reverse(LIST_URL), {'page_size': 50, **params})
    assert r.status_code == 200
    return {row['id']: row for row in json.loads(r.content)['results']}


def _three_level_tree(space):
    with scopes_disabled():
        root = Food.add_root(name='tree root', space=space)
        child = root.add_child(name='tree child', space=space)
        grandchild = Food.objects.get(pk=child.pk).add_child(name='tree grandchild', space=space)
        return Food.objects.get(pk=root.pk), Food.objects.get(pk=child.pk), Food.objects.get(pk=grandchild.pk)


def test_list_carries_parent_and_full_name_at_every_depth(u1_s1, space_1):
    root, child, grandchild = _three_level_tree(space_1)

    rows = _list_rows(u1_s1)

    assert rows[root.id]['parent'] is None
    assert rows[root.id]['full_name'] == 'tree root'
    assert rows[child.id]['parent'] == root.id
    assert rows[child.id]['full_name'] == 'tree root > tree child'
    assert rows[grandchild.id]['parent'] == child.id
    assert rows[grandchild.id]['full_name'] == 'tree root > tree child > tree grandchild'


def test_list_carries_parent_and_full_name_when_the_tree_is_expanded_by_a_search(u1_s1, space_1):
    root, child, grandchild = _three_level_tree(space_1)

    rows = _list_rows(u1_s1, query='grandchild', tree_search='true')

    assert rows[grandchild.id]['parent'] == child.id
    assert rows[grandchild.id]['full_name'] == 'tree root > tree child > tree grandchild'
    assert rows[child.id]['parent'] == root.id


def test_list_food_onhand_follows_the_household_inventory(u1_s1, space_1):
    with scopes_disabled():
        stocked, other_household, empty = FoodFactory.create_batch(3, space=space_1)
        _stock_food(stocked, auth.get_user(u1_s1), space_1)
        _stock_food_other_household(other_household, space_1)

    rows = _list_rows(u1_s1)

    assert rows[stocked.id]['food_onhand'] is True
    assert rows[other_household.id]['food_onhand'] is False
    assert rows[empty.id]['food_onhand'] is False


def test_list_food_onhand_is_false_for_a_user_without_a_household(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=None)

    assert _list_rows(u1_s1)[food.id]['food_onhand'] is False


def test_list_carries_the_properties_and_shopping_lists_of_each_food(u1_s1, space_1):
    from cookbook.models import Property, PropertyType, ShoppingList
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        bare = FoodFactory(space=space_1)
        kcal = PropertyType.objects.create(name='kcal for list test', space=space_1)
        food.properties.add(Property.objects.create(property_type=kcal, property_amount=42, space=space_1))
        food.shopping_lists.add(ShoppingList.objects.create(name='list for list test', space=space_1))

    rows = _list_rows(u1_s1)

    assert [p['property_type']['name'] for p in rows[food.id]['properties']] == ['kcal for list test']
    assert rows[food.id]['properties'][0]['property_amount'] == 42
    assert [s['name'] for s in rows[food.id]['shopping_lists']] == ['list for list test']
    assert rows[bare.id]['properties'] == []
    assert rows[bare.id]['shopping_lists'] == []


def test_the_food_serializer_loads_the_ancestors_of_a_page_by_itself(space_1):
    root, child, grandchild = _three_level_tree(space_1)
    with scopes_disabled():
        page = list(Food.objects.filter(id__in=[child.id, grandchild.id]))

        FoodSerializer().prepare_batch(page)  # no view, no request: the serializer prepares its own page

        assert all(hasattr(food, '_primed_ancestors') for food in page)
        by_id = {food.pk: food for food in page}
        assert (by_id[child.pk].parent, by_id[child.pk].full_name) == (root.pk, 'tree root > tree child')
        assert (by_id[grandchild.pk].parent, by_id[grandchild.pk].full_name) == (child.pk, 'tree root > tree child > tree grandchild')


# Regression coverage written after the code, not test-first: the parent and switch actions of the batch update.
BATCH_UPDATE_URL = 'api:food-batch-update'


def _parent_id(food):
    with scopes_disabled():
        parent = Food.objects.get(pk=food.pk).get_parent()
        return parent.id if parent else None


def _batch_put(client, **data):
    return client.put(reverse(BATCH_UPDATE_URL), data, content_type='application/json')


def test_batch_update_parent_set_moves_every_listed_food_under_the_parent(u1_s1, space_1):
    with scopes_disabled():
        parent = FoodFactory(space=space_1)
        first = FoodFactory(space=space_1)
        second = FoodFactory(space=space_1)
        bystander = FoodFactory(space=space_1)

    r = _batch_put(u1_s1, foods=[first.id, second.id], parent_set=parent.id)

    assert r.status_code == 200
    assert _parent_id(first) == parent.id
    assert _parent_id(second) == parent.id
    assert _parent_id(bystander) is None


def test_batch_update_parent_set_leaves_foods_of_another_space_alone(u1_s1, space_1, space_2):
    with scopes_disabled():
        parent = FoodFactory(space=space_1)
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_2)

    _batch_put(u1_s1, foods=[mine.id, theirs.id], parent_set=parent.id)

    assert _parent_id(mine) == parent.id
    assert _parent_id(theirs) is None


def test_batch_update_parent_set_never_moves_a_food_under_a_parent_of_another_space(u1_s1, space_1, space_2):
    with scopes_disabled():
        foreign_parent = FoodFactory(space=space_2)
        food = FoodFactory(space=space_1)

    _batch_put(u1_s1, foods=[food.id], parent_set=foreign_parent.id)

    assert _parent_id(food) is None
    with scopes_disabled():
        assert Food.objects.get(pk=foreign_parent.pk).numchild == 0
        assert Food.objects.get(pk=food.pk).space_id == space_1.id


def test_batch_update_parent_remove_moves_a_food_to_the_top_level(u1_s1, space_1):
    root, child, grandchild = _three_level_tree(space_1)

    r = _batch_put(u1_s1, foods=[child.id], parent_remove=True)

    assert r.status_code == 200
    assert _parent_id(child) is None
    assert _parent_id(grandchild) == child.id  # its own children travel with it


def test_batch_update_parent_remove_false_keeps_the_parent(u1_s1, space_1):
    root, child, grandchild = _three_level_tree(space_1)

    r = _batch_put(u1_s1, foods=[child.id], parent_remove=False)

    assert r.status_code == 200
    assert _parent_id(child) == root.id


@pytest.mark.parametrize('field', ['ignore_shopping', 'substitute_children', 'substitute_siblings'])
@pytest.mark.parametrize('value', [True, False])
def test_batch_update_sets_a_switch_on_the_listed_foods_only(u1_s1, space_1, field, value):
    with scopes_disabled():
        listed = FoodFactory(space=space_1, **{field: not value})
        other = FoodFactory(space=space_1, **{field: not value})

    r = _batch_put(u1_s1, foods=[listed.id], **{field: value})

    assert r.status_code == 200
    with scopes_disabled():
        assert getattr(Food.objects.get(pk=listed.pk), field) is value
        assert getattr(Food.objects.get(pk=other.pk), field) is (not value)


@pytest.mark.parametrize('field', ['ignore_shopping', 'substitute_children', 'substitute_siblings'])
def test_batch_update_null_switch_leaves_it_as_it_was(u1_s1, space_1, field):
    with scopes_disabled():
        food = FoodFactory(space=space_1, **{field: True})

    r = _batch_put(u1_s1, foods=[food.id], **{field: None})

    assert r.status_code == 200
    with scopes_disabled():
        assert getattr(Food.objects.get(pk=food.pk), field) is True


@pytest.mark.parametrize('url', ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'ftp://example.com/x',
                                 'java\tscript:alert(1)', 'java\nscript:alert(1)', '\x01javascript:alert(1)', 'example.com/carrot', '//example.com/carrot'])
def test_a_food_website_that_is_not_a_web_address_is_refused(u1_s1, url):
    r = u1_s1.post(reverse(LIST_URL), {'name': 'linked food', 'url': url}, content_type='application/json')

    assert r.status_code == 400
    assert 'url' in r.json()
    with scopes_disabled():
        assert not Food.objects.filter(name='linked food').exists()


@pytest.mark.parametrize('url', ['http://example.com/carrot', 'https://example.com/carrot', '', None])
def test_a_food_website_that_is_a_web_address_or_empty_is_kept(u1_s1, url):
    r = u1_s1.post(reverse(LIST_URL), {'name': 'linked food', 'url': url}, content_type='application/json')

    assert r.status_code == 201
    assert r.json()['url'] == url


def test_a_food_website_cannot_be_changed_to_a_script_link(u1_s1, obj_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'url': 'javascript:alert(1)'}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not (Food.objects.get(id=obj_1.id).url or '').startswith('javascript')


def _fdc_response(status=200, nutrients=()):
    body = {'foodNutrients': [{'nutrient': {'id': nutrient_id}, 'amount': amount} for nutrient_id, amount in nutrients]}
    return SimpleNamespace(status_code=status, content=json.dumps(body))


def _fdc_post(client, food, body, response):
    with mock.patch('cookbook.views.api.safe_request', return_value=response) as request:
        return client.post(reverse('api:food-fdc', args=[food.id]), body, content_type='application/json'), request


@pytest.fixture
def fdc_types(space_1):
    with scopes_disabled():
        return {
            'energy': PropertyType.objects.create(name='fdc energy', unit='kcal', fdc_id=1008, space=space_1),
            'protein': PropertyType.objects.create(name='fdc protein', unit='g', fdc_id=1003, space=space_1),
            'manual': PropertyType.objects.create(name='fdc manual', unit='g', space=space_1),
        }


def _amounts(food):
    with scopes_disabled():
        return {fp.property_type.name: fp.property_amount for fp in food.properties.all()}


def test_fdc_import_fills_the_properties_of_the_food(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, request = _fdc_post(u1_s1, food, {'fdc_id': 321}, _fdc_response(nutrients=[(1008, 52.456), (1003, 0.3)]))

    assert r.status_code == 200
    assert '/food/321?' in request.call_args.args[1]
    with scopes_disabled():
        food.refresh_from_db()
        assert food.fdc_id == 321
        assert food.properties_food_amount == 100
        assert food.properties_food_unit.base_unit == 'g'
    assert _amounts(food) == {'fdc energy': Decimal('52.46'), 'fdc protein': Decimal('0.30')}


def test_fdc_import_sets_a_nutrient_missing_from_the_data_to_zero_and_a_negative_one_to_zero(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, _fdc_response(nutrients=[(1008, -4)]))

    assert r.status_code == 200
    assert _amounts(food) == {'fdc energy': Decimal('0'), 'fdc protein': Decimal('0')}


def test_fdc_import_replaces_old_fdc_properties_and_keeps_manual_ones(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        for key, amount in (('energy', 999), ('manual', 7)):
            food.properties.add(Property.objects.create(property_type=fdc_types[key], property_amount=amount, space=space_1))

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, _fdc_response(nutrients=[(1008, 10)]))

    assert r.status_code == 200
    with scopes_disabled():
        assert food.properties.count() == 3
    assert _amounts(food) == {'fdc energy': Decimal('10'), 'fdc protein': Decimal('0'), 'fdc manual': Decimal('7')}


def test_fdc_import_uses_the_id_the_food_already_has(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1, fdc_id=777)

    r, request = _fdc_post(u1_s1, food, {'fdc_id': None}, _fdc_response(nutrients=[(1008, 1)]))

    assert r.status_code == 200
    assert '/food/777?' in request.call_args.args[1]


@pytest.mark.parametrize('body', [{'fdc_id': None}, {'fdc_id': ''}, {}])
def test_fdc_import_of_a_food_with_no_id_is_refused_and_asks_nothing(u1_s1, space_1, body):
    with scopes_disabled():
        food = FoodFactory(space=space_1, fdc_id=None)

    r, request = _fdc_post(u1_s1, food, body, _fdc_response())

    assert r.status_code == 400
    assert 'no FDC ID' in r.content.decode()
    assert request.call_count == 0


def test_fdc_import_passes_on_the_rate_limit_of_the_service(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, _fdc_response(status=429))

    assert r.status_code == 429
    assert 'Rate Limit' in r.content.decode()
    assert _amounts(food) == {}


def test_fdc_import_passes_on_the_status_of_another_service_error(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, _fdc_response(status=404))

    assert r.status_code == 404
    assert 'api_key=****' in r.content.decode()
    assert _amounts(food) == {}


def test_fdc_import_of_data_that_cannot_be_read_answers_500_with_a_message(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, SimpleNamespace(status_code=200, content='not json'))

    assert r.status_code == 500
    assert 'error parsing the FDC data' in r.content.decode()


def test_fdc_import_of_a_food_of_another_space_is_not_found(u1_s2, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, request = _fdc_post(u1_s2, food, {'fdc_id': 5}, _fdc_response())

    assert r.status_code == 404
    assert request.call_count == 0


@pytest.mark.parametrize('arg', [['a_u', 403], ['g1_s1', 403]])
def test_fdc_import_needs_a_user(arg, request, space_1):
    c = request.getfixturevalue(arg[0])
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r, fdc_request = _fdc_post(c, food, {'fdc_id': 5}, _fdc_response())

    assert r.status_code == arg[1]
    assert fdc_request.call_count == 0


# --- the shopping action's delete and unit paths, the substitutes action, and the simple listing ---

def test_shopping_action_with_a_unit_of_the_space_stores_that_unit(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        unit = Unit.objects.create(name='cup-test', space=space_1)

    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]), {'amount': 3, 'unit': unit.id}, content_type='application/json')

    assert r.status_code == 204
    with scopes_disabled():
        entry = ShoppingListEntry.objects.get(food=food)
        assert (entry.unit_id, entry.amount) == (unit.id, 3)


def test_shopping_action_delete_removes_the_open_entries_of_the_household_for_that_food_only(u1_s1, u2_s1, space_1):
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
        food = FoodFactory(space=space_1)
        other_food = FoodFactory(space=space_1)
        open_own = ShoppingListEntryFactory(food=food, space=space_1, created_by=user1, checked=False)
        open_housemate = ShoppingListEntryFactory(food=food, space=space_1, created_by=user2, checked=False)
        done = ShoppingListEntryFactory(food=food, space=space_1, created_by=user1, checked=True)
        other = ShoppingListEntryFactory(food=other_food, space=space_1, created_by=user1, checked=False)
    _forget_household_cache()

    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]), {'_delete': 'true'}, content_type='application/json')

    assert r.status_code == 204
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(id__in=[open_own.id, open_housemate.id]).exists()
        assert ShoppingListEntry.objects.filter(id__in=[done.id, other.id]).count() == 2


def test_shopping_action_delete_leaves_the_entries_of_someone_outside_the_household(u1_s1, u2_s1, space_1):
    user2 = auth.get_user(u2_s1)  # not in user 1's household
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        theirs = ShoppingListEntryFactory(food=food, space=space_1, created_by=user2, checked=False)

    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]), {'_delete': 'true'}, content_type='application/json')

    assert r.status_code == 204
    with scopes_disabled():
        assert ShoppingListEntry.objects.filter(id=theirs.id).exists()


def test_substitutes_action_lists_direct_substitutes_and_children_when_the_food_allows_it(u1_s1, space_1):
    with scopes_disabled():
        parent = Food.add_root(name='sub-parent', space=space_1)
        child = parent.add_child(name='sub-child', space=space_1)
        direct = Food.objects.create(name='sub-direct', space=space_1)
        unrelated = Food.objects.create(name='sub-unrelated', space=space_1)
        parent.substitute.add(direct)
        parent.substitute_children = True
        parent.save()

    r = u1_s1.get(reverse('api:food-substitutes', args=[parent.id]))

    assert r.status_code == 200
    ids = {x['id'] for x in json.loads(r.content)}
    assert ids == {direct.id, child.id}
    assert unrelated.id not in ids


def test_substitutes_action_does_not_list_children_when_the_food_does_not_allow_it(u1_s1, space_1):
    with scopes_disabled():
        parent = Food.add_root(name='sub-parent-off', space=space_1)
        parent.add_child(name='sub-child-off', space=space_1)
        parent.substitute_children = False
        parent.save()

    r = u1_s1.get(reverse('api:food-substitutes', args=[parent.id]))

    assert r.status_code == 200
    assert json.loads(r.content) == []


def test_simple_listing_holds_only_the_id_and_the_names(u1_s1, space_1):
    with scopes_disabled():
        FoodFactory(space=space_1)

    r = u1_s1.get(reverse(LIST_URL), {'simple': 1})

    assert r.status_code == 200
    rows = json.loads(r.content)['results']
    assert rows
    assert all(set(row) == {'id', 'name', 'plural_name'} for row in rows)


# --- batch_update relation edits: add, remove, set and remove-all, for each relation a food has ---

def _inherit_fields():
    from cookbook.models import FoodInheritField
    return [FoodInheritField.objects.get_or_create(field=f'f{i}', defaults={'name': f'n{i}'})[0] for i in range(3)]


def _relation_case(name, space):
    """(the foods to edit's relation accessor, three related objects) for one relation"""
    if name == 'substitute':
        return [FoodFactory(space=space) for _ in range(3)]
    return _inherit_fields()


def _batch(client, food_ids, **payload):
    r = client.put(reverse('api:food-batch-update'), {'foods': food_ids, **payload}, content_type='application/json')
    assert r.status_code == 200


@pytest.mark.parametrize('relation', ['substitute', 'inherit_fields', 'child_inherit_fields'])
def test_batch_update_relation_edits(u1_s1, space_1, relation):
    with scopes_disabled():
        x, y, z = _relation_case(relation, space_1)
        foods = [FoodFactory(space=space_1) for _ in range(2)]
        other = FoodFactory(space=space_1)
        for f in foods + [other]:
            getattr(f, relation).add(x)
    ids = [f.id for f in foods]

    def related(food):
        with scopes_disabled():
            return set(getattr(Food.objects.get(id=food.id), relation).values_list('id', flat=True))

    _batch(u1_s1, ids, **{f'{relation}_add': [y.id]})
    assert [related(f) for f in foods] == [{x.id, y.id}] * 2

    _batch(u1_s1, ids, **{f'{relation}_remove': [x.id]})
    assert [related(f) for f in foods] == [{y.id}] * 2

    _batch(u1_s1, ids, **{f'{relation}_set': [z.id]})
    assert [related(f) for f in foods] == [{z.id}] * 2

    _batch(u1_s1, ids, **{f'{relation}_set': []})
    assert [related(f) for f in foods] == [{z.id}] * 2, 'an empty set leaves the relation as it is'

    _batch(u1_s1, ids, **{f'{relation}_remove_all': False})
    assert [related(f) for f in foods] == [{z.id}] * 2, 'remove_all false leaves the relation as it is'

    _batch(u1_s1, ids, **{f'{relation}_remove_all': True})
    assert [related(f) for f in foods] == [set()] * 2

    assert related(other) == {x.id}, 'a food that was not listed is not touched'


def test_merge_into_carries_the_pantry_fields_to_a_target_that_has_none_and_never_overwrites_one_it_has(space_1):
    with scopes_disabled():
        cup, litre = Unit.objects.create(name='merge cup', space=space_1), Unit.objects.create(name='merge litre', space=space_1)
        source = FoodFactory(space=space_1, shelf_life_days=9, shopping_amount=Decimal('2'), preferred_unit=cup, preferred_shopping_unit=cup)
        empty_target = FoodFactory(space=space_1, shelf_life_days=None, shopping_amount=None, preferred_unit=None, preferred_shopping_unit=None)
        other_source = FoodFactory(space=space_1, shelf_life_days=9, shopping_amount=Decimal('2'), preferred_unit=cup, preferred_shopping_unit=cup)
        full_target = FoodFactory(space=space_1, shelf_life_days=3, shopping_amount=Decimal('5'), preferred_unit=litre, preferred_shopping_unit=litre)

        source.merge_into(empty_target)
        other_source.merge_into(full_target)

        empty_target.refresh_from_db()
        full_target.refresh_from_db()
        assert (empty_target.shelf_life_days, empty_target.shopping_amount, empty_target.preferred_unit_id, empty_target.preferred_shopping_unit_id) == (9, Decimal('2'), cup.id, cup.id)
        assert (full_target.shelf_life_days, full_target.shopping_amount, full_target.preferred_unit_id, full_target.preferred_shopping_unit_id) == (3, Decimal('5'), litre.id, litre.id)


def test_merge_drops_the_properties_and_unit_conversions_of_the_merged_food_but_not_of_the_target(u1_s1, space_1):
    from cookbook.models import UnitConversion
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        gram, kilo = Unit.objects.create(name='merge gram', space=space_1), Unit.objects.create(name='merge kilo', space=space_1)
        source, target = FoodFactory(space=space_1), FoodFactory(space=space_1)
        property_type = PropertyType.objects.create(name='merge fat', space=space_1)
        source.properties.add(Property.objects.create(property_type=property_type, property_amount=3, space=space_1))
        kept_property = Property.objects.create(property_type=property_type, property_amount=7, space=space_1)
        target.properties.add(kept_property)
        UnitConversion.objects.create(food=source, base_unit=gram, base_amount=1000, converted_unit=kilo, converted_amount=1, space=space_1, created_by=user)
        kept_conversion = UnitConversion.objects.create(food=target, base_unit=gram, base_amount=500, converted_unit=kilo, converted_amount=1, space=space_1, created_by=user)

    assert u1_s1.put(reverse(MERGE_URL, args=[source.id, target.id])).status_code == 200

    with scopes_disabled():
        assert list(Property.objects.filter(space=space_1).values_list('id', flat=True)) == [kept_property.id]
        assert list(UnitConversion.objects.filter(space=space_1).values_list('id', flat=True)) == [kept_conversion.id]
        assert list(target.properties.values_list('id', flat=True)) == [kept_property.id]


def test_batch_update_category_leaves_a_food_of_another_space_alone(u1_s1, space_1, space_2):
    from cookbook.models import SupermarketCategory
    with scopes_disabled():
        category = SupermarketCategory.objects.create(name='batch aisle', space=space_1)
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_2)

    assert _batch_put(u1_s1, foods=[mine.id, theirs.id], category=category.id).status_code == 200

    with scopes_disabled():
        mine.refresh_from_db()
        theirs.refresh_from_db()
        assert mine.supermarket_category_id == category.id
        assert theirs.supermarket_category_id is None


def test_marking_a_food_not_on_hand_logs_the_removal_of_its_lots(obj_1, u1_s1, space_1):
    from cookbook.models import InventoryLog
    with scopes_disabled():
        household = Household.objects.create(name='removal log', space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=household)
    _forget_household_cache()
    assert u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_onhand': True}, content_type='application/json').status_code == 200
    with scopes_disabled():
        lot = InventoryEntry.objects.get(food=obj_1, inventory_location__household=household, amount__gt=0)

    assert u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'food_onhand': False}, content_type='application/json').status_code == 200

    with scopes_disabled():
        log = InventoryLog.objects.get(entry=lot, booking_type=InventoryLog.B_REMOVE)
        assert (log.old_amount, log.new_amount) == (lot.amount, 0)


def test_the_inventory_location_filter_lists_the_foods_stocked_in_that_location_only(u1_s1, space_1):
    with scopes_disabled():
        household = Household.objects.create(name='filter household', space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=household)
        shelf, freezer = InventoryLocationFactory(space=space_1, household=household), InventoryLocationFactory(space=space_1, household=household)
        on_shelf, in_freezer, empty_lot = FoodFactory(space=space_1), FoodFactory(space=space_1), FoodFactory(space=space_1)
        InventoryEntryFactory(space=space_1, food=on_shelf, inventory_location=shelf, amount=1)
        InventoryEntryFactory(space=space_1, food=in_freezer, inventory_location=freezer, amount=1)
        InventoryEntryFactory(space=space_1, food=empty_lot, inventory_location=shelf, amount=0)
    _forget_household_cache()

    r = u1_s1.get(reverse(LIST_URL), {'inventory_location': shelf.id})

    assert [f['id'] for f in json.loads(r.content)['results']] == [on_shelf.id]


def test_moving_a_food_applies_the_inheritance_its_new_parent_hands_to_children(space_1):
    from cookbook.models import FoodInheritField
    with scopes_disabled():
        field = FoodInheritField.objects.exclude(field__in=['diet', 'substitute']).first() or FoodInheritField.objects.create(name='Ignore shopping', field='ignore_shopping')
        parent = FoodFactory(space=space_1)
        parent.child_inherit_fields.set([field])
        child = FoodFactory(space=space_1)
        assert list(child.inherit_fields.all()) == []

        child.move(parent, 'sorted-child' if Food.node_order_by else 'last-child')

        assert list(Food.objects.get(pk=child.pk).inherit_fields.all()) == [field]


def test_a_food_is_created_with_its_properties(u1_s1, space_1):
    with scopes_disabled():
        property_type = PropertyType.objects.create(name='create fat', space=space_1)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'created with properties', 'properties': [{'property_type': {'id': property_type.id, 'name': property_type.name}, 'property_amount': 12.5}]}, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        food = Food.objects.get(space=space_1, name='created with properties')
        assert [(p.property_type_id, p.property_amount) for p in food.properties.all()] == [(property_type.id, Decimal('12.5'))]


def test_a_batch_update_that_fails_part_way_changes_nothing(u1_s1, space_1, cat_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1, supermarket_category=None, ignore_shopping=False)
    u1_s1.raise_request_exception = False

    with mock.patch('cookbook.views.api.apply_relation_edits', side_effect=RuntimeError('the database went away')):
        r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [food.id], 'category': cat_1.id, 'ignore_shopping': True}, content_type='application/json')

    assert r.status_code == 500
    with scopes_disabled():
        food.refresh_from_db()
        assert (food.supermarket_category_id, food.ignore_shopping) == (None, False)


def test_a_merge_that_fails_part_way_keeps_the_properties_of_the_source(u1_s1, space_1):
    with scopes_disabled():
        source, target = FoodFactory.create_batch(2, space=space_1)
        prop_type = PropertyType.objects.create(name='half merged', space=space_1)
        prop = Property.objects.create(property_type=prop_type, property_amount=5, space=space_1)
        source.properties.add(prop)
        IngredientFactory(food=source, space=space_1)

    with mock.patch.object(Ingredient, 'save', side_effect=RuntimeError('the database went away')):
        r = u1_s1.put(reverse(MERGE_URL, args=[source.id, target.id]), {}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert Food.objects.filter(id=source.id).exists()
        assert list(Food.objects.get(id=source.id).properties.all()) == [prop]


@pytest.mark.skipif(connection.vendor != 'postgresql', reason='the recovery reads the Postgres message of a unique violation')
def test_creating_a_root_food_recovers_from_a_path_collision_inside_a_transaction(space_1):
    with scopes_disabled():
        existing = FoodFactory(space=space_1)
        real_add_root = Food.add_root
        collided = []

        def collide_once(**kwargs):
            if not collided:
                collided.append(True)
                Food(name='same path', space=space_1, path=existing.path, depth=1, numchild=0).save()  # the unique violation of a path taken meanwhile
            return real_add_root(**kwargs)

        with transaction.atomic(), mock.patch.object(Food, 'add_root', side_effect=collide_once):
            food, created = Food.objects.get_or_create(name='recovered root', space=space_1)

        assert created
        assert Food.objects.filter(id=food.id, name='recovered root').exists()


def test_merge_through_the_api_carries_the_pantry_fields_to_a_target_that_has_none(u1_s1, space_1):
    with scopes_disabled():
        source = FoodFactory(space=space_1, shelf_life_days=14, shopping_amount=Decimal('3'))
        empty_target = FoodFactory(space=space_1, shelf_life_days=None, shopping_amount=None)
        other_source = FoodFactory(space=space_1, shelf_life_days=30, shopping_amount=Decimal('9'))
        full_target = FoodFactory(space=space_1, shelf_life_days=5, shopping_amount=Decimal('2'))

    assert u1_s1.put(reverse(MERGE_URL, args=[source.id, empty_target.id])).status_code == 200
    assert u1_s1.put(reverse(MERGE_URL, args=[other_source.id, full_target.id])).status_code == 200

    with scopes_disabled():
        empty_target.refresh_from_db()
        full_target.refresh_from_db()
    assert (empty_target.shelf_life_days, empty_target.shopping_amount) == (14, Decimal('3'))
    assert (full_target.shelf_life_days, full_target.shopping_amount) == (5, Decimal('2'))


def test_filtering_by_a_location_of_another_household_finds_no_food(u1_s1, space_1):
    with scopes_disabled():
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_1)
        household = Household.objects.create(name='mine', space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=household)
        my_location = InventoryLocationFactory(space=space_1, household=household)
        other_location = InventoryLocationFactory(space=space_1, household=HouseholdFactory(space=space_1))
        InventoryEntryFactory(space=space_1, food=mine, inventory_location=my_location, amount=1)
        InventoryEntryFactory(space=space_1, food=theirs, inventory_location=other_location, amount=1)
    _forget_household_cache()

    own = json.loads(u1_s1.get(reverse(LIST_URL), {'inventory_location': my_location.id}).content)['results']
    foreign = json.loads(u1_s1.get(reverse(LIST_URL), {'inventory_location': other_location.id}).content)['results']

    assert [f['id'] for f in own] == [mine.id]
    assert foreign == []


def test_a_food_cannot_be_created_with_a_property_type_of_another_space(u1_s1, space_1, space_2):
    with scopes_disabled():
        foreign = PropertyType.objects.create(name='foreign type', space=space_2)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'created with a foreign type', 'properties': [{'property_type': {'id': foreign.id, 'name': foreign.name}, 'property_amount': 3}]},
                   content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Property.objects.filter(property_type=foreign).exists()


def test_a_food_created_with_a_recipe_that_does_not_exist_is_refused_not_a_500(u1_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), {'name': 'food with a missing recipe', 'recipe': {'id': 987654321, 'name': 'nothing'}}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Food.objects.filter(name='food with a missing recipe').exists()


def test_a_food_created_with_a_category_name_in_other_letters_uses_the_existing_category(u1_s1, space_1):
    with scopes_disabled():
        existing = SupermarketCategory.objects.create(name='Dairy Shelf', space=space_1)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'food in a shelf', 'supermarket_category': {'name': 'dairy shelf'}}, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        assert Food.objects.get(id=json.loads(r.content)['id']).supermarket_category_id == existing.id
        assert SupermarketCategory.objects.filter(space=space_1, name__iexact='dairy shelf').count() == 1


def test_a_food_created_with_the_name_of_two_recipes_is_refused_not_a_500(u1_s1, space_1):
    with scopes_disabled():
        RecipeFactory.create(name='twin recipe', space=space_1, created_by=auth.get_user(u1_s1))
        RecipeFactory.create(name='twin recipe', space=space_1, created_by=auth.get_user(u1_s1))

    r = u1_s1.post(reverse(LIST_URL), {'name': 'food of twins', 'recipe': {'name': 'twin recipe'}}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Food.objects.filter(name='food of twins').exists()


@pytest.mark.parametrize('action', ['merge', 'move'])
def test_merge_and_move_with_a_target_that_is_no_number_answer_404_not_500(action, u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r = u1_s1.put(f'/api/food/{food.id}/{action}/abc/')

    assert r.status_code == 404


def test_fdc_import_counts_a_nutrient_without_an_amount_as_zero(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    response = SimpleNamespace(status_code=200, content=json.dumps({'foodNutrients': [{'nutrient': {'id': 1008}}, {'nutrient': {'id': 1003}, 'amount': 2}]}))

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, response)

    assert r.status_code == 200
    assert _amounts(food) == {'fdc energy': Decimal('0'), 'fdc protein': Decimal('2')}


def test_fdc_import_with_data_that_cannot_be_read_keeps_the_old_properties(u1_s1, space_1, fdc_types):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        food.properties.add(Property.objects.create(property_type=fdc_types['energy'], property_amount=999, space=space_1))
    u1_s1.raise_request_exception = False

    r, _ = _fdc_post(u1_s1, food, {'fdc_id': 5}, SimpleNamespace(status_code=200, content=json.dumps({'unexpected': True})))

    assert r.status_code == 500
    assert _amounts(food) == {'fdc energy': Decimal('999')}
    with scopes_disabled():
        food.refresh_from_db()
        assert food.fdc_id != 5


def test_batch_update_parent_set_under_a_descendant_of_a_selected_food_answers_400_and_changes_nothing(u1_s1, space_1, cat_1):
    root, child, grandchild = _three_level_tree(space_1)

    r = _batch_put(u1_s1, foods=[root.id], parent_set=grandchild.id, category=cat_1.id)

    assert r.status_code == 400
    assert _parent_id(root) is None
    assert _parent_id(grandchild) == child.id
    with scopes_disabled():
        assert Food.objects.get(id=root.id).supermarket_category_id != cat_1.id


def test_batch_update_parent_set_to_a_selected_food_answers_400(u1_s1, space_1):
    with scopes_disabled():
        first = FoodFactory(space=space_1)
        second = FoodFactory(space=space_1)

    r = _batch_put(u1_s1, foods=[first.id, second.id], parent_set=second.id)

    assert r.status_code == 400
    assert _parent_id(first) is None
    assert _parent_id(second) is None


def test_batch_update_parent_set_with_an_id_that_does_not_exist_answers_400(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    r = _batch_put(u1_s1, foods=[food.id], parent_set=987654321)

    assert r.status_code == 400
    assert _parent_id(food) is None


def test_resetting_the_inheritance_that_fails_part_way_keeps_the_links_it_had(a1_s1, space_1):
    from cookbook.models import FoodInheritField
    with scopes_disabled():
        field = FoodInheritField.objects.get_or_create(field='reset_f', defaults={'name': 'reset_n'})[0]
        food = FoodFactory(space=space_1)
        food.inherit_fields.add(field)
        space_1.food_inherit.add(field)
    a1_s1.raise_request_exception = False

    with mock.patch.object(Food.inherit_fields.through.objects, 'bulk_create', side_effect=RuntimeError('the database went away')):
        r = a1_s1.post(reverse('api_reset_food_inheritance'))

    assert r.status_code == 400
    with scopes_disabled():
        assert list(Food.objects.get(id=food.id).inherit_fields.all()) == [field]


def test_merge_through_the_api_gives_the_substitutes_of_the_source_to_the_target(u1_s1, space_1):
    with scopes_disabled():
        source = FoodFactory(space=space_1)
        target = FoodFactory(space=space_1)
        substitute = FoodFactory(space=space_1)
        source.substitute.add(substitute, target)

    assert u1_s1.put(reverse(MERGE_URL, args=[source.id, target.id])).status_code == 200

    with scopes_disabled():
        assert list(Food.objects.get(id=target.id).substitute.values_list('id', flat=True)) == [substitute.id]
        assert Food.objects.get(id=substitute.id).substitute.filter(id=target.id).exists()


def test_patching_a_food_with_a_property_id_of_another_food_does_not_change_that_property(u1_s1, space_1):
    with scopes_disabled():
        property_type = PropertyType.objects.create(name='shared type', space=space_1)
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_1)
        other_property = Property.objects.create(property_type=property_type, property_amount=5, space=space_1)
        theirs.properties.add(other_property)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[mine.id]), {'properties': [{'id': other_property.id, 'property_type': {'id': property_type.id, 'name': property_type.name}, 'property_amount': 99}]},
                    content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert Property.objects.get(id=other_property.id).property_amount == 5
        assert list(theirs.properties.values_list('id', flat=True)) == [other_property.id]
        assert mine.properties.count() == 0


def test_patching_a_food_with_the_id_of_its_own_property_updates_it(u1_s1, space_1):
    with scopes_disabled():
        property_type = PropertyType.objects.create(name='own type', space=space_1)
        food = FoodFactory(space=space_1)
        own = Property.objects.create(property_type=property_type, property_amount=5, space=space_1)
        food.properties.add(own)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[food.id]), {'properties': [{'id': own.id, 'property_type': {'id': property_type.id, 'name': property_type.name}, 'property_amount': 8}]},
                    content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert Property.objects.get(id=own.id).property_amount == 8


@pytest.mark.parametrize('field', ['properties_food_unit', 'preferred_unit', 'preferred_shopping_unit'])
def test_a_food_created_with_a_unit_name_that_does_not_exist_yet_gets_that_unit(field, u1_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), {'name': f'food with new {field}', field: {'name': 'zz brand new unit'}}, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        unit = Unit.objects.get(space=space_1, name='zz brand new unit')
        assert getattr(Food.objects.get(id=json.loads(r.content)['id']), f'{field}_id') == unit.id


@pytest.mark.parametrize('action', ['merge', 'move'])
def test_merge_and_move_with_a_target_of_superscript_digits_answer_404_not_500(action, u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    u1_s1.raise_request_exception = False

    r = u1_s1.put(f'/api/food/{food.id}/{action}/%C2%B2/')

    assert r.status_code == 404


def test_merge_into_that_fails_part_way_changes_nothing(space_1):
    with scopes_disabled():
        source = FoodFactory(space=space_1)
        target = FoodFactory(space=space_1)
        ingredient = IngredientFactory(space=space_1, food=source)
        substitute = FoodFactory(space=space_1)
        source.substitute.add(substitute)

    with scopes_disabled(), mock.patch.object(Food, 'carry_substitutes_to', side_effect=RuntimeError('went wrong')):
        with pytest.raises(RuntimeError):
            Food.objects.get(id=source.id).merge_into(Food.objects.get(id=target.id))

    with scopes_disabled():
        assert Food.objects.filter(id=source.id).exists()
        assert Ingredient.objects.get(id=ingredient.id).food_id == source.id


def test_a_food_is_created_with_its_substitutes_shopping_lists_and_inherit_fields(u1_s1, space_1):
    from cookbook.models import FoodInheritField, ShoppingList
    with scopes_disabled():
        inherit = FoodInheritField.objects.get_or_create(field='create_f', defaults={'name': 'create_n'})[0]
        substitute = FoodFactory(space=space_1)
        shopping_list = ShoppingList.objects.create(name='created with', space=space_1)
    u1_s1.raise_request_exception = False

    r = u1_s1.post(reverse(LIST_URL), {'name': 'created with relations', 'substitute': [{'id': substitute.id, 'name': substitute.name}],
                                       'shopping_lists': [{'id': shopping_list.id, 'name': shopping_list.name}],
                                       'inherit_fields': [{'id': inherit.id, 'name': inherit.name, 'field': inherit.field}]}, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        created = Food.objects.get(id=json.loads(r.content)['id'])
        assert list(created.substitute.values_list('id', flat=True)) == [substitute.id]
        assert list(created.shopping_lists.values_list('id', flat=True)) == [shopping_list.id]
        assert list(created.inherit_fields.values_list('id', flat=True)) == [inherit.id]


@pytest.mark.parametrize('payload', [{'amount': 1, 'unit': 'abc'}, {'amount': 'NaN'}, {'amount': 'Infinity'}])
def test_shopping_action_with_a_unit_that_is_no_number_or_an_amount_that_is_not_finite_returns_400(payload, u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    u1_s1.raise_request_exception = False

    r = u1_s1.put(reverse('api:food-shopping', args=[food.id]), payload, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(food=food).exists()


@pytest.mark.parametrize('field', ['properties', 'inherit_fields', 'substitute', 'child_inherit_fields', 'substitute_siblings'])
def test_patch_with_a_null_list_field_is_a_400_never_a_500(field, u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    u1_s1.raise_request_exception = False

    r = u1_s1.patch(reverse('api:food-detail', args=[food.id]), {field: None}, content_type='application/json')

    assert r.status_code < 500


def test_batch_moving_a_food_and_its_own_child_under_a_new_parent_keeps_the_tree_whole(u1_s1, space_1):
    with scopes_disabled():
        ancestor = Food.add_root(name='batch ancestor', space=space_1)
        child = ancestor.add_child(name='batch child', space=space_1)
        grandchild = child.add_child(name='batch grandchild', space=space_1)
        new_parent = Food.add_root(name='batch new parent', space=space_1)

    r = u1_s1.put(
        reverse('api:food-batch-update'),
        {'foods': [ancestor.id, child.id], 'parent_set': new_parent.id},
        content_type='application/json',
    )

    assert r.status_code == 200
    with scopes_disabled():
        new_parent.refresh_from_db()
        ancestor.refresh_from_db()
        child.refresh_from_db()
        grandchild.refresh_from_db()
        assert Food.find_problems() == ([], [], [], [], [])
        assert grandchild.path.startswith(child.path)
        assert ancestor.get_parent().id == new_parent.id
        assert child.get_parent().id == new_parent.id


def test_a_food_cannot_be_linked_to_the_private_recipe_of_someone_else(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        private = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), private=True, name='their secret recipe')

    r = u1_s1.post(reverse(LIST_URL), {'name': 'food of a secret', 'recipe': {'id': private.id, 'name': private.name}}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Food.objects.filter(name='food of a secret').exists()


def test_onhand_false_lists_a_food_whose_stock_is_in_another_household_and_whose_own_lot_is_empty(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        _stock_food(food, auth.get_user(u1_s1), space_1, amount=0)
        _stock_food_other_household(food, space_1, amount=5)
    r = u1_s1.get(reverse(LIST_URL) + f'?onhand=false&query={food.name}')
    assert food.id in [row['id'] for row in json.loads(r.content)['results']]


def test_a_child_takes_from_its_parent_only_the_fields_the_child_inherits(space_1):
    from cookbook.models import FoodInheritField
    with scopes_disabled():
        parent, child = FoodFactory.create_batch(2, space=space_1, ignore_shopping=False, substitute_siblings=False)
        child.move(parent, node_location)
        parent, child = Food.objects.get(id=parent.id), Food.objects.get(id=child.id)
        fields = {f.field: f for f in FoodInheritField.objects.filter(field__in=['ignore_shopping', 'substitute_siblings'])}
        parent.inherit_fields.set(fields.values())
        child.inherit_fields.set([fields['ignore_shopping']])
        parent.ignore_shopping = True
        parent.substitute_siblings = True
        parent.save()
        child = Food.objects.get(id=child.id)
        assert child.ignore_shopping is True
        assert child.substitute_siblings is False


def test_create_from_recipe_refuses_a_name_that_differs_only_in_case_from_a_food_of_another_recipe(u1_s1, space_1, recipe_1_s1, recipe_2_s1):
    with scopes_disabled():
        Food.objects.create(name='Tomato', space=space_1, recipe=recipe_1_s1)

    r = u1_s1.post(reverse('api:food-create-from-recipe'), {'recipe': recipe_2_s1.id, 'name': 'tomato'}, content_type='application/json')

    assert r.status_code == 400


def test_a_batch_update_of_ignore_shopping_reaches_the_children_that_inherit_it(u1_s1, space_1):
    from cookbook.models import FoodInheritField
    with scopes_disabled():
        parent, child = FoodFactory.create_batch(2, space=space_1, ignore_shopping=False)
        child.move(parent, node_location)
        parent, child = Food.objects.get(id=parent.id), Food.objects.get(id=child.id)
        field = FoodInheritField.objects.get(field='ignore_shopping')
        parent.inherit_fields.set([field])
        child.inherit_fields.set([field])

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [parent.id], 'ignore_shopping': True}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert Food.objects.get(id=child.id).ignore_shopping is True


@pytest.mark.parametrize('field, value', [('substitute_children', True), ('substitute_siblings', True)])
def test_a_batch_update_of_a_switch_reaches_the_children_that_inherit_it(u1_s1, space_1, field, value):
    from cookbook.models import FoodInheritField
    with scopes_disabled():
        parent, child = FoodFactory.create_batch(2, space=space_1, **{field: False})
        child.move(parent, node_location)
        parent, child = Food.objects.get(id=parent.id), Food.objects.get(id=child.id)
        inherited = FoodInheritField.objects.get(field=field)
        parent.inherit_fields.set([inherited])
        child.inherit_fields.set([inherited])

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [parent.id], field: value}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert getattr(Food.objects.get(id=child.id), field) is value


def test_a_batch_update_of_the_category_reaches_the_children_that_inherit_it(u1_s1, space_1):
    from cookbook.models import FoodInheritField, SupermarketCategory
    with scopes_disabled():
        category = SupermarketCategory.objects.create(name='Produce', space=space_1)
        parent, child = FoodFactory.create_batch(2, space=space_1, supermarket_category=None)
        child.move(parent, node_location)
        parent, child = Food.objects.get(id=parent.id), Food.objects.get(id=child.id)
        inherited = FoodInheritField.objects.get(field='supermarket_category')
        parent.inherit_fields.set([inherited])
        child.inherit_fields.set([inherited])

    r = u1_s1.put(reverse('api:food-batch-update'), {'foods': [parent.id], 'category': category.id}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert Food.objects.get(id=child.id).supermarket_category_id == category.id


def test_a_batch_update_that_sets_several_fields_reaches_the_inheriting_child_in_all_of_them(u1_s1, space_1):
    from cookbook.models import FoodInheritField
    with scopes_disabled():
        parent, child = FoodFactory.create_batch(2, space=space_1, ignore_shopping=False, substitute_children=False)
        child.move(parent, node_location)
        parent, child = Food.objects.get(id=parent.id), Food.objects.get(id=child.id)
        both = list(FoodInheritField.objects.filter(field__in=['ignore_shopping', 'substitute_children']))
        parent.inherit_fields.set(both)
        child.inherit_fields.set(both)

    r = u1_s1.put(reverse('api:food-batch-update'),
                  {'foods': [parent.id], 'ignore_shopping': True, 'substitute_children': True}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        child = Food.objects.get(id=child.id)
        assert child.ignore_shopping is True
        assert child.substitute_children is True
