import json
import uuid
from datetime import date
from unittest.mock import PropertyMock, patch

import pytest
from django.contrib import auth
from django.core.cache import caches
from django.urls import reverse
from django_scopes import scope, scopes_disabled
from pytest_factoryboy import LazyFixture, register

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Food, Ingredient, InventoryEntry, InventoryLocation, Recipe, ShoppingListEntry, Step, Household, Unit, UserSpace, UserFile
from cookbook.serializer import FoodSerializer
from cookbook.tests.factories import (FoodFactory, HouseholdFactory, IngredientFactory, InventoryEntryFactory,
                                      InventoryLocationFactory, RecipeFactory,
                                      ShoppingListEntryFactory, StepFactory,
                                      SupermarketCategoryFactory)


def _stock_food(food, user, space, *, amount=1, expires=None):
    """Put a food on hand for the user's household via inventory (replaces the retired onhand_users).

    Ensures the user's UserSpace has a household, then adds an inventory lot for the food at the
    household's default location. Pass ``expires``/``amount`` to control the lot. Call inside a
    ``scopes_disabled()`` block.
    """
    us = UserSpace.objects.filter(user=user, space=space).first()
    if us.household_id is None:
        us.household = HouseholdFactory(space=space)
        us.save()
    location = InventoryLocation.objects.filter(household=us.household).first() \
        or InventoryLocationFactory(space=space, household=us.household)
    InventoryEntryFactory(space=space, food=food, inventory_location=location, amount=amount, expires=expires)
    invalidate_household_cache(us)
    return us.household


def _stock_food_other_household(food, space, *, amount=1, expires=None):
    """Add an inventory lot for ``food`` in a DIFFERENT household of ``space`` (cross-household
    isolation setup). Call inside a ``scopes_disabled()`` block."""
    other_loc = InventoryLocationFactory(space=space, household=HouseholdFactory(space=space))
    InventoryEntryFactory(space=space, food=food, inventory_location=other_loc, amount=amount, expires=expires)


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
        assert Food.objects.count() == 4

    r = u1_s2.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )
    assert r.status_code == 404
    with scopes_disabled():
        assert Food.objects.count() == 4

    # should delete self and child, leaving parent
    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={obj_tree_1.id}
        )
    )

    assert r.status_code == 204
    with scopes_disabled():
        assert Food.objects.count() == 2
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


def test_merge_copies_pantry_fields_when_empty(obj_tree_1, space_1):
    """merge_into carries shelf_life_days/shopping_amount to the target when the target has none."""
    with scope(space=space_1):
        child = obj_tree_1.get_descendants()[0]
        child.shelf_life_days = 14
        child.save()
        assert obj_tree_1.shelf_life_days is None

        child.merge_into(obj_tree_1)

        assert Food.objects.get(id=obj_tree_1.id).shelf_life_days == 14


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


# ==================== list filter helpers ====================

def _forget_household_cache():
    # get_household_user_ids caches per space, household and user; a household written with .update() raises no signal,
    # so the cache has to be dropped by hand, whatever the key looks like
    caches['default'].clear()


def get_filter_results(client, params=''):
    """Helper to GET the food list and return parsed results."""
    r = client.get(f'{reverse(LIST_URL)}{params}')
    assert r.status_code == 200
    return json.loads(r.content)


def get_stats(client):
    """Helper to GET the dedicated food stats endpoint and return parsed results."""
    r = client.get(reverse(STATS_URL))
    assert r.status_code == 200
    return json.loads(r.content)


# ==================== onhand filter ====================

def test_filter_onhand_inventory(u1_s1, space_1):
    """?onhand filter matches a food on hand via a household inventory lot; a non-stocked food does not."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        food_inv = FoodFactory(space=space_1)
        location = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=food_inv, inventory_location=location, amount=1)
        food_not = FoodFactory(space=space_1)
    _forget_household_cache()

    ids_true = [x['id'] for x in get_filter_results(u1_s1, '?onhand=true')['results']]
    assert food_inv.id in ids_true
    assert food_not.id not in ids_true

    ids_false = [x['id'] for x in get_filter_results(u1_s1, '?onhand=false')['results']]
    assert food_inv.id not in ids_false
    assert food_not.id in ids_false


def test_stats_onhand_counts_inventory(u1_s1, space_1):
    """stats onhand counts a food on hand via a household inventory lot."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
    _forget_household_cache()

    baseline = get_stats(u1_s1)['onhand']
    with scopes_disabled():
        food_inv = FoodFactory(space=space_1)
        location = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=food_inv, inventory_location=location, amount=1)

    assert get_stats(u1_s1)['onhand'] == baseline + 1


