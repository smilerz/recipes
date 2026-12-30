import json

import pytest
from django.contrib import auth
from django.db.models import Subquery, OuterRef
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Food, Ingredient, Step, UserSpace
from cookbook.tests.factories import FoodFactory, HouseholdFactory, IngredientFactory, InventoryEntryFactory, InventoryLocationFactory, RecipeFactory, StepFactory

LIST_URL = 'api:ingredient-list'
DETAIL_URL = 'api:ingredient-detail'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(recipe_1_s1, u1_s1, u1_s2, space_2):
    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 10
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 0

    with scopes_disabled():
        recipe_1_s1.space = space_2
        recipe_1_s1.save()
        Step.objects.update(space=Subquery(Step.objects.filter(pk=OuterRef('pk')).values('recipe__space')[:1]))
        Ingredient.objects.update(
            space=Subquery(Ingredient.objects.filter(pk=OuterRef('pk')).values('step__recipe__space')[:1]))

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 0
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 10

    # ingredients that are part of a private recipe should not be listable by users not shared in that recipe
    with scopes_disabled():
        recipe_1_s1.private = True
        recipe_1_s1.save()

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 0
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 0

    with scopes_disabled():
        recipe_1_s1.shared.add(auth.get_user(u1_s2))

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 0
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 10


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_update(arg, request, recipe_1_s1):
    with scopes_disabled():
        i = recipe_1_s1.steps.first().ingredients.first()
        c = request.getfixturevalue(arg[0])
        r = c.patch(
            reverse(
                DETAIL_URL,
                args={i.id}
            ),
            {'note': 'new'},
            content_type='application/json'
        )
        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 200:
            assert response['note'] == 'new'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 404],
    ['g1_s2', 403],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_update_private_recipe(arg, request, recipe_1_s1):
    with scopes_disabled():
        recipe_1_s1.private = True
        recipe_1_s1.save()

        i = recipe_1_s1.steps.first().ingredients.first()
        c = request.getfixturevalue(arg[0])
        r = c.patch(
            reverse(
                DETAIL_URL,
                args={i.id}
            ),
            {'note': 'new'},
            content_type='application/json'
        )
        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 200:
            assert response['note'] == 'new'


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
        {'food': {'name': 'test'}, 'unit': {'name': 'test'}, 'amount': 1},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        # id can change when running multiple tests - changed to look at the name of the food
        assert response['food']['name'] == 'test'
        r = c.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404  # ingredient is not linked to a recipe and therefore cannot be accessed
        r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404


def test_delete(u1_s1, u1_s2, a1_s1, recipe_1_s1):
    with scopes_disabled():
        i = recipe_1_s1.steps.first().ingredients.first()
        r = u1_s2.delete(
            reverse(
                DETAIL_URL,
                args={i.id}
            )
        )
        assert r.status_code == 404

        recipe_1_s1.private = True
        recipe_1_s1.save()

        r = a1_s1.delete(
            reverse(
                DETAIL_URL,
                args={i.id}
            )
        )
        assert r.status_code == 404

        recipe_1_s1.private = False
        recipe_1_s1.save()

        r = u1_s1.delete(
            reverse(
                DETAIL_URL,
                args={i.id}
            )
        )

        assert r.status_code == 204
        assert not Ingredient.objects.filter(pk=i.id).exists()


# Regression coverage (not test-first): the ingredient list serializes the whole food of every row; these lock in what each row says
# about its food (place in the tree, what is on hand), so a page can be made cheaper without changing a value in it.
def _ingredients_of_foods(space, foods):
    with scopes_disabled():
        step = StepFactory(ingredients__count=0, space=space)
        ingredients = {}
        for food in foods:
            ingredient = IngredientFactory(food=food, space=space)
            step.ingredients.add(ingredient)
            ingredients[food.id] = ingredient.id
        recipe = RecipeFactory(steps__count=0, space=space)
        recipe.steps.add(step)
    return ingredients


