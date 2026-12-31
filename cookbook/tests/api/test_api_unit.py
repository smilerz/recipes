import json
import pytest
import uuid

from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Food, Ingredient, Recipe, ShoppingListEntry, Step, Unit, UnitConversion
from cookbook.tests.factories import (FoodFactory, IngredientFactory, InventoryEntryFactory, InventoryLocationFactory,
                                      UnitFactory)

LIST_URL = 'api:unit-list'
DETAIL_URL = 'api:unit-detail'
MERGE_URL = 'api:unit-merge'
STATS_URL = 'api:unit-stats'


def get_stats(client):
    """Helper to GET the dedicated unit stats endpoint and return parsed results."""
    r = client.get(reverse(STATS_URL))
    assert r.status_code == 200
    return json.loads(r.content)


def test_stats_count_only_the_units_of_the_space(u1_s1, space_2):
    baseline = get_stats(u1_s1)
    with scopes_disabled():
        UnitFactory(space=space_2)
        IngredientFactory(space=space_2, unit=UnitFactory(space=space_2))

    assert get_stats(u1_s1) == baseline


def test_stats_with_recipe_counts_units_used_in_ingredients(u1_s1, space_1):
    """with_recipe counts units referenced by at least one ingredient; total counts all units."""
    baseline = get_stats(u1_s1)
    with scopes_disabled():
        UnitFactory(space=space_1)  # orphan unit, not used by any ingredient
        used = UnitFactory(space=space_1)
        IngredientFactory(space=space_1, unit=used)

    stats = get_stats(u1_s1)
    assert stats['total'] == baseline['total'] + 2
    assert stats['with_recipe'] == baseline['with_recipe'] + 1


def random_food(space_1, u1_s1):
    return Food.objects.get_or_create(name=str(uuid.uuid4()), space=space_1)[0]


@pytest.fixture()
def obj_1(space_1):
    return Unit.objects.get_or_create(name='test_1', space=space_1)[0]


@pytest.fixture
def obj_2(space_1):
    return Unit.objects.get_or_create(name='test_2', space=space_1)[0]


@pytest.fixture
def obj_3(space_2):
    return Unit.objects.get_or_create(name='test_3', space=space_2)[0]


@pytest.fixture()
def ing_1_s1(obj_1, space_1, u1_s1):
    return Ingredient.objects.create(unit=obj_1, food=random_food(space_1, u1_s1), space=space_1)


@pytest.fixture()
def ing_2_s1(obj_2, space_1, u1_s1):
    return Ingredient.objects.create(unit=obj_2, food=random_food(space_1, u1_s1), space=space_1)


@pytest.fixture()
def ing_3_s2(obj_3, space_2, u2_s2):
    return Ingredient.objects.create(unit=obj_3, food=random_food(space_2, u2_s2), space=space_2)


@pytest.fixture()
def sle_1_s1(obj_1, u1_s1, space_1):
    e = ShoppingListEntry.objects.create(unit=obj_1, food=random_food(space_1, u1_s1), created_by=auth.get_user(u1_s1), space=space_1,)
    return e


@pytest.fixture()
def sle_2_s1(obj_2, u1_s1, space_1):
    return ShoppingListEntry.objects.create(unit=obj_2, food=random_food(space_1, u1_s1), created_by=auth.get_user(u1_s1), space=space_1,)


@pytest.fixture()
def sle_3_s2(obj_3, u2_s2, space_2):
    e = ShoppingListEntry.objects.create(unit=obj_3, food=random_food(space_2, u2_s2), created_by=auth.get_user(u2_s2), space=space_2)
    return e


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def _listed_ids(client):
    return {u['id'] for u in json.loads(client.get(reverse(LIST_URL)).content)['results']}


def test_list_space(obj_1, obj_2, u1_s1, u1_s2, space_2):
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 2
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0

    with scopes_disabled():
        obj_1.space = space_2
        obj_1.save()

    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 1
    assert _listed_ids(u1_s1) == {obj_2.id}
    assert _listed_ids(u1_s2) == {obj_1.id}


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
    assert response['results'][0]['name'] == obj_1.name


