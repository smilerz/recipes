"""Direct tests for RecipeSearch makenow filter.

Tests use InventoryEntry (not Food.onhand_users) to track food availability.
"""

import pytest
from django.contrib import auth
from django_scopes import scope

from cookbook.helper.recipe_search import MAKENOW_EXCLUDE, SearchParams
from cookbook.models import Food, Household, InventoryEntry, UserSpace
from cookbook.tests.factories import FoodFactory, InventoryEntryFactory, InventoryLocationFactory, RecipeFactory
from cookbook.tests.other.conftest import _node_pos, do_search


@pytest.fixture
def recipes(space_1):
    return RecipeFactory.create_batch(10, space=space_1)


@pytest.fixture
def shared_household(u1_s1, u2_s1, space_1):
    """Create a shared household with an inventory location for both test users."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)
    household = Household.objects.create(name='test', space=space_1)
    UserSpace.objects.filter(user=user1, space=space_1).update(household=household)
    UserSpace.objects.filter(user=user2, space=space_1).update(household=household)
    location = InventoryLocationFactory(
        household=household,
        space=space_1,
        created_by=user1,
    )
    return household, location


@pytest.fixture
def makenow_recipe(request, space_1, shared_household):
    """Create a recipe where all foods have inventory entries."""
    household, location = shared_household
    created_by = auth.get_user(request.getfixturevalue(request.param.get('created_by', 'u1_s1')))
    recipe = RecipeFactory.create(space=space_1)
    for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
        InventoryEntryFactory(
            food=food,
            inventory_location=location,
            amount=1,
            space=space_1,
            created_by=created_by,
        )
    return recipe


@pytest.mark.parametrize("makenow_recipe", [({'created_by': 'u1_s1'}), ({'created_by': 'u2_s1'})], indirect=['makenow_recipe'])
def test_makenow_onhand(recipes, makenow_recipe, space_1, make_search_request, u1_s1):
    request = make_search_request(u1_s1)
    results = do_search(request, space_1, makenow='true')
    ids = set(results.values_list('id', flat=True))
    assert len(ids) == 1
    assert makenow_recipe.id in ids


@pytest.mark.parametrize("makenow_recipe", [({'created_by': 'u1_s1'})], indirect=['makenow_recipe'])
def test_makenow_ignoreshopping(recipes, makenow_recipe, shared_household, space_1, make_search_request, u1_s1):
    request = make_search_request(u1_s1)
    household, location = shared_household
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        InventoryEntry.objects.filter(food=food, inventory_location__household=household).delete()
        assert do_search(request, space_1, makenow='true').count() == 0
        food.ignore_shopping = True
        food.save()
        results = do_search(request, space_1, makenow='true')
        assert results.count() == 1
        assert results.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'created_by': 'u1_s1'})], indirect=['makenow_recipe'])
def test_makenow_substitute(recipes, makenow_recipe, shared_household, space_1, make_search_request, u1_s1):
    request = make_search_request(u1_s1)
    household, location = shared_household
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        InventoryEntry.objects.filter(food=food, inventory_location__household=household).delete()
        assert do_search(request, space_1, makenow='true').count() == 0
        sub_food = FoodFactory.create(space=space_1)
        InventoryEntryFactory(
            food=sub_food,
            inventory_location=location,
            amount=1,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )
        food.substitute.add(sub_food)
        results = do_search(request, space_1, makenow='true')
        assert results.count() == 1
        assert results.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'created_by': 'u1_s1'})], indirect=['makenow_recipe'])
def test_makenow_child_substitute(recipes, makenow_recipe, shared_household, space_1, make_search_request, u1_s1):
    request = make_search_request(u1_s1)
    household, location = shared_household
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        InventoryEntry.objects.filter(food=food, inventory_location__household=household).delete()
        food.substitute_children = True
        food.save()
        assert do_search(request, space_1, makenow='true').count() == 0
        new_food = FoodFactory.create(space=space_1)
        InventoryEntryFactory(
            food=new_food,
            inventory_location=location,
            amount=1,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )
        new_food.move(food, _node_pos)
        results = do_search(request, space_1, makenow='true')
        assert results.count() == 1
        assert results.first().id == makenow_recipe.id


@pytest.mark.parametrize("makenow_recipe", [({'created_by': 'u1_s1'})], indirect=['makenow_recipe'])
def test_makenow_sibling_substitute(recipes, makenow_recipe, shared_household, space_1, make_search_request, u1_s1):
    request = make_search_request(u1_s1)
    household, location = shared_household
    with scope(space=space_1):
        food = Food.objects.filter(ingredient__step__recipe=makenow_recipe.id).first()
        InventoryEntry.objects.filter(food=food, inventory_location__household=household).delete()
        food.substitute_siblings = True
        food.save()
        assert do_search(request, space_1, makenow='true').count() == 0

        new_parent = FoodFactory.create(space=space_1)
        new_sibling = FoodFactory.create(space=space_1)
        InventoryEntryFactory(
            food=new_sibling,
            inventory_location=location,
            amount=1,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )
        new_sibling.move(new_parent, _node_pos)
        food.move(new_parent, _node_pos)
        food = Food.objects.get(id=food.id)
        results = do_search(request, space_1, makenow='true')
        assert results.count() == 1
        assert results.first().id == makenow_recipe.id


# --- New inventory-specific tests ---


@pytest.mark.parametrize("makenow_recipe", [({'created_by': 'u1_s1'})], indirect=['makenow_recipe'])
def test_makenow_exclude_returns_non_cookable(recipes, makenow_recipe, space_1, make_search_request, u1_s1):
    """The UI 'No' case sends makenow='0' (string) and must return only the
    recipes that are NOT make-now-able — the complement of makenow='1' — not the
    full unfiltered list (pattern-006: the exclude branch was a no-op)."""
    request = make_search_request(u1_s1)
    include_ids = set(do_search(request, space_1, makenow='1').values_list('id', flat=True))
    exclude_ids = set(do_search(request, space_1, makenow='0').values_list('id', flat=True))
    all_ids = set(do_search(request, space_1).values_list('id', flat=True))

    # include = only the cookable recipe
    assert makenow_recipe.id in include_ids
    # exclude must remove the cookable recipe ...
    assert makenow_recipe.id not in exclude_ids
    # ... and must NOT be the full unfiltered list (the bug returned base count)
    assert exclude_ids != all_ids
    # include and exclude are disjoint complements
    assert include_ids.isdisjoint(exclude_ids)


def test_makenow_zero_amount_not_available(recipes, shared_household, space_1, make_search_request, u1_s1):
    """InventoryEntry with amount=0 should NOT count as available."""
    household, location = shared_household
    with scope(space=space_1):
        recipe = RecipeFactory.create(space=space_1)
        for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
            InventoryEntryFactory(
                food=food,
                inventory_location=location,
                amount=0,
                space=space_1,
                created_by=auth.get_user(u1_s1),
            )
        request = make_search_request(u1_s1)
        results = do_search(request, space_1, makenow='true')
        assert recipe.id not in set(results.values_list('id', flat=True))


def test_makenow_other_household_not_visible(recipes, space_1, u1_s1, u2_s1, make_search_request):
    """Inventory in a different household shouldn't affect makenow results."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)
    # user1's household
    household1 = Household.objects.create(name='h1', space=space_1)
    UserSpace.objects.filter(user=user1, space=space_1).update(household=household1)
    # user2's separate household
    household2 = Household.objects.create(name='h2', space=space_1)
    UserSpace.objects.filter(user=user2, space=space_1).update(household=household2)

    with scope(space=space_1):
        recipe = RecipeFactory.create(space=space_1)
        # put all foods in user2's household inventory (not user1's)
        loc2 = InventoryLocationFactory(household=household2, space=space_1, created_by=user2)
        for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
            InventoryEntryFactory(
                food=food,
                inventory_location=loc2,
                amount=1,
                space=space_1,
                created_by=user2,
            )
        # user1 should NOT see recipe as makeable
        request = make_search_request(u1_s1)
        results = do_search(request, space_1, makenow='true')
        assert recipe.id not in set(results.values_list('id', flat=True))


