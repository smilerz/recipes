import json
from datetime import datetime, time, timedelta
from datetime import timezone as dt_timezone
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.utils import timezone

import pytest
from django.contrib import auth
from django.db import connection
from django.urls import reverse
from django_scopes import scope, scopes_disabled
from icalendar import Calendar
from oauth2_provider.models import AccessToken
from rest_framework.test import APIClient

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Household, Keyword, MealPlan, MealType, Recipe, ShoppingListRecipe, UserSpace
from cookbook.tests.factories import MealPlanFactory, MealTypeFactory, RecipeFactory

LIST_URL = 'api:mealplan-list'
DETAIL_URL = 'api:mealplan-detail'
ICAL_URL = 'api:mealplan-ical'

# NOTE: auto adding shopping list from meal plan is tested in test_shopping_recipe as tests are identical


@pytest.fixture()
def meal_type(space_1, u1_s1):
    return MealType.objects.get_or_create(name='test',
                                          space=space_1,
                                          created_by=auth.get_user(u1_s1))[0]


@pytest.fixture()
def obj_1(space_1, recipe_1_s1, meal_type, u1_s1):
    return MealPlan.objects.create(recipe=recipe_1_s1,
                                   space=space_1,
                                   meal_type=meal_type,
                                   from_date=timezone.now(),
                                   to_date=timezone.now(),
                                   created_by=auth.get_user(u1_s1))


@pytest.fixture
def obj_2(space_1, recipe_1_s1, meal_type, u1_s1):
    return MealPlan.objects.create(recipe=recipe_1_s1,
                                   space=space_1,
                                   meal_type=meal_type,
                                   from_date=timezone.now(),
                                   to_date=timezone.now(),
                                   created_by=auth.get_user(u1_s1))


@pytest.fixture
def obj_3(space_1, recipe_1_s1, meal_type, u1_s1):
    return MealPlan.objects.create(recipe=recipe_1_s1,
                                   space=space_1,
                                   meal_type=meal_type,
                                   from_date=timezone.now() - timedelta(days=30),
                                   # Same wall-clock "yesterday" the tests' date arguments use; now() - 24h lands on
                                   # today's local date for an hour around midnight on a DST-change day.
                                   to_date=timezone.localtime(timezone.now()) - timedelta(days=1),
                                   created_by=auth.get_user(u1_s1))


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(obj_1, obj_2, u1_s1, u1_s2, space_2):
    assert len(json.loads(u1_s1.get(
        reverse(LIST_URL)).content)['results']) == 2
    assert len(json.loads(u1_s2.get(
        reverse(LIST_URL)).content)['results']) == 0

    obj_1.space = space_2
    obj_1.save()

    assert len(json.loads(u1_s1.get(
        reverse(LIST_URL)).content)['results']) == 1
    assert len(json.loads(u1_s2.get(
        reverse(LIST_URL)).content)['results']) == 0


def test_list_filter_by_recipe(obj_1, u1_s1, space_1, meal_type):
    """?recipe=<id> returns only the entries of that recipe; repeated it returns the entries of any of them"""
    with scopes_disabled():
        other = RecipeFactory(space=space_1)
        third = RecipeFactory(space=space_1)
        MealPlan.objects.create(recipe=other, space=space_1, meal_type=meal_type, from_date=obj_1.from_date, to_date=obj_1.to_date,
                                created_by=obj_1.created_by, servings=1)
        MealPlan.objects.create(recipe=third, space=space_1, meal_type=meal_type, from_date=obj_1.from_date, to_date=obj_1.to_date,
                                created_by=obj_1.created_by, servings=1)

    def recipe_ids(query):
        return sorted(e['recipe']['id'] for e in json.loads(u1_s1.get(f'{reverse(LIST_URL)}?{query}').content)['results'])

    assert len(recipe_ids('')) == 3
    assert recipe_ids(f'recipe={obj_1.recipe_id}') == [obj_1.recipe_id]
    assert recipe_ids(f'recipe={other.id}&recipe={third.id}') == sorted([other.id, third.id])
    assert recipe_ids('recipe=0') == []


def test_partial_update_of_an_entry_on_the_shopping_list_without_servings(obj_1, u1_s1, space_1):
    """Changing only the note of an entry that is on the shopping list must not require (or reset) its servings"""
    from cookbook.models import ShoppingListRecipe
    with scopes_disabled():
        ShoppingListRecipe.objects.create(mealplan=obj_1, recipe=obj_1.recipe, servings=obj_1.servings, space=space_1, created_by=obj_1.created_by)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'note': 'for Daiquiri 11/26'}, content_type='application/json')

    assert r.status_code == 200
    assert json.loads(r.content)['note'] == 'for Daiquiri 11/26'


def _plan_on_the_shopping_list(obj_1, space_1):
    """A shopping list recipe for the meal plan with one entry per recipe ingredient plus one typed-in entry."""
    from cookbook.models import Ingredient, ShoppingListEntry
    with scopes_disabled():
        slr = ShoppingListRecipe.objects.create(mealplan=obj_1, recipe=obj_1.recipe, servings=obj_1.recipe.servings,
                                                space=space_1, created_by=obj_1.created_by)
        ingredient = Ingredient.objects.filter(step__recipe=obj_1.recipe, food__isnull=False, amount__gt=0).first()
        scaled = ShoppingListEntry.objects.create(list_recipe=slr, ingredient=ingredient, food=ingredient.food, unit=ingredient.unit,
                                                  amount=ingredient.amount, space=space_1, created_by=obj_1.created_by)
        typed_in = ShoppingListEntry.objects.create(list_recipe=slr, food=ingredient.food, amount=3, space=space_1, created_by=obj_1.created_by)
    return slr, ingredient, scaled, typed_in


def _amount(entry):
    with scopes_disabled():
        entry.refresh_from_db()
    return entry.amount


def test_changing_the_servings_of_a_plan_on_the_shopping_list_rescales_its_entries(obj_1, u1_s1, space_1):
    from decimal import Decimal
    slr, ingredient, scaled, typed_in = _plan_on_the_shopping_list(obj_1, space_1)
    servings = obj_1.recipe.servings * 2

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'servings': servings}, content_type='application/json')

    assert r.status_code == 200
    assert _amount(scaled) == ingredient.amount * 2
    assert _amount(typed_in) == Decimal(3)
    with scopes_disabled():
        slr.refresh_from_db()
        assert slr.servings == servings


def test_changing_the_servings_of_a_plan_to_the_same_value_leaves_its_entries_alone(obj_1, u1_s1, space_1):
    slr, ingredient, scaled, typed_in = _plan_on_the_shopping_list(obj_1, space_1)
    with scopes_disabled():
        scaled.amount = ingredient.amount + 1
        scaled.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'servings': obj_1.recipe.servings}, content_type='application/json')

    assert r.status_code == 200
    assert _amount(scaled) == ingredient.amount + 1


def test_changing_the_servings_of_a_plan_not_on_the_shopping_list_adds_nothing(obj_1, u1_s1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'servings': obj_1.recipe.servings * 2}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert not ShoppingListRecipe.objects.filter(mealplan=obj_1).exists()
        obj_1.refresh_from_db()
        assert obj_1.servings == obj_1.recipe.servings * 2


def _day(offset):
    return (timezone.localtime(timezone.now()) + timedelta(days=offset)).strftime('%Y-%m-%d')


def _planned_ids(client, query=''):
    r = client.get(f'{reverse(LIST_URL)}?{query}')
    assert r.status_code == 200
    return [row['id'] for row in json.loads(r.content)['results']]


def test_list_returns_the_plan_of_the_space(obj_1, u1_s1):
    assert _planned_ids(u1_s1) == [obj_1.id]


