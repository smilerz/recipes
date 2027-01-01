import json
from unittest import mock

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Food, Ingredient, Household, UserSpace
from cookbook.tests.factories import (InventoryEntryFactory, InventoryLocationFactory,
                                      RecipeFactory,
                                      StepFactory, UserFactory)

SHOPPING_LIST_URL = 'api:shoppinglistentry-list'
SHOPPING_RECIPE_URL = 'api:recipe-shopping'


@pytest.fixture()
def user2(request, u1_s1):
    try:
        params = request.param  # request.param is a magic variable
    except AttributeError:
        params = {}
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = params.get(
        'mealplan_autoadd_shopping', True)
    user.userpreference.mealplan_autoinclude_related = params.get(
        'mealplan_autoinclude_related', True)
    user.userpreference.save()
    return u1_s1


@pytest.fixture()
def recipe(request, space_1, u1_s1):
    # copied: request.param is one dict shared by every test case using it, so changing it would leak into later cases
    params = dict(getattr(request, 'param', {}))
    params['created_by'] = params.get('created_by', auth.get_user(u1_s1))
    params['space'] = space_1
    return RecipeFactory(**params)


def _shopping_count(client):
    return json.loads(client.get(reverse(SHOPPING_LIST_URL)).content)['count']


def _put_recipe(client, recipe):
    user = auth.get_user(client)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.save()
    return client.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}))


def _share_a_household(space, *clients):
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space)
        UserSpace.objects.filter(user__in=[auth.get_user(c) for c in clients]).update(household=household)
        # .update() bypasses signals — manually invalidate household cache
        for us in UserSpace.objects.filter(space=space, household=household):
            invalidate_household_cache(us)


@pytest.mark.parametrize("arg", [
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['u1_s2', 404],
    ['a1_s1', 200],
])
def test_shopping_recipe_permission(request, arg, recipe):
    c = request.getfixturevalue(arg[0])
    assert _shopping_count(c) == 0

    r = _put_recipe(c, recipe)

    assert r.status_code == arg[1]
    # a refused request puts nothing on any list
    assert _shopping_count(c) == (10 if arg[1] == 200 else 0)


RECIPE_SHAPES = pytest.mark.parametrize("recipe, sle_count", [
    ({}, 10),
    # shopping list from recipe with StepRecipe
    ({'steps__recipe_count': 1}, 20),
    # shopping list from recipe with food recipe
    ({'steps__food_recipe_count': {'step': 0, 'count': 1}}, 19),
    # shopping list from recipe with StepRecipe and food recipe
    ({'steps__food_recipe_count': {'step': 0, 'count': 1}, 'steps__recipe_count': 1}, 29),
], indirect=['recipe'], ids=['plain', 'with a step recipe', 'with a food recipe', 'with both'])


@RECIPE_SHAPES
@pytest.mark.parametrize('adder', ['u1_s1', 'a1_s1'], ids=['the author', 'an admin'])
def test_shopping_recipe_adds_the_ingredients_of_the_recipe_and_its_sub_recipes(request, adder, recipe, sle_count):
    c = request.getfixturevalue(adder)
    assert _put_recipe(c, recipe).status_code == 200

    r = json.loads(c.get(reverse(SHOPPING_LIST_URL)).content)
    # recipe factory creates 10 ingredients by default
    assert r['count'] == sle_count
    assert [x['created_by']['id'] for x in r['results']].count(auth.get_user(c).id) == sle_count


@RECIPE_SHAPES
@pytest.mark.parametrize('adder, author_sees', [('u1_s1', True), ('a1_s1', False)], ids=['the author adds it', 'an admin adds it'])
def test_shopping_recipe_list_is_shared_with_the_household_only(request, adder, author_sees, recipe, sle_count, u1_s1, u2_s1, space_1):
    """The recipe is by u1_s1. Whoever adds it shares a household with u2_s1 only after that is set up; the author is only in it as the adder."""
    c = request.getfixturevalue(adder)
    assert _put_recipe(c, recipe).status_code == 200
    # user in space can't see shopping list
    assert _shopping_count(u2_s1) == 0

    _share_a_household(space_1, c, u2_s1)

    # after share, user in space can see shopping list
    assert _shopping_count(u2_s1) == sle_count
    # the author of the recipe only sees the list when the author is in the household
    assert _shopping_count(u1_s1) == (sle_count if author_sees else 0)


@pytest.mark.parametrize('method', ['get', 'post', 'delete'])
def test_shopping_recipe_only_accepts_put(method, recipe, u1_s1):
    r = getattr(u1_s1, method)(reverse(SHOPPING_RECIPE_URL, args={recipe.id}))

    assert r.status_code == 405
    assert _shopping_count(u1_s1) == 0