def test_filter_onhand_shared_user(u1_s1, u2_s1, space_1):
    """Onhand filter should respect household sharing — household member's onhand foods should be visible."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
        food_onhand_user2 = FoodFactory(space=space_1)
        _stock_food(food_onhand_user2, user2, space_1)
        FoodFactory(space=space_1)

    _forget_household_cache()

    response = get_filter_results(u1_s1, '?onhand=true')
    assert food_onhand_user2.id in [x['id'] for x in response['results']]


def test_filter_onhand_no_duplicates(u1_s1, u2_s1, space_1):
    """Onhand filter should not return duplicate rows when food is onhand for multiple household members."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)

    _forget_household_cache()

    with scopes_disabled():
        # food has multiple household inventory lots — the filter must not duplicate the row
        food = FoodFactory(space=space_1)
        _stock_food(food, user1, space_1)
        _stock_food(food, user1, space_1)

    response = get_filter_results(u1_s1, '?onhand=true')
    result_ids = [x['id'] for x in response['results']]
    assert result_ids.count(food.id) == 1, f"Food {food.id} appears {result_ids.count(food.id)} times, expected 1"


# ==================== has_substitute filter ====================

def test_filter_has_substitute_true(u1_s1, space_1):
    with scopes_disabled():
        food_with_sub = FoodFactory(space=space_1)
        food_substitute = FoodFactory(space=space_1)
        food_without_sub = FoodFactory(space=space_1)
        food_with_sub.substitute.add(food_substitute)

    response = get_filter_results(u1_s1, '?has_substitute=true')
    result_ids = [x['id'] for x in response['results']]
    assert food_with_sub.id in result_ids
    assert food_substitute.id in result_ids  # symmetrical M2M: food_substitute also has a substitute
    assert food_without_sub.id not in result_ids


def test_filter_has_substitute_false(u1_s1, space_1):
    with scopes_disabled():
        food_with_sub = FoodFactory(space=space_1)
        food_substitute = FoodFactory(space=space_1)
        food_without_sub = FoodFactory(space=space_1)
        food_with_sub.substitute.add(food_substitute)

    response = get_filter_results(u1_s1, '?has_substitute=false')
    result_ids = [x['id'] for x in response['results']]
    assert food_with_sub.id not in result_ids
    # Only food_without_sub should be in results; food_substitute is excluded because
    # symmetrical M2M means it also has food_with_sub as a substitute
    assert food_substitute.id not in result_ids
    assert food_without_sub.id in result_ids


# ==================== in_shopping_list filter ====================

def test_filter_in_shopping_list_true(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food_in_list = FoodFactory(space=space_1)
        food_not_in_list = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food_in_list, space=space_1, created_by=user, checked=False)

    _forget_household_cache()
    response = get_filter_results(u1_s1, '?in_shopping_list=true')
    result_ids = [x['id'] for x in response['results']]
    assert food_in_list.id in result_ids
    assert food_not_in_list.id not in result_ids


def test_filter_in_shopping_list_false(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food_in_list = FoodFactory(space=space_1)
        food_not_in_list = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food_in_list, space=space_1, created_by=user, checked=False)

    _forget_household_cache()
    response = get_filter_results(u1_s1, '?in_shopping_list=false')
    result_ids = [x['id'] for x in response['results']]
    assert food_in_list.id not in result_ids
    assert food_not_in_list.id in result_ids