@pytest.mark.parametrize('query, listed', [
    ('meal_type={meal_type}', True),
    ('meal_type=0', False),
    ('from_date={tomorrow}', False),
    ('to_date={yesterday}', False),
    ('from_date={yesterday}&to_date={tomorrow}', True),
])
def test_list_filters_by_meal_type_and_by_dates(obj_1, u1_s1, query, listed):
    query = query.format(meal_type=obj_1.meal_type_id, tomorrow=_day(1), yesterday=_day(-1))
    assert (obj_1.id in _planned_ids(u1_s1, query)) is listed


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 404],
    ['u1_s1', 200],
    ['a1_s1', 404],
    ['g1_s2', 404],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_update(arg, request, obj_1):
    c = request.getfixturevalue(arg[0])
    r = c.patch(reverse(DETAIL_URL, args={obj_1.id}), {'title': 'new'},
                content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert response['title'] == 'new'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 201],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2, recipe_1_s1, meal_type):
    c = request.getfixturevalue(arg[0])
    r = c.post(reverse(LIST_URL), {
        'recipe': {
            'id': recipe_1_s1.id,
            'name': recipe_1_s1.name,
            'keywords': []
        },
        'meal_type': {
            'id': meal_type.id,
            'name': meal_type.name
        },
        'from_date': (timezone.localtime(timezone.now())).strftime("%Y-%m-%d"),
        'to_date': (timezone.localtime(timezone.now())).strftime("%Y-%m-%d"),
        'servings': 1,
        'title': 'test'
    },
               content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['title'] == 'test'
        r = c.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 200
        r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(reverse(DETAIL_URL, args={obj_1.id}))
    assert r.status_code == 404

    r = u1_s1.delete(reverse(DETAIL_URL, args={obj_1.id}))

    assert r.status_code == 204
    with scopes_disabled():
        assert MealPlan.objects.count() == 0


def test_addshopping_on_a_new_plan_adds_nothing_to_the_shopping_list(u1_s1, meal_type):
    space = meal_type.space
    with scope(space=space):
        recipe = RecipeFactory.create(space=space)
    r = u1_s1.post(reverse(LIST_URL), {
        'recipe': {
            'id': recipe.id,
            'name': recipe.name,
            'keywords': []
        },
        'meal_type': {
            'id': meal_type.id,
            'name': meal_type.name
        },
        'from_date': (timezone.localtime(timezone.now())).strftime("%Y-%m-%d"),
        'to_date': (timezone.localtime(timezone.now())).strftime("%Y-%m-%d"),
        'servings': 1,
        'title': 'test',
        'shared': [],
        'addshopping': True
    },
               content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        assert MealPlan.objects.count() == 1
    assert json.loads(u1_s1.get(reverse('api:shoppinglistentry-list')).content)['results'] == []


@pytest.mark.parametrize("arg", [
    ['', 2],
    ['?from_date={today}', 1],
    ['?to_date={yesterday}', 1],
    ['?from_date={tomorrow}&to_date={tomorrow}', 0],
])
def test_ical(arg, request, obj_1, obj_3, u1_s1):
    # filled in when the test runs, not when it is collected, so a run that crosses midnight still agrees with the fixtures
    today = timezone.localtime(timezone.now())
    days = {name: (today + timedelta(days=offset)).strftime('%Y-%m-%d') for name, offset in (('yesterday', -1), ('today', 0), ('tomorrow', 1))}
    r = u1_s1.get(f'{reverse(ICAL_URL)}{arg[0].format(**days)}')
    assert r.status_code == 200
    cal = Calendar.from_ical(r.getvalue().decode('UTF-8'))
    events = cal.walk('VEVENT')
    assert len(events) == arg[1]


@pytest.fixture
def dst_end_night():
    """22:58 UTC on 2026-10-25 is 23:58 in Berlin, but 24 hours earlier was still summer time, so
    "now - 24h" falls on the same local date as "now" instead of the previous one."""
    with timezone.override(ZoneInfo('Europe/Berlin')), \
            patch('django.utils.timezone.now', return_value=datetime(2026, 10, 25, 22, 58, 30, tzinfo=dt_timezone.utc)):
        yield


def test_ical_day_filters_on_dst_end_day(dst_end_night, obj_1, obj_3, u1_s1):
    local_now = timezone.localtime(timezone.now())
    today = local_now.strftime('%Y-%m-%d')
    yesterday = (local_now - timedelta(days=1)).strftime('%Y-%m-%d')

    def event_count(query):
        r = u1_s1.get(f'{reverse(ICAL_URL)}{query}')
        assert r.status_code == 200
        return len(Calendar.from_ical(r.getvalue().decode('UTF-8')).walk('VEVENT'))

    assert event_count(f'?from_date={today}') == 1
    assert event_count(f'?to_date={yesterday}') == 1


def test_ical_event(obj_1, u1_s1):
    r = u1_s1.get(f'{reverse(ICAL_URL)}')
    assert r.status_code == 200
    assert r['Content-Type'] == 'text/calendar'
    assert 'inline' in r['Content-Disposition']

    cal = Calendar.from_ical(r.getvalue().decode('UTF-8'))

    events = cal.walk('VEVENT')
    assert len(events) == 1

    event = events[0]
    # UID must be RFC 5545 compliant (format: identifier@domain)
    assert event['uid'] == f'mealplan-{obj_1.id}@tandoor.recipes'
    assert event['summary'] == f'{obj_1.meal_type.name}: {obj_1.recipe.name}'
    assert event['description'] == obj_1.note
    assert event.decoded('dtstart').date() == timezone.now().date()
    assert event.decoded('dtend').date() == timezone.now().date()


def test_ical_event_summary_of_a_plan_without_a_recipe_is_its_title(space_1, meal_type, u1_s1):
    with scopes_disabled():
        MealPlan.objects.create(
            recipe=None, title='Takeout', space=space_1, meal_type=meal_type,
            from_date=timezone.now(), to_date=timezone.now(), created_by=auth.get_user(u1_s1),
        )

    cal = Calendar.from_ical(u1_s1.get(reverse(ICAL_URL)).getvalue().decode('UTF-8'))
    assert [str(event['summary']) for event in cal.walk('VEVENT')] == [f'{meal_type.name}: Takeout']


def test_ical_event_timezone_aware(space_1, recipe_1_s1, u1_s1):
    """iCal events should have timezone-aware datetimes with correct time from from_date."""
    specific_time = timezone.now().replace(hour=14, minute=30, second=0, microsecond=0)
    with scopes_disabled():
        meal_type = MealType.objects.get_or_create(
            name='lunch', space=space_1, created_by=auth.get_user(u1_s1),
            defaults={'time': time(12, 0)}
        )[0]
        MealPlan.objects.create(
            recipe=recipe_1_s1, space=space_1, meal_type=meal_type,
            from_date=specific_time, to_date=specific_time,
            created_by=auth.get_user(u1_s1)
        )

    r = u1_s1.get(f'{reverse(ICAL_URL)}')
    cal = Calendar.from_ical(r.getvalue().decode('UTF-8'))
    events = cal.walk('VEVENT')
    assert len(events) == 1

    event = events[0]
    dtstart = event.decoded('dtstart')
    # Must be timezone-aware
    assert dtstart.tzinfo is not None
    # Time should come from from_date (14:30), not meal_type.time (12:00)
    assert dtstart.hour == 14
    assert dtstart.minute == 30


def test_ical_event_minimum_duration(space_1, recipe_1_s1, u1_s1):
    """iCal events with same from_date and to_date should have minimum 1-hour duration."""
    now = timezone.now().replace(second=0, microsecond=0)
    with scopes_disabled():
        meal_type = MealType.objects.get_or_create(
            name='test_dur', space=space_1, created_by=auth.get_user(u1_s1)
        )[0]
        MealPlan.objects.create(
            recipe=recipe_1_s1, space=space_1, meal_type=meal_type,
            from_date=now, to_date=now,
            created_by=auth.get_user(u1_s1)
        )

    r = u1_s1.get(f'{reverse(ICAL_URL)}')
    cal = Calendar.from_ical(r.getvalue().decode('UTF-8'))
    events = cal.walk('VEVENT')
    assert len(events) == 1

    event = events[0]
    dtstart = event.decoded('dtstart')
    dtend = event.decoded('dtend')
    duration = dtend - dtstart
    assert duration == timedelta(minutes=60)


def test_create_date_only_gets_noon_default(u1_s1, recipe_1_s1, meal_type):
    """Creating a meal plan with date-only string should default to noon local time."""
    r = u1_s1.post(reverse(LIST_URL), {
        'recipe': {'id': recipe_1_s1.id, 'name': recipe_1_s1.name, 'keywords': []},
        'meal_type': {'id': meal_type.id, 'name': meal_type.name},
        'from_date': '2026-06-15',
        'to_date': '2026-06-15',
        'servings': 1,
        'title': 'noon default test',
        'shared': []
    }, content_type='application/json')
    assert r.status_code == 201
    response = json.loads(r.content)
    with scopes_disabled():
        mp = MealPlan.objects.get(pk=response['id'])
    local_from = timezone.localtime(mp.from_date)
    local_to = timezone.localtime(mp.to_date)
    assert local_from.hour == 12
    assert local_from.minute == 0
    assert local_to.hour == 12
    assert local_to.minute == 0


def test_token_permissions(u1_s1, obj_1):
    user = auth.get_user(u1_s1)

    # Client with read write scope
    rw_client = APIClient()
    rw_token = AccessToken.objects.create(user=user, scope='read write', expires=timezone.now() + timedelta(days=1), token='rw_token')
    rw_client.credentials(HTTP_AUTHORIZATION=f'Bearer {rw_token.token}')

    # should be able to use normal endpoints
    assert rw_client.get(reverse(LIST_URL)).status_code == 200
    # should NOT be able to use ical endpoint (it requires 'mealplan' scope)
    assert rw_client.get(reverse(ICAL_URL)).status_code == 403

    # Client with mealplan scope
    mp_client = APIClient()
    mp_token = AccessToken.objects.create(user=user, scope='mealplan', expires=timezone.now() + timedelta(days=1), token='mp_token')
    mp_client.credentials(HTTP_AUTHORIZATION=f'Bearer {mp_token.token}')

    # should be able to use ical endpoint
    assert mp_client.get(reverse(ICAL_URL)).status_code == 200
    # should NOT be able to use normal endpoints
    assert mp_client.get(reverse(LIST_URL)).status_code == 403


def test_create_date_only_with_meal_type_time(u1_s1, recipe_1_s1, space_1):
    """Creating a meal plan with date-only string and meal type with time should use meal type time."""
    with scopes_disabled():
        dinner_type = MealType.objects.create(
            name='dinner_test', space=space_1,
            created_by=auth.get_user(u1_s1), time=time(17, 0)
        )
    r = u1_s1.post(reverse(LIST_URL), {
        'recipe': {'id': recipe_1_s1.id, 'name': recipe_1_s1.name, 'keywords': []},
        'meal_type': {'id': dinner_type.id, 'name': dinner_type.name},
        'from_date': '2026-06-15',
        'to_date': '2026-06-15',
        'servings': 1,
        'title': 'dinner time test',
        'shared': []
    }, content_type='application/json')
    assert r.status_code == 201
    response = json.loads(r.content)
    with scopes_disabled():
        mp = MealPlan.objects.get(pk=response['id'])
    local_from = timezone.localtime(mp.from_date)
    local_to = timezone.localtime(mp.to_date)
    assert local_from.hour == 17
    assert local_from.minute == 0
    assert local_to.hour == 17
    assert local_to.minute == 0


def test_create_explicit_time_preserved(u1_s1, recipe_1_s1, space_1):
    """Creating a meal plan with explicit datetime should preserve that time, ignoring meal type time."""
    with scopes_disabled():
        dinner_type = MealType.objects.create(
            name='dinner_explicit', space=space_1,
            created_by=auth.get_user(u1_s1), time=time(17, 0)
        )
    r = u1_s1.post(reverse(LIST_URL), {
        'recipe': {'id': recipe_1_s1.id, 'name': recipe_1_s1.name, 'keywords': []},
        'meal_type': {'id': dinner_type.id, 'name': dinner_type.name},
        'from_date': '2026-06-15T19:30:00Z',
        'to_date': '2026-06-15T19:30:00Z',
        'servings': 1,
        'title': 'explicit time test',
        'shared': []
    }, content_type='application/json')
    assert r.status_code == 201
    response = json.loads(r.content)
    with scopes_disabled():
        mp = MealPlan.objects.get(pk=response['id'])
    assert mp.from_date.hour == 19
    assert mp.from_date.minute == 30


def test_household_visibility(obj_1, u1_s1, u2_s1, space_1):
    """Household members should see each other's meal plans"""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    # user2 should not see user1's meal plan before sharing a household
    results = json.loads(u2_s1.get(reverse(LIST_URL)).content)['results']
    assert len(results) == 0

    # put both users in the same household
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)
        # .update() bypasses signals — manually invalidate household cache
        for us in UserSpace.objects.filter(space=space_1, household=household):
            invalidate_household_cache(us)

    # now user2 should see user1's meal plan
    results = json.loads(u2_s1.get(reverse(LIST_URL)).content)['results']
    assert len(results) == 1
    assert results[0]['id'] == obj_1.id


# ==================== Auto Plan Tests ====================
AUTO_PLAN_URL = 'api:auto-plan-list'


def _auto_plan_payload(meal_type, **overrides):
    now = timezone.now()
    payload = {
        'start_date': now.isoformat(),
        'end_date': (now + timedelta(days=2)).isoformat(),
        'meal_type_id': meal_type.id,
        'keywords': [],
        'servings': 1,
    }
    payload.update(overrides)
    return payload


@pytest.fixture()
def auto_plan_keywords(space_1):
    with scopes_disabled():
        kw_a = Keyword.objects.create(name='KW_A', space=space_1)
        kw_b = Keyword.objects.create(name='KW_B', space=space_1)
    return kw_a, kw_b


@pytest.fixture()
def auto_plan_recipes(space_1, u1_s1, auto_plan_keywords):
    kw_a, kw_b = auto_plan_keywords
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        r_a = Recipe.objects.create(name='Recipe A', space=space_1, created_by=user, internal=True)
        r_a.keywords.add(kw_a)
        r_b = Recipe.objects.create(name='Recipe B', space=space_1, created_by=user, internal=True)
        r_b.keywords.add(kw_b)
        r_ab = Recipe.objects.create(name='Recipe AB', space=space_1, created_by=user, internal=True)
        r_ab.keywords.add(kw_a, kw_b)
    return r_a, r_b, r_ab


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_auto_plan_permission(request, arg, meal_type, recipe_1_s1):
    c = request.getfixturevalue(arg[0])
    r = c.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type),
        content_type='application/json',
    )
    assert r.status_code == arg[1]
    with scopes_disabled():
        # a refused request plans nothing; an allowed one plans each of the three days
        assert MealPlan.objects.count() == (3 if arg[1] == 200 else 0)


