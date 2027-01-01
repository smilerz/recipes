import json
from datetime import timedelta

import pytest
from django.contrib import auth
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled

from cookbook.helper.permission_helper import invalidate_household_cache
from cookbook.models import Food, InventoryEntry, ShoppingList, ShoppingListEntry, Household, SupermarketCategory, UserSpace, UserFile
from cookbook.tests.factories import FoodFactory, MealPlanFactory, ShoppingListEntryFactory

LIST_URL = 'api:shoppinglistentry-list'
DETAIL_URL = 'api:shoppinglistentry-detail'


@pytest.fixture
def sle(space_1, u1_s1):
    user = auth.get_user(u1_s1)
    return ShoppingListEntryFactory.create_batch(10,
                                                 space=space_1,
                                                 created_by=user)


@pytest.fixture
def sle_2(request):
    try:
        params = request.param  # request.param is a magic variable
    except AttributeError:
        params = {}
    u = request.getfixturevalue(params.get('user', 'u1_s1'))
    user = auth.get_user(u)
    count = params.get('count', 10)
    return ShoppingListEntryFactory.create_batch(
        count,
        space=user.userspace_set.filter(active=1).first().space,
        created_by=user)


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(sle, u1_s1, u1_s2, space_2):
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 10
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0

    with scopes_disabled():
        e = ShoppingListEntry.objects.first()
        e.space = space_2
        e.save()

    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 9
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0


def test_get_detail(u1_s1, sle):
    r = u1_s1.get(reverse(DETAIL_URL, args={sle[0].id}))
    body = json.loads(r.content)
    assert (body['id'], body['food']['id'], body['checked']) == (sle[0].id, sle[0].food_id, False)


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 404],
    ['u1_s1', 200],
    ['a1_s1', 404],
    ['g1_s2', 404],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_update(arg, request, sle):
    c = request.getfixturevalue(arg[0])
    new_val = float(sle[0].amount + 1)
    r = c.patch(reverse(DETAIL_URL, args={sle[0].id}), {'amount': new_val},
                content_type='application/json')
    assert r.status_code == arg[1]
    if r.status_code == 200:
        response = json.loads(r.content)
        assert response['amount'] == new_val