def test_filter_in_shopping_list_checked_excluded(u1_s1, space_1):
    """Checked-off shopping list entries should NOT count as 'in shopping list'."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=True)

    response = get_filter_results(u1_s1, '?in_shopping_list=true')
    result_ids = [x['id'] for x in response['results']]
    assert food.id not in result_ids


# ==================== ignore_shopping filter ====================

def test_filter_ignore_shopping(u1_s1, space_1):
    with scopes_disabled():
        food_ignored = FoodFactory(space=space_1)
        food_not_ignored = FoodFactory(space=space_1)
        food_ignored.ignore_shopping = True
        food_ignored.save()

    response = get_filter_results(u1_s1, '?ignore_shopping=true')
    result_ids = [x['id'] for x in response['results']]
    assert food_ignored.id in result_ids
    assert food_not_ignored.id not in result_ids

    response = get_filter_results(u1_s1, '?ignore_shopping=false')
    result_ids = [x['id'] for x in response['results']]
    assert food_ignored.id not in result_ids
    assert food_not_ignored.id in result_ids


# ==================== has_children filter ====================

def test_filter_has_children(u1_s1, space_1):
    with scopes_disabled():
        parent = FoodFactory(space=space_1)
        child = FoodFactory(space=space_1)
        leaf = FoodFactory(space=space_1)
        child.move(parent, node_location)
        # Re-fetch to get updated numchild
        parent = Food.objects.get(id=parent.id)
        child = Food.objects.get(id=child.id)

    response = get_filter_results(u1_s1, '?has_children=true')
    result_ids = [x['id'] for x in response['results']]
    assert parent.id in result_ids
    assert child.id not in result_ids
    assert leaf.id not in result_ids

    response = get_filter_results(u1_s1, '?has_children=false')
    result_ids = [x['id'] for x in response['results']]
    assert parent.id not in result_ids
    assert child.id in result_ids
    assert leaf.id in result_ids


# ==================== has_recipe filter ====================

def test_filter_has_recipe(u1_s1, space_1):
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1)
        food_with_recipe = FoodFactory(space=space_1)
        food_without_recipe = FoodFactory(space=space_1)
        food_with_recipe.recipe = recipe
        food_with_recipe.save()

    response = get_filter_results(u1_s1, '?has_recipe=true')
    result_ids = [x['id'] for x in response['results']]
    assert food_with_recipe.id in result_ids
    assert food_without_recipe.id not in result_ids

    response = get_filter_results(u1_s1, '?has_recipe=false')
    result_ids = [x['id'] for x in response['results']]
    assert food_with_recipe.id not in result_ids
    assert food_without_recipe.id in result_ids


def test_filter_recipe_exact(u1_s1, space_1):
    with scopes_disabled():
        recipe_1 = RecipeFactory(space=space_1)
        recipe_2 = RecipeFactory(space=space_1)
        food_linked = FoodFactory(space=space_1)
        food_linked.recipe = recipe_1
        food_linked.save()
        food_other_recipe = FoodFactory(space=space_1)
        food_other_recipe.recipe = recipe_2
        food_other_recipe.save()
        FoodFactory(space=space_1)

    response = get_filter_results(u1_s1, f'?recipe={recipe_1.id}')
    result_ids = [x['id'] for x in response['results']]
    assert result_ids == [food_linked.id]


def test_filter_recipe_invalid_value_ignored(u1_s1, space_1):
    with scopes_disabled():
        FoodFactory(space=space_1)

    response = get_filter_results(u1_s1, '?recipe=not-an-id')
    assert response['count'] == 1


# ==================== used_in_recipes filter ====================

def test_filter_used_in_recipes(u1_s1, space_1):
    with scopes_disabled():
        food_used = FoodFactory(name='UsedFood', space=space_1)
        food_unused = FoodFactory(name='UnusedFood', space=space_1)
        # Wire up: Ingredient(food) → Step → Recipe
        ingredient = IngredientFactory(food=food_used, space=space_1)
        step = StepFactory(ingredients__count=0, space=space_1)
        step.ingredients.add(ingredient)
        recipe = RecipeFactory(steps__count=0, space=space_1)
        recipe.steps.add(step)

    response = get_filter_results(u1_s1, '?used_in_recipes=true')
    result_ids = [x['id'] for x in response['results']]
    assert food_used.id in result_ids
    assert food_unused.id not in result_ids

    response = get_filter_results(u1_s1, '?used_in_recipes=false')
    result_ids = [x['id'] for x in response['results']]
    assert food_used.id not in result_ids
    assert food_unused.id in result_ids


# ==================== supermarket_category filter ====================

def test_filter_supermarket_category(u1_s1, space_1, cat_1, cat_2):
    with scopes_disabled():
        food_cat1 = FoodFactory(space=space_1)
        food_cat2 = FoodFactory(space=space_1)
        food_no_cat = FoodFactory(space=space_1)
        food_cat1.supermarket_category = cat_1
        food_cat1.save()
        food_cat2.supermarket_category = cat_2
        food_cat2.save()

    response = get_filter_results(u1_s1, f'?supermarket_category={cat_1.id}')
    result_ids = [x['id'] for x in response['results']]
    assert food_cat1.id in result_ids
    assert food_cat2.id not in result_ids
    assert food_no_cat.id not in result_ids


def test_filter_supermarket_category_invalid(u1_s1, space_1):
    """Non-integer supermarket_category should not cause a 500 error."""
    r = u1_s1.get(f'{reverse(LIST_URL)}?supermarket_category=abc')
    assert r.status_code == 200
    response = json.loads(r.content)
    assert response['count'] == 0


# ==================== combined filters ====================

def test_filter_combined(u1_s1, space_1, cat_1):
    """Multiple filters should be AND-combined."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food_both = FoodFactory(space=space_1)
        food_onhand_only = FoodFactory(space=space_1)
        food_cat_only = FoodFactory(space=space_1)
        _stock_food(food_both, user, space_1)
        _stock_food(food_onhand_only, user, space_1)
        food_both.supermarket_category = cat_1
        food_both.save()
        food_cat_only.supermarket_category = cat_1
        food_cat_only.save()

    response = get_filter_results(u1_s1, f'?onhand=true&supermarket_category={cat_1.id}')
    result_ids = [x['id'] for x in response['results']]
    assert food_both.id in result_ids
    assert food_onhand_only.id not in result_ids
    assert food_cat_only.id not in result_ids


# ==================== filter with no match ====================

def test_filter_no_results(u1_s1, space_1):
    with scopes_disabled():
        FoodFactory(space=space_1)

    response = get_filter_results(u1_s1, '?onhand=true')
    assert response['count'] == 0


# ==================== filter values are case-insensitive ====================