def test_list_bad_limit_returns_400(u1_s1):
    r = u1_s1.get(f'{reverse(LIST_URL)}?limit=notanumber')
    assert r.status_code == 400
    assert json.loads(r.content)['detail'] == 'Parameter limit incorrectly formatted'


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
        assert not Unit.objects.filter(pk=obj_1.pk).exists()


def test_merge(
    u1_s1,
    obj_1, obj_2, obj_3,
    ing_1_s1, ing_2_s1, ing_3_s2,
    sle_1_s1, sle_2_s1, sle_3_s2,
    space_1
):
    with scopes_disabled():
        assert Unit.objects.filter(space=space_1).count() == 2
        assert obj_1.ingredient_set.count() == 1
        assert obj_2.ingredient_set.count() == 1
        assert obj_3.ingredient_set.count() == 1
        assert obj_1.shoppinglistentry_set.count() == 1
        assert obj_2.shoppinglistentry_set.count() == 1
        assert obj_3.shoppinglistentry_set.count() == 1

    # merge Unit with ingredient/shopping list entry with another Unit, only HTTP put method should work
    url = reverse(MERGE_URL, args=[obj_1.id, obj_2.id])
    r = u1_s1.get(url)
    assert r.status_code == 405
    r = u1_s1.post(url)
    assert r.status_code == 405
    r = u1_s1.delete(url)
    assert r.status_code == 405
    r = u1_s1.put(url)
    assert r.status_code == 200
    with scopes_disabled():
        assert Unit.objects.filter(pk=obj_1.id).count() == 0
        assert obj_2.ingredient_set.count() == 2
        assert obj_3.ingredient_set.count() == 1

        assert obj_2.shoppinglistentry_set.count() == 2
        assert obj_3.shoppinglistentry_set.count() == 1

    # attempt to merge with non-existent parent
    r = u1_s1.put(
        reverse(MERGE_URL, args=[obj_2.id, 9999])
    )
    assert r.status_code == 404

    # attempt to move to wrong space
    r = u1_s1.put(
        reverse(MERGE_URL, args=[obj_2.id, obj_3.id])
    )
    assert r.status_code == 404

    # attempt to merge with self
    r = u1_s1.put(
        reverse(MERGE_URL, args=[obj_2.id, obj_2.id])
    )
    assert r.status_code == 403

    # run diagnostic to find problems - none should be found
    with scopes_disabled():
        assert Food.find_problems() == ([], [], [], [], [])


def test_ordering_name(u1_s1, space_1):
    with scopes_disabled():
        Unit.objects.get_or_create(name='zzz_ordering', space=space_1)
        Unit.objects.get_or_create(name='aaa_ordering', space=space_1)

    asc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=name').content)
    assert asc['results'][0]['name'] == 'aaa_ordering'

    desc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=-name').content)
    assert desc['results'][0]['name'] == 'zzz_ordering'

# ==================== has_recipe filter ====================


@pytest.fixture()
def recipe_with_unit_obj_1(obj_1, space_1, u1_s1):
    """Create a recipe whose step has an ingredient using obj_1."""
    recipe = Recipe.objects.create(
        name=str(uuid.uuid4()),
        waiting_time=0,
        working_time=0,
        servings=1,
        created_by=auth.get_user(u1_s1),
        space=space_1,
        internal=True,
    )
    step = Step.objects.create(name='', instruction='', space=space_1)
    recipe.steps.add(step)
    food = Food.objects.create(name=str(uuid.uuid4()), space=space_1)
    step.ingredients.add(
        Ingredient.objects.create(amount=1, food=food, unit=obj_1, space=space_1)
    )
    return recipe