def test_entry_food_carries_food_image(u1_s1, space_1):
    """Shopping-entry nested food surfaces food_image so the row can show a
    thumbnail (#42 restoration: dropped during a chain rebaseline)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        from django.core.files.uploadedfile import SimpleUploadedFile
        uf = UserFile.objects.create(name='food_photo', file=SimpleUploadedFile('f.txt', b'x'), created_by=user, space=space_1)
        food = FoodFactory(space=space_1, food_image=uf)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=False)

    r = u1_s1.get(reverse(LIST_URL))
    results = json.loads(r.content)['results']
    row = next(res for res in results if res['food']['id'] == food.id)
    assert row['food']['food_image']['id'] == uf.id


def test_clear_required_food_returns_400_not_500(u1_s1, sle):
    """food is a required (non-nullable) FK on the model, but the serializer field declares
    allow_null=True - clearing it passed serializer validation and hit an IntegrityError
    (uncaught -> 500) instead of a clean 400 (#22)."""
    r = u1_s1.patch(reverse(DETAIL_URL, args={sle[0].id}), {'food': None},
                    content_type='application/json')
    assert r.status_code == 400
    assert json.loads(r.content) == {'food': ['This field may not be null.']}
    with scopes_disabled():
        assert ShoppingListEntry.objects.get(pk=sle[0].id).food_id == sle[0].food_id


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 201],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, sle):
    c = request.getfixturevalue(arg[0])
    r = c.post(reverse(LIST_URL), {
        'food': {
            'id': sle[0].food.__dict__['id'],
            'name': sle[0].food.__dict__['name'],
        },
        'amount': 1
    },
               content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['food']['id'] == sle[0].food.pk


def test_checkoff_does_not_set_onhand(u1_s1, sle):
    """FR-L1: check-off no longer marks the food on-hand, even with shopping_add_onhand on."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        pref = user.userpreference
        pref.shopping_add_onhand = True
        pref.save()

    entry = sle[0]
    r = u1_s1.patch(reverse(DETAIL_URL, args={entry.id}), {'checked': True}, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        assert entry.food.onhand_users.count() == 0
        # check-off must not touch the pantry either
        assert not InventoryEntry.objects.filter(food=entry.food).exists()


def test_delete(u1_s1, u1_s2, sle):
    r = u1_s2.delete(reverse(DETAIL_URL, args={sle[0].id}))
    assert r.status_code == 404
    with scopes_disabled():
        assert ShoppingListEntry.objects.filter(pk=sle[0].id).exists()

    r = u1_s1.delete(reverse(DETAIL_URL, args={sle[0].id}))

    assert r.status_code == 204
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(pk=sle[0].id).exists()
        assert ShoppingListEntry.objects.filter(pk__in=[e.id for e in sle[1:]]).count() == len(sle) - 1


@pytest.mark.parametrize("shared, count, sle_2", [
    ('g1_s1', 20, {
        'user': 'g1_s1'
    }),
    ('g1_s2', 10, {
        'user': 'g1_s2'
    }),
    ('u2_s1', 20, {
        'user': 'u2_s1'
    }),
    ('u1_s2', 10, {
        'user': 'u1_s2'
    }),
    ('a1_s1', 20, {
        'user': 'a1_s1'
    }),
    ('a1_s2', 10, {
        'user': 'a1_s2'
    }),
],
                         indirect=['sle_2'])
def test_sharing(request, shared, count, sle_2, sle, u1_s1, space_1):
    user = auth.get_user(u1_s1)
    shared_client = request.getfixturevalue(shared)
    shared_user = auth.get_user(shared_client)

    # confirm shared user can't access shopping list items created by u1_s1
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 10
    assert json.loads(shared_client.get(
        reverse(LIST_URL)).content)['count'] == 10

    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user=user).update(household=household)
        UserSpace.objects.filter(user=shared_user).update(household=household)
        # .update() bypasses signals — manually invalidate household cache
        for us in UserSpace.objects.filter(space=space_1, household=household):
            invalidate_household_cache(us)

    # confirm sharing user only sees their shopping list
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == count
    r = shared_client.get(reverse(LIST_URL))
    # confirm shared user sees their list and the list that's shared with them
    assert json.loads(r.content)['count'] == count

    # a user in the household can mark complete and delete; a user of another space gets a 404 and changes nothing
    in_household = count == 20
    unchecked = count

    x = shared_client.patch(reverse(DETAIL_URL, args={sle[0].id}),
                            {'checked': True},
                            content_type='application/json')
    assert x.status_code == (200 if in_household else 404)
    r = json.loads(shared_client.get(reverse(LIST_URL)).content)
    assert r['count'] == count
    if in_household:
        unchecked -= 1
    assert [x['checked'] for x in r['results']].count(False) == unchecked

    x = shared_client.delete(reverse(DETAIL_URL, args={sle[1].id}))
    assert x.status_code == (204 if in_household else 404)
    r = json.loads(shared_client.get(reverse(LIST_URL)).content)
    if in_household:
        count -= 1
        unchecked -= 1
    assert r['count'] == count
    assert [x['checked'] for x in r['results']].count(False) == unchecked


def test_list_includes_entries_completed_within_the_users_recent_days(sle, u1_s1):
    user = auth.get_user(u1_s1)
    user.userpreference.shopping_recent_days = 7  # hardcoded API limit 14 days
    user.userpreference.save()

    today_start = timezone.now().replace(hour=0, minute=0, second=0)

    # past_date within recent_days threshold
    past_date = today_start - timedelta(
        days=user.userpreference.shopping_recent_days - 1)
    sle[0].checked = True
    sle[0].completed_at = past_date
    sle[0].save()

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}').content)
    assert r['count'] == 10
    assert [x['checked'] for x in r['results']].count(False) == 9

    # past_date outside recent_days threshold
    past_date = today_start - timedelta(
        days=user.userpreference.shopping_recent_days + 2)
    sle[0].completed_at = past_date
    sle[0].save()

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}').content)
    assert r['count'] == 9
    assert [x['checked'] for x in r['results']].count(False) == 9

    # user preference moved to include entry again
    user.userpreference.shopping_recent_days = user.userpreference.shopping_recent_days + 4
    user.userpreference.save()

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}').content)
    assert r['count'] == 10
    assert [x['checked'] for x in r['results']].count(False) == 9


def test_filter_by_food(sle, u1_s1, space_1):
    """Filter shopping list entries by food id."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        target_food = FoodFactory(space=space_1)
        wanted = ShoppingListEntryFactory.create_batch(2, space=space_1, created_by=user, food=target_food)

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?food={target_food.id}').content)
    assert sorted(e['id'] for e in r['results']) == sorted(e.id for e in wanted)


def test_filter_by_checked(u1_s1, space_1):
    """Filter shopping list entries by checked status."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=False)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=True)

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?food={food.id}&checked=false').content)
    assert r['count'] == 1
    assert r['results'][0]['checked'] is False

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?food={food.id}&checked=true').content)
    assert r['count'] == 1
    assert r['results'][0]['checked'] is True


def _checked_entries_completed_at(space, user, *days_ago):
    """One checked entry per value, completed that many days ago (None = no completion time); returns {food name: entry}."""
    now = timezone.now()
    entries = {}
    for i, days in enumerate(days_ago):
        food = FoodFactory(space=space, name=f'food-{i}')
        entries[food.name] = ShoppingListEntryFactory(food=food, space=space, created_by=user, checked=True,
                                                      completed_at=None if days is None else now - timedelta(days=days))
    return entries


def _listed_food_names(client, query):
    r = json.loads(client.get(f'{reverse(LIST_URL)}?checked=true&{query}').content)
    return [e['food']['name'] for e in r['results']]


def test_ordering_newest_completed_first(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        _checked_entries_completed_at(space_1, user, 5, 1, 3)  # food-0 5 days ago, food-1 1 day ago, food-2 3 days ago

    assert _listed_food_names(u1_s1, 'ordering=-completed_at') == ['food-1', 'food-2', 'food-0']


def test_ordering_oldest_completed_first(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        _checked_entries_completed_at(space_1, user, 5, 1, 3)

    assert _listed_food_names(u1_s1, 'ordering=completed_at') == ['food-0', 'food-2', 'food-1']


@pytest.mark.parametrize('ordering', ['completed_at', '-completed_at'])
def test_ordering_puts_entries_without_a_completion_time_last(u1_s1, space_1, ordering):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        _checked_entries_completed_at(space_1, user, None, 5, 1)  # food-0 has no completion time

    assert _listed_food_names(u1_s1, f'ordering={ordering}')[-1] == 'food-0'


def test_ordering_with_an_unknown_value_keeps_the_default_order(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        _checked_entries_completed_at(space_1, user, 5, 1, 3)

    assert _listed_food_names(u1_s1, 'ordering=food__name') == ['food-0', 'food-1', 'food-2']


def test_a_page_of_the_newest_completed_entries_holds_the_newest(u1_s1, space_1):
    """The cap case: with more entries than one page, ordering decides which ones are shown."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        _checked_entries_completed_at(space_1, user, 9, 8, 7, 1, 2)  # food-3 and food-4 are the newest

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?checked=true&ordering=-completed_at&page_size=2').content)

    assert r['count'] == 5
    assert [e['food']['name'] for e in r['results']] == ['food-3', 'food-4']


def test_entry_food_carries_household_inventory(u1_s1, space_1):
    """Shopping-entry nested food carries in_inventory + household earliest_expiry so the row can
    render the read-only pantry jar (FR-H2). Another household's earlier lot is ignored (FR-B4)."""
    from cookbook.tests.factories import HouseholdFactory, InventoryEntryFactory, InventoryLocationFactory

    user = auth.get_user(u1_s1)
    today = timezone.localdate()
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        invalidate_household_cache(UserSpace.objects.get(user=user, space=space_1))

        food = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=False)

        loc = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1,
                              expires=today + timedelta(days=5))
        # earlier lot in a different household — must be ignored
        other_loc = InventoryLocationFactory(space=space_1, household=HouseholdFactory(space=space_1))
        InventoryEntryFactory(space=space_1, food=food, inventory_location=other_loc, amount=1,
                              expires=today + timedelta(days=1))

    results = json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']
    row = next(r for r in results if r['food']['id'] == food.id)
    assert row['food']['in_inventory'] == 'True'
    assert row['food']['earliest_expiry'] == (today + timedelta(days=5)).isoformat()