def test_filter_case_insensitive(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        _stock_food(food, user, space_1)
        FoodFactory(space=space_1)

    for val in ['True', 'TRUE', 'true', '1']:
        response = get_filter_results(u1_s1, f'?onhand={val}')
        assert response['count'] == 1, f"onhand={val} should return 1 result"


# ==================== ordering ====================

def test_ordering_name_asc(u1_s1, space_1):
    # the list is alphabetical without an ordering too, so the param is proven by the descending request reversing it
    with scopes_disabled():
        FoodFactory(name='Banana', space=space_1)
        FoodFactory(name='apple', space=space_1)
        FoodFactory(name='cherry', space=space_1)

    ascending = [x['name'] for x in get_filter_results(u1_s1, '?ordering=name')['results']]
    descending = [x['name'] for x in get_filter_results(u1_s1, '?ordering=-name')['results']]
    assert ascending == ['apple', 'Banana', 'cherry']
    assert descending == ascending[::-1]


def test_ordering_name_desc(u1_s1, space_1):
    with scopes_disabled():
        FoodFactory(name='Banana', space=space_1)
        FoodFactory(name='Apple', space=space_1)
        FoodFactory(name='Cherry', space=space_1)

    response = get_filter_results(u1_s1, '?ordering=-name')
    names = [x['name'] for x in response['results']]
    assert names == sorted(names, key=str.lower, reverse=True)


def test_ordering_numrecipe(u1_s1, space_1):
    """Ordering by numrecipe should sort by recipe_count annotation."""
    with scopes_disabled():
        FoodFactory(name='NoRecipes', space=space_1)
        food_with_recipes = FoodFactory(name='WithRecipes', space=space_1)
        # Wire up: Ingredient(food) → Step → Recipe
        ingredient = IngredientFactory(food=food_with_recipes, space=space_1)
        step = StepFactory(ingredients__count=0, space=space_1)
        step.ingredients.add(ingredient)
        recipe = RecipeFactory(steps__count=0, space=space_1)
        recipe.steps.add(step)

    response = get_filter_results(u1_s1, '?ordering=numrecipe')
    names = [x['name'] for x in response['results']]
    assert names.index('NoRecipes') < names.index('WithRecipes')

    response = get_filter_results(u1_s1, '?ordering=-numrecipe')
    names = [x['name'] for x in response['results']]
    assert names.index('WithRecipes') < names.index('NoRecipes')


def test_ordering_invalid_field_ignored(u1_s1, space_1):
    """Invalid ordering field should be silently ignored (default ordering applies)."""
    with scopes_disabled():
        FoodFactory(name='Banana', space=space_1)
        FoodFactory(name='Apple', space=space_1)

    response = get_filter_results(u1_s1, '?ordering=invalid_field')
    assert response['count'] == 2
    # Default ordering (name asc) should apply
    names = [x['name'] for x in response['results']]
    assert names == sorted(names, key=str.lower)


def test_ordering_with_query_active(u1_s1, space_1):
    """A search query keeps its own (relevance) order: the ordering param neither drops the filter nor reorders it."""
    with scopes_disabled():
        FoodFactory(name='Apple Pie', space=space_1)
        FoodFactory(name='Banana', space=space_1)

    response = get_filter_results(u1_s1, '?ordering=-name&query=Apple')
    assert response['count'] == 1
    assert response['results'][0]['name'] == 'Apple Pie'

    # both names contain an "a"; descending by name would put Banana first
    plain = [x['name'] for x in get_filter_results(u1_s1, '?query=a')['results']]
    ordered = [x['name'] for x in get_filter_results(u1_s1, '?ordering=-name&query=a')['results']]
    assert sorted(plain) == ['Apple Pie', 'Banana']
    assert ordered == plain


def test_ordering_supermarket_category_name(u1_s1, space_1, cat_1, cat_2):
    """Ordering by supermarket_category__name should sort using case-insensitive comparison."""
    with scopes_disabled():
        cat_1.name = 'Bakery'
        cat_1.save()
        cat_2.name = 'Produce'
        cat_2.save()
        FoodFactory(name='Bread', space=space_1, supermarket_category=cat_1)
        FoodFactory(name='Apple', space=space_1, supermarket_category=cat_2)
        FoodFactory(name='NoCat', space=space_1)  # NULL category

    response = get_filter_results(u1_s1, '?ordering=supermarket_category__name')
    names = [x['name'] for x in response['results']]
    # Bakery < Produce; NULLs always sort last regardless of direction
    assert names.index('Bread') < names.index('Apple')
    assert names.index('NoCat') > names.index('Apple')

    response = get_filter_results(u1_s1, '?ordering=-supermarket_category__name')
    names = [x['name'] for x in response['results']]
    # Produce > Bakery; NULLs still last in descending
    assert names.index('Apple') < names.index('Bread')
    assert names.index('NoCat') > names.index('Bread')


def test_ordering_created_at(u1_s1, space_1):
    """Ordering by created_at should sort by creation date (recently added)."""
    with scopes_disabled():
        FoodFactory(name='OldFood', space=space_1)
        FoodFactory(name='NewFood', space=space_1)

    response = get_filter_results(u1_s1, '?ordering=created_at')
    names = [x['name'] for x in response['results']]
    assert names.index('OldFood') < names.index('NewFood')

    response = get_filter_results(u1_s1, '?ordering=-created_at')
    names = [x['name'] for x in response['results']]
    assert names.index('NewFood') < names.index('OldFood')


def test_ordering_applied_when_tree_active(u1_s1, space_1):
    """Backend applies ordering even with tree param (frontend controls suppression)."""
    with scopes_disabled():
        parent = FoodFactory(name='Apple', space=space_1)
        child = FoodFactory(name='Zebra', space=space_1)
        child.move(parent, node_location)

    # Backend honours ordering — Zebra before Apple with -name
    response = get_filter_results(u1_s1, f'?tree={parent.id}&ordering=-name')
    names = [x['name'] for x in response['results']]
    assert names.index('Zebra') < names.index('Apple')


def test_filter_onhand_false_shared_user(u1_s1, u2_s1, space_1):
    """Onhand=false should exclude household member's onhand foods."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
        food_onhand_user2 = FoodFactory(space=space_1)
        _stock_food(food_onhand_user2, user2, space_1)
        food_not_onhand = FoodFactory(space=space_1)

    _forget_household_cache()

    response = get_filter_results(u1_s1, '?onhand=false')
    result_ids = [x['id'] for x in response['results']]
    assert food_not_onhand.id in result_ids
    assert food_onhand_user2.id not in result_ids


# ==================== stats ====================

def test_stats_endpoint_returns_counts(u1_s1, space_1):
    """Dedicated stats endpoint should return its six counts, and total should count a new food.
    List endpoint should NOT include a 'stats' key."""
    _forget_household_cache()
    baseline = get_stats(u1_s1)
    with scopes_disabled():
        FoodFactory(space=space_1)

    # List endpoint must never return stats
    response_list = get_filter_results(u1_s1)
    assert 'stats' not in response_list

    stats = get_stats(u1_s1)
    assert set(stats) == {'onhand', 'shopping', 'ignored', 'inventory', 'expired', 'total'}
    assert stats['total'] == baseline['total'] + 1


def test_stats_counts_are_space_wide(u1_s1, space_1):
    """Stats should reflect totals for the entire space."""
    user = auth.get_user(u1_s1)
    _forget_household_cache()

    # capture baseline before creating test data (parallel tests may add foods)
    baseline = get_stats(u1_s1)

    with scopes_disabled():
        food_onhand = FoodFactory(space=space_1)
        _stock_food(food_onhand, user, space_1)
        _food_shopping = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=_food_shopping, space=space_1, created_by=user, checked=False)
        food_ignored = FoodFactory(space=space_1)
        food_ignored.ignore_shopping = True
        food_ignored.save()
        FoodFactory(space=space_1)  # plain food

    stats = get_stats(u1_s1)
    assert stats['onhand'] == baseline['onhand'] + 1
    assert stats['shopping'] == baseline['shopping'] + 1
    assert stats['ignored'] == baseline['ignored'] + 1
    assert stats['total'] == baseline['total'] + 4


def test_stats_shopping_is_user_scoped(u1_s1, u2_s1, space_1):
    """Shopping stats should only count entries created by the user or their household members."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    # clear stale cache from parallel tests
    _forget_household_cache()

    # capture baseline before creating test data (parallel tests may add foods)
    baseline = get_stats(u1_s1)['shopping']

    with scopes_disabled():
        food_u1 = FoodFactory(space=space_1)
        food_u2 = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food_u1, space=space_1, created_by=user1, checked=False)
        ShoppingListEntryFactory(food=food_u2, space=space_1, created_by=user2, checked=False)

    # user1 should only see their own new shopping entry (not in same household as user2)
    _forget_household_cache()
    stats = get_stats(u1_s1)
    assert stats['shopping'] == baseline + 1

    # After putting both users in the same household, user1 should see both new entries
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
    _forget_household_cache()

    stats = get_stats(u1_s1)
    assert stats['shopping'] == baseline + 2


