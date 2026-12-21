
import pytest
from django.contrib import auth
from django_scopes import scope

from cookbook.helper.recipe_search import RecipeSearch
from cookbook.models import Food, Ingredient, InventoryEntry, InventoryLocation, Recipe, UserSpace
from cookbook.tests.factories import (FoodFactory, HouseholdFactory, InventoryEntryFactory,
                                      InventoryLocationFactory, RecipeFactory)

# TODO returns recipes with all ingredients via child substitute
# TODO returns recipes with all ingredients via sibling substitute

if (Food.node_order_by):
    node_location = 'sorted-child'
else:
    node_location = 'last-child'


def _location(household, space):
    """The household's default inventory location, created once per test."""
    return InventoryLocation.objects.filter(household=household).first() \
        or InventoryLocationFactory(space=space, household=household)


def _stock(food, household, space, user):
    """Put a food on hand by adding a household inventory lot (replaces onhand_users)."""
    InventoryEntryFactory(space=space, food=food, inventory_location=_location(household, space),
                          amount=1, created_by=user)


def _unstock(food, household):
    """Take a food off hand by removing its household inventory lots."""
    InventoryEntry.objects.filter(food=food, inventory_location__household=household).delete()


@pytest.fixture
def recipes(space_1):
    return RecipeFactory.create_batch(10, space=space_1)


@pytest.fixture
def household(u1_s1, u2_s1, space_1):
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)
    hh = HouseholdFactory(space=space_1)
    UserSpace.objects.filter(space=space_1, user__in=[user1, user2]).update(household=hh)
    return hh


@pytest.fixture
def user1(u1_s1, household):
    return auth.get_user(u1_s1)


@pytest.fixture
def makenow_recipe(request, space_1, household):
    """A recipe whose every ingredient food is on hand in the household pantry."""
    onhand_user = auth.get_user(request.getfixturevalue(request.param.get('onhand_users', 'u1_s1')))

    recipe = RecipeFactory.create(space=space_1)
    for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
        _stock(food, household, space_1, onhand_user)
    return recipe


def _onhand_food_count(recipe, household):
    return Food.objects.filter(
        ingredient__step__recipe=recipe.id,
        inventoryentry__amount__gt=0,
        inventoryentry__inventory_location__household=household,
    ).distinct().count()


@pytest.mark.parametrize("makenow_recipe", [({'onhand_users': 'u1_s1'}), ({'onhand_users': 'u2_s1'})], indirect=['makenow_recipe'])
def test_makenow_onhand(recipes, makenow_recipe, user1, space_1):
    request = type('', (object, ), {'space': space_1, 'user': user1, 'user_space': UserSpace.objects.filter(space=space_1, user=user1).first()})()
    search = RecipeSearch(request, makenow='true')
    with scope(space=space_1):
        search = search.get_queryset(Recipe.objects.all())
        assert search.count() == 1
        assert search.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'onhand_users': 'u1_s1'}), ({'onhand_users': 'u2_s1'})], indirect=['makenow_recipe'])
def test_makenow_ignoreshopping(recipes, makenow_recipe, user1, household, space_1):
    request = type('', (object, ), {'space': space_1, 'user': user1, 'user_space': UserSpace.objects.filter(space=space_1, user=user1).first()})()
    search = RecipeSearch(request, makenow='true')
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        _unstock(food, household)
        assert search.get_queryset(Recipe.objects.all()).count() == 0
        food.ignore_shopping = True
        food.save()
        assert _onhand_food_count(makenow_recipe, household) == 9
        assert Food.objects.filter(ingredient__step__recipe=makenow_recipe.id, ignore_shopping=True).count() == 1
        search = search.get_queryset(Recipe.objects.all())
        assert search.count() == 1
        assert search.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'onhand_users': 'u1_s1'}), ({'onhand_users': 'u2_s1'})], indirect=['makenow_recipe'])
def test_makenow_substitute(recipes, makenow_recipe, user1, household, space_1):
    request = type('', (object, ), {'space': space_1, 'user': user1, 'user_space': UserSpace.objects.filter(space=space_1, user=user1).first()})()
    search = RecipeSearch(request, makenow='true')
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        _unstock(food, household)
        assert search.get_queryset(Recipe.objects.all()).count() == 0
        substitute = FoodFactory.create(space=space_1)
        _stock(substitute, household, space_1, user1)
        food.substitute.add(substitute)
        assert _onhand_food_count(makenow_recipe, household) == 9
        assert Food.objects.filter(ingredient__step__recipe=makenow_recipe.id, substitute__isnull=False).count() == 1

        search = search.get_queryset(Recipe.objects.all())
        assert search.count() == 1
        assert search.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'onhand_users': 'u1_s1'}), ({'onhand_users': 'u2_s1'})], indirect=['makenow_recipe'])