@pytest.mark.parametrize('seed', [0.05, 0.5, 0.95])
def test_auto_plan_or_mode(u1_s1, meal_type, auto_plan_recipes, auto_plan_keywords, seed):
    # a recipe that matches both keywords must not be drawn twice; on Postgres, seeding random() makes a repeat reproducible
    # (SQLite cannot be seeded, so there the same assertion runs unseeded)
    if connection.vendor == 'postgresql':
        with connection.cursor() as cursor:
            cursor.execute('SELECT setseed(%s)', [seed])
    kw_a, kw_b = auto_plan_keywords
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, keywords=[kw_a.id, kw_b.id], keyword_mode='or'),
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        plans = MealPlan.objects.all()
        assert plans.count() == 3
        # three days take the three matching recipes once each
        assert sorted(plans.values_list('recipe_id', flat=True)) == sorted(r.id for r in auto_plan_recipes)


def test_auto_plan_and_mode(u1_s1, meal_type, auto_plan_recipes, auto_plan_keywords):
    """AND is the default mode - no need to pass keyword_mode."""
    kw_a, kw_b = auto_plan_keywords
    r_a, r_b, r_ab = auto_plan_recipes
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, keywords=[kw_a.id, kw_b.id]),
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        plans = MealPlan.objects.all()
        assert plans.count() == 3
        recipe_ids = set(plans.values_list('recipe_id', flat=True))
        assert recipe_ids == {r_ab.id}