def test_stats_exclude_other_spaces(u1_s1, space_1, space_2):
    """Stats should only count foods in the requesting user's space."""
    user = auth.get_user(u1_s1)
    _forget_household_cache()

    # capture baseline before creating test data (parallel tests may add foods)
    baseline = get_stats(u1_s1)

    with scopes_disabled():
        food_onhand = FoodFactory(space=space_1)
        _stock_food(food_onhand, user, space_1)
        # Food in another space — should not appear in stats
        other_food = FoodFactory(space=space_2)
        other_food.ignore_shopping = True
        other_food.save()

    stats = get_stats(u1_s1)
    assert stats['onhand'] == baseline['onhand'] + 1
    assert stats['ignored'] == baseline['ignored']


def test_stats_anonymous_shared_users(u1_s1, space_1):
    """When _shared_users returns empty (anonymous), onhand and shopping should be 0."""
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        food.ignore_shopping = True
        food.save()
        FoodFactory(space=space_1)

    # Simulate anonymous user path (_shared_users returns [])
    from cookbook.views.api import FoodViewSet
    with patch.object(FoodViewSet, '_shared_users', new_callable=PropertyMock, return_value=[]):
        stats = get_stats(u1_s1)

    assert stats['onhand'] == 0
    assert stats['shopping'] == 0
    assert stats['ignored'] >= 1
    assert stats['total'] >= 2