def test_makenow_child_substitute(recipes, makenow_recipe, user1, household, space_1):
    request = type('', (object, ), {'space': space_1, 'user': user1, 'user_space': UserSpace.objects.filter(space=space_1, user=user1).first()})()
    search = RecipeSearch(request, makenow='true')
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        _unstock(food, household)
        food.substitute_children = True
        food.save()
        assert search.get_queryset(Recipe.objects.all()).count() == 0
        new_food = FoodFactory.create(space=space_1)
        _stock(new_food, household, space_1, user1)
        new_food.move(food, node_location)
        assert _onhand_food_count(makenow_recipe, household) == 9
        assert Food.objects.filter(ingredient__step__recipe=makenow_recipe.id, numchild__gt=0).count() == 1
        search = search.get_queryset(Recipe.objects.all())
        assert search.count() == 1
        assert search.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'onhand_users': 'u1_s1'})], indirect=['makenow_recipe'])
def test_makenow_sibling_substitute_root_food_is_not_falsely_matched(recipes, makenow_recipe, user1, household, space_1):
    """sibling_substitute_filter's Substr(path, 1, steplen*(depth-1)) collapses to
    Substr(path, 1, 0) = '' at depth=1, and path__startswith='' matches every food — so a
    root-level food with substitute_siblings=True is treated as having a "sibling"
    substitute in ANY other stocked root-level food, with no real relationship at all. The
    other 9 ingredient foods of `makenow_recipe` are already stocked directly (fixture) and
    are themselves root-level (never moved) — under the bug they satisfy `food`'s "sibling"
    check even though none of them are actually siblings of it. `food` needs a child
    (numchild>0) to bypass _tree_substitute_filter's `.exclude(depth=1, numchild=0)` leaf
    guard and reach the buggy annotation — a category-root-with-children shape, same as the
    bug report's "Milk" example."""
    request = type('', (object, ), {'space': space_1, 'user': user1, 'user_space': UserSpace.objects.filter(space=space_1, user=user1).first()})()
    search = RecipeSearch(request, makenow='true')
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        _unstock(food, household)
        food.substitute_siblings = True
        food.save()
        FoodFactory.create(space=space_1).move(food, node_location)  # gives food a child, numchild>0
        food = Food.objects.get(id=food.id)
        assert food.depth == 1
        assert food.numchild > 0

        search = search.get_queryset(Recipe.objects.all())
        assert search.count() == 0


@pytest.mark.parametrize("makenow_recipe", [({'onhand_users': 'u1_s1'}), ({'onhand_users': 'u2_s1'})], indirect=['makenow_recipe'])
def test_makenow_sibling_substitute(recipes, makenow_recipe, user1, household, space_1):
    request = type('', (object, ), {'space': space_1, 'user': user1, 'user_space': UserSpace.objects.filter(space=space_1, user=user1).first()})()
    search = RecipeSearch(request, makenow='true')
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        _unstock(food, household)
        food.substitute_siblings = True
        food.save()
        assert search.get_queryset(Recipe.objects.all()).count() == 0

        new_parent = FoodFactory.create(space=space_1)
        new_sibling = FoodFactory.create(space=space_1)
        _stock(new_sibling, household, space_1, user1)
        new_sibling.move(new_parent, node_location)
        food.move(new_parent, node_location)
        food = Food.objects.get(id=food.id)
        assert _onhand_food_count(makenow_recipe, household) == 9
        assert Food.objects.filter(ingredient__step__recipe=makenow_recipe.id, depth=2).count() == 1

        search = search.get_queryset(Recipe.objects.all())
        assert search.count() == 1
        assert search.first().id == makenow_recipe.id


def test_cookable_within_only_looks_at_the_given_recipes(space_1, household, u1_s1):
    user = auth.get_user(u1_s1)
    with scope(space=space_1):
        stocked_in, stocked_out, not_stocked = RecipeFactory.create_batch(3, space=space_1)
        for recipe in (stocked_in, stocked_out):
            for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
                _stock(food, household, space_1, user)

        everywhere = set(Recipe.objects.cookable(household, missing=0).values_list('id', flat=True))
        within = set(Recipe.objects.cookable(household, missing=0, within=[stocked_in.id, not_stocked.id]).values_list('id', flat=True))

    assert {stocked_in.id, stocked_out.id} <= everywhere
    assert within == {stocked_in.id}