def test_filter_has_recipe_true(obj_1, obj_2, recipe_with_unit_obj_1, u1_s1):
    """obj_1 is used by an ingredient in a recipe; obj_2 is unused."""
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?has_recipe=true').content)
    ids = [u['id'] for u in response['results']]
    assert obj_1.id in ids
    assert obj_2.id not in ids


def test_filter_has_recipe_false(obj_1, obj_2, recipe_with_unit_obj_1, u1_s1):
    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?has_recipe=false').content)
    ids = [u['id'] for u in response['results']]
    assert obj_1.id not in ids
    assert obj_2.id in ids


def test_merge_moves_the_preferred_unit_of_a_food_and_drops_the_conversions_of_the_merged_unit(u1_s1, obj_1, obj_2, space_1):
    """Merging a unit points the foods that prefer it at the target and loses every conversion that names it; other conversions stay."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        bystander = Unit.objects.create(name='bystander', space=space_1)
        food = Food.objects.create(name='merge food', space=space_1, preferred_unit=obj_1, preferred_shopping_unit=obj_1)
        UnitConversion.objects.create(base_unit=obj_1, base_amount=1, converted_unit=bystander, converted_amount=2, space=space_1, created_by=user)
        UnitConversion.objects.create(base_unit=bystander, base_amount=1, converted_unit=obj_1, converted_amount=3, space=space_1, created_by=user)
        kept = UnitConversion.objects.create(base_unit=bystander, base_amount=1, converted_unit=obj_2, converted_amount=4, space=space_1, created_by=user)

    assert u1_s1.put(reverse(MERGE_URL, args=[obj_1.id, obj_2.id])).status_code == 200

    with scopes_disabled():
        food.refresh_from_db()
        assert (food.preferred_unit_id, food.preferred_shopping_unit_id) == (obj_2.id, obj_2.id)
        assert list(UnitConversion.objects.filter(space=space_1).values_list('id', flat=True)) == [kept.id]


def test_add_keeps_the_plural_name_that_was_sent(u1_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), {'name': 'pinch', 'plural_name': 'pinches'}, content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        unit = Unit.objects.get(id=json.loads(r.content)['id'])
    assert (unit.name, unit.plural_name) == ('pinch', 'pinches')


def test_update_without_a_name_changes_only_what_was_sent(u1_s1, obj_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'description': 'a new description'}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        unit = Unit.objects.get(id=obj_1.id)
    assert (unit.name, unit.description) == (obj_1.name, 'a new description')


def test_a_unit_that_a_food_uses_for_its_properties_cannot_be_deleted(u1_s1, space_1, obj_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1, properties_food_unit=obj_1)

    r = u1_s1.delete(reverse(DETAIL_URL, args=[obj_1.id]))

    assert r.status_code == 403
    with scopes_disabled():
        assert Unit.objects.filter(id=obj_1.id).exists()
        assert Food.objects.get(id=food.id).properties_food_unit_id == obj_1.id


def test_merge_into_moves_the_unit_of_a_lot_to_the_target_unit(space_1):
    from cookbook.tests.factories import HouseholdFactory
    from cookbook.models import InventoryEntry
    with scopes_disabled():
        source = UnitFactory(space=space_1)
        target = UnitFactory(space=space_1)
        location = InventoryLocationFactory(space=space_1, household=HouseholdFactory(space=space_1))
        lot = InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1), inventory_location=location, unit=source, amount=2)

        Unit.objects.get(id=source.id).merge_into(Unit.objects.get(id=target.id))

        assert InventoryEntry.objects.get(id=lot.id).unit_id == target.id


def test_random_false_does_not_randomise_a_limited_list(u1_s1, space_1):
    with scopes_disabled():
        for name in ['unit f', 'unit b', 'unit e', 'unit a', 'unit d', 'unit c']:
            UnitFactory(name=name, space=space_1)

    for _ in range(6):
        r = u1_s1.get(f'{reverse(LIST_URL)}?random=false&limit=6')
        names = [u['name'] for u in json.loads(r.content)['results']]
        assert names == sorted(names)
