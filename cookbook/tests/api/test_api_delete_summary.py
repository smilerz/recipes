"""How much else a delete would touch, for several items at once: the confirm dialogs and Delete All show it before anything is deleted."""
import json

import pytest
from decimal import Decimal

from django.contrib import auth
from django.contrib.auth.models import User
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import (Automation, BookmarkletImport, ConnectorConfig, Food, FoodProperty, Household, Ingredient, InventoryEntry, InventoryLocation, InventoryLog,
                             Keyword, Property, PropertyType, Recipe, SearchPreference, ShoppingList, ShoppingListRecipe, Space, Supermarket,
                             SupermarketCategory, SupermarketCategoryRelation, Unit, UserSpace)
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
    # the ingredient and the shopping entry both go with the food; nothing blocks the delete and nothing is only unlinked
    assert rows[used.id] == {'protecting': 0, 'cascading': 2, 'nulling': 0, 'shopping': 1}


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
def test_a_unit_a_food_cannot_do_without_is_counted_as_protecting_it(u1_s1, space_1):
    with scopes_disabled():
        unit = Unit.objects.create(name='protected unit', space=space_1)
        FoodFactory(space=space_1, properties_food_unit=unit)

    assert summary(u1_s1, 'unit', unit.id)[unit.id] == {'protecting': 1, 'cascading': 0, 'nulling': 0, 'shopping': 0}


@pytest.mark.django_db
def test_a_unit_that_foods_prefer_is_counted_as_only_losing_its_reference(u1_s1, space_1):
    with scopes_disabled():
        unit = Unit.objects.create(name='preferred unit', space=space_1)
        FoodFactory(space=space_1, preferred_unit=unit)
        FoodFactory(space=space_1, preferred_shopping_unit=unit)

    assert summary(u1_s1, 'unit', unit.id)[unit.id] == {'protecting': 0, 'cascading': 0, 'nulling': 2, 'shopping': 0}


@pytest.mark.django_db
@pytest.mark.parametrize('ids', [[], ['', 'abc', '-1']])
def test_no_ids_or_ids_that_are_not_numbers_give_an_empty_answer(u1_s1, space_1, ids):
    with scopes_disabled():
        FoodFactory(space=space_1)

    response = u1_s1.get(reverse('api:food-delete-summary'), {'ids': ids})

    assert response.status_code == 200
    assert json.loads(response.content) == []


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


@pytest.mark.django_db
def test_says_nothing_about_another_spaces_recipe_book(u1_s2, space_1, u1_s1):
    from cookbook.models import RecipeBook
    with scopes_disabled():
        book = RecipeBook.objects.create(name='b', space=space_1, created_by=auth.get_user(u1_s1))

    assert summary(u1_s2, 'recipebook', book.id) == {}


@pytest.mark.django_db
def test_says_nothing_about_a_lot_of_another_space(u1_s2, space_1):
    from cookbook.tests.factories import InventoryEntryFactory, InventoryLocationFactory
    with scopes_disabled():
        lot = InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1), inventory_location=InventoryLocationFactory(space=space_1), amount=1)

    assert summary(u1_s2, 'inventoryentry', lot.id) == {}


# a row of the delete check is named by what it is, never "Model object (12)"
def named(obj, expected):
    assert str(obj) == expected
    assert 'object (' not in str(obj)


def test_simple_names():
    named(Household(name='Home'), 'Home')
    named(InventoryLocation(name='Pantry'), 'Pantry')
    named(ShoppingList(name='Weekend'), 'Weekend')
    named(ConnectorConfig(name='Home Assistant'), 'Home Assistant')
    named(Keyword(name='dinner'), 'dinner')
    named(BookmarkletImport(url='https://example.com/soup'), 'https://example.com/soup')


def test_an_automation_is_its_name_or_else_its_kind():
    named(Automation(name='Plurals', type='UNIT_ALIAS'), 'Plurals')
    named(Automation(name='', type='UNIT_ALIAS'), 'UNIT_ALIAS')


def test_an_ingredient_reads_like_the_line_in_the_recipe():
    named(Ingredient(amount=Decimal('1.50'), unit=Unit(name='cup'), food=Food(name='flour')), '1.5 cup flour')
    named(Ingredient(amount=Decimal('2'), unit=None, food=Food(name='egg')), '2 egg')
    named(Ingredient(amount=Decimal('0'), unit=None, food=Food(name='salt'), no_amount=True), 'salt')


def test_an_amount_that_is_a_plain_number_is_named_too():
    # not every object has been reloaded from the database: a factory or a form leaves an int or a float in the field
    named(Ingredient(amount=2, unit=Unit(name='cup'), food=Food(name='flour')), '2 cup flour')
    named(InventoryEntry(amount=1, unit=None, food=Food(name='milk'), inventory_location=InventoryLocation(name='Fridge')), '1 milk in Fridge')
    named(InventoryEntry(amount=0.5, unit=None, food=Food(name='milk'), inventory_location=InventoryLocation(name='Fridge')), '0.5 milk in Fridge')


