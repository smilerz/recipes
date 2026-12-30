"""
The inventory log lists every booking made on a pantry lot, newest first, for the space of the user, and can be narrowed to one lot or one food.
Regression coverage written after the code, not test-first.
"""
import json
from datetime import timedelta

import pytest
from django.contrib import auth
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled

from cookbook.models import Household, InventoryLog, UserSpace
from cookbook.tests.factories import FoodFactory, InventoryEntryFactory, InventoryLocationFactory

LIST_URL = 'api:inventorylog-list'
DETAIL_URL = 'api:inventorylog-detail'


def make_lot(space, **kwargs):
    """A lot in the household the users of the space share (users without a household are put into it): the log shows a user the bookings of their household."""
    with scopes_disabled():
        household, _created = Household.objects.get_or_create(space=space, name='shared')
        UserSpace.objects.filter(space=space, household__isnull=True).update(household=household)
        location = InventoryLocationFactory(space=space, household=household)
        return InventoryEntryFactory(space=space, inventory_location=location, **kwargs)


def make_log(space, entry=None, **kwargs):
    """A booking on a lot; its old and new location are the location of the lot unless given."""
    with scopes_disabled():
        entry = entry or make_lot(space, amount=1)
        kwargs.setdefault('old_inventory_location', entry.inventory_location)
        kwargs.setdefault('new_inventory_location', entry.inventory_location)
        return InventoryLog.objects.create(entry=entry, space=space, **kwargs)


def get_result_ids(response):
    return [e['id'] for e in json.loads(response.content)['results']]


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
@pytest.mark.django_db
def test_list_permissions(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


@pytest.mark.django_db
def test_list_shows_the_bookings_of_the_space(u1_s1, space_1):
    log = make_log(space_1, booking_type=InventoryLog.B_ADD, old_amount=0, new_amount=2, note='bought')

    results = json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']

    row = next(r for r in results if r['id'] == log.id)
    assert row['booking_type'] == 'add'
    assert float(row['old_amount']) == 0
    assert float(row['new_amount']) == 2
    assert row['note'] == 'bought'
    assert row['entry']['id'] == log.entry_id


@pytest.mark.django_db
def test_list_only_shows_the_space_of_the_user(u1_s1, u1_s2, space_1, space_2):
    mine = make_log(space_1)
    theirs = make_log(space_2)

    assert get_result_ids(u1_s1.get(reverse(LIST_URL))) == [mine.id]
    assert get_result_ids(u1_s2.get(reverse(LIST_URL))) == [theirs.id]


@pytest.mark.django_db
def test_detail_of_another_space_is_not_found(u1_s1, space_2):
    theirs = make_log(space_2)

    assert u1_s1.get(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404


@pytest.mark.django_db
def test_list_is_newest_first(u1_s1, space_1):
    old = make_log(space_1)
    middle = make_log(space_1)
    new = make_log(space_1)
    now = timezone.now()
    with scopes_disabled():
        InventoryLog.objects.filter(id=old.id).update(created_at=now - timedelta(days=2))
        InventoryLog.objects.filter(id=middle.id).update(created_at=now - timedelta(days=1))
        InventoryLog.objects.filter(id=new.id).update(created_at=now)

    assert get_result_ids(u1_s1.get(reverse(LIST_URL))) == [new.id, middle.id, old.id]


@pytest.mark.django_db
def test_entry_id_narrows_the_list_to_one_lot(u1_s1, space_1):
    with scopes_disabled():
        lot = make_lot(space_1, amount=1)
    on_lot = make_log(space_1, entry=lot)
    other = make_log(space_1)

    ids = get_result_ids(u1_s1.get(reverse(LIST_URL), {'entry_id': lot.id}))

    assert ids == [on_lot.id]
    assert other.id not in ids


@pytest.mark.django_db
def test_food_id_narrows_the_list_to_the_lots_of_one_food(u1_s1, space_1):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        lot = make_lot(space_1, food=food, amount=1)
    on_food = make_log(space_1, entry=lot)
    other = make_log(space_1)

    ids = get_result_ids(u1_s1.get(reverse(LIST_URL), {'food_id': food.id}))

    assert ids == [on_food.id]
    assert other.id not in ids


@pytest.mark.django_db
def test_log_cannot_be_written_through_the_api(u1_s1, space_1):
    log = make_log(space_1)

    assert u1_s1.post(reverse(LIST_URL), {'booking_type': 'add'}, content_type='application/json').status_code == 405
    assert u1_s1.patch(reverse(DETAIL_URL, args=[log.id]), {'note': 'x'}, content_type='application/json').status_code == 405
    assert u1_s1.delete(reverse(DETAIL_URL, args=[log.id])).status_code == 405
    with scopes_disabled():
        assert InventoryLog.objects.filter(id=log.id, note=None).exists()


@pytest.fixture
def two_households(u1_s1, u2_s1, space_1):
    """u1 lives in one household and u2 in another, in the same space; each household has a lot with one booking."""
    with scopes_disabled():
        hh1 = Household.objects.create(name='h1', space=space_1)
        hh2 = Household.objects.create(name='h2', space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=hh1)
        UserSpace.objects.filter(user=auth.get_user(u2_s1), space=space_1).update(household=hh2)
        mine = InventoryEntryFactory(space=space_1, inventory_location=InventoryLocationFactory(space=space_1, household=hh1), amount=1)
        theirs = InventoryEntryFactory(space=space_1, inventory_location=InventoryLocationFactory(space=space_1, household=hh2), amount=1)
    return make_log(space_1, entry=mine), make_log(space_1, entry=theirs)


@pytest.mark.django_db
def test_list_only_shows_the_bookings_of_the_household_of_the_user(u1_s1, two_households):
    mine, theirs = two_households

    assert get_result_ids(u1_s1.get(reverse(LIST_URL))) == [mine.id]


@pytest.mark.django_db
def test_detail_of_a_booking_of_another_household_is_not_found(u1_s1, two_households):
    mine, theirs = two_households

    assert u1_s1.get(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404
    assert u1_s1.get(reverse(DETAIL_URL, args=[mine.id])).status_code == 200


@pytest.mark.django_db
def test_filtering_by_a_lot_or_food_of_another_household_finds_nothing(u1_s1, two_households):
    mine, theirs = two_households

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'entry_id': theirs.entry_id})) == []
    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'food_id': theirs.entry.food_id})) == []


@pytest.mark.django_db
def test_a_user_without_a_household_sees_no_bookings(u1_s1, two_households, space_1):
    with scopes_disabled():
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=None)

    assert get_result_ids(u1_s1.get(reverse(LIST_URL))) == []