@pytest.mark.parametrize('start, end', [
    ('2026-10-24T13:00:00Z', '2026-10-26T13:00:00Z'),  # spans the clocks going back (Europe/Berlin, 2026-10-25)
    ('2026-03-28T13:00:00Z', '2026-03-30T13:00:00Z'),  # spans the clocks going forward (2026-03-29)
], ids=['clocks-back', 'clocks-forward'])
def test_auto_plan_day_count_ignores_clock_changes(u1_s1, meal_type, recipe_1_s1, settings, start, end):
    """A range of exactly two days is three plans, also when it spans a daylight-saving change: the day
    count must not read the wall clock (which is an hour short across the autumn change and made the
    planner drop a day). Dates are explicit so the result never depends on today's date."""
    settings.TIME_ZONE = 'Europe/Berlin'
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, start_date=start, end_date=end),
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        assert MealPlan.objects.count() == 3


def test_auto_plan_invalid_keyword_mode(u1_s1, meal_type, recipe_1_s1, auto_plan_keywords):
    kw_a, kw_b = auto_plan_keywords
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, keywords=[kw_a.id], keyword_mode='xor'),
        content_type='application/json',
    )
    assert r.status_code == 400
    assert json.loads(r.content) == {'keyword_mode': ['"xor" is not a valid choice.']}
    with scopes_disabled():
        assert not MealPlan.objects.exists()


