"""How much else a delete would touch, for several items at once: the confirm dialogs and Delete All show it before anything is deleted."""
import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import ShoppingListRecipe
from cookbook.tests.factories import FoodFactory, IngredientFactory, KeywordFactory, MealPlanFactory, RecipeFactory, ShoppingListEntryFactory


def summary(client, model, *ids):
    response = client.get(reverse(f'api:{model}-delete-summary'), {'ids': list(ids)})
    assert response.status_code == 200, response.content
    return {row.pop('id'): row for row in json.loads(response.content)}


NOTHING = {'protecting': 0, 'cascading': 0, 'nulling': 0, 'shopping': 0}


@pytest.mark.django_db
def test_counts_each_item_on_its_own(u1_s1, space_1):
    with scopes_disabled():
        unused = FoodFactory(space=space_1)
        used = FoodFactory(space=space_1)
        IngredientFactory(space=space_1, food=used)
        ShoppingListEntryFactory(space=space_1, food=used, unit=None, list_recipe=None, created_by=auth.get_user(u1_s1))

    rows = summary(u1_s1, 'food', unused.id, used.id)

    assert rows[unused.id] == NOTHING
    assert rows[used.id]['shopping'] == 1
    assert rows[used.id]['protecting'] + rows[used.id]['cascading'] + rows[used.id]['nulling'] >= 2


@pytest.mark.django_db
def test_the_links_of_a_recipe_to_its_own_steps_and_keywords_are_not_counted(u1_s1, space_1):
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), private=False, nutrition=None)
        recipe.keywords.add(KeywordFactory(space=space_1))
        assert recipe.steps.exists()

    assert summary(u1_s1, 'recipe', recipe.id)[recipe.id] == NOTHING
    # the delete page lists what goes with the recipe (its own steps and their ingredients), never the link rows or its keywords
    cascading = json.loads(u1_s1.get(reverse('api:recipe-cascading', args=[recipe.id]), {'cache': 'false'}).content)
    assert {row['model'] for row in cascading['results']} == {'Step', 'Ingredient'}


@pytest.mark.django_db
def test_a_meal_plan_counts_the_shopping_items_that_go_with_it(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        plan = MealPlanFactory(space=space_1, created_by=user)
        on_list = ShoppingListRecipe.objects.create(mealplan=plan, recipe=plan.recipe, servings=1, space=space_1, created_by=user)
        ShoppingListEntryFactory.create_batch(2, space=space_1, created_by=user, list_recipe=on_list)

    assert summary(u1_s1, 'mealplan', plan.id)[plan.id]['shopping'] == 2


@pytest.mark.django_db
def test_an_ingredient_counts_the_shopping_items_that_go_with_it(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=user, private=False)
        ingredient = recipe.steps.first().ingredients.first()
        ShoppingListEntryFactory(space=space_1, created_by=user, ingredient=ingredient, food=ingredient.food, list_recipe=None)

    assert summary(u1_s1, 'ingredient', ingredient.id)[ingredient.id]['shopping'] == 1


@pytest.mark.django_db
def test_says_nothing_about_what_belongs_to_another_space(u1_s2, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)

    assert summary(u1_s2, 'food', food.id) == {}


@pytest.mark.django_db
def test_says_nothing_about_another_households_meal_plan(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        plan = MealPlanFactory(space=space_1, created_by=auth.get_user(u2_s1))

    assert summary(u1_s1, 'mealplan', plan.id) == {}