def test_entry_food_carries_substitute_onhand(u1_s1, space_1):
    """Shopping-entry nested food surfaces substitute_onhand (Stock Up needs it to skip suggesting
    a restock when a direct substitute already covers the food, mirroring the makenow badge)."""
    from cookbook.tests.factories import InventoryEntryFactory, InventoryLocationFactory

    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        invalidate_household_cache(UserSpace.objects.get(user=user, space=space_1))

        food = FoodFactory(space=space_1)
        substitute_food = FoodFactory(space=space_1)
        food.substitute.add(substitute_food)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=False)
        no_substitute_food = FoodFactory(space=space_1)
        ShoppingListEntryFactory(food=no_substitute_food, space=space_1, created_by=user, checked=False)

        loc = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=substitute_food, inventory_location=loc, amount=1)

    results = json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']
    row = next(r for r in results if r['food']['id'] == food.id)
    other_row = next(r for r in results if r['food']['id'] == no_substitute_food.id)
    assert row['food']['substitute_onhand'] is True
    assert other_row['food']['substitute_onhand'] is False


def test_entry_food_carries_pack_and_shelf_life(u1_s1, space_1):
    """Shopping-entry nested food carries the pack (shopping_amount + preferred_shopping_unit) and
    shelf_life_days so the stock-up dialog can seed rows from the list response — no per-food refetch."""
    from cookbook.models import Unit

    user = auth.get_user(u1_s1)
    with scopes_disabled():
        unit = Unit.objects.create(name='bag', space=space_1)
        food = FoodFactory(space=space_1, shopping_amount=5, shelf_life_days=7, preferred_shopping_unit=unit)
        ShoppingListEntryFactory(food=food, space=space_1, created_by=user, checked=False)

    results = json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']
    row = next(r for r in results if r['food']['id'] == food.id)
    assert float(row['food']['shopping_amount']) == 5
    assert row['food']['shelf_life_days'] == 7
    assert row['food']['preferred_shopping_unit']['id'] == unit.id