def test_auto_plan_no_keywords_returns_all(u1_s1, meal_type, recipe_1_s1, space_1):
    """Request with no keyword filters draws from all internal recipes."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        others = [Recipe.objects.create(name=f'Plain {i}', space=space_1, created_by=user, internal=True) for i in range(2)]
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type),
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        # three days, three recipes: each is planned once
        assert sorted(MealPlan.objects.values_list('recipe_id', flat=True)) == sorted([recipe_1_s1.id] + [o.id for o in others])


def test_auto_plan_empty_results_400(u1_s1, meal_type, space_1):
    with scopes_disabled():
        kw = Keyword.objects.create(name='Unused', space=space_1)
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, keywords=[kw.id]),
        content_type='application/json',
    )
    assert r.status_code == 400
    assert json.loads(r.content)['msg'] == 'No recipes found.'
    with scopes_disabled():
        assert not MealPlan.objects.exists()


def test_auto_plan_space_scoping(u1_s1, meal_type, space_2, u1_s2):
    user2 = auth.get_user(u1_s2)
    with scopes_disabled():
        kw = Keyword.objects.create(name='SpaceKW', space=space_2)
        r = Recipe.objects.create(name='Other Space Recipe', space=space_2, created_by=user2, internal=True)
        r.keywords.add(kw)
    resp = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, keywords=[kw.id]),
        content_type='application/json',
    )
    assert resp.status_code == 400
    assert resp.json()['msg'] == 'No recipes found.'
    with scopes_disabled():
        assert not MealPlan.objects.exists()


def test_auto_plan_internal_only(u1_s1, meal_type, space_1, auto_plan_keywords):
    kw_a, kw_b = auto_plan_keywords
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        r_ext = Recipe.objects.create(name='External', space=space_1, created_by=user, internal=False)
        r_ext.keywords.add(kw_a)
    resp = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, keywords=[kw_a.id]),
        content_type='application/json',
    )
    assert resp.status_code == 400
    assert resp.json()['msg'] == 'No recipes found.'
    with scopes_disabled():
        assert not MealPlan.objects.exists()


def test_auto_plan_ignores_meal_type_from_another_space(u1_s1, space_2, recipe_1_s1, meal_type):
    from cookbook.tests.factories import MealTypeFactory
    with scopes_disabled():
        foreign_meal_type = MealTypeFactory(space=space_2)

    r = u1_s1.post(reverse(AUTO_PLAN_URL), _auto_plan_payload(foreign_meal_type), content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not MealPlan.objects.filter(meal_type_id=foreign_meal_type.id).exists()


def test_auto_plan_ignores_shared_user_from_another_space(u1_s1, u2_s1, u1_s2, recipe_1_s1, meal_type):
    other = auth.get_user(u1_s2)
    member = auth.get_user(u2_s1)

    r = u1_s1.post(reverse(AUTO_PLAN_URL), _auto_plan_payload(meal_type, shared=[{'id': u.id, 'username': u.username} for u in (other, member)]), content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert not MealPlan.shared.through.objects.filter(user_id=other.id).exists()
        assert MealPlan.shared.through.objects.filter(user_id=member.id).exists()


# ==================== Private recipes ====================
def _plan_payload(recipe, meal_type):
    today = timezone.now().date().isoformat()
    return {'recipe': {'id': recipe.id, 'name': recipe.name}, 'meal_type': {'id': meal_type.id, 'name': meal_type.name},
            'from_date': today, 'to_date': today, 'servings': 1, 'title': ''}


@pytest.mark.parametrize('kind, expected', [('public', 201), ('own_private', 201), ('shared_private', 201), ('private_of_another_user', 400)])
def test_create_only_accepts_a_recipe_the_user_can_see(u1_s1, u2_s1, space_1, meal_type, kind, expected):
    user1, user2 = auth.get_user(u1_s1), auth.get_user(u2_s1)
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=user1 if kind == 'own_private' else user2, private=kind != 'public')
        if kind == 'shared_private':
            recipe.shared.add(user1)

    r = u1_s1.post(reverse(LIST_URL), _plan_payload(recipe, meal_type), content_type='application/json')

    assert r.status_code == expected
    if expected == 400:
        assert recipe.name not in r.content.decode()
        with scopes_disabled():
            assert not MealPlan.objects.filter(recipe=recipe).exists()


def test_update_still_works_when_the_recipe_is_no_longer_visible_but_unchanged(u1_s1, u2_s1, space_1, meal_type):
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), private=False)
        plan = MealPlan.objects.create(recipe=recipe, meal_type=meal_type, servings=1, space=space_1, created_by=auth.get_user(u1_s1),
                                       from_date=timezone.now(), to_date=timezone.now())
        recipe.private = True
        recipe.save()

    payload = _plan_payload(recipe, meal_type) | {'servings': 3}
    r = u1_s1.patch(reverse(DETAIL_URL, args=[plan.id]), payload, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        plan.refresh_from_db()
        assert (plan.servings, plan.recipe_id) == (3, recipe.id)


def test_create_cannot_smuggle_a_private_recipe_in_as_pk(u1_s1, u2_s1, space_1, meal_type):
    with scopes_disabled():
        public = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), private=False)
        secret = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), private=True)
    payload = _plan_payload(public, meal_type)
    payload['recipe']['pk'] = secret.id

    r = u1_s1.post(reverse(LIST_URL), payload, content_type='application/json')

    assert r.status_code == 400
    assert secret.name not in r.content.decode()
    with scopes_disabled():
        assert not MealPlan.objects.filter(recipe=secret).exists()


def test_update_cannot_swap_in_a_private_recipe_with_pk(u1_s1, u2_s1, space_1, meal_type):
    with scopes_disabled():
        public = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), private=False)
        secret = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), private=True)
        plan = MealPlan.objects.create(recipe=public, meal_type=meal_type, servings=1, space=space_1, created_by=auth.get_user(u1_s1),
                                       from_date=timezone.now(), to_date=timezone.now())
    payload = _plan_payload(public, meal_type)
    payload['recipe']['pk'] = secret.id

    r = u1_s1.patch(reverse(DETAIL_URL, args=[plan.id]), payload, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        plan.refresh_from_db()
        assert plan.recipe_id == public.id


@pytest.mark.parametrize('kind, expected', [('public', 200), ('own_private', 200), ('shared_private', 200), ('private_of_another_user', 400)])
def test_auto_plan_only_picks_recipes_the_user_can_see(u1_s1, u2_s1, space_1, meal_type, kind, expected):
    user1, user2 = auth.get_user(u1_s1), auth.get_user(u2_s1)
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=user1 if kind == 'own_private' else user2, private=kind != 'public', internal=True)
        if kind == 'shared_private':
            recipe.shared.add(user1)

    r = u1_s1.post(reverse(AUTO_PLAN_URL), _auto_plan_payload(meal_type), content_type='application/json')

    assert r.status_code == expected
    with scopes_disabled():
        assert MealPlan.objects.filter(recipe=recipe).exists() == (expected == 200)


# Regression coverage (not test-first): the meal plan list serializes the recipe, meal type and creator of every entry; this locks in
# what each row says about them and whether it is in the shopping list, so the page can be made cheaper without changing a value in it.
def test_list_rows_carry_their_recipe_keywords_meal_type_creator_and_shopping_state(obj_1, obj_2, u1_s1, space_1):
    with scopes_disabled():
        keyword = Keyword.add_root(name='mealplan list keyword', space=space_1)
        obj_1.recipe.keywords.add(keyword)
        ShoppingListRecipe.objects.create(mealplan=obj_1, recipe=obj_1.recipe, space=space_1, created_by=auth.get_user(u1_s1))

    r = u1_s1.get(reverse(LIST_URL), {'page_size': 50})
    rows = {row['id']: row for row in json.loads(r.content)['results']}

    assert rows[obj_1.id]['shopping'] is True
    assert rows[obj_2.id]['shopping'] is False
    for obj in (obj_1, obj_2):
        row = rows[obj.id]
        assert row['recipe']['id'] == obj.recipe_id
        assert row['recipe_name'] == obj.recipe.name
        assert row['meal_type_name'] == 'test'
        assert row['created_by'] == auth.get_user(u1_s1).id
    assert [k['label'] for k in rows[obj_1.id]['recipe']['keywords'] if 'mealplan list keyword' in k['label']] == ['mealplan list keyword']


READINESS_URL = 'api:mealplan-readiness'


def _household_of(user_client, space):
    from cookbook.tests.factories import HouseholdFactory
    with scopes_disabled():
        user_space = UserSpace.objects.get(user=auth.get_user(user_client), space=space)
        if user_space.household_id is None:
            user_space.household = HouseholdFactory(space=space)
            user_space.save()
        return user_space


def _stock(space, user_space, food):
    from cookbook.tests.factories import InventoryEntryFactory, InventoryLocationFactory
    with scopes_disabled():
        InventoryEntryFactory(space=space, food=food, inventory_location=InventoryLocationFactory(space=space, household=user_space.household), amount=1)
        invalidate_household_cache(user_space)


def _dish(space, user, name, foods, step_recipe=None):
    """A recipe whose one step uses these foods, planned for tomorrow."""
    from cookbook.models import Ingredient, Step
    with scopes_disabled():
        recipe = Recipe.objects.create(name=name, space=space, created_by=user)
        step = Step.objects.create(space=space, instruction='x', step_recipe=step_recipe)
        for food in foods:
            step.ingredients.add(Ingredient.objects.create(food=food, amount=1, space=space))
        recipe.steps.add(step)
        meal_type = MealType.objects.get_or_create(name='readiness', space=space, created_by=user)[0]
        plan = MealPlan.objects.create(recipe=recipe, space=space, meal_type=meal_type, from_date=timezone.now() + timedelta(days=1),
                                       to_date=timezone.now() + timedelta(days=1), created_by=user)
    return recipe, plan


def _readiness(client):
    r = client.get(reverse(READINESS_URL))
    assert r.status_code == 200
    body = json.loads(r.content)
    return {p['id']: p['missing_foods'] for p in body['plans']}, set(body['prepared_recipe_ids'])


def test_readiness_names_the_foods_a_dish_is_missing(u1_s1, space_1):
    from cookbook.tests.factories import FoodFactory
    user_space = _household_of(u1_s1, space_1)
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        stocked, absent_b, absent_a = (FoodFactory(name=n, space=space_1) for n in ('rd stocked', 'rd zucchini', 'rd anchovy'))
    _stock(space_1, user_space, stocked)
    _, plan = _dish(space_1, user, 'readiness dish', [stocked, absent_b, absent_a])

    missing, prepared = _readiness(u1_s1)

    assert missing[plan.id] == ['rd anchovy', 'rd zucchini']
    assert prepared == set()


def test_readiness_follows_the_rules_of_the_can_make_now_badge(u1_s1, space_1):
    from cookbook.tests.factories import FoodFactory
    user_space = _household_of(u1_s1, space_1)
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(name='rd shallot', space=space_1)
        stocked_substitute = FoodFactory(name='rd onion', space=space_1)
        food.substitute.add(stocked_substitute)
        ignored = FoodFactory(name='rd water', space=space_1, ignore_shopping=True)
    _stock(space_1, user_space, stocked_substitute)
    _, plan = _dish(space_1, user, 'readiness rules dish', [food, ignored])

    missing, _ = _readiness(u1_s1)

    assert missing[plan.id] == []


def test_readiness_leaves_out_a_food_a_recipe_makes_and_marks_the_recipe_prepared_when_that_food_is_on_hand(u1_s1, space_1):
    from cookbook.tests.factories import FoodFactory
    user_space = _household_of(u1_s1, space_1)
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        sub_recipe = Recipe.objects.create(name='rd stock recipe', space=space_1, created_by=user)
        made = FoodFactory(name='rd stock', space=space_1, recipe=sub_recipe)
    _, plan = _dish(space_1, user, 'readiness prep dish', [made], step_recipe=sub_recipe)

    missing, prepared = _readiness(u1_s1)
    assert missing[plan.id] == []
    assert sub_recipe.id not in prepared

    _stock(space_1, user_space, made)
    missing, prepared = _readiness(u1_s1)
    assert missing[plan.id] == []
    assert sub_recipe.id in prepared


def test_readiness_is_limited_to_the_users_own_space_and_needs_a_login(u1_s1, u1_s2, a_u, space_1):
    from cookbook.tests.factories import FoodFactory
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(name='rd lonely', space=space_1)
    _, plan = _dish(space_1, auth.get_user(u1_s1), 'readiness private dish', [food])

    assert plan.id in _readiness(u1_s1)[0]
    assert plan.id not in _readiness(u1_s2)[0]
    assert a_u.get(reverse(READINESS_URL)).status_code == 403


def test_readiness_does_not_call_a_sub_recipe_prepared_when_its_food_can_only_be_made(u1_s1, space_1):
    """A food that can be made from what is on hand is not stock: its sub-recipe still has to be planned."""
    from cookbook.tests.factories import FoodFactory
    user_space = _household_of(u1_s1, space_1)
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        ingredient_food = FoodFactory(name='rd syrup sugar', space=space_1)
    _stock(space_1, user_space, ingredient_food)
    sub_recipe, _ = _dish(space_1, user, 'rd syrup recipe', [ingredient_food])
    with scopes_disabled():
        made = FoodFactory(name='rd syrup', space=space_1, recipe=sub_recipe)
    _, plan = _dish(space_1, user, 'readiness makeable dish', [made], step_recipe=sub_recipe)

    missing, prepared = _readiness(u1_s1)

    assert missing[plan.id] == []
    assert sub_recipe.id not in prepared


def test_readiness_gives_the_ids_of_the_missing_foods_in_the_order_of_their_names(u1_s1, space_1):
    """The warning acts on the foods (add them to the list, mark them on hand), so it needs their ids beside the names."""
    from cookbook.tests.factories import FoodFactory
    user = auth.get_user(u1_s1)
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        zucchini, anchovy = (FoodFactory(name=n, space=space_1) for n in ('rd zucchini ids', 'rd anchovy ids'))
    _, plan = _dish(space_1, user, 'readiness ids dish', [zucchini, anchovy])

    body = json.loads(u1_s1.get(reverse(READINESS_URL)).content)
    entry = next(p for p in body['plans'] if p['id'] == plan.id)

    assert entry['missing_foods'] == ['rd anchovy ids', 'rd zucchini ids']
    assert entry['missing_food_ids'] == [anchovy.id, zucchini.id]


def _related(client):
    r = client.get(reverse(READINESS_URL))
    assert r.status_code == 200
    return {p['id']: {sub['id']: sub['name'] for sub in p['related_recipes']} for p in json.loads(r.content)['plans']}


def test_readiness_lists_the_sub_recipes_of_each_dish(u1_s1, space_1):
    """The warning needs each dish's sub-recipes (a step's recipe, a food's recipe); they come with the readiness, not one request per dish."""
    from cookbook.tests.factories import FoodFactory
    user = auth.get_user(u1_s1)
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        step_sub = Recipe.objects.create(name='rd related step sub', space=space_1, created_by=user)
        food_sub = Recipe.objects.create(name='rd related food sub', space=space_1, created_by=user)
        made = FoodFactory(name='rd related made', space=space_1, recipe=food_sub)
    _, with_subs = _dish(space_1, user, 'rd related dish', [made], step_recipe=step_sub)
    _, plain = _dish(space_1, user, 'rd related plain dish', [])

    related = _related(u1_s1)

    assert related[with_subs.id] == {step_sub.id: 'rd related step sub', food_sub.id: 'rd related food sub'}
    assert related[plain.id] == {}