def test_makenow_ignoreshopping_onhand_no_double_count(recipes, shared_household, space_1, make_search_request, u1_s1):
    """Food that is both on-hand AND ignore_shopping should not cause negative missingfood count.

    Bug: if a food is on-hand (count_onhand subtracts 1) AND ignore_shopping
    (count_ignore_shopping subtracts 1), it gets double-subtracted, making
    missingfood = -1. This masks a truly missing food when makenow=1.
    """
    household, location = shared_household
    with scope(space=space_1):
        recipe = RecipeFactory.create(space=space_1)
        foods = list(Food.objects.filter(ingredient__step__recipe=recipe.id))
        assert len(foods) == 10  # RecipeFactory creates 10 foods

        # put 9 of 10 foods in inventory (food[0] is NOT on-hand)
        for food in foods[1:]:
            InventoryEntryFactory(
                food=food, inventory_location=location, amount=1,
                space=space_1, created_by=auth.get_user(u1_s1),
            )
        # mark one ON-HAND food as ignore_shopping too
        foods[1].ignore_shopping = True
        foods[1].save()

        request = make_search_request(u1_s1)
        # 1 food is truly missing → should appear with makenow=1
        results = do_search(request, space_1, makenow=1)
        assert recipe.id in set(results.values_list('id', flat=True))

        # should NOT appear with makenow=0 (exact match, 1 food is missing)
        results = do_search(request, space_1, makenow=0)
        assert recipe.id not in set(results.values_list('id', flat=True))