# TODO test auto onhand


def test_create_refuses_a_meal_plan_of_another_user(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        own = MealPlanFactory(space=space_1, created_by=auth.get_user(u1_s1), has_recipe=False)
        other = MealPlanFactory(space=space_1, created_by=auth.get_user(u2_s1), note='U2-PRIVATE-NOTE')

    assert u1_s1.post(reverse(LIST_URL), {'food': {'name': 'probe food'}, 'amount': 1, 'mealplan_id': own.id}, content_type='application/json').status_code == 201
    r = u1_s1.post(reverse(LIST_URL), {'food': {'name': 'probe food'}, 'amount': 1, 'mealplan_id': other.id}, content_type='application/json')

    assert r.status_code == 400
    assert 'U2-PRIVATE-NOTE' not in r.content.decode()
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(list_recipe__mealplan=other).exists()


BULK_URL = 'api:shoppinglistentry-bulk'


def _entry(space, user, **kwargs):
    with scopes_disabled():
        return ShoppingListEntryFactory(space=space, created_by=auth.get_user(user), **kwargs)


def _bulk(client, ids, **payload):
    return client.post(reverse(BULK_URL), {'ids': ids, **payload}, content_type='application/json')


def _fresh(entry):
    with scopes_disabled():
        entry.refresh_from_db()
    return entry


def _list_ids(entry):
    with scopes_disabled():
        return set(entry.shopping_lists.values_list('id', flat=True))


@pytest.fixture
def lists(space_1, space_2):
    with scopes_disabled():
        return {
            'a': ShoppingList.objects.create(name='A', space=space_1),
            'b': ShoppingList.objects.create(name='B', space=space_1),
            'foreign': ShoppingList.objects.create(name='Foreign', space=space_2),
        }


def test_bulk_check_marks_the_entries_checked_and_completed_now(u1_s1, space_1):
    first, second, untouched = (_entry(space_1, u1_s1, checked=False, completed_at=None) for _ in range(3))
    before = timezone.now()

    assert _bulk(u1_s1, [first.id, second.id], checked=True).status_code == 200

    for entry in (first, second):
        entry = _fresh(entry)
        assert entry.checked is True
        assert entry.completed_at is not None and entry.completed_at >= before
    untouched = _fresh(untouched)
    assert untouched.checked is False and untouched.completed_at is None


def test_bulk_uncheck_clears_the_completion_time(u1_s1, space_1):
    entry = _entry(space_1, u1_s1, checked=True, completed_at=timezone.now())

    assert _bulk(u1_s1, [entry.id], checked=False).status_code == 200

    entry = _fresh(entry)
    assert entry.checked is False and entry.completed_at is None


def test_bulk_without_a_checked_value_leaves_the_checked_state_alone(u1_s1, space_1):
    done = timezone.now() - timedelta(days=1)
    entry = _entry(space_1, u1_s1, checked=True, completed_at=done)

    assert _bulk(u1_s1, [entry.id], checked=None).status_code == 200

    entry = _fresh(entry)
    assert entry.checked is True and entry.completed_at == done


def test_bulk_check_ignores_entries_of_another_space(u1_s1, space_2):
    foreign = _entry(space_2, u1_s1, checked=False, completed_at=None)

    assert _bulk(u1_s1, [foreign.id], checked=True).status_code == 200

    foreign = _fresh(foreign)
    assert foreign.checked is False and foreign.completed_at is None


def test_bulk_check_ignores_entries_of_a_user_outside_the_household(u1_s1, u2_s1, space_1):
    theirs = _entry(space_1, u2_s1, checked=False, completed_at=None)

    assert _bulk(u1_s1, [theirs.id], checked=True).status_code == 200

    assert _fresh(theirs).checked is False


def test_bulk_lists_add_links_the_lists_and_keeps_the_ones_already_there(u1_s1, space_1, lists):
    entry = _entry(space_1, u1_s1)
    with scopes_disabled():
        entry.shopping_lists.add(lists['a'])

    assert _bulk(u1_s1, [entry.id], shopping_lists_add=[lists['b'].id]).status_code == 200

    assert _list_ids(entry) == {lists['a'].id, lists['b'].id}


def test_bulk_lists_add_skips_a_list_of_another_space(u1_s1, space_1, lists):
    entry = _entry(space_1, u1_s1)

    assert _bulk(u1_s1, [entry.id], shopping_lists_add=[lists['a'].id, lists['foreign'].id]).status_code == 200

    assert _list_ids(entry) == {lists['a'].id}


def test_bulk_lists_add_leaves_an_entry_outside_the_household_alone(u1_s1, u2_s1, space_1, lists):
    theirs = _entry(space_1, u2_s1)

    assert _bulk(u1_s1, [theirs.id], shopping_lists_add=[lists['a'].id]).status_code == 200

    assert _list_ids(theirs) == set()


def test_bulk_lists_remove_removes_only_the_named_lists(u1_s1, space_1, lists):
    entry = _entry(space_1, u1_s1)
    with scopes_disabled():
        entry.shopping_lists.add(lists['a'], lists['b'])

    assert _bulk(u1_s1, [entry.id], shopping_lists_remove=[lists['a'].id]).status_code == 200

    assert _list_ids(entry) == {lists['b'].id}


def test_bulk_lists_set_replaces_the_lists(u1_s1, space_1, lists):
    entry = _entry(space_1, u1_s1)
    with scopes_disabled():
        entry.shopping_lists.add(lists['a'])

    assert _bulk(u1_s1, [entry.id], shopping_lists_set=[lists['b'].id]).status_code == 200

    assert _list_ids(entry) == {lists['b'].id}


def test_bulk_lists_set_with_an_empty_list_is_ignored(u1_s1, space_1, lists):
    entry = _entry(space_1, u1_s1)
    with scopes_disabled():
        entry.shopping_lists.add(lists['a'])

    assert _bulk(u1_s1, [entry.id], shopping_lists_set=[]).status_code == 200

    assert _list_ids(entry) == {lists['a'].id}


def test_bulk_lists_remove_all_empties_the_lists_of_the_given_entries_only(u1_s1, space_1, lists):
    cleared, kept = _entry(space_1, u1_s1), _entry(space_1, u1_s1)
    with scopes_disabled():
        cleared.shopping_lists.add(lists['a'], lists['b'])
        kept.shopping_lists.add(lists['a'])

    assert _bulk(u1_s1, [cleared.id], shopping_lists_remove_all=True).status_code == 200

    assert _list_ids(cleared) == set()
    assert _list_ids(kept) == {lists['a'].id}


def _patch(client, entry, body):
    r = client.patch(reverse(DETAIL_URL, args=[entry.id]), body, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        return ShoppingListEntry.objects.get(pk=entry.id)


def _checked_entry(space, user, completed_at):
    with scopes_disabled():
        return ShoppingListEntryFactory(space=space, created_by=user, checked=True, completed_at=completed_at)


def test_checking_an_entry_sets_the_time_it_was_completed(u1_s1, space_1, sle):
    before = timezone.now()

    entry = _patch(u1_s1, sle[0], {'checked': True})

    assert entry.checked is True
    assert before <= entry.completed_at <= timezone.now()


def test_unchecking_an_entry_clears_the_time_it_was_completed(u1_s1, space_1):
    checked = _checked_entry(space_1, auth.get_user(u1_s1), timezone.now() - timedelta(days=1))

    entry = _patch(u1_s1, checked, {'checked': False})

    assert entry.checked is False
    assert entry.completed_at is None


def test_checking_an_entry_that_is_already_checked_keeps_the_time_it_was_completed(u1_s1, space_1):
    completed = timezone.now() - timedelta(days=2)
    checked = _checked_entry(space_1, auth.get_user(u1_s1), completed)

    entry = _patch(u1_s1, checked, {'checked': True})

    assert entry.completed_at == completed


def test_editing_a_checked_entry_without_touching_checked_keeps_the_time_it_was_completed(u1_s1, space_1):
    completed = timezone.now() - timedelta(days=2)
    checked = _checked_entry(space_1, auth.get_user(u1_s1), completed)

    entry = _patch(u1_s1, checked, {'amount': 7})

    assert entry.amount == 7
    assert entry.checked is True
    assert entry.completed_at == completed


# --- creating an entry for a food that may not exist yet (FoodShoppingSerializer.create) ---

def _post_entry(client, food):
    return client.post(reverse(LIST_URL), {'food': food, 'amount': 1}, content_type='application/json')


def test_creating_an_entry_for_a_new_food_creates_the_food_with_its_names_trimmed(u1_s1, space_1):
    r = _post_entry(u1_s1, {'name': '  kohlrabi  ', 'plural_name': '  kohlrabies '})

    assert r.status_code == 201
    with scopes_disabled():
        food = Food.objects.get(id=json.loads(r.content)['food']['id'])
        assert (food.name, food.plural_name, food.space_id) == ('kohlrabi', 'kohlrabies', space_1.id)


def test_creating_an_entry_for_a_name_that_exists_reuses_that_food_whatever_the_case(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1, name='Rhubarb')
        before = Food.objects.filter(space=space_1).count()

    r = _post_entry(u1_s1, {'name': 'rhubarb'})

    assert r.status_code == 201
    assert json.loads(r.content)['food']['id'] == food.id
    with scopes_disabled():
        assert Food.objects.filter(space=space_1).count() == before


def test_creating_an_entry_for_the_plural_of_an_existing_food_reuses_that_food(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1, name='Potato', plural_name='Potatoes')

    r = _post_entry(u1_s1, {'name': 'potatoes'})

    assert r.status_code == 201
    assert json.loads(r.content)['food']['id'] == food.id


def test_creating_an_entry_for_a_new_food_ignores_a_category_in_the_request(u1_s1, space_1):
    """the category is read only on this serializer: it is shown, never written"""
    r = _post_entry(u1_s1, {'name': 'celeriac', 'supermarket_category': {'name': 'Roots'}})

    assert r.status_code == 201
    with scopes_disabled():
        assert Food.objects.get(name='celeriac', space=space_1).supermarket_category_id is None
        assert not SupermarketCategory.objects.filter(space=space_1, name='Roots').exists()


def test_creating_an_entry_for_an_existing_food_does_not_change_its_category(u1_s1, space_1):
    with scopes_disabled():
        category = SupermarketCategory.objects.create(name='Produce', space=space_1)
        food = FoodFactory(space=space_1, name='Leek', supermarket_category=category)

    r = _post_entry(u1_s1, {'name': 'leek', 'supermarket_category': {'name': 'Elsewhere'}})

    assert r.status_code == 201
    with scopes_disabled():
        assert Food.objects.get(id=food.id).supermarket_category_id == category.id
        assert not SupermarketCategory.objects.filter(space=space_1, name='Elsewhere').exists()


def test_the_list_never_goes_back_more_than_fourteen_days_whatever_the_users_setting(u1_s1, space_1):
    """shopping_recent_days is capped at 14 by the API: with a setting of 30, an entry completed 17 days ago stays out and one completed 12 days ago is in."""
    user = auth.get_user(u1_s1)
    user.userpreference.shopping_recent_days = 30
    user.userpreference.save()
    today_start = timezone.now().replace(hour=0, minute=0, second=0)
    recent = _entry(space_1, u1_s1, checked=True, completed_at=today_start - timedelta(days=12))
    old = _entry(space_1, u1_s1, checked=True, completed_at=today_start - timedelta(days=17))

    ids = [x['id'] for x in json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']]

    assert recent.id in ids
    assert old.id not in ids


def test_bulk_check_reaches_the_entries_of_a_member_of_the_household(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        household = Household.objects.create(name='shared', space=space_1)
        UserSpace.objects.filter(user__in=[auth.get_user(u1_s1), auth.get_user(u2_s1)], space=space_1).update(household=household)
        for user_space in UserSpace.objects.filter(space=space_1):
            invalidate_household_cache(user_space)
    housemates = _entry(space_1, u2_s1, checked=False, completed_at=None)

    assert _bulk(u1_s1, [housemates.id], checked=True).status_code == 200

    assert _fresh(housemates).checked is True


def _food_payload(food, **changed):
    return {'id': food.id, 'name': food.name, 'plural_name': food.plural_name, 'shopping_amount': food.shopping_amount,
            'shelf_life_days': food.shelf_life_days} | changed


@pytest.mark.parametrize('method', ['put', 'patch'])
def test_saving_an_entry_does_not_rewrite_the_food_it_names(method, u1_s1, space_1):
    owner = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1, name='shared food', plural_name='shared foods', shopping_amount=2, shelf_life_days=5)
        entry = ShoppingListEntryFactory(food=food, space=space_1, created_by=owner, amount=1)
    body = {'food': _food_payload(food, name='renamed', plural_name='renamed plural', shopping_amount=9, shelf_life_days=99), 'amount': 3}
    if method == 'put':
        body['unit'] = None

    r = getattr(u1_s1, method)(reverse(DETAIL_URL, args=[entry.id]), body, content_type='application/json')

    assert r.status_code == 200, r.content
    with scopes_disabled():
        food.refresh_from_db()
        entry.refresh_from_db()
    assert (food.name, food.plural_name, food.shopping_amount, food.shelf_life_days) == ('shared food', 'shared foods', 2, 5)
    assert (entry.food_id, entry.amount) == (food.id, 3)


def test_saving_an_entry_of_a_food_with_a_preferred_unit_does_not_fail(u1_s1, space_1):
    from cookbook.models import Unit
    owner = auth.get_user(u1_s1)
    with scopes_disabled():
        pack = Unit.objects.create(name='pack', space=space_1)
        food = FoodFactory(space=space_1, preferred_shopping_unit=pack)
        entry = ShoppingListEntryFactory(food=food, space=space_1, created_by=owner, amount=1)
    body = {'food': _food_payload(food) | {'preferred_shopping_unit': {'id': pack.id, 'name': 'pack'}}, 'amount': 4}

    r = u1_s1.patch(reverse(DETAIL_URL, args=[entry.id]), body, content_type='application/json')

    assert r.status_code == 200, r.content
    with scopes_disabled():
        entry.refresh_from_db()
        food.refresh_from_db()
    assert entry.amount == 4
    assert food.preferred_shopping_unit_id == pack.id


def test_an_entry_cannot_name_a_food_of_another_space(u1_s1, space_1, space_2):
    owner = auth.get_user(u1_s1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        foreign = FoodFactory(space=space_2, name='foreign food')
        entry = ShoppingListEntryFactory(food=food, space=space_1, created_by=owner, amount=1)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[entry.id]), {'food': _food_payload(foreign)}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        entry.refresh_from_db()
        foreign.refresh_from_db()
    assert entry.food_id == food.id
    assert foreign.name == 'foreign food'


def test_an_entry_with_a_food_that_has_no_id_creates_the_food_by_name(u1_s1, space_1):
    r = u1_s1.post(reverse(LIST_URL), {'food': {'name': 'a brand new food'}, 'amount': 2, 'unit': None}, content_type='application/json')

    assert r.status_code == 201, r.content
    with scopes_disabled():
        entry = ShoppingListEntry.objects.get(pk=json.loads(r.content)['id'])
        assert (entry.food.name, entry.food.space_id) == ('a brand new food', space_1.id)


def test_bulk_with_ids_that_are_no_numbers_is_refused_with_400(u1_s1, space_1):
    entry = _entry(space_1, u1_s1, checked=False, completed_at=None)
    u1_s1.raise_request_exception = False

    r = _bulk(u1_s1, ['x', entry.id], checked=True)

    assert r.status_code == 400
    assert _fresh(entry).checked is False


def test_list_with_an_autosync_value_that_is_no_number_is_still_listed(u1_s1, space_1):
    entry = _entry(space_1, u1_s1)
    u1_s1.raise_request_exception = False

    r = u1_s1.get(reverse(LIST_URL) + '?autosync=abc')

    assert r.status_code == 200
    assert entry.id in [row['id'] for row in json.loads(r.content)['results']]


def test_the_timestamp_of_a_list_is_taken_before_the_rows_are_read(u1_s1, space_1):
    from datetime import datetime
    from unittest import mock
    from django.core.paginator import Paginator
    _entry(space_1, u1_s1)
    changed = {}
    real_page = Paginator.page

    def page_after_a_change(paginator, number):
        # a row changes while the page is being read: the next sync from the timestamp must still find it
        if 'entry' not in changed:
            changed['entry'] = _entry(space_1, u1_s1)
        return real_page(paginator, number)

    with mock.patch.object(Paginator, 'page', page_after_a_change):
        r = u1_s1.get(reverse(LIST_URL))

    stamp = datetime.fromisoformat(json.loads(r.content)['timestamp'])
    with scopes_disabled():
        assert stamp <= ShoppingListEntry.objects.get(id=changed['entry'].id).updated_at


def test_an_updated_after_that_is_no_timestamp_answers_400(u1_s1):
    r = u1_s1.get(reverse('api:shoppinglistentry-list') + '?updated_after=garbage')

    assert r.status_code == 400