def test_readiness_does_not_list_a_private_sub_recipe_the_user_cannot_see(u1_s1, u2_s1, space_1):
    user = auth.get_user(u1_s1)
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        hidden = Recipe.objects.create(name='rd related hidden', space=space_1, created_by=auth.get_user(u2_s1), private=True)
        mine = Recipe.objects.create(name='rd related mine', space=space_1, created_by=user, private=True)
        shown = Recipe.objects.create(name='rd related shown', space=space_1, created_by=auth.get_user(u2_s1))
    _, plan = _dish(space_1, user, 'rd related private dish', [], step_recipe=hidden)
    with scopes_disabled():
        from cookbook.models import Step
        for sub in (mine, shown):
            plan.recipe.steps.add(Step.objects.create(space=space_1, instruction='x', step_recipe=sub))

    assert set(_related(u1_s1)[plan.id].values()) == {'rd related mine', 'rd related shown'}


def test_readiness_lists_a_private_sub_recipe_shared_with_the_user(u1_s1, u2_s1, space_1):
    user = auth.get_user(u1_s1)
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        shared_with_me = Recipe.objects.create(name='rd related shared with me', space=space_1, created_by=auth.get_user(u2_s1), private=True)
        shared_with_me.shared.add(user)
    _, plan = _dish(space_1, user, 'rd related shared dish', [], step_recipe=shared_with_me)

    assert set(_related(u1_s1)[plan.id].values()) == {'rd related shared with me'}


def test_readiness_lists_the_same_sub_recipes_as_the_related_endpoint(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        sub = Recipe.objects.create(name='rd related parity sub', space=space_1, created_by=user)
    recipe, plan = _dish(space_1, user, 'rd related parity dish', [], step_recipe=sub)

    from_endpoint = json.loads(u1_s1.get(reverse('api:recipe-related', args=[recipe.id])).content)

    assert _related(u1_s1)[plan.id] == {r['id']: r['name'] for r in from_endpoint}


def test_readiness_lists_the_sub_recipes_in_the_order_of_the_related_endpoint(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        subs = [Recipe.objects.create(name=name, space=space_1, created_by=user) for name in ('rd order Banana', 'rd order apple', 'rd order Cherry')]
    recipe, plan = _dish(space_1, user, 'rd order dish', [])
    with scopes_disabled():
        from cookbook.models import Step
        for sub in subs:
            recipe.steps.add(Step.objects.create(space=space_1, instruction='x', step_recipe=sub))

    from_endpoint = [r['id'] for r in json.loads(u1_s1.get(reverse('api:recipe-related', args=[recipe.id])).content)]
    body = json.loads(u1_s1.get(reverse(READINESS_URL)).content)

    assert [r['id'] for r in next(p for p in body['plans'] if p['id'] == plan.id)['related_recipes']] == from_endpoint


@pytest.mark.parametrize('value', [True, 'true', 'false', None], ids=['true', 'string-true', 'string-false', 'null'])
def test_auto_plan_never_adds_to_the_shopping_list(u1_s1, meal_type, recipe_1_s1, value):
    """The silent add to shopping is gone: whatever an old client sends for addshopping, the plans are made and nothing is added."""
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, addshopping=value),
        content_type='application/json',
    )
    assert r.status_code == 200
    with scopes_disabled():
        assert MealPlan.objects.count() == 3
    assert json.loads(u1_s1.get(reverse('api:shoppinglistentry-list')).content)['results'] == []


def test_auto_plan_does_not_require_addshopping(u1_s1, meal_type, recipe_1_s1):
    r = u1_s1.post(reverse(AUTO_PLAN_URL), _auto_plan_payload(meal_type), content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        assert MealPlan.objects.count() == 3


def test_ical_export_declares_calendar_version_2_0(space_1, u1_s1):
    with scopes_disabled():
        MealPlanFactory.create(space=space_1, created_by=auth.get_user(u1_s1))
    response = u1_s1.get(reverse('api:mealplan-ical'))
    assert response.status_code == 200
    lines = response.content.decode().splitlines()
    assert 'VERSION:2.0' in lines


def test_auto_plan_sets_meal_type_time_on_each_meal_plan(space_1, u1_s1):
    with scopes_disabled():
        user = auth.get_user(u1_s1)
        meal_type = MealTypeFactory.create(space=space_1, created_by=user, time=time(18, 0))
        RecipeFactory.create(space=space_1, internal=True, created_by=user)
    tz = timezone.get_current_timezone()
    start = datetime(2026, 6, 1, 0, 0, tzinfo=tz)
    end = datetime(2026, 6, 2, 0, 0, tzinfo=tz)
    response = u1_s1.post(
        reverse('api:auto-plan-list'),
        json.dumps({
            'start_date': start.isoformat(), 'end_date': end.isoformat(), 'meal_type_id': meal_type.id,
            'servings': 1, 'keywords': [], 'keyword_mode': 'and',
        }),
        content_type='application/json',
    )
    assert response.status_code == 200, response.content
    with scopes_disabled():
        plans = list(MealPlan.objects.filter(space=space_1, meal_type=meal_type))
    assert len(plans) == 2
    for plan in plans:
        assert timezone.localtime(plan.from_date).time() == time(18, 0)


@pytest.mark.parametrize("client_name", ['g1_s1', 'u2_s1', 'u1_s1'])
def test_a_meal_plan_does_not_rewrite_the_meal_type_it_names(client_name, request, recipe_1_s1, meal_type):
    """The meal type of a meal plan is picked by its id; the other fields sent with it are not written to the meal type (R2-PLAN-1)."""
    c = request.getfixturevalue(client_name)
    before = (meal_type.name, meal_type.order, meal_type.color)

    r = c.post(reverse(LIST_URL), {
        'recipe': {'id': recipe_1_s1.id, 'name': recipe_1_s1.name, 'keywords': []},
        'meal_type': {'id': meal_type.id, 'name': 'renamed by a meal plan', 'order': before[1] + 7, 'color': '#123456'},
        'from_date': timezone.localtime(timezone.now()).strftime("%Y-%m-%d"),
        'to_date': timezone.localtime(timezone.now()).strftime("%Y-%m-%d"),
        'servings': 1,
        'title': 'plan',
        'shared': [],
    }, content_type='application/json')

    assert r.status_code == 201
    assert json.loads(r.content)['meal_type']['id'] == meal_type.id
    meal_type.refresh_from_db()
    assert (meal_type.name, meal_type.order, meal_type.color) == before


def _plan_body(recipe, meal_type_payload):
    today = timezone.localtime(timezone.now()).strftime("%Y-%m-%d")
    return {'recipe': {'id': recipe.id, 'name': recipe.name, 'keywords': []}, 'meal_type': meal_type_payload,
            'from_date': today, 'to_date': today, 'servings': 1, 'title': 'plan', 'shared': []}


@pytest.mark.parametrize("payload", [{'name': 'a brand new type'}, {'id': 987654, 'name': 'no such type'}])
def test_a_meal_plan_needs_an_existing_meal_type(payload, u1_s1, recipe_1_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), _plan_body(recipe_1_s1, payload), content_type='application/json')

    assert r.status_code == 400
    assert 'meal_type' in json.loads(r.content)
    with scopes_disabled():
        assert not MealType.objects.filter(space=space_1, name=payload['name']).exists()
        assert not MealPlan.objects.filter(space=space_1, title='plan').exists()


