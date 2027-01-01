import datetime
import json
from unittest import mock

import pytest
from django.contrib import auth
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled

from cookbook.models import Food, Ingredient, Keyword, Recipe, ShareLink, Step, Storage, Unit, UserSpace
from cookbook.tests.conftest import get_random_json_recipe, validate_recipe
from cookbook.tests.factories import CookLogFactory, HouseholdFactory, InventoryEntryFactory, InventoryLocationFactory, RecipeFactory

LIST_URL = 'api:recipe-list'
DETAIL_URL = 'api:recipe-detail'
STATS_URL = 'api:recipe-stats'
BATCH_URL = 'api:recipe-batch-update'


def test_recipe_list_schema_declares_filter_params():
    """The /api/recipe/ list operation MUST declare every filter query param in
    the OpenAPI schema. drf-spectacular only emits params it knows about, and the
    generated TS client forwards only declared params — an undeclared filter is
    silently dropped before the request. `unrated` and the unit AND/exclude
    variants (units_and/units_or_not/units_and_not) were handled by recipe_search
    but never declared, so those filters no-op'd from the UI. Guard them."""
    from drf_spectacular.generators import SchemaGenerator

    schema = SchemaGenerator().get_schema(request=None, public=True)
    params = schema['paths']['/api/recipe/']['get'].get('parameters', [])
    names = {p['name'] for p in params}

    expected = {
        'unrated',
        'units', 'units_or', 'units_and', 'units_or_not', 'units_and_not',
    }
    missing = expected - names
    assert not missing, f'/api/recipe/ list is missing OpenAPI query params: {sorted(missing)}'


def test_recipe_list_schema_declares_seed_param():
    """`seed` must be declared on the list operation or the generated TS client
    silently drops it and seeded random ordering never reaches the server."""
    from drf_spectacular.generators import SchemaGenerator

    schema = SchemaGenerator().get_schema(request=None, public=True)
    params = schema['paths']['/api/recipe/']['get'].get('parameters', [])
    assert 'seed' in {p['name'] for p in params}


def _page_ids(client, page, **params):
    r = client.get(reverse(LIST_URL), {'sort_order': 'random', 'page_size': 4, 'page': page, **params})
    assert r.status_code == 200
    return [x['id'] for x in json.loads(r.content)['results']]


def test_random_with_seed_pages_are_stable_and_disjoint(u1_s1, space_1):
    """The point of the seed: page 1 then page 2 of a random listing are two
    slices of ONE order, and asking again gives the same slices."""
    RecipeFactory.create_batch(10, space=space_1, steps__count=0, keywords__count=0)

    p1 = _page_ids(u1_s1, 1, seed='api-seed')
    p2 = _page_ids(u1_s1, 2, seed='api-seed')

    assert len(p1) == 4 and len(p2) == 4
    assert not set(p1) & set(p2)
    assert _page_ids(u1_s1, 1, seed='api-seed') == p1
    assert _page_ids(u1_s1, 2, seed='api-seed') == p2


def test_random_with_invalid_seed_returns_400(u1_s1, space_1):
    RecipeFactory.create(space=space_1, steps__count=0, keywords__count=0)
    r = u1_s1.get(reverse(LIST_URL), {'sort_order': 'random', 'seed': 'not valid!'})
    assert r.status_code == 400
    assert 'Parameter seed' in json.loads(r.content)['detail']


# TODO need to add extensive tests against recipe search to go through all of the combinations of parameters
# probably needs to include a far more extensive set of initial recipes to effectively test results
# and to ensure that all parts of the code are exercised.
# TODO should probably consider adding code coverage plugin to the test suite
@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(recipe_1_s1, u1_s1, u1_s2, space_2):
    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 1
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 0

    # test for space filter
    with scopes_disabled():
        recipe_1_s1.space = space_2
        recipe_1_s1.save()

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 0
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 1

    # test for private recipe filter
    with scopes_disabled():
        recipe_1_s1.created_by = auth.get_user(u1_s1)
        recipe_1_s1.private = True
        recipe_1_s1.save()

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']) == 0
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 0

    with scopes_disabled():
        recipe_1_s1.created_by = auth.get_user(u1_s2)
        recipe_1_s1.save()

    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']) == 1


def test_list_shows_a_private_recipe_to_the_user_it_is_shared_with(recipe_1_s1, u1_s1, u2_s1):
    with scopes_disabled():
        recipe_1_s1.created_by = auth.get_user(u1_s1)
        recipe_1_s1.private = True
        recipe_1_s1.save()

    assert json.loads(u2_s1.get(reverse(LIST_URL)).content)['results'] == []

    with scopes_disabled():
        recipe_1_s1.shared.add(auth.get_user(u2_s1))

    assert [x['id'] for x in json.loads(u2_s1.get(reverse(LIST_URL)).content)['results']] == [recipe_1_s1.id]


def test_share_permission(recipe_1_s1, ext_recipe_1_s1, u1_s1, u1_s2, u2_s1, a_u, space_1):
    # Same space user can access
    assert u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk])).status_code == 200
    # Different space user cannot access without share link
    assert u1_s2.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk])).status_code == 404

    with scopes_disabled():
        # Create share link via API
        r = u1_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk]))
        assert r.status_code == 200
        share = ShareLink.objects.filter(recipe=recipe_1_s1).first()

    # Anonymous can access with share link
    assert a_u.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={share.uuid}').status_code == 200
    # Same space can access with share link
    assert u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={share.uuid}').status_code == 200
    # CORE FIX: Different space can access with share link (issue #1238)
    assert u1_s2.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={share.uuid}').status_code == 200

    # Test private recipe scenarios
    with scopes_disabled():
        recipe_1_s1.created_by = auth.get_user(u1_s1)
        recipe_1_s1.private = True
        recipe_1_s1.save()

        ext_recipe_1_s1.created_by = auth.get_user(u1_s1)
        ext_recipe_1_s1.private = True
        ext_recipe_1_s1.save()

    # Private recipe still accessible with share link
    assert a_u.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={share.uuid}').status_code == 200
    assert u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={share.uuid}').status_code == 200
    assert u2_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={share.uuid}').status_code == 200
    # Private recipe NOT accessible without share link (non-owner)
    assert u2_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk])).status_code == 403

    # Private recipe NOT accessible through utility endpoints (non-owner)
    assert u2_s1.get(reverse('api_get_recipe_file', args=[recipe_1_s1.pk])).status_code == 403
    assert u2_s1.get(reverse('api_get_external_file_link', args=[ext_recipe_1_s1.pk])).status_code == 403
    assert u2_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 403

    # Private recipe shared with user IS accessible
    with scopes_disabled():
        recipe_1_s1.shared.add(auth.get_user(u2_s1))
        recipe_1_s1.save()

        ext_recipe_1_s1.shared.add(auth.get_user(u2_s1))
        ext_recipe_1_s1.save()

    assert u2_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk])).status_code == 200
    assert u2_s1.get(reverse('api_get_recipe_file', args=[recipe_1_s1.pk])).status_code == 200
    assert u2_s1.get(reverse('api_get_external_file_link', args=[ext_recipe_1_s1.pk])).status_code == 200
    assert u2_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 200


def test_share_permission_invalid(recipe_1_s1, u1_s2):
    """Test that invalid share links are properly rejected with 404 to avoid leaking existence."""
    import uuid
    # Invalid UUID format - cross-space user should get 404 (not 403, to avoid leaking existence)
    r = u1_s2.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + '?share=invalid-uuid')
    assert r.status_code == 404

    # Valid UUID but non-existent share link - also 404
    r = u1_s2.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={uuid.uuid4()}')
    assert r.status_code == 404


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_update(arg, request, recipe_1_s1, u1_s1):
    with scopes_disabled():
        original_name = recipe_1_s1.name
        c = request.getfixturevalue(arg[0])
        j = get_random_json_recipe()
        r = c.patch(
            reverse(
                DETAIL_URL,
                args={recipe_1_s1.id}
            ),
            j,
            content_type='application/json'
        )
        assert r.status_code == arg[1]
        if r.status_code == 200:
            validate_recipe(j, json.loads(r.content))
            # what was stored, not only the echo of the request
            validate_recipe(j, json.loads(u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.id])).content))
        else:
            recipe_1_s1.refresh_from_db()
            assert recipe_1_s1.name == original_name


def test_update_share(u1_s1, u2_s1, u1_s2, recipe_1_s1):
    # with scopes_disabled():
    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={recipe_1_s1.id}
        ),
        {'shared': [{'id': auth.get_user(u1_s2).pk, 'username': auth.get_user(u1_s2).username}, {'id': auth.get_user(u2_s1).pk, 'username': auth.get_user(u2_s1).username}]},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 200
    assert len(response['shared']) == 1
    assert response['shared'][0]['id'] == auth.get_user(u2_s1).pk
    with scopes_disabled():
        # the user from the other space is not stored either
        assert list(recipe_1_s1.shared.values_list('id', flat=True)) == [auth.get_user(u2_s1).pk]


def _stored_name(recipe):
    with scopes_disabled():
        return Recipe.objects.get(pk=recipe.pk).name