def test_shopping_recipe_excludes_inventory_onhand(u1_s1, space_1):
    """A recipe added without chosen ingredients leaves out a food on hand via a household inventory lot."""
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.save()

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        for us in UserSpace.objects.filter(space=space_1, household=household):
            invalidate_household_cache(us)
        recipe = RecipeFactory(created_by=user, space=space_1)
        onhand_food = Ingredient.objects.filter(step__recipe=recipe, space=space_1).first().food
        location = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=onhand_food, inventory_location=location, amount=1)

    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id})).status_code == 200
    r = json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)
    assert onhand_food.id not in [x['food']['id'] for x in r['results']]
    assert r['count'] == 9  # 10 default ingredients minus the one excluded as on-hand


def test_shopping_recipe_excludes_direct_substitute_onhand(u1_s1, space_1):
    """A food whose direct substitute is on hand is also left out."""
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.save()

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        for us in UserSpace.objects.filter(space=space_1, household=household):
            invalidate_household_cache(us)
        recipe = RecipeFactory(created_by=user, space=space_1)
        needed_food = Ingredient.objects.filter(step__recipe=recipe, space=space_1).first().food
        substitute_food = Food.objects.create(name='substitute for ' + needed_food.name, space=space_1)
        needed_food.substitute.add(substitute_food)
        location = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=substitute_food, inventory_location=location, amount=1)

    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id})).status_code == 200
    r = json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)
    assert needed_food.id not in [x['food']['id'] for x in r['results']]
    assert r['count'] == 9  # 10 default ingredients minus the one excluded via its substitute


def test_shopping_recipe_excludes_child_substitute_onhand(u1_s1, space_1):
    """A food with substitute_children=True is left out when a child is on hand."""
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.save()

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        for us in UserSpace.objects.filter(space=space_1, household=household):
            invalidate_household_cache(us)
        recipe = RecipeFactory(created_by=user, space=space_1)
        needed_food = Ingredient.objects.filter(step__recipe=recipe, space=space_1).first().food
        needed_food.substitute_children = True
        needed_food.save()
        child_food = needed_food.add_child(name='child of ' + needed_food.name, space=space_1)
        location = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=child_food, inventory_location=location, amount=1)

    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id})).status_code == 200
    r = json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)
    assert needed_food.id not in [x['food']['id'] for x in r['results']]
    assert r['count'] == 9  # 10 default ingredients minus the one excluded via its on-hand child


def test_shopping_recipe_mixed_authors(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        user1 = auth.get_user(u1_s1)
        user2 = auth.get_user(u2_s1)
        space = space_1
        user3 = UserFactory(space=space)
        recipe1 = RecipeFactory(created_by=user1, space=space)
        recipe2 = RecipeFactory(created_by=user2, space=space)
        recipe3 = RecipeFactory(created_by=user3, space=space)
        food = Food.objects.get(id=recipe1.steps.first().ingredients.first().food.id)
        food.recipe = recipe2
        food.save()
        recipe1.steps.add(StepFactory(step_recipe=recipe3, ingredients__count=0, space=space))
        recipe1.save()

        assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe1.id})).status_code == 200
        assert json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 29
        assert json.loads(u2_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 0


@pytest.mark.parametrize("recipe", [{'steps__ingredients__header': 1}], indirect=['recipe'])
def test_shopping_with_header_ingredient(u1_s1, recipe):
    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id})).status_code == 200
    assert json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 10
    assert json.loads(u1_s1.get(reverse('api:ingredient-list')).content)['count'] == 11