def test_cookable_within_nothing_finds_nothing(space_1, household, u1_s1):
    user = auth.get_user(u1_s1)
    with scope(space=space_1):
        recipe = RecipeFactory(space=space_1)
        for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
            _stock(food, household, space_1, user)
        assert list(Recipe.objects.cookable(household, missing=0, within=[])) == []


# a food that has a recipe counts as on hand when everything that recipe needs is on hand: it can be made
def _own_foods(recipe):
    return list(Food.objects.filter(ingredient__step__recipe=recipe.id).distinct())


def _stock_all(foods, household, space, user):
    for food in foods:
        _stock(food, household, space, user)


def _cookable(recipe, household):
    return recipe.id in set(Recipe.objects.cookable(household, missing=0, within=[recipe.id]).values_list('id', flat=True))


def test_cookable_counts_a_food_that_can_be_made_from_what_is_on_hand(space_1, household, user1):
    with scope(space=space_1):
        dish, prep = RecipeFactory.create_batch(2, space=space_1)
        made, *others = _own_foods(dish)
        made.recipe = prep
        made.save()
        _stock_all(others, household, space_1, user1)
        _stock_all(_own_foods(prep), household, space_1, user1)

        assert _cookable(dish, household)


def test_cookable_does_not_count_a_food_whose_recipe_is_missing_an_ingredient(space_1, household, user1):
    with scope(space=space_1):
        dish, prep = RecipeFactory.create_batch(2, space=space_1)
        made, *others = _own_foods(dish)
        made.recipe = prep
        made.save()
        _stock_all(others, household, space_1, user1)
        prep_foods = _own_foods(prep)
        _stock_all(prep_foods[1:], household, space_1, user1)  # the first one is missing

        assert not _cookable(dish, household)


def test_cookable_counts_a_food_made_from_another_food_that_can_be_made(space_1, household, user1):
    with scope(space=space_1):
        dish, prep, inner_prep = RecipeFactory.create_batch(3, space=space_1)
        made, *others = _own_foods(dish)
        made.recipe = prep
        made.save()
        inner, *prep_others = _own_foods(prep)
        inner.recipe = inner_prep
        inner.save()
        _stock_all(others + prep_others + _own_foods(inner_prep), household, space_1, user1)

        assert _cookable(dish, household)


def test_cookable_ends_when_two_foods_each_need_the_other(space_1, household, user1):
    with scope(space=space_1):
        dish, prep_a, prep_b = RecipeFactory.create_batch(3, space=space_1)
        food_a, *others = _own_foods(dish)
        food_a.recipe = prep_a
        food_a.save()
        food_b, *a_others = _own_foods(prep_a)
        food_b.recipe = prep_b
        food_b.save()
        # prep_b needs food_a again: neither can be made before the other
        ingredient = Ingredient.objects.filter(step__recipe=prep_b, space=space_1).first()
        ingredient.food = food_a
        ingredient.save()
        _stock_all(others + a_others + [f for f in _own_foods(prep_b) if f.id != food_a.id], household, space_1, user1)

        assert not _cookable(dish, household)


def test_a_food_whose_recipe_has_no_ingredient_foods_cannot_be_made(space_1, household, user1):
    with scope(space=space_1):
        dish = RecipeFactory.create(space=space_1)
        empty = Recipe.objects.create(name='an empty recipe', space=space_1, created_by=user1)
        made, *others = _own_foods(dish)
        made.recipe = empty
        made.save()
        _stock_all(others, household, space_1, user1)

        assert not _cookable(dish, household)


def test_what_can_be_made_is_not_counted_as_stocked(space_1, household, user1):
    from cookbook.helper.food_availability_helper import resolved_food_ids
    with scope(space=space_1):
        dish, prep = RecipeFactory.create_batch(2, space=space_1)
        made, *_ = _own_foods(dish)
        made.recipe = prep
        made.save()
        _stock_all(_own_foods(prep), household, space_1, user1)

        assert made.id in resolved_food_ids({made.id}, household)
        assert made.id not in resolved_food_ids({made.id}, household, include_makeable=False)