def test_a_meal_plan_cannot_name_a_meal_type_of_another_space(u1_s1, recipe_1_s1, space_2, u1_s2):
    with scopes_disabled():
        foreign = MealType.objects.create(name='theirs', space=space_2, created_by=auth.get_user(u1_s2))

    r = u1_s1.post(reverse(LIST_URL), _plan_body(recipe_1_s1, {'id': foreign.id, 'name': foreign.name}), content_type='application/json')

    assert r.status_code == 400
    assert 'meal_type' in json.loads(r.content)


def test_a_meal_plan_can_be_moved_to_another_existing_meal_type(u1_s1, obj_1, space_1):
    with scopes_disabled():
        other = MealType.objects.create(name='other', space=space_1, created_by=obj_1.created_by)

    r = u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'meal_type': {'id': other.id, 'name': 'other'}}, content_type='application/json')

    assert r.status_code == 200
    obj_1.refresh_from_db()
    assert obj_1.meal_type_id == other.id


def _put_in_households(space, *groups):
    """Each group is a list of clients that share one household; clients in different groups are in different households."""
    with scopes_disabled():
        for index, group in enumerate(groups):
            household = Household.objects.create(name=f'household {index}', space=space)
            for client in group:
                UserSpace.objects.filter(user=auth.get_user(client), space=space).update(household=household)
        for user_space in UserSpace.objects.filter(space=space):
            invalidate_household_cache(user_space)


def test_a_household_member_can_change_and_delete_the_plan_of_another_member(obj_1, u1_s1, u2_s1, space_1):
    _put_in_households(space_1, [u1_s1, u2_s1])

    r = u2_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'title': 'by the housemate'}, content_type='application/json')

    assert r.status_code == 200
    obj_1.refresh_from_db()
    assert obj_1.title == 'by the housemate'
    assert u2_s1.delete(reverse(DETAIL_URL, args=[obj_1.id])).status_code == 204
    with scopes_disabled():
        assert not MealPlan.objects.filter(pk=obj_1.pk).exists()


def test_a_user_of_another_household_cannot_change_or_delete_the_plan(obj_1, u1_s1, u2_s1, space_1):
    _put_in_households(space_1, [u1_s1], [u2_s1])

    assert u2_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'title': 'not theirs'}, content_type='application/json').status_code == 404
    assert u2_s1.delete(reverse(DETAIL_URL, args=[obj_1.id])).status_code == 404
    obj_1.refresh_from_db()
    assert obj_1.title == ''


def _ical_summaries(client):
    r = client.get(reverse(ICAL_URL))
    assert r.status_code == 200
    return sorted(str(event.get('summary')) for event in Calendar.from_ical(r.getvalue().decode('UTF-8')).walk('VEVENT'))


def test_the_ical_feed_leaves_out_the_plans_of_other_users(obj_1, u1_s1, u2_s1, u1_s2, space_1, space_2, recipe_1_s1):
    with scopes_disabled():
        elsewhere_type = MealType.objects.create(name='elsewhere', space=space_2, created_by=auth.get_user(u1_s2))
        MealPlan.objects.create(space=space_2, meal_type=elsewhere_type, title='in another space', from_date=timezone.now(), to_date=timezone.now(), created_by=auth.get_user(u1_s2))
        MealPlan.objects.create(space=space_1, meal_type=obj_1.meal_type, title='of another user', from_date=timezone.now(), to_date=timezone.now(), created_by=auth.get_user(u2_s1))

    summaries = _ical_summaries(u1_s1)
    assert len(summaries) == 1
    assert obj_1.recipe.name in summaries[0]


def test_a_plan_that_is_still_running_is_listed_for_a_window_that_starts_inside_it(u1_s1, space_1, recipe_1_s1, meal_type):
    with scopes_disabled():
        running = MealPlan.objects.create(recipe=recipe_1_s1, space=space_1, meal_type=meal_type, from_date=timezone.now() - timedelta(days=5),
                                          to_date=timezone.now() + timedelta(days=5), created_by=auth.get_user(u1_s1))

    assert running.id in _planned_ids(u1_s1, f'from_date={_day(0)}')
    assert running.id not in _planned_ids(u1_s1, f'from_date={_day(6)}')


def test_readiness_does_not_fail_on_a_plan_without_a_recipe(u1_s1, space_1, meal_type):
    _household_of(u1_s1, space_1)
    with scopes_disabled():
        plan = MealPlan.objects.create(space=space_1, meal_type=meal_type, title='takeaway', from_date=timezone.now(), to_date=timezone.now(), created_by=auth.get_user(u1_s1))

    missing, _ = _readiness(u1_s1)

    assert plan.id not in missing


def test_readiness_follows_the_date_window_and_includes_the_plans_of_the_household(u1_s1, u2_s1, space_1):
    from cookbook.tests.factories import FoodFactory
    _put_in_households(space_1, [u1_s1, u2_s1])
    with scopes_disabled():
        food = FoodFactory(name='rd window', space=space_1)
    _, housemates_plan = _dish(space_1, auth.get_user(u2_s1), 'housemate dish', [food])

    inside = json.loads(u1_s1.get(f'{reverse(READINESS_URL)}?from_date={_day(0)}&to_date={_day(2)}').content)['plans']
    outside = json.loads(u1_s1.get(f'{reverse(READINESS_URL)}?from_date={_day(5)}&to_date={_day(9)}').content)['plans']

    assert [p['id'] for p in inside] == [housemates_plan.id]
    assert outside == []


@pytest.mark.parametrize('end, plans', [
    ('2026-06-14T12:00:00Z', 14),  # fourteen days: all of them
    ('2026-06-15T12:00:00Z', 14),  # fifteen days: stops at fourteen
    ('2026-07-15T12:00:00Z', 14),  # a month and a half: still fourteen
])
def test_auto_plan_never_plans_more_than_14_days(end, plans, u1_s1, meal_type, recipe_1_s1):
    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, start_date='2026-06-01T12:00:00Z', end_date=end),
        content_type='application/json',
    )

    assert r.status_code == 200
    with scopes_disabled():
        assert MealPlan.objects.count() == plans