# ==================== empty shared_users (anonymous/share-link) ====================

def test_shopping_status_false_when_shared_users_empty(u1_s1, space_1):
    """When shared_users is empty (anonymous user), shopping field should always be False."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=False)

    with patch('cookbook.views.api.FoodViewSet._shared_users', new_callable=PropertyMock, return_value=[]):
        response = get_filter_results(u1_s1, '')
        result = next(x for x in response['results'] if x['id'] == food.id)
        assert result['shopping'] == 'False'


def test_in_shopping_list_true_empty_when_shared_users_empty(u1_s1, space_1):
    """in_shopping_list=true should return no results when shared_users is empty."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        FoodFactory(space=space_1)
        food_in_list = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food_in_list, space=space_1, created_by=user, checked=False)

    with patch('cookbook.views.api.FoodViewSet._shared_users', new_callable=PropertyMock, return_value=[]):
        response = get_filter_results(u1_s1, '?in_shopping_list=true')
        assert response['count'] == 0


def test_in_shopping_list_false_returns_all_when_shared_users_empty(u1_s1, space_1):
    """in_shopping_list=false should return all foods when shared_users is empty."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food_plain = FoodFactory(space=space_1)
        food_in_list = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food_in_list, space=space_1, created_by=user, checked=False)

    with patch('cookbook.views.api.FoodViewSet._shared_users', new_callable=PropertyMock, return_value=[]):
        response = get_filter_results(u1_s1, '?in_shopping_list=false')
        result_ids = [x['id'] for x in response['results']]
        assert food_plain.id in result_ids
        assert food_in_list.id in result_ids


# ==================== has_inventory filter ====================

@pytest.mark.parametrize("filter_value,expected_match", [
    ('true', 'with'),
    ('false', 'without'),
])
def test_filter_has_inventory(filter_value, expected_match, u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food_with = FoodFactory(space=space_1)
        food_without = FoodFactory(space=space_1)
        _stock_food(food_with, user, space_1, amount=5)

    response = get_filter_results(u1_s1, f'?has_inventory={filter_value}')
    result_ids = [x['id'] for x in response['results']]
    if expected_match == 'with':
        assert food_with.id in result_ids
        assert food_without.id not in result_ids
    else:
        assert food_without.id in result_ids
        assert food_with.id not in result_ids


def test_filter_has_inventory_zero_amount_excluded(u1_s1, space_1):
    """Inventory entries with amount=0 should not count as 'in inventory'."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        InventoryEntryFactory(food=food, space=space_1, created_by=user, amount=0)

    response = get_filter_results(u1_s1, '?has_inventory=true')
    result_ids = [x['id'] for x in response['results']]
    assert food.id not in result_ids


def test_filter_has_inventory_no_duplicates(u1_s1, space_1):
    """Multiple inventory entries for the same food should not cause duplicates."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        _stock_food(food, user, space_1, amount=3)
        _stock_food(food, user, space_1, amount=2)

    response = get_filter_results(u1_s1, '?has_inventory=true')
    result_ids = [x['id'] for x in response['results']]
    assert result_ids.count(food.id) == 1


# ==================== inventory_location filter ====================

def test_filter_inventory_location(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        loc_a = InventoryLocationFactory(space=space_1, created_by=user)
        loc_b = InventoryLocationFactory(space=space_1, created_by=user)
        food_a = FoodFactory(space=space_1)
        food_b = FoodFactory(space=space_1)
        InventoryEntryFactory(food=food_a, inventory_location=loc_a, space=space_1, created_by=user, amount=1)
        InventoryEntryFactory(food=food_b, inventory_location=loc_b, space=space_1, created_by=user, amount=1)

    response = get_filter_results(u1_s1, f'?inventory_location={loc_a.id}')
    result_ids = [x['id'] for x in response['results']]
    assert food_a.id in result_ids
    assert food_b.id not in result_ids


def test_filter_inventory_location_zero_amount_excluded(u1_s1, space_1):
    """Entries with amount=0 at a location should be excluded."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        loc = InventoryLocationFactory(space=space_1, created_by=user)
        food = FoodFactory(space=space_1)
        InventoryEntryFactory(food=food, inventory_location=loc, space=space_1, created_by=user, amount=0)

    response = get_filter_results(u1_s1, f'?inventory_location={loc.id}')
    assert response['count'] == 0