def test_update_private_recipe(u1_s1, u2_s1, recipe_1_s1):
    r = u1_s1.patch(reverse(DETAIL_URL, args={recipe_1_s1.id}), {'name': 'test1'}, content_type='application/json')
    assert r.status_code == 200
    assert _stored_name(recipe_1_s1) == 'test1'

    with scopes_disabled():
        recipe_1_s1.private = True
        recipe_1_s1.created_by = auth.get_user(u1_s1)
        recipe_1_s1.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args={recipe_1_s1.id}), {'name': 'test2'}, content_type='application/json')
    assert r.status_code == 200
    assert _stored_name(recipe_1_s1) == 'test2'

    r = u2_s1.patch(reverse(DETAIL_URL, args={recipe_1_s1.id}), {'name': 'test3'}, content_type='application/json')
    assert r.status_code == 403
    assert _stored_name(recipe_1_s1) == 'test2'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2):
    x = 0
    while x < 2:
        c = request.getfixturevalue(arg[0])
        j = get_random_json_recipe()
        r = c.post(
            reverse(LIST_URL), j, content_type='application/json'
        )
        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 403:
            with scopes_disabled():
                assert not Recipe.objects.filter(name=j['name']).exists()
        if r.status_code == 201:
            # id can change when running multiple tests, changed to validate name
            validate_recipe(j, json.loads(r.content))
            r = c.get(reverse(DETAIL_URL, args={response['id']}))
            assert r.status_code == 200
            r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
            assert r.status_code == 404
        x += 1


def test_delete(u1_s1, u1_s2, u2_s1, recipe_1_s1, recipe_2_s1):
    with scopes_disabled():
        r = u1_s2.delete(reverse(DETAIL_URL, args={recipe_1_s1.id}))
        assert r.status_code == 404

        r = u1_s1.delete(reverse(DETAIL_URL, args={recipe_1_s1.id}))

        assert r.status_code == 204
        assert not Recipe.objects.filter(pk=recipe_1_s1.id).exists()

        recipe_2_s1.created_by = auth.get_user(u1_s1)
        recipe_2_s1.private = True
        recipe_2_s1.save()

        r = u2_s1.delete(reverse(DETAIL_URL, args={recipe_2_s1.id}))
        assert r.status_code == 403

        r = u1_s1.delete(reverse(DETAIL_URL, args={recipe_2_s1.id}))
        assert r.status_code == 204


def test_food_properties_skipped_on_create(u1_s1, space_1):
    """
    Issue #4356: food_properties skipped on CREATE, returned on GET.

    CREATE skips expensive food_properties computation (returns {}) to avoid
    N+1 query timeouts. GET returns full computed values.
    """
    from cookbook.models import PropertyType, Property

    with scopes_disabled():
        unit = Unit.objects.create(name='gram', base_unit='g', space=space_1)
        prop_type = PropertyType.objects.create(name='Calories', unit='kcal', space=space_1)
        food = Food.objects.create(name='Test Food', space=space_1, properties_food_amount=100, properties_food_unit=unit)
        Property.objects.create(food=food, property_type=prop_type, property_amount=50, space=space_1)

    recipe_data = {
        "name": "Test Recipe",
        "steps": [{"instruction": "Mix", "ingredients": [{"food": {"name": "Test Food"}, "unit": {"name": "gram"}, "amount": 100}]}]
    }

    # CREATE returns empty food_properties
    r = u1_s1.post(reverse(LIST_URL), recipe_data, content_type='application/json')
    assert r.status_code == 201
    response = json.loads(r.content)
    assert response['food_properties'] == {}

    # GET returns computed food_properties
    r = u1_s1.get(reverse(DETAIL_URL, args=[response['id']]))
    assert r.status_code == 200
    get_response = json.loads(r.content)
    assert len(get_response['food_properties']) > 0


# --- recipe stats (E-1) ---

def _get_stats(client):
    r = client.get(reverse(STATS_URL))
    assert r.status_code == 200
    return json.loads(r.content)


def test_recipe_stats_empty_space(u1_s1, space_1):
    """With no recipes visible, all counts are zero."""
    stats = _get_stats(u1_s1)
    assert stats == {'total': 0, 'makenow_ready': 0, 'new': 0, 'unrated': 0, 'never_cooked': 0, 'private': 0}