def test_a_plan_that_starts_inside_the_window_and_ends_after_it_is_listed(u1_s1, space_1, recipe_1_s1, meal_type):
    with scopes_disabled():
        long_plan = MealPlan.objects.create(recipe=recipe_1_s1, space=space_1, meal_type=meal_type, from_date=timezone.now() + timedelta(days=1),
                                            to_date=timezone.now() + timedelta(days=9), created_by=auth.get_user(u1_s1))

    assert long_plan.id in _planned_ids(u1_s1, f'from_date={_day(0)}&to_date={_day(3)}')
    assert long_plan.id not in _planned_ids(u1_s1, f'from_date={_day(-6)}&to_date={_day(0)}')


def test_update_date_only_gets_noon_default(u1_s1, obj_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'from_date': '2026-06-16', 'to_date': '2026-06-16'}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        mp = MealPlan.objects.get(pk=obj_1.id)
    assert (timezone.localtime(mp.from_date).hour, timezone.localtime(mp.to_date).hour) == (12, 12)


@pytest.mark.parametrize('how', ['create', 'update'])
def test_a_plan_that_ends_before_it_starts_is_refused(how, u1_s1, obj_1, recipe_1_s1, meal_type):
    dates = {'from_date': '2026-06-20T12:00:00', 'to_date': '2026-06-18T12:00:00'}
    if how == 'create':
        r = u1_s1.post(reverse(LIST_URL), {'recipe': {'id': recipe_1_s1.id, 'name': recipe_1_s1.name, 'keywords': []},
                                           'meal_type': {'id': meal_type.id, 'name': meal_type.name}, 'servings': 1, 'title': 'backwards', 'shared': [], **dates},
                       content_type='application/json')
    else:
        r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), dates, content_type='application/json')

    assert r.status_code == 400


@pytest.mark.parametrize('query', ['from_date=abc', 'to_date=not-a-date', 'from_date=2026-13-45'])
def test_list_with_a_date_that_is_no_date_answers_400_not_500(query, u1_s1):
    u1_s1.raise_request_exception = False

    r = u1_s1.get(f'{reverse(LIST_URL)}?{query}')

    assert r.status_code == 400


def _private_dish_of_a_housemate(space_1, u1_s1, u2_s1):
    from cookbook.tests.factories import FoodFactory
    _put_in_households(space_1, [u1_s1, u2_s1])
    with scopes_disabled():
        food = FoodFactory(name='secret ingredient', space=space_1)
    recipe, plan = _dish(space_1, auth.get_user(u2_s1), 'secret dish', [food])
    with scopes_disabled():
        recipe.private = True
        recipe.save()
    return recipe, plan


def test_a_housemate_sees_a_plan_of_a_private_recipe_without_the_recipe(u1_s1, u2_s1, space_1):
    recipe, plan = _private_dish_of_a_housemate(space_1, u1_s1, u2_s1)

    theirs = [row for row in json.loads(u1_s1.get(f'{reverse(LIST_URL)}?from_date={_day(0)}&to_date={_day(2)}').content)['results'] if row['id'] == plan.id]
    owners = [row for row in json.loads(u2_s1.get(f'{reverse(LIST_URL)}?from_date={_day(0)}&to_date={_day(2)}').content)['results'] if row['id'] == plan.id]

    assert owners[0]['recipe']['id'] == recipe.id
    assert len(theirs) == 1
    assert theirs[0]['recipe'] is None and theirs[0]['recipe_name'] == ''


def test_readiness_does_not_name_the_foods_of_a_private_recipe_to_a_housemate(u1_s1, u2_s1, space_1):
    recipe, plan = _private_dish_of_a_housemate(space_1, u1_s1, u2_s1)

    r = u1_s1.get(f'{reverse(READINESS_URL)}?from_date={_day(0)}&to_date={_day(2)}')

    assert 'secret ingredient' not in r.content.decode()


@pytest.mark.parametrize('param', ['from_date', 'to_date'])
def test_list_with_a_date_and_time_in_the_date_params_never_gives_a_500(param, u1_s1):
    u1_s1.raise_request_exception = False

    r = u1_s1.get(f'{reverse(LIST_URL)}?{param}=2026-01-01T10:00:00')

    assert r.status_code < 500


def test_the_calendar_feed_of_a_housemate_does_not_name_a_private_recipe(u1_s1, u2_s1, space_1):
    recipe, plan = _private_dish_of_a_housemate(space_1, u1_s1, u2_s1)

    theirs = u1_s1.get(f'{reverse(ICAL_URL)}?from_date={_day(0)}&to_date={_day(2)}').content.decode()
    owners = u2_s1.get(f'{reverse(ICAL_URL)}?from_date={_day(0)}&to_date={_day(2)}').content.decode()

    assert 'secret dish' in owners
    assert 'secret dish' not in theirs


def test_auto_plan_shared_entry_without_an_id_is_a_400(u1_s1, meal_type, recipe_1_s1):
    u1_s1.raise_request_exception = False

    r = u1_s1.post(reverse(AUTO_PLAN_URL), _auto_plan_payload(meal_type, shared=[{'username': 'x'}]), content_type='application/json')

    assert r.status_code == 400


def test_auto_plan_end_before_start_is_a_400_not_an_empty_200(u1_s1, meal_type, recipe_1_s1):
    now = timezone.now()

    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, start_date=now.isoformat(), end_date=(now - timedelta(days=3)).isoformat()),
        content_type='application/json',
    )

    assert r.status_code == 400
    with scopes_disabled():
        assert MealPlan.objects.count() == 0


def test_auto_plan_saves_no_plan_when_sharing_it_fails(u1_s1, u2_s1, meal_type, recipe_1_s1):
    from django.db.models import QuerySet
    u1_s1.raise_request_exception = False
    through = MealPlan.shared.through
    real_bulk_create = QuerySet.bulk_create

    def failing_for_the_share(self, objs, *args, **kwargs):
        if self.model is through:
            raise RuntimeError('went wrong')
        return real_bulk_create(self, objs, *args, **kwargs)

    with patch.object(QuerySet, 'bulk_create', failing_for_the_share):
        r = u1_s1.post(
            reverse(AUTO_PLAN_URL),
            _auto_plan_payload(meal_type, shared=[{'id': auth.get_user(u2_s1).id}]),
            content_type='application/json',
        )

    assert r.status_code == 500
    with scopes_disabled():
        assert MealPlan.objects.count() == 0


def test_auto_plan_end_a_few_hours_before_the_start_is_a_400(u1_s1, meal_type, recipe_1_s1):
    now = timezone.now()

    r = u1_s1.post(
        reverse(AUTO_PLAN_URL),
        _auto_plan_payload(meal_type, start_date=now.isoformat(), end_date=(now - timedelta(hours=1)).isoformat()),
        content_type='application/json',
    )

    assert r.status_code == 400


def test_a_plan_outside_the_default_window_can_be_read_changed_and_deleted_by_its_id(u1_s1, space_1, recipe_1_s1, meal_type):
    when = timezone.now() - timedelta(days=200)
    with scopes_disabled():
        plan = MealPlan.objects.create(recipe=recipe_1_s1, space=space_1, meal_type=meal_type, from_date=when, to_date=when,
                                       created_by=auth.get_user(u1_s1), servings=1)

    assert u1_s1.get(reverse(DETAIL_URL, args=[plan.id])).status_code == 200
    assert u1_s1.patch(reverse(DETAIL_URL, args=[plan.id]), {'title': 'late'}, content_type='application/json').status_code == 200
    assert u1_s1.delete(reverse(DETAIL_URL, args=[plan.id])).status_code == 204
