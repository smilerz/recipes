import json

import pytest
# work around for bug described here https://stackoverflow.com/a/70312265/15762829
from django.conf import settings
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Food, Ingredient, Household, UserSpace
from cookbook.tests.factories import (InventoryEntryFactory, InventoryLocationFactory,
                                      RecipeFactory,
                                      StepFactory, UserFactory)

if settings.DATABASES['default']['ENGINE'] == 'django.db.backends.postgresql':
    from django.db.backends.postgresql.features import DatabaseFeatures
    DatabaseFeatures.can_defer_constraint_checks = False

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
    user.userpreference.mealplan_autoexclude_onhand = params.get(
        'mealplan_autoexclude_onhand', True)
    user.userpreference.save()
    return u1_s1


@pytest.fixture()
def recipe(request, space_1, u1_s1):
    try:
        params = request.param  # request.param is a magic variable
    except AttributeError:
        params = {}
    params['created_by'] = params.get('created_by', auth.get_user(u1_s1))
    params['space'] = space_1
    return RecipeFactory(**params)


@pytest.mark.parametrize("arg", [
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['u1_s2', 404],
    ['a1_s1', 200],
])
@pytest.mark.parametrize("recipe, sle_count", [
    ({}, 10),
    # shopping list from recipe with StepRecipe
    ({'steps__recipe_count': 1}, 20),
    # shopping list from recipe with food recipe
    ({'steps__food_recipe_count': {'step': 0, 'count': 1}}, 19),
    # shopping list from recipe with StepRecipe and food recipe
    ({'steps__food_recipe_count': {'step': 0, 'count': 1}, 'steps__recipe_count': 1}, 29),
], indirect=['recipe'])
def test_shopping_recipe_method(request, arg, recipe, sle_count, u1_s1, u2_s1, space_1):
    c = request.getfixturevalue(arg[0])
    user = auth.get_user(c)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.save()

    assert json.loads(c.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 0

    url = reverse(SHOPPING_RECIPE_URL, args={recipe.id})
    r = c.put(url)
    assert r.status_code == arg[1]
    # only PUT method should work
    if r.status_code == 200:  # skip anonymous user

        r = json.loads(c.get(reverse(SHOPPING_LIST_URL)).content)
        # recipe factory creates 10 ingredients by default
        assert r['count'] == sle_count
        assert [x['created_by']['id'] for x in r['results']].count(user.id) == sle_count
        # user in space can't see shopping list
        assert json.loads(u2_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 0

        with scopes_disabled():
            household = Household.objects.create(name='test', space=space_1)
            UserSpace.objects.filter(user=user).update(household=household)
            UserSpace.objects.filter(user=auth.get_user(u2_s1)).update(household=household)
            # .update() bypasses signals — manually invalidate household cache
            for us in UserSpace.objects.filter(space=space_1, household=household):
                invalidate_household_cache(us)

        # after share, user in space can see shopping list
        assert json.loads(u2_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == sle_count
        # confirm that the author of the recipe doesn't have access to shopping list
        if c != u1_s1:
            assert json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 0

        r = c.get(url)
        assert r.status_code == 405
        r = c.post(url)
        assert r.status_code == 405
        r = c.delete(url)
        assert r.status_code == 405


def test_shopping_recipe_excludes_inventory_onhand(u1_s1, space_1):
    """mealplan_autoexclude_onhand excludes a food on hand via a household inventory lot."""
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.mealplan_autoexclude_onhand = True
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
    """mealplan_autoexclude_onhand also excludes a food whose direct substitute is on hand."""
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.mealplan_autoexclude_onhand = True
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
    """mealplan_autoexclude_onhand excludes a food with substitute_children=True when a child is on hand."""
    user = auth.get_user(u1_s1)
    user.userpreference.mealplan_autoadd_shopping = True
    user.userpreference.mealplan_autoexclude_onhand = True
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

        u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe1.id}))
        assert json.loads(u1_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 29
        assert json.loads(u2_s1.get(reverse(SHOPPING_LIST_URL)).content)['count'] == 0


@pytest.mark.parametrize("recipe", [{'steps__ingredients__header': 1}], indirect=['recipe'])
def test_shopping_with_header_ingredient(u1_s1, recipe):
    u1_s1.put(reverse(SHOPPING_RECIPE_URL, args={recipe.id}))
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