def test_recipe_stats_total_and_never_cooked(u1_s1, space_1):
    """Total counts all visible recipes; never_cooked counts recipes with no CookLog
    for the caller."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        r1 = RecipeFactory.create(space=space_1)
        RecipeFactory.create(space=space_1)
        CookLogFactory.create(recipe=r1, space=space_1, created_by=user, rating=None)

    stats = _get_stats(u1_s1)
    assert stats['total'] == 2
    assert stats['never_cooked'] == 1  # r2 only


def test_recipe_stats_makenow_ready_counts_recipes_the_household_can_make(u1_s1, space_1):
    """makenow_ready counts the recipes whose foods are all in stock for the caller's household."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        cookable = RecipeFactory.create(space=space_1)
        RecipeFactory.create(space=space_1)  # nothing in stock for this one
        household = HouseholdFactory(space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        location = InventoryLocationFactory(space=space_1, household=household)
        for food in Food.objects.filter(ingredient__step__recipe=cookable.id):
            InventoryEntryFactory(food=food, inventory_location=location, amount=1, space=space_1, created_by=user)

    stats = _get_stats(u1_s1)
    assert stats['total'] == 2
    assert stats['makenow_ready'] == 1


@pytest.mark.parametrize("rating, counts_as_rated", [(None, False), (0, False), (1, True), (5, True)])
def test_recipe_stats_unrated_counts_recipes_without_a_positive_rating_from_the_caller(u1_s1, space_1, rating, counts_as_rated):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory.create(space=space_1)
        CookLogFactory.create(recipe=recipe, space=space_1, created_by=user, rating=rating)

    stats = _get_stats(u1_s1)
    assert stats['unrated'] == (0 if counts_as_rated else 1)
    assert stats['never_cooked'] == 0


def test_recipe_stats_unrated_ignores_the_ratings_of_other_users(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        recipe = RecipeFactory.create(space=space_1)
        CookLogFactory.create(recipe=recipe, space=space_1, created_by=auth.get_user(u2_s1), rating=5)

    stats = _get_stats(u1_s1)
    assert stats['unrated'] == 1
    assert stats['never_cooked'] == 1


@pytest.mark.parametrize("age, is_new", [
    (datetime.timedelta(0), True),
    (datetime.timedelta(days=6, hours=23), True),
    (datetime.timedelta(days=7, hours=1), False),
    (datetime.timedelta(days=30), False),
])
def test_recipe_stats_new_counts_the_recipes_of_the_last_7_days(u1_s1, space_1, age, is_new):
    with scopes_disabled():
        RecipeFactory.create(space=space_1, created_at=timezone.now() - age)

    stats = _get_stats(u1_s1)
    assert stats['total'] == 1
    assert stats['new'] == (1 if is_new else 0)


def test_recipe_stats_private_count(u1_s1, space_1):
    """private counts caller-owned recipes flagged private."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        RecipeFactory.create(space=space_1)
        RecipeFactory.create(space=space_1, created_by=user, private=True)

    stats = _get_stats(u1_s1)
    assert stats['total'] == 2
    assert stats['private'] == 1


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
])
def test_recipe_stats_permission(arg, request):
    """Stats is a read action — anonymous blocked, authenticated allowed."""
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(STATS_URL)).status_code == arg[1]


def test_recipe_step_food_carries_household_earliest_expiry(u1_s1, space_1):
    """Nested step-ingredient food carries earliest_expiry = MIN(expires) over the requesting
    user's household on-hand lots, so the pantry jar can tint amber/red (FR-I2). An earlier lot
    in a different household of the same space is ignored (FR-B4)."""
    from cookbook.helper.permission_helper import invalidate_household_cache
    from cookbook.models import InventoryLocation, UserSpace
    from cookbook.tests.factories import (HouseholdFactory, InventoryEntryFactory,
                                          InventoryLocationFactory)

    user = auth.get_user(u1_s1)
    today = datetime.date.today()
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=user)
        food = recipe.steps.first().ingredients.first().food

        us = UserSpace.objects.filter(user=user, space=space_1).first()
        if us.household_id is None:
            us.household = HouseholdFactory(space=space_1)
            us.save()
        loc = InventoryLocation.objects.filter(household=us.household).first() \
            or InventoryLocationFactory(space=space_1, household=us.household)
        # two dated lots in the user's household — earliest is +5d
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1,
                              expires=today + datetime.timedelta(days=5))
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1,
                              expires=today + datetime.timedelta(days=20))
        # an EARLIER lot in a different household — must be ignored
        other_loc = InventoryLocationFactory(space=space_1, household=HouseholdFactory(space=space_1))
        InventoryEntryFactory(space=space_1, food=food, inventory_location=other_loc, amount=1,
                              expires=today + datetime.timedelta(days=1))
        invalidate_household_cache(us)

    r = u1_s1.get(reverse(DETAIL_URL, args=[recipe.pk]))
    assert r.status_code == 200
    step_food = r.json()['steps'][0]['ingredients'][0]['food']
    assert step_food['earliest_expiry'] == (today + datetime.timedelta(days=5)).isoformat()


def test_step_recipe_scale_serialized_with_default_and_custom_value(u1_s1, space_1):
    """A step embedding a sub-recipe exposes step_recipe_scale, defaulting to 1."""
    from cookbook.models import Step

    with scopes_disabled():
        sub_recipe = RecipeFactory(space=space_1, steps__count=0)
        recipe = RecipeFactory(space=space_1, steps__count=0)
        default_step = Step.objects.create(space=space_1, step_recipe=sub_recipe)
        scaled_step = Step.objects.create(space=space_1, step_recipe=sub_recipe, step_recipe_scale=0.5)
        recipe.steps.add(default_step, scaled_step)

    r = u1_s1.get(reverse(DETAIL_URL, args=[recipe.pk]))
    assert r.status_code == 200
    steps_by_id = {s['id']: s for s in r.json()['steps']}
    assert float(steps_by_id[default_step.pk]['step_recipe_scale']) == 1.0
    assert float(steps_by_id[scaled_step.pk]['step_recipe_scale']) == 0.5


def test_batch_update_book_add_creates_entries(u1_s1, space_1):
    """book_add creates a RecipeBookEntry for each selected recipe."""
    from cookbook.models import RecipeBookEntry
    from cookbook.tests.factories import RecipeBookFactory

    user = auth.get_user(u1_s1)
    with scopes_disabled():
        book = RecipeBookFactory(space=space_1, created_by=user)
        r1 = RecipeFactory(space=space_1, created_by=user)
        r2 = RecipeFactory(space=space_1, created_by=user)

    resp = u1_s1.put(
        reverse(BATCH_URL),
        {'recipes': [r1.pk, r2.pk], 'book_add': book.pk},
        content_type='application/json',
    )
    assert resp.status_code == 200
    with scopes_disabled():
        assert set(RecipeBookEntry.objects.filter(book=book).values_list('recipe_id', flat=True)) == {r1.pk, r2.pk}


def test_batch_update_book_add_skips_existing_entry(u1_s1, space_1):
    """book_add doesn't create a duplicate entry for a recipe already in the book."""
    from cookbook.models import RecipeBookEntry
    from cookbook.tests.factories import RecipeBookEntryFactory, RecipeBookFactory

    user = auth.get_user(u1_s1)
    with scopes_disabled():
        book = RecipeBookFactory(space=space_1, created_by=user)
        r1 = RecipeFactory(space=space_1, created_by=user)
        RecipeBookEntryFactory(book=book, recipe=r1)

    resp = u1_s1.put(
        reverse(BATCH_URL),
        {'recipes': [r1.pk], 'book_add': book.pk},
        content_type='application/json',
    )
    assert resp.status_code == 200
    with scopes_disabled():
        assert RecipeBookEntry.objects.filter(book=book, recipe=r1).count() == 1


def test_batch_update_book_add_requires_book_permission(u1_s1, u2_s1, space_1):
    """book_add is rejected when the caller doesn't own or share the target book."""
    from cookbook.models import RecipeBookEntry
    from cookbook.tests.factories import RecipeBookFactory

    owner = auth.get_user(u2_s1)
    with scopes_disabled():
        book = RecipeBookFactory(space=space_1, created_by=owner)
        r1 = RecipeFactory(space=space_1)

    resp = u1_s1.put(
        reverse(BATCH_URL),
        {'recipes': [r1.pk], 'book_add': book.pk},
        content_type='application/json',
    )
    assert resp.status_code == 403
    with scopes_disabled():
        assert not RecipeBookEntry.objects.filter(book=book).exists()


@pytest.mark.parametrize('field', ['keywords_add', 'keywords_set'])
def test_batch_update_ignores_keyword_from_another_space(u1_s1, space_1, space_2, recipe_1_s1, field):
    from cookbook.tests.factories import KeywordFactory
    with scopes_disabled():
        own_keyword = KeywordFactory(space=space_1)
        foreign_keyword = KeywordFactory(space=space_2)

    r = u1_s1.put(reverse('api:recipe-batch-update'), {'recipes': [recipe_1_s1.id], field: [foreign_keyword.id, own_keyword.id]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert not Recipe.keywords.through.objects.filter(recipe_id=recipe_1_s1.id, keyword_id=foreign_keyword.id).exists()
        assert Recipe.keywords.through.objects.filter(recipe_id=recipe_1_s1.id, keyword_id=own_keyword.id).exists()


@pytest.mark.parametrize('field', ['shared_add', 'shared_set'])
def test_batch_update_ignores_shared_user_from_another_space(u1_s1, u2_s1, u1_s2, recipe_1_s1, field):
    other = auth.get_user(u1_s2)
    member = auth.get_user(u2_s1)

    r = u1_s1.put(reverse('api:recipe-batch-update'), {'recipes': [recipe_1_s1.id], field: [other.id, member.id]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert not Recipe.shared.through.objects.filter(recipe_id=recipe_1_s1.id, user_id=other.id).exists()
        assert Recipe.shared.through.objects.filter(recipe_id=recipe_1_s1.id, user_id=member.id).exists()


def test_batch_update_keywords_set_with_only_foreign_ids_keeps_existing_keywords(u1_s1, space_1, space_2, recipe_1_s1):
    from cookbook.tests.factories import KeywordFactory
    with scopes_disabled():
        own_keyword = KeywordFactory(space=space_1)
        foreign_keyword = KeywordFactory(space=space_2)
        recipe_1_s1.keywords.set([own_keyword])

    r = u1_s1.put(reverse('api:recipe-batch-update'), {'recipes': [recipe_1_s1.id], 'keywords_set': [foreign_keyword.id]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert list(recipe_1_s1.keywords.values_list('id', flat=True)) == [own_keyword.id]


# A recipe is for a number of servings; zero or less cannot be scaled or cooked
@pytest.mark.parametrize("servings", [0, -1, -4])
def test_update_rejects_servings_below_one(servings, u1_s1, recipe_1_s1):
    r = u1_s1.patch(reverse(DETAIL_URL, args={recipe_1_s1.id}), {'servings': servings}, content_type='application/json')
    assert r.status_code == 400
    assert 'servings' in json.loads(r.content)
    recipe_1_s1.refresh_from_db()
    assert recipe_1_s1.servings == 4


@pytest.mark.parametrize("servings", [1, 2, 24])
def test_update_accepts_servings_of_one_or_more(servings, u1_s1, recipe_1_s1):
    r = u1_s1.patch(reverse(DETAIL_URL, args={recipe_1_s1.id}), {'servings': servings}, content_type='application/json')
    assert r.status_code == 200
    recipe_1_s1.refresh_from_db()
    assert recipe_1_s1.servings == servings


@pytest.mark.parametrize("servings", [0, -1])
def test_add_rejects_servings_below_one(servings, u1_s1):
    r = u1_s1.post(reverse(LIST_URL), {**get_random_json_recipe(), 'servings': servings}, content_type='application/json')
    assert r.status_code == 400
    assert 'servings' in json.loads(r.content)


@pytest.mark.parametrize("servings", [0, -1])
def test_batch_update_rejects_servings_below_one(servings, u1_s1, recipe_1_s1):
    r = u1_s1.put(reverse(BATCH_URL), {'recipes': [recipe_1_s1.id], 'servings': servings}, content_type='application/json')
    assert r.status_code == 400
    assert 'servings' in json.loads(r.content)
    recipe_1_s1.refresh_from_db()
    assert recipe_1_s1.servings == 4


def test_batch_update_sets_servings(u1_s1, recipe_1_s1):
    r = u1_s1.put(reverse(BATCH_URL), {'recipes': [recipe_1_s1.id], 'servings': 6}, content_type='application/json')
    assert r.status_code == 200
    recipe_1_s1.refresh_from_db()
    assert recipe_1_s1.servings == 6


def _batch_recipe(space, user, **kwargs):
    with scopes_disabled():
        return RecipeFactory(space=space, created_by=auth.get_user(user), steps__count=0, keywords__count=0, **kwargs)


def _batch(client, recipes, **payload):
    return client.put(reverse(BATCH_URL), {'recipes': [r.id for r in recipes], **payload}, content_type='application/json')


def _fresh_recipe(recipe):
    with scopes_disabled():
        return Recipe.objects.get(id=recipe.id)


def _keyword_ids(recipe):
    with scopes_disabled():
        return set(recipe.keywords.values_list('id', flat=True))


def _shared_ids(recipe):
    with scopes_disabled():
        return set(recipe.shared.values_list('id', flat=True))


def test_batch_update_sets_the_times_and_servings_text_of_the_given_recipes_only(u1_s1, space_1):
    first, second, untouched = (_batch_recipe(space_1, u1_s1, working_time=5, waiting_time=5, servings_text='old') for _ in range(3))

    assert _batch(u1_s1, [first, second], working_time=20, waiting_time=30, servings_text='portions').status_code == 200

    for recipe in (first, second):
        recipe = _fresh_recipe(recipe)
        assert (recipe.working_time, recipe.waiting_time, recipe.servings_text) == (20, 30, 'portions')
    untouched = _fresh_recipe(untouched)
    assert (untouched.working_time, untouched.waiting_time, untouched.servings_text) == (5, 5, 'old')


@pytest.mark.parametrize('field', ['working_time', 'waiting_time', 'servings', 'servings_text'])
def test_batch_update_with_null_leaves_the_field_as_it_is(field, u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1, working_time=5, waiting_time=6, servings=3, servings_text='old')

    assert _batch(u1_s1, [recipe], **{field: None}).status_code == 200

    recipe = _fresh_recipe(recipe)
    assert (recipe.working_time, recipe.waiting_time, recipe.servings, recipe.servings_text) == (5, 6, 3, 'old')


def test_batch_update_clear_description_blanks_the_given_recipes_only(u1_s1, space_1):
    cleared, kept = (_batch_recipe(space_1, u1_s1, description='some text') for _ in range(2))

    assert _batch(u1_s1, [cleared], clear_description=True).status_code == 200

    assert _fresh_recipe(cleared).description == ''
    assert _fresh_recipe(kept).description == 'some text'


def test_batch_update_clear_description_false_keeps_the_description(u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1, description='some text')

    assert _batch(u1_s1, [recipe], clear_description=False).status_code == 200

    assert _fresh_recipe(recipe).description == 'some text'


def test_batch_update_sets_show_ingredient_overview_and_ignores_null(u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1, show_ingredient_overview=True)

    assert _batch(u1_s1, [recipe], show_ingredient_overview=False).status_code == 200
    assert _fresh_recipe(recipe).show_ingredient_overview is False

    assert _batch(u1_s1, [recipe], show_ingredient_overview=None).status_code == 200
    assert _fresh_recipe(recipe).show_ingredient_overview is False


def test_batch_update_leaves_the_recipes_of_another_space_alone(u1_s1, u1_s2, space_2):
    foreign = _batch_recipe(space_2, u1_s2, working_time=5)

    assert _batch(u1_s1, [foreign], working_time=99).status_code == 200

    assert _fresh_recipe(foreign).working_time == 5


def test_batch_update_leaves_a_private_recipe_of_someone_else_alone(u1_s1, u2_s1, space_1):
    hidden = _batch_recipe(space_1, u2_s1, private=True, working_time=5)

    assert _batch(u1_s1, [hidden], working_time=99).status_code == 200

    assert _fresh_recipe(hidden).working_time == 5


def test_batch_update_leaves_the_keywords_and_book_of_a_private_recipe_of_someone_else_alone(u1_s1, u2_s1, space_1, keywords):
    from cookbook.models import RecipeBookEntry
    from cookbook.tests.factories import RecipeBookFactory

    hidden = _batch_recipe(space_1, u2_s1, private=True)
    own = _batch_recipe(space_1, u1_s1)
    with scopes_disabled():
        book = RecipeBookFactory(space=space_1, created_by=auth.get_user(u1_s1))

    assert _batch(u1_s1, [hidden, own], keywords_add=[keywords['a'].id], book_add=book.id).status_code == 200

    assert _keyword_ids(hidden) == set()
    assert _keyword_ids(own) == {keywords['a'].id}
    with scopes_disabled():
        assert set(RecipeBookEntry.objects.filter(book=book).values_list('recipe_id', flat=True)) == {own.id}


@pytest.fixture
def keywords(space_1):
    from cookbook.tests.factories import KeywordFactory
    with scopes_disabled():
        return {'a': KeywordFactory(space=space_1), 'b': KeywordFactory(space=space_1)}


def test_batch_update_keywords_remove_removes_only_the_named_keywords(u1_s1, space_1, keywords):
    recipe = _batch_recipe(space_1, u1_s1)
    with scopes_disabled():
        recipe.keywords.set([keywords['a'], keywords['b']])

    assert _batch(u1_s1, [recipe], keywords_remove=[keywords['a'].id]).status_code == 200

    assert _keyword_ids(recipe) == {keywords['b'].id}


def test_batch_update_keywords_set_replaces_the_keywords(u1_s1, space_1, keywords):
    recipe = _batch_recipe(space_1, u1_s1)
    with scopes_disabled():
        recipe.keywords.set([keywords['a']])

    assert _batch(u1_s1, [recipe], keywords_set=[keywords['b'].id]).status_code == 200

    assert _keyword_ids(recipe) == {keywords['b'].id}


def test_batch_update_keywords_remove_all_clears_the_given_recipes_only(u1_s1, space_1, keywords):
    cleared, kept = _batch_recipe(space_1, u1_s1), _batch_recipe(space_1, u1_s1)
    with scopes_disabled():
        cleared.keywords.set([keywords['a'], keywords['b']])
        kept.keywords.set([keywords['a']])

    assert _batch(u1_s1, [cleared], keywords_remove_all=True).status_code == 200

    assert _keyword_ids(cleared) == set()
    assert _keyword_ids(kept) == {keywords['a'].id}


def test_batch_update_keywords_remove_all_set_to_false_keeps_the_keywords(u1_s1, space_1, keywords):
    recipe = _batch_recipe(space_1, u1_s1)
    with scopes_disabled():
        recipe.keywords.set([keywords['a']])

    assert _batch(u1_s1, [recipe], keywords_remove_all=False).status_code == 200

    assert _keyword_ids(recipe) == {keywords['a'].id}


def test_batch_update_private_is_set_by_the_author(u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1, private=False)

    assert _batch(u1_s1, [recipe], private=True).status_code == 200

    assert _fresh_recipe(recipe).private is True


def test_batch_update_private_is_not_changed_by_someone_the_recipe_is_shared_with(u1_s1, u2_s1, space_1):
    shared = _batch_recipe(space_1, u2_s1, private=True)
    with scopes_disabled():
        shared.shared.add(auth.get_user(u1_s1))

    assert _batch(u1_s1, [shared], private=False).status_code == 200

    assert _fresh_recipe(shared).private is True


def test_batch_update_shared_remove_removes_only_the_named_users(u1_s1, u2_s1, g1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1)
    second, third = auth.get_user(u2_s1), auth.get_user(g1_s1)
    with scopes_disabled():
        recipe.shared.add(second, third)

    assert _batch(u1_s1, [recipe], shared_remove=[second.id]).status_code == 200

    assert _shared_ids(recipe) == {third.id}


def test_batch_update_shared_set_replaces_the_users(u1_s1, u2_s1, g1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1)
    second, third = auth.get_user(u2_s1), auth.get_user(g1_s1)
    with scopes_disabled():
        recipe.shared.add(second)

    assert _batch(u1_s1, [recipe], shared_set=[third.id]).status_code == 200

    assert _shared_ids(recipe) == {third.id}


def test_batch_update_shared_remove_all_clears_the_given_recipes_only(u1_s1, u2_s1, space_1):
    cleared, kept = _batch_recipe(space_1, u1_s1), _batch_recipe(space_1, u1_s1)
    member = auth.get_user(u2_s1)
    with scopes_disabled():
        cleared.shared.add(member)
        kept.shared.add(member)

    assert _batch(u1_s1, [cleared], shared_remove_all=True).status_code == 200

    assert _shared_ids(cleared) == set()
    assert _shared_ids(kept) == {member.id}


@pytest.mark.parametrize('field, names_member', [('shared_add', False), ('shared_set', False), ('shared_remove', True)])
def test_batch_update_does_not_change_who_a_recipe_is_shared_with_for_someone_it_is_shared_with(field, names_member, u1_s1, u2_s1, g1_s1, space_1):
    recipe = _batch_recipe(space_1, u2_s1, private=True)
    member, other = auth.get_user(u1_s1), auth.get_user(g1_s1)
    with scopes_disabled():
        recipe.shared.add(member)

    assert _batch(u1_s1, [recipe], **{field: [member.id if names_member else other.id]}).status_code == 200

    assert _shared_ids(recipe) == {member.id}


def test_batch_update_shared_remove_all_does_not_clear_a_recipe_of_someone_else(u1_s1, u2_s1, space_1):
    recipe = _batch_recipe(space_1, u2_s1, private=True)
    member = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe.shared.add(member)

    assert _batch(u1_s1, [recipe], shared_remove_all=True).status_code == 200

    assert _shared_ids(recipe) == {member.id}


# ---------------------------------------------------------------------------------------------------------------------
# make now badge: which recipes of the page can be made with what the household has, only when asked for
# ---------------------------------------------------------------------------------------------------------------------

def _household_with_stock_for(client_user, space, *recipes):
    """Put the user into a household and stock every ingredient of the given recipes in its pantry."""
    from cookbook.models import UserSpace
    from cookbook.tests.factories import HouseholdFactory, InventoryEntryFactory, InventoryLocationFactory
    with scopes_disabled():
        household = HouseholdFactory(space=space)
        user = auth.get_user(client_user)
        UserSpace.objects.filter(space=space, user=user).update(household=household)
        location = InventoryLocationFactory(space=space, household=household)
        for recipe in recipes:
            for food in Food.objects.filter(ingredient__step__recipe=recipe.id):
                InventoryEntryFactory(space=space, food=food, inventory_location=location, amount=1, created_by=user)


@pytest.fixture
def cookable_and_not(space_1):
    with scopes_disabled():
        return RecipeFactory(space=space_1, name='can make'), RecipeFactory(space=space_1, name='cannot make')


def _makenow_by_name(response):
    return {r['name']: r['makenow'] for r in json.loads(response.content)['results']}


def test_list_says_nothing_about_make_now_unless_asked(u1_s1, space_1, cookable_and_not):
    _household_with_stock_for(u1_s1, space_1, cookable_and_not[0])
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    assert set(_makenow_by_name(r).values()) == {None}


def test_list_says_nothing_about_make_now_when_not_asked_for_explicitly(u1_s1, space_1, cookable_and_not):
    _household_with_stock_for(u1_s1, space_1, cookable_and_not[0])
    r = u1_s1.get(reverse(LIST_URL) + '?makenow_badge=false')
    assert set(_makenow_by_name(r).values()) == {None}


def test_list_marks_the_recipes_that_can_be_made(u1_s1, space_1, cookable_and_not):
    _household_with_stock_for(u1_s1, space_1, cookable_and_not[0])
    r = u1_s1.get(reverse(LIST_URL) + '?makenow_badge=true')
    assert r.status_code == 200
    assert _makenow_by_name(r) == {'can make': True, 'cannot make': False}


def test_a_recipe_missing_one_ingredient_cannot_be_made(u1_s1, space_1, cookable_and_not):
    recipe = cookable_and_not[0]
    _household_with_stock_for(u1_s1, space_1, recipe)
    from cookbook.models import InventoryEntry
    with scopes_disabled():
        InventoryEntry.objects.filter(food=Food.objects.filter(ingredient__step__recipe=recipe.id).first()).delete()
    r = u1_s1.get(reverse(LIST_URL) + '?makenow_badge=true')
    assert _makenow_by_name(r)['can make'] is False


def test_nothing_can_be_made_without_a_household(u1_s1, space_1, cookable_and_not):
    r = u1_s1.get(reverse(LIST_URL) + '?makenow_badge=true')
    assert r.status_code == 200
    assert _makenow_by_name(r) == {'can make': False, 'cannot make': False}


def test_make_now_belongs_to_the_household_of_the_user(u1_s1, u2_s1, space_1, cookable_and_not):
    _household_with_stock_for(u1_s1, space_1, cookable_and_not[0])
    _household_with_stock_for(u2_s1, space_1)  # a household of its own with an empty pantry
    r = u2_s1.get(reverse(LIST_URL) + '?makenow_badge=true')
    assert _makenow_by_name(r) == {'can make': False, 'cannot make': False}


def test_make_now_is_only_worked_out_for_the_recipes_of_the_page(u1_s1, space_1, cookable_and_not):
    from unittest.mock import patch

    from cookbook.managers import RecipeQuerySet
    _household_with_stock_for(u1_s1, space_1, *cookable_and_not)
    asked = []
    real = RecipeQuerySet.cookable

    def spy(self, household, missing=0, within=None):
        asked.append(within)
        return real(self, household, missing=missing, within=within)

    with patch.object(RecipeQuerySet, 'cookable', spy):
        r = u1_s1.get(reverse(LIST_URL) + '?makenow_badge=true&page_size=1')
    page_ids = [x['id'] for x in json.loads(r.content)['results']]
    assert len(page_ids) == 1
    assert [sorted(w) for w in asked if w is not None] == [page_ids]


# A space with a recipe limit may not get more recipes than that, but it may keep working on the ones it has.
def _limit_recipes_to_what_the_space_has(space):
    with scopes_disabled():
        space.max_recipes = Recipe.objects.filter(space=space).count()
        space.save()


def test_update_is_allowed_when_the_space_is_at_its_recipe_limit(u1_s1, space_1, recipe_1_s1):
    _limit_recipes_to_what_the_space_has(space_1)
    r = u1_s1.patch(reverse(DETAIL_URL, args={recipe_1_s1.id}), {'name': 'renamed'}, content_type='application/json')
    assert r.status_code == 200
    assert json.loads(r.content)['name'] == 'renamed'


def test_add_is_refused_when_the_space_is_at_its_recipe_limit(u1_s1, space_1, recipe_1_s1):
    _limit_recipes_to_what_the_space_has(space_1)
    r = u1_s1.post(reverse(LIST_URL), get_random_json_recipe(), content_type='application/json')
    assert r.status_code == 400
    assert 'maximum number of recipes' in r.content.decode()


def test_add_is_allowed_below_the_recipe_limit(u1_s1, space_1, recipe_1_s1):
    _limit_recipes_to_what_the_space_has(space_1)
    with scopes_disabled():
        space_1.max_recipes += 1
        space_1.save()
    j = get_random_json_recipe()
    r = u1_s1.post(reverse(LIST_URL), j, content_type='application/json')
    assert r.status_code == 201
    with scopes_disabled():
        assert Recipe.objects.filter(space=space_1, name=j['name']).exists()


def test_protecting_lists_the_recipes_that_use_it_as_a_step(u1_s1, space_1):
    """a recipe used as the step of another cannot be deleted; asking what protects it must not crash"""
    with scopes_disabled():
        user = auth.get_user(u1_s1)
        child = RecipeFactory(space=space_1, created_by=user, private=False)
        parent = RecipeFactory(space=space_1, created_by=user, private=False)
        step = Step.objects.create(space=space_1, instruction='use the child', step_recipe=child)
        parent.steps.add(step)

    r = u1_s1.get(reverse('api:recipe-protecting', args=[child.id]))

    assert r.status_code == 200
    assert json.loads(r.content)['count'] >= 1


# Regression coverage (not test-first): a recipe's ingredient foods say which substitutes are on hand and what shopping lists they are on;
# this locks in those values so the detail can be made cheaper without changing one of them.
def test_detail_ingredient_foods_carry_their_available_substitutes_and_shopping_lists(recipe_1_s1, u1_s1, space_1):
    from cookbook.models import ShoppingList, UserSpace
    from cookbook.tests.factories import FoodFactory, HouseholdFactory, InventoryEntryFactory, InventoryLocationFactory
    from cookbook.helper.permission_helper import invalidate_household_cache

    with scopes_disabled():
        ingredients = [i for s in recipe_1_s1.steps.all() for i in s.ingredients.all() if i.food_id]
        food, other = ingredients[0].food, ingredients[1].food
        stocked_substitute = FoodFactory(name='detail stocked substitute', space=space_1)
        missing_substitute = FoodFactory(name='detail missing substitute', space=space_1)
        food.substitute.add(stocked_substitute, missing_substitute)
        food.shopping_lists.add(ShoppingList.objects.create(name='detail list', space=space_1))
        user_space = UserSpace.objects.get(user=auth.get_user(u1_s1), space=space_1)
        if user_space.household_id is None:
            user_space.household = HouseholdFactory(space=space_1)
            user_space.save()
        InventoryEntryFactory(space=space_1, food=stocked_substitute, inventory_location=InventoryLocationFactory(space=space_1, household=user_space.household), amount=1)
        invalidate_household_cache(user_space)

    r = u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]))
    foods = {i['food']['id']: i['food'] for s in json.loads(r.content)['steps'] for i in s['ingredients'] if i['food']}

    assert [f['id'] for f in foods[food.id]['available_substitutes']] == [stocked_substitute.id]
    assert foods[food.id]['substitute_onhand'] is True
    assert [sl['name'] for sl in foods[food.id]['shopping_lists']] == ['detail list']
    assert foods[other.id]['available_substitutes'] == []
    assert foods[other.id]['shopping_lists'] == []


def _recipe_with_step_and_ingredient(space, user, step_recipe=None):
    from cookbook.models import Ingredient
    recipe = Recipe.objects.create(name=f'del-{Recipe.objects.count()}', created_by=user, space=space, internal=True)
    step = Step.objects.create(name='s', instruction='i', space=space, step_recipe=step_recipe)
    ingredient = Ingredient.objects.create(food=Food.objects.get_or_create(name=f'food-{Ingredient.objects.count()}', space=space)[0], amount=1, space=space)
    step.ingredients.add(ingredient)
    recipe.steps.add(step)
    return recipe, step, ingredient


def test_deleting_a_recipe_deletes_its_steps_and_their_ingredients(u1_s1, space_1):
    from cookbook.models import Ingredient
    with scopes_disabled():
        recipe, step, ingredient = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))

        assert u1_s1.delete(reverse(DETAIL_URL, args={recipe.id})).status_code == 204

        assert not Step.objects.filter(pk=step.pk).exists()
        assert not Ingredient.objects.filter(pk=ingredient.pk).exists()


def test_a_recipe_used_as_a_step_can_be_deleted_once_the_recipe_using_it_is_gone(u1_s1, space_1):
    """The parent's orphaned step kept pointing at the nested recipe, so it stayed 'Blocked by 1' for good."""
    with scopes_disabled():
        nested, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        parent, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1), step_recipe=nested)
        assert u1_s1.get(reverse('api:recipe-protecting', args={nested.id})).json()['results']

        assert u1_s1.delete(reverse(DETAIL_URL, args={parent.id})).status_code == 204

        assert not u1_s1.get(reverse('api:recipe-protecting', args={nested.id}) + '?cache=false').json()['results']
        assert u1_s1.delete(reverse(DETAIL_URL, args={nested.id})).status_code == 204


def test_deleting_a_recipe_keeps_a_step_another_recipe_still_uses(u1_s1, space_1):
    with scopes_disabled():
        recipe, step, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        other = Recipe.objects.create(name='other', created_by=auth.get_user(u1_s1), space=space_1, internal=True)
        other.steps.add(step)

        assert u1_s1.delete(reverse(DETAIL_URL, args={recipe.id})).status_code == 204

        assert Step.objects.filter(pk=step.pk).exists()


def test_deleting_a_recipe_keeps_an_ingredient_another_step_still_uses(u1_s1, space_1):
    from cookbook.models import Ingredient
    with scopes_disabled():
        recipe, _, ingredient = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        other_step = Step.objects.create(name='o', instruction='i', space=space_1)
        other_step.ingredients.add(ingredient)

        assert u1_s1.delete(reverse(DETAIL_URL, args={recipe.id})).status_code == 204

        assert Ingredient.objects.filter(pk=ingredient.pk).exists()


def test_deleting_a_recipe_keeps_shopping_entries_made_from_its_ingredients(u1_s1, space_1):
    from cookbook.models import ShoppingListEntry
    with scopes_disabled():
        recipe, _, ingredient = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        entry = ShoppingListEntry.objects.create(food=ingredient.food, ingredient=ingredient, amount=1, created_by=auth.get_user(u1_s1), space=space_1)

        assert u1_s1.delete(reverse(DETAIL_URL, args={recipe.id})).status_code == 204

        entry.refresh_from_db()
        assert entry.ingredient is None


def _names(response):
    return [(row['model'], row['name']) for row in response.json()['results']]


def test_delete_page_lists_the_steps_and_ingredients_that_go_with_a_recipe(u1_s1, space_1):
    with scopes_disabled():
        recipe, step, ingredient = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        step.name = 'Simmer'
        step.save()
        shared = Step.objects.create(name='Shared', instruction='i', space=space_1)
        recipe.steps.add(shared)
        Recipe.objects.create(name='other', created_by=auth.get_user(u1_s1), space=space_1, internal=True).steps.add(shared)

        rows = _names(u1_s1.get(reverse('api:recipe-cascading', args={recipe.id}) + '?cache=false'))

        assert ('Step', 'Simmer') in rows
        assert any(model == 'Ingredient' and ingredient.food.name in name for model, name in rows)
        assert ('Step', 'Shared') not in rows


def test_the_summary_does_not_count_a_recipes_own_steps_so_a_plain_recipe_keeps_the_quick_confirmation(u1_s1, space_1):
    with scopes_disabled():
        recipe, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))

        row = u1_s1.get(reverse('api:recipe-delete-summary') + f'?ids={recipe.id}').json()[0]

        assert (row['protecting'], row['cascading'], row['nulling']) == (0, 0, 0)