def test_filter_inventory_location_no_duplicates(u1_s1, space_1):
    """Multiple entries at the same location should not cause duplicates."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        loc = InventoryLocationFactory(space=space_1, created_by=user)
        food = FoodFactory(space=space_1)
        InventoryEntryFactory(food=food, inventory_location=loc, space=space_1, created_by=user, amount=1)
        InventoryEntryFactory(food=food, inventory_location=loc, space=space_1, created_by=user, amount=2)

    response = get_filter_results(u1_s1, f'?inventory_location={loc.id}')
    result_ids = [x['id'] for x in response['results']]
    assert result_ids.count(food.id) == 1


def test_filter_inventory_location_invalid_value(u1_s1, space_1):
    """Invalid inventory_location value should return empty result, not 500."""
    response = get_filter_results(u1_s1, '?inventory_location=abc')
    assert response['count'] == 0


# ==================== expired filter ====================

@pytest.mark.parametrize("filter_value,expected_match", [
    ('true', 'expired'),
    ('false', 'not_expired'),
])
def test_filter_expired(filter_value, expected_match, u1_s1, space_1):
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    today = date.today()
    with scopes_disabled():
        food_expired = FoodFactory(space=space_1)
        food_not_expired = FoodFactory(space=space_1)
        _stock_food(food_expired, user, space_1, expires=today - timedelta(days=1))
        _stock_food(food_not_expired, user, space_1, expires=today + timedelta(days=10))

    response = get_filter_results(u1_s1, f'?expired={filter_value}')
    result_ids = [x['id'] for x in response['results']]
    if expected_match == 'expired':
        assert food_expired.id in result_ids
        assert food_not_expired.id not in result_ids
    else:
        assert food_not_expired.id in result_ids
        assert food_expired.id not in result_ids


def test_filter_expired_ignores_no_expiration(u1_s1, space_1):
    """Entries without an expiration date should never be considered expired."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        _stock_food(food, user, space_1, expires=None)

    response = get_filter_results(u1_s1, '?expired=true')
    result_ids = [x['id'] for x in response['results']]
    assert food.id not in result_ids


# ==================== expiring_soon filter ====================

def test_filter_expiring_soon(u1_s1, space_1):
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    today = date.today()
    with scopes_disabled():
        food_soon = FoodFactory(space=space_1)
        food_later = FoodFactory(space=space_1)
        _stock_food(food_soon, user, space_1, expires=today + timedelta(days=2))
        _stock_food(food_later, user, space_1, expires=today + timedelta(days=10))

    response = get_filter_results(u1_s1, '?expiring_soon=3')
    result_ids = [x['id'] for x in response['results']]
    assert food_soon.id in result_ids
    assert food_later.id not in result_ids


def test_filter_expiring_soon_excludes_already_expired(u1_s1, space_1):
    """Already expired entries should not appear in expiring_soon results."""
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    today = date.today()
    with scopes_disabled():
        food_expired = FoodFactory(space=space_1)
        _stock_food(food_expired, user, space_1, expires=today - timedelta(days=1))

    response = get_filter_results(u1_s1, '?expiring_soon=3')
    result_ids = [x['id'] for x in response['results']]
    assert food_expired.id not in result_ids


def test_filter_expiring_soon_invalid_value(u1_s1, space_1):
    """Invalid expiring_soon value should be ignored (no filter applied)."""
    with scopes_disabled():
        food = FoodFactory(space=space_1)  # no inventory entry, so a real expiring_soon filter would drop it

    unfiltered = {f['id'] for f in get_filter_results(u1_s1)['results']}
    response = get_filter_results(u1_s1, '?expiring_soon=abc')
    # Should not crash and should return exactly what the unfiltered list returns
    assert food.id in unfiltered
    assert {f['id'] for f in response['results']} == unfiltered


# ============ household scoping (FR-B4) ============

def test_filter_has_inventory_household_scoped(u1_s1, space_1):
    """has_inventory reads only the requesting user's household — a lot in another household of
    the same space must not match (FR-B4)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_1)
        _stock_food(mine, user, space_1)
        _stock_food_other_household(theirs, space_1)

    response = get_filter_results(u1_s1, '?has_inventory=true')
    result_ids = [x['id'] for x in response['results']]
    assert mine.id in result_ids
    assert theirs.id not in result_ids


def test_filter_expired_household_scoped(u1_s1, space_1):
    """expired reads only the requesting user's household (FR-B4)."""
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    yesterday = date.today() - timedelta(days=1)
    with scopes_disabled():
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_1)
        _stock_food(mine, user, space_1, expires=yesterday)
        _stock_food_other_household(theirs, space_1, expires=yesterday)

    response = get_filter_results(u1_s1, '?expired=true')
    result_ids = [x['id'] for x in response['results']]
    assert mine.id in result_ids
    assert theirs.id not in result_ids


def test_filter_expiring_soon_household_scoped(u1_s1, space_1):
    """expiring_soon reads only the requesting user's household (FR-B4)."""
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    soon = date.today() + timedelta(days=2)
    with scopes_disabled():
        mine = FoodFactory(space=space_1)
        theirs = FoodFactory(space=space_1)
        _stock_food(mine, user, space_1, expires=soon)
        _stock_food_other_household(theirs, space_1, expires=soon)

    response = get_filter_results(u1_s1, '?expiring_soon=3')
    result_ids = [x['id'] for x in response['results']]
    assert mine.id in result_ids
    assert theirs.id not in result_ids