def _food_of_each_ingredient(client):
    r = client.get(reverse(LIST_URL), {'page_size': 200})
    return {row['food']['id']: row['food'] for row in json.loads(r.content)['results'] if row['food']}


def test_list_food_carries_parent_and_full_name_at_every_depth(u1_s1, space_1):
    with scopes_disabled():
        root = Food.add_root(name='ing tree root', space=space_1)
        child = Food.objects.get(pk=root.pk).add_child(name='ing tree child', space=space_1)
        grandchild = Food.objects.get(pk=child.pk).add_child(name='ing tree grandchild', space=space_1)
    _ingredients_of_foods(space_1, [root, child, grandchild])

    foods = _food_of_each_ingredient(u1_s1)

    assert foods[root.id]['parent'] is None
    assert foods[root.id]['full_name'] == 'ing tree root'
    assert foods[child.id]['parent'] == root.id
    assert foods[child.id]['full_name'] == 'ing tree root > ing tree child'
    assert foods[grandchild.id]['parent'] == child.id
    assert foods[grandchild.id]['full_name'] == 'ing tree root > ing tree child > ing tree grandchild'


def test_list_food_says_what_is_on_hand_for_the_household_and_what_a_substitute_covers(u1_s1, space_1):
    with scopes_disabled():
        stocked = FoodFactory(name='ing stocked', space=space_1)
        covered = FoodFactory(name='ing covered by a substitute', space=space_1)
        covered.substitute.add(stocked)
        missing = FoodFactory(name='ing missing', space=space_1)
        user_space = UserSpace.objects.get(user=auth.get_user(u1_s1), space=space_1)
        if user_space.household_id is None:
            user_space.household = HouseholdFactory(space=space_1)
            user_space.save()
        location = InventoryLocationFactory(space=space_1, household=user_space.household)
        InventoryEntryFactory(space=space_1, food=stocked, inventory_location=location, amount=1)
        invalidate_household_cache(user_space)
    _ingredients_of_foods(space_1, [stocked, covered, missing])

    foods = _food_of_each_ingredient(u1_s1)

    assert (foods[stocked.id]['food_onhand'], foods[covered.id]['food_onhand'], foods[missing.id]['food_onhand']) == (True, False, False)
    assert (foods[stocked.id]['substitute_onhand'], foods[covered.id]['substitute_onhand'], foods[missing.id]['substitute_onhand']) == (False, True, False)


def test_list_food_is_not_on_hand_for_a_user_without_a_household(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(name='ing nobody stocks', space=space_1)
    _ingredients_of_foods(space_1, [food])

    foods = _food_of_each_ingredient(u1_s1)

    assert foods[food.id]['food_onhand'] is False
    assert foods[food.id]['substitute_onhand'] is False


def test_list_filters_by_food_and_by_unit(recipe_1_s1, u1_s1):
    with scopes_disabled():
        ingredients = list(Ingredient.objects.filter(step__recipe=recipe_1_s1).select_related('food', 'unit'))
    target = next(i for i in ingredients if i.unit_id is not None)

    by_food = [i['id'] for i in json.loads(u1_s1.get(reverse(LIST_URL), {'food': target.food_id}).content)['results']]
    by_unit = [i['id'] for i in json.loads(u1_s1.get(reverse(LIST_URL), {'unit': target.unit_id}).content)['results']]

    with scopes_disabled():
        assert sorted(by_food) == sorted(Ingredient.objects.filter(step__recipe__space=target.space, food_id=target.food_id).values_list('id', flat=True))
        assert sorted(by_unit) == sorted(Ingredient.objects.filter(step__recipe__space=target.space, unit_id=target.unit_id).values_list('id', flat=True))
    assert target.id in by_food and target.id in by_unit
    assert len(by_food) < len(ingredients) or len(set(i.food_id for i in ingredients)) == 1


def test_list_ignores_a_food_or_unit_filter_that_is_not_a_number(recipe_1_s1, u1_s1):
    everything = json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']

    assert json.loads(u1_s1.get(reverse(LIST_URL), {'food': 'abc', 'unit': 'x1'}).content)['results'] == everything