def test_makenow_string_one_is_strict(recipes, shared_household, space_1, make_search_request, u1_s1):
    """The tristate makenow filter sends ``makenow=1`` (string) from the UI to
    mean "show only fully cookable recipes". That string must map to
    ``missing=0`` (strict), not the integer fuzzy-missing path that would
    admit recipes with 1 missing ingredient.
    """
    household, location = shared_household
    with scope(space=space_1):
        recipe = RecipeFactory.create(space=space_1)
        foods = list(Food.objects.filter(ingredient__step__recipe=recipe.id))
        assert len(foods) == 10

        # put 9 of 10 foods in inventory so exactly 1 is truly missing
        for food in foods[1:]:
            InventoryEntryFactory(
                food=food, inventory_location=location, amount=1,
                space=space_1, created_by=auth.get_user(u1_s1),
            )

        request = make_search_request(u1_s1)
        # makenow='1' (string, as sent by the tristate UI) must be STRICT.
        # A recipe with 1 truly-missing ingredient must NOT appear.
        results = do_search(request, space_1, makenow='1')
        assert recipe.id not in set(results.values_list('id', flat=True)), (
            f"Recipe {recipe.id} appeared under makenow='1' despite a truly missing "
            "ingredient; the string form must map to missing=0."
        )


def test_makenow_no_household_returns_empty(recipes, space_1, u1_s1, make_search_request):
    """User with no household gets empty queryset for makenow."""
    user1 = auth.get_user(u1_s1)
    # Ensure user has no household
    UserSpace.objects.filter(user=user1, space=space_1).update(household=None)
    request = make_search_request(u1_s1)
    results = do_search(request, space_1, makenow='true')
    assert results.count() == 0


def test_makenow_recipe_3244_data_pattern(recipes, shared_household, space_1, make_search_request, u1_s1):
    """E-5 reproduction using the exact field shape reported from recipes.savor.li
    recipe 3244 (Paniolo Old-Fashioned).

    The recipe has three ingredients:
      1. A sub-recipe food (``food.recipe`` non-null) with NO inventory,
         NO substitutes, ``ignore_shopping=False`` — must be MISSING.
      2. A tree-substituted food (substitute_children=True AND a child has
         inventory) — must be RESOLVED via children_substitute_filter.
      3. A directly on-hand food — must be RESOLVED via _is_available.

    Under makenow=true (missing=0), this recipe MUST NOT appear. User
    reported that it DID appear, so this test locks the expected
    exclusion.
    """
    household, location = shared_household
    user = auth.get_user(u1_s1)
    with scope(space=space_1):
        recipe = RecipeFactory.create(space=space_1)
        recipe_foods = list(Food.objects.filter(ingredient__step__recipe=recipe.id))
        assert len(recipe_foods) >= 3

        # Ingredient 1: sub-recipe food, missing
        missing_food = recipe_foods[0]
        sub_recipe = RecipeFactory.create(space=space_1)
        missing_food.recipe = sub_recipe
        missing_food.save()

        # Ingredient 2: tree-substituted food with an in-inventory child
        tree_food = recipe_foods[1]
        tree_food.substitute_children = True
        tree_food.save()
        child = FoodFactory.create(space=space_1)
        child.move(tree_food, _node_pos)
        child = Food.objects.get(id=child.id)
        InventoryEntryFactory(
            food=child, inventory_location=location, amount=1,
            space=space_1, created_by=user,
        )

        # Ingredient 3: directly on-hand (via InventoryEntry)
        onhand_food = recipe_foods[2]
        InventoryEntryFactory(
            food=onhand_food, inventory_location=location, amount=1,
            space=space_1, created_by=user,
        )

        # Preconditions mirror the production data exactly
        missing_food.refresh_from_db()
        assert missing_food.recipe_id is not None
        assert missing_food.ignore_shopping is False
        assert missing_food.substitute.count() == 0
        assert not InventoryEntry.objects.filter(food=missing_food).exists()

        request = make_search_request(u1_s1)
        results = do_search(request, space_1, makenow='true')
        ids = set(results.values_list('id', flat=True))
        assert recipe.id not in ids, (
            f"Recipe {recipe.id} matched makenow=true despite a missing "
            f"sub-recipe food (food {missing_food.id}, recipe={missing_food.recipe_id}). "
            f"This is the recipe 3244 production failure mode."
        )