def test_food_list_omits_earliest_expiry_for_perf(u1_s1, space_1):
    """The flat food list carries in_inventory but leaves earliest_expiry null — the expiry tint
    is deliberately omitted here for performance (FR-I6), even for a dated on-hand food."""
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        _stock_food(food, user, space_1, expires=date.today() + timedelta(days=2))

    response = get_filter_results(u1_s1, '?has_inventory=true')
    row = next(x for x in response['results'] if x['id'] == food.id)
    assert row['in_inventory'] == 'True'  # inventory presence still reported
    assert row['earliest_expiry'] is None  # but no expiry annotation on the flat list


# ==================== inventory stats ====================

def test_stats_inventory_and_expired(u1_s1, space_1):
    """Stats endpoint should return inventory and expired counts."""
    from datetime import timedelta
    user = auth.get_user(u1_s1)
    today = date.today()

    baseline = get_stats(u1_s1)

    with scopes_disabled():
        food_inv = FoodFactory(space=space_1)
        food_expired = FoodFactory(space=space_1)
        food_both = FoodFactory(space=space_1)
        FoodFactory(space=space_1)  # plain food

        _stock_food(food_inv, user, space_1, amount=1)
        _stock_food(food_expired, user, space_1, expires=today - timedelta(days=1))
        # food_both has inventory AND is expired
        _stock_food(food_both, user, space_1, expires=today - timedelta(days=5))

    stats = get_stats(u1_s1)
    assert stats['inventory'] == baseline.get('inventory', 0) + 3  # all 3 foods have inventory
    assert stats['expired'] == baseline.get('expired', 0) + 2  # food_expired + food_both


# ==================== cross-space isolation ====================

def test_substitutes_empty_when_no_substitute_source_configured(u1_s1, space_1):
    """A food with substitute/substitute_children/substitute_siblings all unset returns no
    substitutes. Regression: get_substitutes() built an untouched Q() in that case, which
    Django's .filter() treats as an always-true no-op, matching every Food in the space
    instead of none."""
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        FoodFactory(space=space_1)  # unrelated food, must never appear as a substitute

    r = json.loads(u1_s1.get(reverse('api:food-substitutes', args=[food.id])).content)
    assert r == []


def test_substitute_siblings_does_not_match_unrelated_root_foods(u1_s1, space_1):
    """A root-level (uncategorized) food with substitute_siblings=True must not treat every
    other root-level food in the space as a sibling. Regression: the sibling-path prefix
    formula collapses to '' at depth 1 (no real parent category), which previously matched
    every depth-1 Food via path__startswith=''."""
    with scopes_disabled():
        food = FoodFactory(space=space_1, substitute_siblings=True)
        unrelated = FoodFactory(space=space_1)

    r = json.loads(u1_s1.get(reverse('api:food-substitutes', args=[food.id])).content)
    ids = [f['id'] for f in r]
    assert unrelated.id not in ids


def test_substitute_siblings_matches_true_tree_siblings(u1_s1, space_1):
    """Foods that share a real parent category ARE matched as siblings when
    substitute_siblings=True — the fix must not break the legitimate case."""
    with scopes_disabled():
        parent = FoodFactory(space=space_1)
        sibling_a = parent.add_child(name='sibling a', space=space_1, substitute_siblings=True)
        sibling_b = parent.add_child(name='sibling b', space=space_1)

    r = json.loads(u1_s1.get(reverse('api:food-substitutes', args=[sibling_a.id])).content)
    ids = [f['id'] for f in r]
    assert sibling_b.id in ids


def test_substitute_inventory_shows_true_when_substitute_has_inventory(u1_s1, space_1):
    """substitute_inventory is True when a substitute food has inventory entries."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food_a = FoodFactory(space=space_1)
        food_b = FoodFactory(space=space_1)
        food_a.substitute.add(food_b)
        _stock_food(food_b, user, space_1, amount=3)  # in the caller's household

    response = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[food_a.id])).content)
    assert response['substitute_inventory'] is True


def test_substitute_inventory_shows_false_when_substitute_has_no_inventory(u1_s1, space_1):
    """substitute_inventory is False when no substitute foods have inventory."""
    with scopes_disabled():
        food_a = FoodFactory(space=space_1)
        food_b = FoodFactory(space=space_1)
        food_a.substitute.add(food_b)
        # food_b has no inventory entries

    response = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[food_a.id])).content)
    assert response['substitute_inventory'] is False


def test_substitute_inventory_none_household_returns_false(u1_s1, space_1):
    """A user with no household never sees substitute inventory — inventory reads are strictly
    household-scoped (FR-B4), with no space-wide fallback, on BOTH the retrieve and list paths."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        UserSpace.objects.filter(user=user, space=space_1).update(household=None)
        food_a = FoodFactory(space=space_1)
        food_b = FoodFactory(space=space_1)
        food_a.substitute.add(food_b)
        InventoryEntryFactory(food=food_b, space=space_1, amount=3)  # lot lives in a random household

    detail = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[food_a.id])).content)
    assert detail['substitute_inventory'] is False  # retrieve path (serializer fallback)

    listed = get_filter_results(u1_s1, '')
    row = next(x for x in listed['results'] if x['id'] == food_a.id)
    assert row['substitute_inventory'] is False  # list path (_compute_substitute_flags)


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