def test_a_recipe_used_as_a_step_reports_the_recipe_it_is_part_of(u1_s1, space_1):
    with scopes_disabled():
        nested, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        parent, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1), step_recipe=nested)

        rows = _names(u1_s1.get(reverse('api:recipe-protecting', args={nested.id}) + '?cache=false'))

        assert rows == [('Recipe', parent.name)]


def test_a_recipe_linked_to_a_food_reports_the_food_it_is_part_of(u1_s1, space_1):
    with scopes_disabled():
        recipe, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        food = Food.objects.create(name='Simple syrup', space=space_1, recipe=recipe)

        protecting = _names(u1_s1.get(reverse('api:recipe-protecting', args={recipe.id}) + '?cache=false'))
        nulling = _names(u1_s1.get(reverse('api:recipe-nulling', args={recipe.id}) + '?cache=false'))
        row = u1_s1.get(reverse('api:recipe-delete-summary') + f'?ids={recipe.id}').json()[0]

        assert protecting == [('Food', food.name)]
        assert nulling == []
        assert (row['protecting'], row['nulling']) == (1, 0)


def test_deleting_a_sub_recipe_is_refused_with_an_error_that_names_what_it_is_part_of(u1_s1, space_1):
    with scopes_disabled():
        nested, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        parent, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1), step_recipe=nested)
        linked, _, _ = _recipe_with_step_and_ingredient(space_1, auth.get_user(u1_s1))
        food = Food.objects.create(name='Lime cordial', space=space_1, recipe=linked)

        in_recipe = u1_s1.delete(reverse(DETAIL_URL, args={nested.id}))
        in_food = u1_s1.delete(reverse(DETAIL_URL, args={linked.id}))

        assert in_recipe.status_code == 403 and parent.name in in_recipe.json()['msg']
        assert in_food.status_code == 403 and food.name in in_food.json()['msg']
        assert Recipe.objects.filter(pk__in=[nested.id, linked.id]).count() == 2
        food.refresh_from_db()
        assert food.recipe_id == linked.id