def test_a_pantry_lot_says_what_where_and_how_much():
    entry = InventoryEntry(amount=Decimal('3'), unit=Unit(name='can'), food=Food(name='tomatoes'), inventory_location=InventoryLocation(name='Pantry'))
    named(entry, '3 can tomatoes in Pantry')
    named(InventoryEntry(amount=Decimal('1.5'), unit=None, food=Food(name='milk'), inventory_location=InventoryLocation(name='Fridge')), '1.5 milk in Fridge')


def test_a_pantry_log_line_says_which_lot_and_what_happened():
    entry = InventoryEntry(amount=Decimal('1'), unit=None, food=Food(name='milk'), inventory_location=InventoryLocation(name='Fridge'))
    named(InventoryLog(entry=entry, booking_type='ADD'), '1 milk in Fridge: ADD')


def test_links_say_both_ends():
    named(FoodProperty(food=Food(name='milk'), property=Property(property_amount=Decimal('1'), property_type=PropertyType(name='Fat'))), 'milk: ' + str(Property(property_amount=Decimal('1'), property_type=PropertyType(name='Fat'))))
    named(SupermarketCategoryRelation(supermarket=Supermarket(name='Aldi'), category=SupermarketCategory(name='Dairy')), 'Aldi: Dairy')


def test_a_recipe_added_to_a_list_is_its_name_or_the_recipe():
    named(ShoppingListRecipe(name='Soup night', recipe=Recipe(name='Soup')), 'Soup night')
    named(ShoppingListRecipe(name='', recipe=Recipe(name='Soup')), 'Soup')


def test_people_are_named_by_user():
    named(UserSpace(user=User(username='sam'), space=Space(name='Home')), 'sam in Home')
    named(SearchPreference(user=User(username='sam')), 'Search preferences of sam')


def test_cascading_references_cached_for_one_space_are_not_served_to_another(u1_s1, u1_s2, space_1, space_2):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        IngredientFactory(space=space_1, food=food)
    url = reverse('api:food-cascading', args=[food.id])
    assert json.loads(u1_s1.get(url).content)['results']  # the cache is filled with rows of space 1
    with scopes_disabled():
        Ingredient.objects.filter(food=food).delete()
        Food.objects.filter(pk=food.pk).update(space=space_2)

    assert json.loads(u1_s2.get(url).content)['results'] == []


def _sub_recipe_used_by_a_private_recipe(space, owner):
    from cookbook.models import Step
    with scopes_disabled():
        sub = RecipeFactory(space=space, created_by=owner, private=False, name='shared sub recipe')
        parent = RecipeFactory(space=space, created_by=owner, private=True, name='secret parent recipe')
        step = Step.objects.create(space=space, instruction='x', step_recipe=sub)
        parent.steps.add(step)
    return sub, parent


def test_a_private_recipe_using_a_sub_recipe_is_not_named_to_a_user_who_cannot_see_it(u1_s1, u2_s1, space_1):
    sub, parent = _sub_recipe_used_by_a_private_recipe(space_1, auth.get_user(u1_s1))

    owner = u1_s1.get(reverse('api:recipe-protecting', args=[sub.id]), {'cache': 'true'})  # fills the cache for everybody
    other = u2_s1.get(reverse('api:recipe-protecting', args=[sub.id]), {'cache': 'true'})

    assert 'secret parent recipe' in owner.content.decode()
    assert 'secret parent recipe' not in other.content.decode()
    assert json.loads(other.content)['count'] == 1  # it still says that something blocks the delete


def test_the_refusal_to_delete_a_sub_recipe_does_not_name_a_private_recipe_of_someone_else(u2_s1, u1_s1, space_1):
    sub, parent = _sub_recipe_used_by_a_private_recipe(space_1, auth.get_user(u2_s1))
    with scopes_disabled():
        sub.created_by = auth.get_user(u1_s1)
        sub.save()

    r = u1_s1.delete(reverse('api:recipe-detail', args=[sub.id]))

    assert r.status_code == 403
    assert 'secret parent recipe' not in r.content.decode()


def test_two_hidden_parents_of_a_sub_recipe_are_listed_with_distinct_ids(u1_s1, u2_s1, space_1):
    from cookbook.models import Step
    sub, parent = _sub_recipe_used_by_a_private_recipe(space_1, auth.get_user(u1_s1))
    with scopes_disabled():
        other = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), private=True, name='second secret parent')
        other.steps.add(Step.objects.create(space=space_1, instruction='y', step_recipe=sub))

    r = u2_s1.get(reverse('api:recipe-protecting', args=[sub.id]), {'cache': 'false'})

    results = json.loads(r.content)['results']
    assert len(results) == 2
    ids = [i['id'] for i in results]
    assert None not in ids and len(set(ids)) == 2
    assert 'secret parent' not in r.content.decode()