def test_recipe_shopping_links_an_own_meal_plan_given_by_id(u1_s1, space_1):
    from cookbook.models import ShoppingListRecipe
    from cookbook.tests.factories import MealPlanFactory
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))
        plan = MealPlanFactory(space=space_1, created_by=auth.get_user(u1_s1), recipe=recipe)

    r = u1_s1.put(reverse(SHOPPING_RECIPE_URL, args=[recipe.id]), {'mealplan': plan.id, 'servings': 1}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert ShoppingListRecipe.objects.filter(recipe=recipe, mealplan=plan).exists()


@pytest.mark.parametrize('shape', ['id', 'dict'])
def test_recipe_shopping_refuses_a_meal_plan_of_another_user(u1_s1, u2_s1, space_1, shape):
    from cookbook.models import ShoppingListRecipe
    from cookbook.tests.factories import MealPlanFactory
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))
        other = MealPlanFactory(space=space_1, created_by=auth.get_user(u2_s1), note='U2-PRIVATE-NOTE')

    r = u1_s1.put(reverse(SHOPPING_RECIPE_URL, args=[recipe.id]), {'mealplan': other.id if shape == 'id' else {'id': other.id}, 'servings': 1},
                  content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not ShoppingListRecipe.objects.filter(mealplan=other).exists()
    assert 'U2-PRIVATE-NOTE' not in json.loads(u1_s1.get(reverse('api:shoppinglistrecipe-list')).content).__str__()


def test_step_recipe_ingredients_are_scaled_by_the_steps_recipe_scale(u1_s1, space_1):
    """A step that embeds a sub-recipe at scale 0.5 puts half of the sub-recipe's amounts on the list"""
    from decimal import Decimal
    from cookbook.models import ShoppingListEntry
    with scopes_disabled():
        user = auth.get_user(u1_s1)
        sub_recipe = RecipeFactory(space=space_1, created_by=user)
        recipe = RecipeFactory(space=space_1, created_by=user)
        recipe.steps.add(StepFactory(step_recipe=sub_recipe, step_recipe_scale=Decimal('0.5'), ingredients__count=0, space=space_1))
        sub_ingredients = list(Ingredient.objects.filter(step__recipe=sub_recipe))

    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id})).status_code == 200

    with scopes_disabled():
        entries = {e.ingredient_id: e.amount for e in ShoppingListEntry.objects.filter(ingredient__in=sub_ingredients)}
    assert entries
    for ingredient in sub_ingredients:
        assert entries[ingredient.id] == ingredient.amount * Decimal('0.5')


def test_changing_the_servings_keeps_the_step_recipe_scale(u1_s1, space_1):
    """Rescaling a shopping list recipe must not drop the scale of an embedded sub-recipe"""
    from decimal import Decimal
    from cookbook.helper.shopping_helper import RecipeShoppingEditor
    from cookbook.models import ShoppingListEntry, ShoppingListRecipe
    with scopes_disabled():
        user = auth.get_user(u1_s1)
        sub_recipe = RecipeFactory(space=space_1, created_by=user)
        recipe = RecipeFactory(space=space_1, created_by=user)
        recipe.steps.add(StepFactory(step_recipe=sub_recipe, step_recipe_scale=Decimal('0.5'), ingredients__count=0, space=space_1))
        sub_ingredients = list(Ingredient.objects.filter(step__recipe=sub_recipe))
    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id})).status_code == 200

    with scopes_disabled():
        list_recipe = ShoppingListRecipe.objects.get(recipe=recipe)
        RecipeShoppingEditor(user=user, space=space_1, id=list_recipe.id).edit_servings(servings=recipe.servings * 2)
        entries = {e.ingredient_id: e.amount for e in ShoppingListEntry.objects.filter(ingredient__in=sub_ingredients)}

    for ingredient in sub_ingredients:
        assert entries[ingredient.id] == ingredient.amount * Decimal('0.5') * 2


def test_shopping_recipe_that_fails_while_adding_the_entries_leaves_nothing_behind(u1_s1, space_1):
    from cookbook.models import ShoppingListEntry, ShoppingListRecipe
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(created_by=user, space=space_1)
        ingredients = list(Ingredient.objects.filter(step__recipe=recipe, space=space_1).values_list('id', flat=True))
    u1_s1.raise_request_exception = False

    with mock.patch('cookbook.helper.shopping_helper.ConnectorManager.add_work', side_effect=RuntimeError('connector down')):
        r = u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}), {'ingredients': ingredients, 'servings': 2}, content_type='application/json')

    assert r.status_code == 500
    with scopes_disabled():
        assert not ShoppingListRecipe.objects.filter(recipe=recipe).exists()
        assert not ShoppingListEntry.objects.filter(space=space_1).exists()


@pytest.mark.parametrize('servings, status', [('2', 200), ('many', 400)])
def test_shopping_recipe_with_servings_sent_as_text(servings, status, u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(created_by=user, space=space_1)
    u1_s1.raise_request_exception = False

    r = u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}), {'servings': servings}, content_type='application/json')

    assert r.status_code == status


def test_a_put_with_zero_servings_removes_the_recipe_from_the_list(u1_s1, space_1):
    from cookbook.models import ShoppingListRecipe
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(created_by=user, space=space_1)
    assert u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}), {'servings': 2}, content_type='application/json').status_code == 200
    with scopes_disabled():
        list_recipe = ShoppingListRecipe.objects.get(recipe=recipe)

    r = u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}), {'list_recipe': list_recipe.id, 'servings': 0}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert not ShoppingListRecipe.objects.filter(id=list_recipe.id).exists()


def test_a_put_with_zero_servings_and_no_list_recipe_adds_the_recipe_as_before(u1_s1, space_1):
    from cookbook.models import ShoppingListRecipe
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(created_by=user, space=space_1)

    r = u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}), {'servings': 0}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert ShoppingListRecipe.objects.filter(recipe=recipe).exists()