@pytest.mark.parametrize('victim_fixture', ['u2_s1', 'u1_s2'])
def test_sharing_a_recipe_does_not_rewrite_the_name_of_the_user_it_names(u1_s1, recipe_1_s1, victim_fixture, request):
    victim = auth.get_user(request.getfixturevalue(victim_fixture))
    with scopes_disabled():
        victim.first_name, victim.last_name = 'Real', 'Person'
        victim.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args=[recipe_1_s1.id]), {'shared': [{'id': victim.id, 'first_name': 'Hacked', 'last_name': 'Name'}]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        victim.refresh_from_db()
        assert (victim.first_name, victim.last_name) == ('Real', 'Person')


def _private_recipe_shared_with(space, owner, sharee):
    recipe = _batch_recipe(space, owner, private=True)
    with scopes_disabled():
        recipe.shared.add(auth.get_user(sharee))
    return recipe


def test_someone_a_private_recipe_is_shared_with_cannot_delete_it(u1_s1, u2_s1, space_1):
    recipe = _private_recipe_shared_with(space_1, u1_s1, u2_s1)

    assert u2_s1.delete(reverse(DETAIL_URL, args=[recipe.id])).status_code == 403

    with scopes_disabled():
        assert Recipe.objects.filter(id=recipe.id).exists()


def test_someone_a_private_recipe_is_shared_with_cannot_make_it_public(u1_s1, u2_s1, space_1):
    recipe = _private_recipe_shared_with(space_1, u1_s1, u2_s1)

    assert u2_s1.patch(reverse(DETAIL_URL, args=[recipe.id]), {'private': False}, content_type='application/json').status_code == 200

    assert _fresh_recipe(recipe).private is True


def test_someone_a_private_recipe_is_shared_with_cannot_change_who_it_is_shared_with(u1_s1, u2_s1, g1_s1, space_1):
    recipe = _private_recipe_shared_with(space_1, u1_s1, u2_s1)

    assert u2_s1.patch(reverse(DETAIL_URL, args=[recipe.id]), {'shared': []}, content_type='application/json').status_code == 200

    assert _shared_ids(recipe) == {auth.get_user(u2_s1).id}


def test_the_owner_of_a_private_recipe_can_still_make_it_public_and_delete_it(u1_s1, u2_s1, space_1):
    recipe = _private_recipe_shared_with(space_1, u1_s1, u2_s1)

    assert u1_s1.patch(reverse(DETAIL_URL, args=[recipe.id]), {'private': False}, content_type='application/json').status_code == 200
    assert _fresh_recipe(recipe).private is False
    assert u1_s1.delete(reverse(DETAIL_URL, args=[recipe.id])).status_code == 204


def test_someone_a_private_recipe_is_shared_with_can_still_edit_it(u1_s1, u2_s1, space_1):
    recipe = _private_recipe_shared_with(space_1, u1_s1, u2_s1)

    assert u2_s1.patch(reverse(DETAIL_URL, args=[recipe.id]), {'name': 'Renamed by sharee'}, content_type='application/json').status_code == 200

    assert _fresh_recipe(recipe).name == 'Renamed by sharee'
    assert u2_s1.get(reverse(DETAIL_URL, args=[recipe.id])).status_code == 200


# --- delete_external: take a recipe's file off its storage ---

def _stored_recipe(space, user, recipe, method='LOCAL', path='/tmp/recipe-file.txt'):
    with scopes_disabled():
        recipe.storage = Storage.objects.create(name='s', method=method, space=space, created_by=user)
        recipe.file_path = path
        recipe.file_uid = 'uid'
        recipe.save()
    return recipe


@pytest.mark.parametrize("client_name, status", [('a_u', 403), ('g1_s1', 403)])
def test_delete_external_is_for_users_only(request, client_name, status, u1_s1, space_1, recipe_1_s1):
    recipe = _stored_recipe(space_1, auth.get_user(u1_s1), recipe_1_s1)
    with mock.patch('cookbook.views.api.get_recipe_provider') as provider:
        r = request.getfixturevalue(client_name).patch(reverse('api:recipe-delete-external', args=[recipe.id]))

    assert r.status_code == status
    provider.return_value.delete_file.assert_not_called()
    with scopes_disabled():
        assert Recipe.objects.get(id=recipe.id).storage_id is not None


def test_delete_external_of_a_recipe_in_another_space_is_not_found(u1_s1, u1_s2, space_1, recipe_1_s1):
    recipe = _stored_recipe(space_1, auth.get_user(u1_s1), recipe_1_s1)
    with mock.patch('cookbook.views.api.get_recipe_provider') as provider:
        r = u1_s2.patch(reverse('api:recipe-delete-external', args=[recipe.id]))

    assert r.status_code == 404
    provider.return_value.delete_file.assert_not_called()


def test_delete_external_removes_the_file_and_forgets_where_it_was(u1_s1, space_1, recipe_1_s1, tmp_path):
    stored_file = tmp_path / 'recipe.txt'
    stored_file.write_text('x')
    recipe = _stored_recipe(space_1, auth.get_user(u1_s1), recipe_1_s1, path=str(stored_file))

    with override_settings(LOCAL_STORAGE_PATHS=[str(tmp_path)]):
        r = u1_s1.patch(reverse('api:recipe-delete-external', args=[recipe.id]))

    assert r.status_code == 200
    assert not stored_file.exists()
    with scopes_disabled():
        stored = Recipe.objects.get(id=recipe.id)
        assert (stored.storage, stored.file_path, stored.file_uid) == (None, '', '')


def test_delete_external_of_a_recipe_with_no_storage_changes_nothing(u1_s1, recipe_1_s1):
    with mock.patch('cookbook.views.api.get_recipe_provider') as provider:
        r = u1_s1.patch(reverse('api:recipe-delete-external', args=[recipe_1_s1.id]))

    assert r.status_code == 200
    provider.assert_not_called()


def test_delete_external_of_a_local_file_outside_the_allowed_paths_answers_400_and_keeps_the_recipe(u1_s1, space_1, recipe_1_s1, tmp_path):
    outside = tmp_path / 'outside.txt'
    outside.write_text('x')
    recipe = _stored_recipe(space_1, auth.get_user(u1_s1), recipe_1_s1, path=str(outside))

    with override_settings(LOCAL_STORAGE_PATHS=[str(tmp_path / 'allowed')]):
        r = u1_s1.patch(reverse('api:recipe-delete-external', args=[recipe.id]))

    assert r.status_code == 400
    assert outside.exists()
    with scopes_disabled():
        assert Recipe.objects.get(id=recipe.id).storage_id is not None


def test_delete_external_of_a_remote_file_is_left_to_its_provider_whatever_the_path_looks_like(u1_s1, space_1, recipe_1_s1):
    recipe = _stored_recipe(space_1, auth.get_user(u1_s1), recipe_1_s1, method='DB', path='/Apps/cookbook/recipe.txt')

    with mock.patch('cookbook.views.api.get_recipe_provider') as provider:
        r = u1_s1.patch(reverse('api:recipe-delete-external', args=[recipe.id]))

    assert r.status_code == 200
    provider.return_value.delete_file.assert_called_once()
    with scopes_disabled():
        assert Recipe.objects.get(id=recipe.id).storage_id is None


def test_recipe_stats_do_not_count_a_private_recipe_of_someone_else(u1_s1, u2_s1, space_1):
    _batch_recipe(space_1, u1_s1)
    _batch_recipe(space_1, u2_s1, private=True)

    stats = _get_stats(u1_s1)

    assert stats['total'] == 1
    assert stats['private'] == 0


def test_recipe_stats_count_a_private_recipe_shared_with_the_caller(u1_s1, u2_s1, space_1):
    shared = _batch_recipe(space_1, u2_s1, private=True)
    with scopes_disabled():
        shared.shared.add(auth.get_user(u1_s1))

    assert _get_stats(u1_s1)['total'] == 1


def test_adding_a_recipe_to_the_shopping_list_is_refused_in_the_demo_space(u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1)
    with scopes_disabled():
        space_1.demo = True
        space_1.save()

    r = u1_s1.put(reverse('api:recipe-shopping', args=[recipe.id]), {'servings': 1}, content_type='application/json')

    assert r.status_code == 403


def test_a_user_a_private_recipe_is_shared_with_can_edit_it_but_only_its_owner_can_delete_it(u1_s1, u2_s1, space_1):
    recipe = _batch_recipe(space_1, u2_s1, private=True, name='shared recipe')
    with scopes_disabled():
        recipe.shared.add(auth.get_user(u1_s1))

    patched = u1_s1.patch(reverse(DETAIL_URL, args=[recipe.id]), {'name': 'renamed'}, content_type='application/json')
    deleted = u1_s1.delete(reverse(DETAIL_URL, args=[recipe.id]))

    assert patched.status_code == 200
    assert deleted.status_code in (403, 404)
    assert _fresh_recipe(recipe).name == 'renamed'
    assert u2_s1.delete(reverse(DETAIL_URL, args=[recipe.id])).status_code == 204


def test_a_user_a_recipe_is_not_shared_with_cannot_edit_a_private_recipe(u1_s1, u2_s1, space_1):
    recipe = _batch_recipe(space_1, u2_s1, private=True, name='not mine')

    patched = u1_s1.patch(reverse(DETAIL_URL, args=[recipe.id]), {'name': 'renamed'}, content_type='application/json')

    assert patched.status_code in (403, 404)
    assert _fresh_recipe(recipe).name == 'not mine'


def test_flat_leaves_out_a_private_recipe_of_someone_else(u1_s1, u2_s1, space_1):
    hidden = _batch_recipe(space_1, u2_s1, private=True)
    own = _batch_recipe(space_1, u1_s1)

    ids = [r['id'] for r in json.loads(u1_s1.get(reverse('api:recipe-flat')).content)]

    assert own.id in ids
    assert hidden.id not in ids


def test_the_recipe_list_never_gives_more_than_100_per_page(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        Recipe.objects.bulk_create([Recipe(name=f'bulk {i}', created_by=user, space=space_1, internal=True) for i in range(101)])

    capped = json.loads(u1_s1.get(reverse(LIST_URL), {'page_size': 1000}).content)
    default = json.loads(u1_s1.get(reverse(LIST_URL)).content)

    assert len(capped['results']) == 100
    assert capped['count'] >= 101
    assert capped['next'] is not None
    assert len(default['results']) == 25


def test_a_user_who_made_recipes_cannot_be_deleted(u1_s1, u2_s1, recipe_1_s1):
    from django.contrib.auth.models import User
    from django.db.models import ProtectedError
    maker = auth.get_user(u1_s1)
    bystander = auth.get_user(u2_s1)

    with scopes_disabled():
        with pytest.raises(ProtectedError):
            maker.delete()
        assert User.objects.filter(pk=maker.pk).exists()
        assert Recipe.objects.filter(pk=recipe_1_s1.pk).exists()

        bystander.delete()  # a user without recipes can go
        assert not User.objects.filter(pk=bystander.pk).exists()


def test_a_recipe_that_fails_to_save_part_way_leaves_nothing_behind(u1_s1, space_1):
    real_save = Ingredient.save
    saved = []

    def fail_on_the_second_ingredient(self, *args, **kwargs):
        if saved:
            raise RuntimeError('the database went away')
        saved.append(self)
        return real_save(self, *args, **kwargs)

    recipe_data = {
        'name': 'Half saved recipe',
        'steps': [{'instruction': 'Mix', 'ingredients': [
            {'food': {'name': 'half saved food one'}, 'unit': {'name': 'gram'}, 'amount': 1},
            {'food': {'name': 'half saved food two'}, 'unit': {'name': 'gram'}, 'amount': 2},
        ]}],
    }
    u1_s1.raise_request_exception = False
    with scopes_disabled():
        before = (Recipe.objects.count(), Step.objects.count(), Ingredient.objects.count())

    with mock.patch.object(Ingredient, 'save', fail_on_the_second_ingredient):
        r = u1_s1.post(reverse(LIST_URL), recipe_data, content_type='application/json')

    assert r.status_code == 500
    with scopes_disabled():
        assert (Recipe.objects.count(), Step.objects.count(), Ingredient.objects.count()) == before
        assert not Recipe.objects.filter(name='Half saved recipe').exists()


def test_batch_update_that_is_refused_part_way_changes_nothing(u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1, working_time=5)
    with scopes_disabled():
        keyword = Keyword.objects.create(name='batch atomic keyword', space=space_1)

    r = _batch(u1_s1, [recipe], keywords_add=[keyword.id], working_time=50, book_add=987654321)

    assert r.status_code == 400
    with scopes_disabled():
        assert not Recipe.objects.get(id=recipe.id).keywords.filter(id=keyword.id).exists()
    assert _fresh_recipe(recipe).working_time == 5


def test_batch_update_that_fails_part_way_changes_nothing(u1_s1, space_1):
    recipe = _batch_recipe(space_1, u1_s1, working_time=5)
    with scopes_disabled():
        keyword = Keyword.objects.create(name='batch crash keyword', space=space_1)
    u1_s1.raise_request_exception = False

    with mock.patch('cookbook.views.api.users_in_space', side_effect=RuntimeError('the database went away')):
        r = _batch(u1_s1, [recipe], keywords_add=[keyword.id], working_time=50, shared_add=[auth.get_user(u1_s1).id])

    assert r.status_code == 500
    with scopes_disabled():
        assert not Recipe.objects.get(id=recipe.id).keywords.filter(id=keyword.id).exists()
    assert _fresh_recipe(recipe).working_time == 5


@pytest.mark.parametrize('action', ['protecting', 'cascading', 'nulling'])
def test_the_delete_lists_of_a_private_recipe_are_empty_for_another_member(action, u1_s1, u2_s1, space_1):
    with scopes_disabled():
        owner = auth.get_user(u1_s1)
        private = RecipeFactory(space=space_1, created_by=owner, private=True, steps__count=2)

    mine = json.loads(u1_s1.get(reverse(f'api:recipe-{action}', args=[private.id]) + '?cache=false').content)
    theirs = json.loads(u2_s1.get(reverse(f'api:recipe-{action}', args=[private.id]) + '?cache=false').content)

    if action == 'cascading':
        assert mine['count'] > 0  # the owner is shown the steps and ingredients, so the other member's empty answer is the privacy rule
    assert theirs['count'] == 0


def test_a_recipe_sent_back_with_the_properties_of_its_ingredient_foods_is_saved(u1_s1, space_1):
    """the foods of the ingredients come back with their properties, so a client that sends the recipe back carries them"""
    from cookbook.models import Property, PropertyType

    with scopes_disabled():
        unit = Unit.objects.create(name='gram', base_unit='g', space=space_1)
        prop_type = PropertyType.objects.create(name='Calories', unit='kcal', space=space_1)
        food = Food.objects.create(name='Food with a property', space=space_1, properties_food_amount=100, properties_food_unit=unit)
        food_property = Property.objects.create(property_type=prop_type, property_amount=50, space=space_1)
        food.properties.add(food_property)
    sent = {'id': food.id, 'name': food.name, 'properties': [{'id': food_property.id, 'property_type': {'id': prop_type.id, 'name': prop_type.name}, 'property_amount': 50}]}

    r = u1_s1.post(reverse(LIST_URL), {'name': 'sent back', 'steps': [{'instruction': 'Mix', 'ingredients': [{'food': sent, 'unit': {'name': 'gram'}, 'amount': 100}]}]},
                   content_type='application/json')

    assert r.status_code == 201


def test_a_recipe_sent_back_with_the_substitutes_of_its_ingredient_foods_is_saved(u1_s1, space_1):
    with scopes_disabled():
        unit = Unit.objects.create(name='gram', base_unit='g', space=space_1)
        food = Food.objects.create(name='Food with a substitute', space=space_1, properties_food_unit=unit)
        other = Food.objects.create(name='Its substitute', space=space_1)
        food.substitute.add(other)
    sent = {'id': food.id, 'name': food.name, 'substitute': [{'id': other.id, 'name': other.name}]}

    r = u1_s1.post(reverse(LIST_URL), {'name': 'sent back with substitutes', 'steps': [{'instruction': 'Mix', 'ingredients': [{'food': sent, 'unit': {'name': 'gram'}, 'amount': 100}]}]},
                   content_type='application/json')

    assert r.status_code == 201


@pytest.mark.parametrize('query', [
    'sort_order=bogus', 'sort_order=NAME', 'sort_order=recent', 'num_recent=abc',
    'working_time_gte=abc', 'working_time_lte=abc', 'waiting_time_gte=abc', 'waiting_time_lte=abc',
    'servings_gte=abc', 'servings_lte=abc', 'total_time_gte=abc', 'total_time_lte=abc',
    'timescooked=abc', 'rating=abc', 'createdon=abc', 'viewedon_gte=abc', 'cookedon_gte=abc', 'plannedon_gte=abc',
])
def test_a_malformed_search_param_is_a_400_never_a_500(query, u1_s1, recipe_1_s1):
    u1_s1.raise_request_exception = False

    r = u1_s1.get(f'{reverse(LIST_URL)}?{query}')

    assert r.status_code < 500


def test_an_unknown_sort_key_is_a_400(u1_s1, recipe_1_s1):
    r = u1_s1.get(f'{reverse(LIST_URL)}?sort_order=bogus')

    assert r.status_code == 400


def test_a_sort_key_in_capitals_sorts_like_its_lowercase(u1_s1, recipe_1_s1):
    r = u1_s1.get(f'{reverse(LIST_URL)}?sort_order=NAME')

    assert r.status_code == 200


def test_flat_lists_a_recipe_shared_with_several_users_once(u1_s1, u2_s1, g1_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        recipe_1_s1.shared.add(auth.get_user(u2_s1), auth.get_user(g1_s1))

    r = u1_s1.get(reverse('api:recipe-flat'))

    ids = [row['id'] for row in json.loads(r.content)]
    assert ids.count(recipe_1_s1.id) == 1


@pytest.mark.parametrize('key', ['TIMES_COOKED', '-TIMES_COOKED', 'SCORE', 'LASTVIEWED', '-LASTVIEWED', 'FAVORITE', 'NEW_RECIPE', 'RATING', 'LASTCOOKED', 'Name', 'RANDOM', '-RANDOM', 'Random'])
def test_every_sort_key_works_in_capitals_too(key, u1_s1, recipe_1_s1):
    u1_s1.raise_request_exception = False

    r = u1_s1.get(f'{reverse(LIST_URL)}?sort_order={key}')

    assert r.status_code == 200


@pytest.mark.parametrize('query', [
    'num_recent=abc', 'working_time_gte=abc', 'working_time_lte=abc', 'waiting_time_gte=abc', 'waiting_time_lte=abc',
    'servings_gte=abc', 'servings_lte=abc', 'total_time_gte=abc', 'total_time_lte=abc', 'rating=abc', 'createdon=abc',
    'viewedon_gte=abc', 'cookedon_gte=abc', 'plannedon_gte=abc', 'sort_order=recent',
])
def test_a_malformed_search_param_answers_exactly_400(query, u1_s1, recipe_1_s1):
    r = u1_s1.get(f'{reverse(LIST_URL)}?{query}')

    assert r.status_code == 400


def test_a_member_of_the_space_with_a_bad_share_link_reads_the_recipe_by_normal_access(recipe_1_s1, u1_s1):
    import uuid
    assert u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + f'?share={uuid.uuid4()}').status_code == 200
    assert u1_s1.get(reverse(DETAIL_URL, args=[recipe_1_s1.pk]) + '?share=invalid-uuid').status_code == 200


def test_batch_update_shared_set_with_only_foreign_users_keeps_the_existing_shares(u1_s1, u2_s1, u1_s2, space_1):
    recipe = _batch_recipe(space_1, u1_s1)
    member = auth.get_user(u2_s1)
    with scopes_disabled():
        recipe.shared.add(member)

    assert _batch(u1_s1, [recipe], shared_set=[auth.get_user(u1_s2).id]).status_code == 200

    assert _shared_ids(recipe) == {member.id}


@pytest.mark.parametrize('name', ['api:recipe-batch-update', 'api:food-batch-update', 'api:userspace-batch-update'])
def test_batch_update_without_the_list_of_ids_answers_400(name, a1_s1, space_1):
    with scopes_disabled():
        space_1.created_by = auth.get_user(a1_s1)  # only the owner of the space may batch update its members
        space_1.save()
    a1_s1.raise_request_exception = False

    r = a1_s1.put(reverse(name), {}, content_type='application/json')

    assert r.status_code == 400


# ---------------------------------------------------------------------------------------------------------------------
# A nested object sent as a bare id (D49, c1195)
# ---------------------------------------------------------------------------------------------------------------------

def _patch_keywords(client, recipe, keywords):
    return client.patch(reverse(DETAIL_URL, args=[recipe.id]), {'keywords': keywords}, content_type='application/json')


def _recipe_keyword_ids(recipe):
    with scopes_disabled():
        return sorted(recipe.keywords.values_list('id', flat=True))


def test_a_bare_keyword_id_that_does_not_exist_fails_the_save(u1_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        own = Keyword.objects.create(name='own', space=space_1)

    r = _patch_keywords(u1_s1, recipe_1_s1, [own.id, 987654321])

    assert r.status_code == 400
    assert json.loads(r.content) == {'keywords': 'This object does not exist in your space.'}
    assert _recipe_keyword_ids(recipe_1_s1) == []


def test_a_bare_keyword_id_of_another_space_fails_the_save(u1_s1, space_1, space_2, recipe_1_s1):
    with scopes_disabled():
        foreign = Keyword.objects.create(name='foreign', space=space_2)

    r = _patch_keywords(u1_s1, recipe_1_s1, [foreign.id])

    assert r.status_code == 400
    assert json.loads(r.content) == {'keywords': 'This object does not exist in your space.'}
    assert _recipe_keyword_ids(recipe_1_s1) == []


def test_bare_keyword_ids_of_the_own_space_are_saved(u1_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        a = Keyword.objects.create(name='a', space=space_1)
        b = Keyword.objects.create(name='b', space=space_1)

    r = _patch_keywords(u1_s1, recipe_1_s1, [a.id, b.id])

    assert r.status_code == 200
    assert _recipe_keyword_ids(recipe_1_s1) == sorted([a.id, b.id])


def test_a_keyword_sent_as_true_is_not_read_as_the_id_one(u1_s1, recipe_1_s1):
    r = _patch_keywords(u1_s1, recipe_1_s1, [True])

    assert r.status_code == 400
    assert _recipe_keyword_ids(recipe_1_s1) == []


def test_the_sent_data_is_not_changed_by_reading_bare_ids(space_1):
    from cookbook.serializer import RecipeSerializer

    with scopes_disabled():
        own = Keyword.objects.create(name='own', space=space_1)
    sent = {'keywords': [own.id, {'name': 'new'}]}

    with scopes_disabled():
        try:
            RecipeSerializer().to_internal_value(sent)
        except Exception:
            pass

    assert sent == {'keywords': [own.id, {'name': 'new'}]}


def test_a_bare_unit_id_inside_a_step_ingredient_is_saved(u1_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        unit = Unit.objects.create(name='cup', space=space_1)
    step = {'instruction': 'stir', 'ingredients': [{'food': {'name': 'flour'}, 'unit': unit.id, 'amount': 2, 'note': ''}]}

    r = u1_s1.patch(reverse(DETAIL_URL, args=[recipe_1_s1.id]), {'steps': [step]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert list(Ingredient.objects.filter(step__recipe=recipe_1_s1).values_list('unit_id', flat=True)) == [unit.id]


def test_a_unit_sent_as_true_is_not_read_as_the_id_one(u1_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        Unit.objects.filter(pk=1).delete()
        Unit.objects.create(pk=1, name='one', space=space_1)
    step = {'instruction': 'stir', 'ingredients': [{'food': {'name': 'flour'}, 'unit': True, 'amount': 2, 'note': ''}]}

    r = u1_s1.patch(reverse(DETAIL_URL, args=[recipe_1_s1.id]), {'steps': [step]}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Ingredient.objects.filter(step__recipe=recipe_1_s1, unit_id=1).exists()
