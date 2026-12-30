import json
from datetime import date
from unittest.mock import PropertyMock, patch

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled
from pytest_factoryboy import LazyFixture, register

from cookbook.models import Food, Household, UserSpace
from cookbook.tests.conftest import _forget_household_cache, _stock_food, _stock_food_other_household
from cookbook.tests.factories import (FoodFactory, HouseholdFactory, IngredientFactory, InventoryEntryFactory,
                                      InventoryLocationFactory, RecipeFactory, ShoppingListEntryFactory, StepFactory,
                                      SupermarketCategoryFactory)

LIST_URL = 'api:food-list'
DETAIL_URL = 'api:food-detail'
STATS_URL = 'api:food-stats'
if (Food.node_order_by):
    node_location = 'sorted-child'
else:
    node_location = 'last-child'

register(SupermarketCategoryFactory, 'cat_1', space=LazyFixture('space_1'))
register(SupermarketCategoryFactory, 'cat_2', space=LazyFixture('space_1'))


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
    with scopes_disabled():
        FoodFactory(space=space_1)  # a food the filter would return if it were ignored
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

def _household_of(user, space):
    """The household of the user in the space, made if they have none: the location filter only matches locations of it."""
    us = UserSpace.objects.get(user=user, space=space)
    if us.household_id is None:
        us.household = HouseholdFactory(space=space)
        us.save()
    _forget_household_cache()
    return us.household


def test_filter_inventory_location(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = _household_of(user, space_1)
        loc_a = InventoryLocationFactory(space=space_1, created_by=user, household=household)
        loc_b = InventoryLocationFactory(space=space_1, created_by=user, household=household)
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
        loc = InventoryLocationFactory(space=space_1, created_by=user, household=_household_of(user, space_1))
        food = FoodFactory(space=space_1)
        InventoryEntryFactory(food=food, inventory_location=loc, space=space_1, created_by=user, amount=0)

    response = get_filter_results(u1_s1, f'?inventory_location={loc.id}')
    assert response['count'] == 0


def test_filter_inventory_location_no_duplicates(u1_s1, space_1):
    """Multiple entries at the same location should not cause duplicates."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        loc = InventoryLocationFactory(space=space_1, created_by=user, household=_household_of(user, space_1))
        food = FoodFactory(space=space_1)
        InventoryEntryFactory(food=food, inventory_location=loc, space=space_1, created_by=user, amount=1)
        InventoryEntryFactory(food=food, inventory_location=loc, space=space_1, created_by=user, amount=2)

    response = get_filter_results(u1_s1, f'?inventory_location={loc.id}')
    result_ids = [x['id'] for x in response['results']]
    assert result_ids.count(food.id) == 1


def test_filter_inventory_location_invalid_value(u1_s1, space_1):
    """Invalid inventory_location value should return empty result, not 500."""
    with scopes_disabled():
        FoodFactory(space=space_1)  # a food the filter would return if it were ignored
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