class TestParseMakenow:
    """Direct unit tests for SearchParams._parse_makenow — no DB fixtures needed.

    Regression: a saved CustomFilter's `search` JSONField round-trips tristate filters
    as native Python booleans (the frontend's savedSearchBlob.ts writes `raw === '1'`,
    a JS boolean, which Django's JSONField decodes back to Python True/False, not the
    strings '1'/'0' that HTTP query params always arrive as). _parse_makenow only
    special-cased `bool is True`; a bare `False` fell through to `int(False) == 0` —
    the "show only cookable" code path — silently inverting a saved "Make Now: No"
    filter into "Make Now: Yes".
    """

    def test_bool_true_means_show_only_cookable(self):
        assert SearchParams._parse_makenow(True) == 0

    def test_bool_false_means_exclude_cookable(self):
        assert SearchParams._parse_makenow(False) == MAKENOW_EXCLUDE

    def test_string_yes_means_show_only_cookable(self):
        assert SearchParams._parse_makenow('1') == 0
        assert SearchParams._parse_makenow('true') == 0
        assert SearchParams._parse_makenow('yes') == 0

    def test_string_no_means_exclude_cookable(self):
        assert SearchParams._parse_makenow('0') == MAKENOW_EXCLUDE
        assert SearchParams._parse_makenow('false') == MAKENOW_EXCLUDE
        assert SearchParams._parse_makenow('no') == MAKENOW_EXCLUDE

    def test_integer_passthrough_for_fuzzy_missing_count(self):
        assert SearchParams._parse_makenow(2) == 2

    def test_none_returns_none(self):
        assert SearchParams._parse_makenow(None) is None


class TestParseOptionalInt:
    """Direct unit tests for SearchParams._parse_optional_int — no DB fixtures needed.

    Regression: the 8 numeric range filters (working_time/waiting_time/servings/
    total_time _gte/_lte) used `int(value) if value else None`, which treats an
    explicit boundary of 0 the same as "not provided" and silently drops the filter.
    """

    def test_none_is_not_provided(self):
        assert SearchParams._parse_optional_int(None) is None

    def test_empty_string_is_not_provided(self):
        assert SearchParams._parse_optional_int('') is None

    def test_zero_is_a_real_boundary(self):
        assert SearchParams._parse_optional_int(0) == 0
        assert SearchParams._parse_optional_int('0') == 0

    def test_nonzero_passthrough(self):
        assert SearchParams._parse_optional_int(45) == 45
        assert SearchParams._parse_optional_int('45') == 45


@pytest.fixture
def in_space(space_1):
    with scope(space=space_1):
        yield


def _recipe_missing(space, household_location, user, missing):
    """A recipe whose foods are all in stock but `missing` of them."""
    recipe = RecipeFactory.create(space=space)
    foods = list(Food.objects.filter(ingredient__step__recipe=recipe.id).distinct())
    assert len(foods) > missing
    for food in foods[missing:]:
        InventoryEntryFactory(food=food, inventory_location=household_location, amount=1, space=space, created_by=user)
    return recipe


@pytest.mark.parametrize('asked, found', [
    (0, {'none': True, 'one': False, 'two': False}),
    (1, {'none': True, 'one': True, 'two': False}),
    (2, {'none': True, 'one': True, 'two': True}),
])
def test_makenow_with_a_number_allows_that_many_missing_foods(asked, found, in_space, shared_household, space_1, make_search_request, u1_s1):
    household, location = shared_household
    user = auth.get_user(u1_s1)
    recipes = {name: _recipe_missing(space_1, location, user, missing) for name, missing in (('none', 0), ('one', 1), ('two', 2))}

    ids = set(do_search(make_search_request(u1_s1), space_1, makenow=asked).values_list('id', flat=True))

    for name, recipe in recipes.items():
        assert (recipe.id in ids) is found[name]


@pytest.mark.parametrize('value, only_cookable', [
    ('1', True), ('yes', True), ('TRUE', True), (True, True),
    ('0', False), ('no', False), ('False', False), (False, False),
])
def test_makenow_reads_yes_and_no_as_all_or_none_cookable(value, only_cookable, in_space, shared_household, space_1, make_search_request, u1_s1):
    household, location = shared_household
    user = auth.get_user(u1_s1)
    cookable = _recipe_missing(space_1, location, user, 0)
    near = _recipe_missing(space_1, location, user, 1)

    ids = set(do_search(make_search_request(u1_s1), space_1, makenow=value).values_list('id', flat=True))

    assert (cookable.id in ids) is only_cookable
    assert (near.id in ids) is (not only_cookable)


def test_makenow_that_is_not_a_number_or_a_word_filters_nothing(in_space, shared_household, space_1, make_search_request, u1_s1):
    household, location = shared_household
    user = auth.get_user(u1_s1)
    cookable = _recipe_missing(space_1, location, user, 0)
    far = _recipe_missing(space_1, location, user, 3)
    request = make_search_request(u1_s1)

    ids = set(do_search(request, space_1, makenow='maybe').values_list('id', flat=True))

    assert {cookable.id, far.id} <= ids
