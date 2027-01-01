import json
from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.contrib import auth
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled

from cookbook.models import Food, Household, InventoryEntry, InventoryLocation, InventoryLog, UserSpace
from cookbook.tests.factories import FoodFactory, InventoryEntryFactory, InventoryLocationFactory, ShoppingListEntryFactory, UnitFactory

LIST_URL = 'api:inventoryentry-list'
STOCK_UP_URL = 'api:inventoryentry-stock-up'
DRAW_DOWN_URL = 'api:inventoryentry-draw-down'
GROUPED_URL = 'api:inventoryentry-grouped'


def get_result_ids(response):
    return [e['id'] for e in json.loads(response.content)['results']]


@pytest.mark.django_db
def test_list_household_scoped(u1_s1, u2_s1, space_1):
    """The pantry list is household-scoped (FR-B4): a user sees only their household's lots,
    not other households' lots in the same space."""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)
    with scopes_disabled():
        hh1 = Household.objects.create(name='h1', space=space_1)
        hh2 = Household.objects.create(name='h2', space=space_1)
        UserSpace.objects.filter(user=user1, space=space_1).update(household=hh1)
        UserSpace.objects.filter(user=user2, space=space_1).update(household=hh2)

        loc1 = InventoryLocationFactory(space=space_1, household=hh1)
        loc2 = InventoryLocationFactory(space=space_1, household=hh2)
        mine = InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1), inventory_location=loc1, amount=1)
        theirs = InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1), inventory_location=loc2, amount=1)

    ids = get_result_ids(u1_s1.get(reverse(LIST_URL)))
    assert mine.id in ids
    assert theirs.id not in ids


@pytest.mark.django_db
def test_entry_food_carries_substitute_onhand(u1_s1, space_1):
    """The pantry list's nested food surfaces substitute_onhand via the same batch-computed
    context FoodViewSet.list() uses (compute_substitute_flags), not the serializer's per-food
    fallback query - this locks in that InventoryEntryViewSet.list() actually populates that
    context instead of silently relying on the (correct but N+1) fallback path."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)

        food = FoodFactory(space=space_1)
        substitute_food = FoodFactory(space=space_1)
        food.substitute.add(substitute_food)
        no_substitute_food = FoodFactory(space=space_1)

        loc = InventoryLocationFactory(space=space_1, household=household)
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1)
        InventoryEntryFactory(space=space_1, food=no_substitute_food, inventory_location=loc, amount=1)
        InventoryEntryFactory(space=space_1, food=substitute_food, inventory_location=loc, amount=1)

    results = json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']
    row = next(r for r in results if r['food']['id'] == food.id)
    other_row = next(r for r in results if r['food']['id'] == no_substitute_food.id)
    assert row['food']['substitute_onhand'] is True
    assert other_row['food']['substitute_onhand'] is False


@pytest.mark.django_db
def test_list_filters_by_food_ids(u1_s1, space_1):
    """food_ids (repeatable) narrows the list to entries for exactly those foods - the scoped-
    fetch path Use Up needs instead of paging through the whole household inventory."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='h1', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        loc = InventoryLocationFactory(space=space_1, household=household)
        wanted_food = FoodFactory(space=space_1)
        other_food = FoodFactory(space=space_1)
        wanted_entry = InventoryEntryFactory(space=space_1, food=wanted_food, inventory_location=loc, amount=1)
        InventoryEntryFactory(space=space_1, food=other_food, inventory_location=loc, amount=1)

    ids = get_result_ids(u1_s1.get(reverse(LIST_URL), {'food_ids': [wanted_food.id]}))
    assert ids == [wanted_entry.id]


@pytest.mark.django_db
def test_stock_up_creates_lots_with_logs(u1_s1, space_1):
    """Stock up bulk-creates one on-hand lot per item (amount/location/expiry) with a B_ADD log."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        f1 = FoodFactory(space=space_1)
        f2 = FoodFactory(space=space_1)

    r = u1_s1.post(reverse(STOCK_UP_URL), {
        'items': [
            {'food': f1.id, 'amount': 3, 'inventory_location': loc.id, 'expires': '2026-08-01'},
            {'food': f2.id, 'amount': 1},
        ],
    }, content_type='application/json')

    assert r.status_code == 200
    assert r.json()['created'] == 2
    with scopes_disabled():
        e1 = InventoryEntry.objects.get(food=f1, amount__gt=0)
        assert e1.amount == 3
        assert str(e1.expires) == '2026-08-01'
        assert e1.inventory_location_id == loc.id
        assert InventoryLog.objects.filter(entry=e1, booking_type=InventoryLog.B_ADD).exists()
        # f2 with no location falls back to the household default location
        assert InventoryEntry.objects.filter(food=f2, amount__gt=0, inventory_location__household=hh).exists()


@pytest.mark.django_db
def test_stock_up_requires_household(u1_s1, space_1):
    with scopes_disabled():
        f1 = FoodFactory(space=space_1)
    r = u1_s1.post(reverse(STOCK_UP_URL), {'items': [{'food': f1.id, 'amount': 1}]}, content_type='application/json')
    assert r.status_code == 400
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=f1).exists()


@pytest.mark.django_db
def test_draw_down_reduces_lots_earliest_expiry_first(u1_s1, space_1):
    """Use up draws the household total down to the target, spending the earliest-expiry lot first,
    logging a B_REMOVE per touched lot."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1)
        early = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=3, expires=date(2026, 8, 1))
        later = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, expires=date(2026, 9, 1))

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': 1}]}, content_type='application/json')
    assert r.status_code == 200

    with scopes_disabled():
        early.refresh_from_db()
        later.refresh_from_db()
        assert early.amount == 0  # earliest-expiry lot spent first
        assert later.amount == 1  # then the later lot, down to the target total of 1
        assert InventoryLog.objects.filter(entry=early, booking_type=InventoryLog.B_REMOVE).exists()


@pytest.mark.django_db
def test_draw_down_never_increases(u1_s1, space_1):
    """Use up only reduces — a target above the current total is a no-op."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1)
        lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2)

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': 99}]}, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        lot.refresh_from_db()
        assert lot.amount == 2


@pytest.mark.django_db
def test_draw_down_requires_household(u1_s1, space_1):
    """A user without a household cannot use anything up, and the lots of the space stay as they are."""
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=InventoryLocationFactory(space=space_1), amount=5)

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': 0}]}, content_type='application/json')

    assert r.status_code == 400
    assert 'household' in json.loads(r.content)['detail']
    with scopes_disabled():
        lot.refresh_from_db()
        assert lot.amount == 5


def _create_body(food, loc, hh, **extra):
    return {
        'food': {'id': food.id, 'name': food.name},
        'inventory_location': {'id': loc.id, 'name': loc.name, 'household': {'id': hh.id, 'name': hh.name}},
        'unit': None, 'amount': 1, **extra,
    }


@pytest.mark.django_db
def test_create_autofills_expiry_from_shelf_life(u1_s1, space_1):
    """FR-D1: creating a lot with no expiry auto-fills expires = today + food.shelf_life_days."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1, shelf_life_days=7)

    r = u1_s1.post(reverse(LIST_URL), _create_body(food, loc, hh), content_type='application/json')
    assert r.status_code == 201
    assert r.json()['expires'] == (date.today() + timedelta(days=7)).isoformat()


@pytest.mark.django_db
def test_create_no_shelf_life_stays_undated(u1_s1, space_1):
    """A food with no shelf life gets no auto-expiry (FR-D2)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1)

    r = u1_s1.post(reverse(LIST_URL), _create_body(food, loc, hh), content_type='application/json')
    assert r.status_code == 201
    assert r.json()['expires'] is None


@pytest.mark.django_db
def test_create_explicit_expiry_not_overwritten(u1_s1, space_1):
    """An explicit expiry is never overwritten by the shelf-life suggestion (FR-D1)."""
    user = auth.get_user(u1_s1)
    explicit = (date.today() + timedelta(days=2)).isoformat()
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1, shelf_life_days=7)

    r = u1_s1.post(reverse(LIST_URL), _create_body(food, loc, hh, expires=explicit), content_type='application/json')
    assert r.status_code == 201
    assert r.json()['expires'] == explicit


@pytest.mark.django_db
def test_create_freezer_location_skips_shelf_life_autofill(u1_s1, space_1):
    """DEC-4 B: a freezer location must NOT get the pantry shelf-life auto-expiry — frozen milk
    stamped 'expires in 7 days' is wrong data that pollutes Expiring-soon. Date stays empty."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days=7)

    r = u1_s1.post(reverse(LIST_URL), _create_body(food, loc, hh), content_type='application/json')
    assert r.status_code == 201
    assert r.json()['expires'] is None


@pytest.mark.django_db
def test_create_freezer_explicit_expiry_kept(u1_s1, space_1):
    """An explicit expiry on a freezer lot passes through untouched (freezer only mutes the
    auto-suggestion, never the user's own date)."""
    user = auth.get_user(u1_s1)
    explicit = (date.today() + timedelta(days=180)).isoformat()
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days=7)

    r = u1_s1.post(reverse(LIST_URL), _create_body(food, loc, hh, expires=explicit), content_type='application/json')
    assert r.status_code == 201
    assert r.json()['expires'] == explicit


@pytest.mark.django_db
def test_stock_up_freezer_location_skips_shelf_life_autofill(u1_s1, space_1):
    """The stock-up path honors the same freezer rule as direct create (shared helper)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        pantry = InventoryLocationFactory(space=space_1, household=hh)
        frozen = FoodFactory(space=space_1, shelf_life_days=7)
        fresh = FoodFactory(space=space_1, shelf_life_days=7)

    r = u1_s1.post(reverse(STOCK_UP_URL), {
        'items': [
            {'food': frozen.id, 'amount': 1, 'inventory_location': freezer.id},
            {'food': fresh.id, 'amount': 1, 'inventory_location': pantry.id},
        ],
    }, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert InventoryEntry.objects.get(food=frozen).expires is None
        assert InventoryEntry.objects.get(food=fresh).expires == date.today() + timedelta(days=7)


def _household_with_location(u1_s1, space_1):
    """One household + one (empty) location; returns (hh, loc)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
    return hh, loc


@pytest.mark.django_db
def test_draw_down_unit_scope_only_reduces_matching_lots(u1_s1, space_1):
    """DEC-2: a unit-scoped draw-down touches only lots in that unit (FIFO within the scope);
    the other unit's lot is untouched — no cross-unit summing."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        gallon = UnitFactory(space=space_1)
        cup = UnitFactory(space=space_1)
        gallon_lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, unit=gallon)
        cup_lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, unit=cup)

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': 1, 'unit': cup.id}]},
                   content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        gallon_lot.refresh_from_db()
        cup_lot.refresh_from_db()
        assert gallon_lot.amount == 1  # out of scope, untouched
        assert cup_lot.amount == 1     # 2 cups -> 1 cup


@pytest.mark.django_db
def test_draw_down_null_unit_scopes_to_unitless_lots(u1_s1, space_1):
    """unit: null scopes to unit-less lots only (explicit null != omitted)."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        cup = UnitFactory(space=space_1)
        bare_lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=3, unit=None)
        cup_lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, unit=cup)

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': 0, 'unit': None}]},
                   content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        bare_lot.refresh_from_db()
        cup_lot.refresh_from_db()
        assert bare_lot.amount == 0
        assert cup_lot.amount == 2


@pytest.mark.django_db
def test_draw_down_omitted_unit_keeps_legacy_all_lots_behavior(u1_s1, space_1):
    """No unit key at all = the original all-lots reduction across mixed units."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        cup = UnitFactory(space=space_1)
        early = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, unit=cup,
                                      expires=date(2026, 8, 1))
        late = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=3, unit=None,
                                     expires=date(2026, 9, 1))

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': 1}]},
                   content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        early.refresh_from_db()
        late.refresh_from_db()
        assert early.amount == 0  # earliest first, across units
        assert late.amount == 1


@pytest.mark.django_db
def test_draw_down_new_unit_writes_survivor_to_earliest_expiry_lot(u1_s1, space_1):
    """DEC-3 A: 'started with 1 gallon, now have 1 cup' — the earliest-expiry scoped lot survives
    with the new amount + new unit; other scoped lots are zeroed; every touched lot logs."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        gallon = UnitFactory(space=space_1)
        cup = UnitFactory(space=space_1)
        early = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, unit=gallon,
                                      expires=date(2026, 8, 1))
        late = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, unit=gallon,
                                     expires=date(2026, 9, 1))

    r = u1_s1.post(reverse(DRAW_DOWN_URL),
                   {'items': [{'food': food.id, 'amount': 1, 'unit': gallon.id, 'new_unit': cup.id}]},
                   content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        early.refresh_from_db()
        late.refresh_from_db()
        assert early.amount == 1 and early.unit_id == cup.id  # survivor re-declared as 1 cup
        assert late.amount == 0                               # other scoped lot zeroed
        assert InventoryLog.objects.filter(entry=late, booking_type=InventoryLog.B_REMOVE).exists()


@pytest.mark.django_db
def test_draw_down_new_unit_to_zero_zeroes_all_scoped_lots(u1_s1, space_1):
    """new_unit with target 0 zeroes every scoped lot (nothing survives to relabel)."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        gallon = UnitFactory(space=space_1)
        cup = UnitFactory(space=space_1)
        a = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, unit=gallon)
        b = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, unit=gallon)

    r = u1_s1.post(reverse(DRAW_DOWN_URL),
                   {'items': [{'food': food.id, 'amount': 0, 'unit': gallon.id, 'new_unit': cup.id}]},
                   content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        a.refresh_from_db()
        b.refresh_from_db()
        assert a.amount == 0 and b.amount == 0


@pytest.mark.django_db
def test_stock_up_unresolvable_location_400(u1_s1, space_1):
    """A stock-up item naming a location id that doesn't resolve in the household must 400, not
    silently fall back to the default (which would re-apply shelf-life autofill the user meant to
    avoid by choosing a freezer)."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1, shelf_life_days=7)

    with scopes_disabled():
        good_food = FoodFactory(space=space_1)

    r = u1_s1.post(reverse(STOCK_UP_URL),
                   {'items': [
                       {'food': good_food.id, 'amount': 1},  # created first, must roll back
                       {'food': food.id, 'amount': 1, 'inventory_location': 999999},
                   ]},
                   content_type='application/json')
    assert r.status_code == 400
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food__in=[food, good_food]).exists()


@pytest.mark.django_db
def test_draw_down_unresolvable_new_unit_400(u1_s1, space_1):
    """A new_unit id that doesn't resolve must 400 — a silent skip would drop the user's
    reduce+relabel while the endpoint reports ok (same intent-inversion class as stock-up
    locations). Nothing may change."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        gallon = UnitFactory(space=space_1)
        lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, unit=gallon)

    r = u1_s1.post(reverse(DRAW_DOWN_URL),
                   {'items': [{'food': food.id, 'amount': 1, 'unit': gallon.id, 'new_unit': 999999}]},
                   content_type='application/json')
    assert r.status_code == 400
    with scopes_disabled():
        lot.refresh_from_db()
        assert lot.amount == 2


@pytest.mark.django_db
def test_draw_down_new_unit_requires_unit_scope_400(u1_s1, space_1):
    """new_unit without a unit scope would re-declare across ALL units (earliest lot of any unit
    survives, everything else zeroed) — reachable by a client merely dropping a key. Reject."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        gallon = UnitFactory(space=space_1)
        cup = UnitFactory(space=space_1)
        lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2, unit=gallon)

    r = u1_s1.post(reverse(DRAW_DOWN_URL),
                   {'items': [{'food': food.id, 'amount': 1, 'new_unit': cup.id}]},
                   content_type='application/json')
    assert r.status_code == 400
    with scopes_disabled():
        lot.refresh_from_db()
        assert lot.amount == 2 and lot.unit_id == gallon.id


# ==================== freezer-aware defaults + opened lifecycle ====================

OPEN_URL = 'api:inventoryentry-open'


@pytest.mark.django_db
def test_create_freezer_autofills_from_frozen_shelf_life(u1_s1, space_1):
    """A food with shelf_life_days_frozen set now gets a real auto-expiry in the freezer,
    using the frozen number (not the pantry/fridge one)."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days=7, shelf_life_days_frozen=180)

    r = u1_s1.post(reverse(LIST_URL), _create_body(food, freezer, hh), content_type='application/json')
    assert r.status_code == 201
    assert r.json()['expires'] == (date.today() + timedelta(days=180)).isoformat()


@pytest.mark.django_db
def test_move_out_of_freezer_recomputes_from_pantry_shelf_life(u1_s1, space_1):
    """Thawing (moving a lot from a freezer to a non-freezer location) unpauses the clock:
    expiry recomputes from today using the Pantry/Fridge number, not preserved from the frozen date."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days=2, shelf_life_days_frozen=180)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=freezer, amount=1, expires=date.today() + timedelta(days=180))

    r = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': loc.id, 'name': loc.name, 'household': {'id': hh.id, 'name': hh.name}}},
        content_type='application/json')
    assert r.status_code == 200
    assert r.json()['expires'] == (date.today() + timedelta(days=2)).isoformat()


@pytest.mark.django_db
def test_move_into_freezer_recomputes_from_frozen_shelf_life(u1_s1, space_1):
    """Freezing (moving a lot into a freezer location) pauses the clock at the frozen number."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days=2, shelf_life_days_frozen=180)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=loc, amount=1, expires=date.today() + timedelta(days=2))

    r = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': freezer.id, 'name': freezer.name, 'household': {'id': hh.id, 'name': hh.name}}},
        content_type='application/json')
    assert r.status_code == 200
    assert r.json()['expires'] == (date.today() + timedelta(days=180)).isoformat()


@pytest.mark.django_db
def test_move_with_explicit_expires_is_not_overwritten_by_recompute(u1_s1, space_1):
    """A move that also carries an explicit expires in the same request wins over the recompute."""
    hh, loc = _household_with_location(u1_s1, space_1)
    explicit = (date.today() + timedelta(days=99)).isoformat()
    with scopes_disabled():
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days=2, shelf_life_days_frozen=180)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=freezer, amount=1, expires=date.today() + timedelta(days=180))

    r = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': loc.id, 'name': loc.name, 'household': {'id': hh.id, 'name': hh.name}},
         'expires': explicit},
        content_type='application/json')
    assert r.status_code == 200
    assert r.json()['expires'] == explicit


@pytest.mark.django_db
def test_move_between_two_non_freezer_locations_does_not_recompute(u1_s1, space_1):
    """A lateral move that never touches freezer status leaves an already-set expiry untouched —
    even a custom date the formula would NOT have produced itself (proves it's not just coincidence)."""
    hh, loc = _household_with_location(u1_s1, space_1)
    custom = date.today() + timedelta(days=365)  # deliberately not what shelf_life_days=2 would suggest
    with scopes_disabled():
        other_loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1, shelf_life_days=2)
        entry = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, expires=custom)

    r = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': other_loc.id, 'name': other_loc.name, 'household': {'id': hh.id, 'name': hh.name}}},
        content_type='application/json')
    assert r.status_code == 200
    assert r.json()['expires'] == custom.isoformat()


@pytest.mark.django_db
def test_move_between_two_freezer_locations_does_not_reset_frozen_clock(u1_s1, space_1):
    """Moving between two freezer locations (garage chest freezer to kitchen freezer) must NOT
    reset the frozen clock to 'today + frozen days' — the lot has already been frozen a while."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        freezer_a = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        freezer_b = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days_frozen=180)
        old_expiry = date.today() + timedelta(days=30)  # frozen a while ago, well short of a fresh 180-day clock
        entry = InventoryEntryFactory(space=space_1, food=food, inventory_location=freezer_a, amount=1, expires=old_expiry)

    r = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': freezer_b.id, 'name': freezer_b.name, 'household': {'id': hh.id, 'name': hh.name}}},
        content_type='application/json')
    assert r.status_code == 200
    assert r.json()['expires'] == old_expiry.isoformat()


@pytest.mark.django_db
def test_open_sets_opened_at_and_recomputes_expiry(u1_s1, space_1):
    """Marking a non-frozen lot opened stamps opened_at=today and recomputes expiry from the
    Opened shelf-life number, logging a B_OPEN entry."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1, shelf_life_days=7, shelf_life_days_opened=3)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=loc, amount=1, expires=date.today() + timedelta(days=7))

    r = u1_s1.post(reverse(OPEN_URL, args=[entry.id]))
    assert r.status_code == 200
    assert r.json()['expires'] == (date.today() + timedelta(days=3)).isoformat()
    assert r.json()['opened_at'] == date.today().isoformat()
    with scopes_disabled():
        assert InventoryLog.objects.filter(entry=entry, booking_type=InventoryLog.B_OPEN).exists()


@pytest.mark.django_db
def test_open_while_frozen_does_not_shorten_expiry_until_moved_out(u1_s1, space_1):
    """Opening a lot that's still in the freezer records opened_at but does NOT touch expires —
    freezing arrests decay regardless of the seal. The opened clock only takes effect once the
    lot leaves the freezer."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days_frozen=180, shelf_life_days_opened=3)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=freezer, amount=1, expires=date.today() + timedelta(days=180))

    r = u1_s1.post(reverse(OPEN_URL, args=[entry.id]))
    assert r.status_code == 200
    assert r.json()['expires'] == (date.today() + timedelta(days=180)).isoformat()  # unchanged
    assert r.json()['opened_at'] == date.today().isoformat()

    # now move it out of the freezer — THIS is when the opened clock should take over
    r2 = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': loc.id, 'name': loc.name, 'household': {'id': hh.id, 'name': hh.name}}},
        content_type='application/json')
    assert r2.status_code == 200
    assert r2.json()['expires'] == (date.today() + timedelta(days=3)).isoformat()


@pytest.mark.django_db
def test_thawing_a_long_opened_lot_restarts_the_opened_clock_from_the_thaw_date(u1_s1, space_1):
    """A lot opened weeks before being frozen must not come out of the freezer already "expired"
    on paper — freezing arrests decay for the opened clock too, not just the sealed one. The
    opened countdown restarts from the thaw date, not the original (long-past) opened_at."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        freezer = InventoryLocationFactory(space=space_1, household=hh, is_freezer=True)
        food = FoodFactory(space=space_1, shelf_life_days_frozen=180, shelf_life_days_opened=3)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=freezer, amount=1,
            opened_at=date.today() - timedelta(days=30), expires=date.today() + timedelta(days=180))

    r = u1_s1.patch(
        reverse('api:inventoryentry-detail', args=[entry.id]),
        {'inventory_location': {'id': loc.id, 'name': loc.name, 'household': {'id': hh.id, 'name': hh.name}}},
        content_type='application/json')
    assert r.status_code == 200
    # NOT opened_at (30 days ago) + 3 days, which would already be 27 days in the past
    assert r.json()['expires'] == (date.today() + timedelta(days=3)).isoformat()


@pytest.mark.django_db
def test_open_is_idempotent(u1_s1, space_1):
    """Opening an already-opened lot a second time is a no-op — opened_at doesn't reset."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1, shelf_life_days_opened=3)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=loc, amount=1, opened_at=date.today() - timedelta(days=1))

    r = u1_s1.post(reverse(OPEN_URL, args=[entry.id]))
    assert r.status_code == 200
    with scopes_disabled():
        entry.refresh_from_db()
        assert entry.opened_at == date.today() - timedelta(days=1)


@pytest.mark.django_db
def test_unopen_clears_opened_at_and_recomputes_sealed_expiry(u1_s1, space_1):
    """Undo: clearing opened_at reverts expiry to the sealed-state formula for wherever the
    lot currently sits — no hidden 'original date' snapshot needed."""
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1, shelf_life_days=7, shelf_life_days_opened=3)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=loc, amount=1,
            opened_at=date.today(), expires=date.today() + timedelta(days=3))

    r = u1_s1.delete(reverse(OPEN_URL, args=[entry.id]))
    assert r.status_code == 200
    assert r.json()['opened_at'] is None
    assert r.json()['expires'] == (date.today() + timedelta(days=7)).isoformat()


@pytest.mark.django_db
def test_unopen_is_idempotent(u1_s1, space_1):
    """Unlike POST's `if entry.opened_at is None` guard, DELETE unconditionally called
    recompute_lot_expiry — so DELETE on an already-unopened lot silently overwrote a
    custom expires date with the sealed-state formula. Must be a no-op instead."""
    hh, loc = _household_with_location(u1_s1, space_1)
    custom_expires = date.today() + timedelta(days=99)
    with scopes_disabled():
        food = FoodFactory(space=space_1, shelf_life_days=7)
        entry = InventoryEntryFactory(
            space=space_1, food=food, inventory_location=loc, amount=1,
            opened_at=None, expires=custom_expires)

    r = u1_s1.delete(reverse(OPEN_URL, args=[entry.id]))
    assert r.status_code == 200
    assert r.json()['opened_at'] is None
    assert r.json()['expires'] == custom_expires.isoformat()


@pytest.mark.django_db
def test_label_has_no_code_prefix_when_the_lot_has_no_code(u1_s1, space_1):
    """code is optional on a lot; a lot without one used to be labelled '#None - 1.00 (cup) Yogurt'."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        location = InventoryLocationFactory(space=space_1, household=household)
        entry = InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1, name='Yogurt'), unit=UnitFactory(space=space_1, name='cup'),
                                      inventory_location=location, amount=1, code=None)

    label = {e['id']: e['label'] for e in json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']}[entry.id]
    assert not label.startswith('#')
    assert 'None' not in label
    assert label.endswith('(cup) Yogurt')


@pytest.mark.django_db
def test_label_keeps_the_code_prefix_when_the_lot_has_a_code(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        location = InventoryLocationFactory(space=space_1, household=household)
        entry = InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1, name='Yogurt'), unit=UnitFactory(space=space_1, name='cup'),
                                      inventory_location=location, amount=1, code='ABC')

    label = {e['id']: e['label'] for e in json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']}[entry.id]
    assert label.startswith('#ABC - ')
    assert label.endswith('(cup) Yogurt')


# ---------------------- discovery filters (pantry search) -----------------------

def _lot(space, loc, food, **kw):
    return InventoryEntryFactory(space=space, food=food, inventory_location=loc, amount=1, **kw)


@pytest.mark.django_db
def test_list_query_matches_food_name_case_insensitively(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        milk = _lot(space_1, loc, FoodFactory(space=space_1, name='Whole Milk'))
        _lot(space_1, loc, FoodFactory(space=space_1, name='Flour'))

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'query': 'milk'})) == [milk.id]


@pytest.mark.django_db
def test_list_include_children_adds_descendants_of_food_id(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        dairy = Food.add_root(name='Dairy', space=space_1)
        milk = dairy.add_child(name='Milk', space=space_1)
        other = FoodFactory(space=space_1)
        dairy_lot, milk_lot = _lot(space_1, loc, dairy), _lot(space_1, loc, milk)
        _lot(space_1, loc, other)

    exact = get_result_ids(u1_s1.get(reverse(LIST_URL), {'food_id': dairy.id}))
    tree = get_result_ids(u1_s1.get(reverse(LIST_URL), {'food_id': dairy.id, 'include_children': 'true'}))
    assert exact == [dairy_lot.id]
    assert sorted(tree) == sorted([dairy_lot.id, milk_lot.id])


@pytest.mark.django_db
def test_list_include_children_with_query_finds_children_of_matching_parent(u1_s1, space_1):
    """Typing a category ('dairy') finds the foods under it, not only foods named 'dairy'."""
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        dairy = Food.add_root(name='Dairy', space=space_1)
        milk = dairy.add_child(name='Milk', space=space_1)
        milk_lot = _lot(space_1, loc, milk)
        _lot(space_1, loc, FoodFactory(space=space_1, name='Flour'))

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'query': 'dairy'})) == []
    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'query': 'dairy', 'include_children': 'true'})) == [milk_lot.id]


@pytest.mark.django_db
def test_list_expired_filter(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    today = date.today()
    with scopes_disabled():
        old = _lot(space_1, loc, FoodFactory(space=space_1), expires=today - timedelta(days=1))
        fresh = _lot(space_1, loc, FoodFactory(space=space_1), expires=today + timedelta(days=5))
        undated = _lot(space_1, loc, FoodFactory(space=space_1))

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'expired': 'true'})) == [old.id]
    assert sorted(get_result_ids(u1_s1.get(reverse(LIST_URL), {'expired': 'false'}))) == sorted([fresh.id, undated.id])


@pytest.mark.django_db
def test_list_expiring_soon_filter_is_inclusive_window_from_today(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    today = date.today()
    with scopes_disabled():
        _lot(space_1, loc, FoodFactory(space=space_1), expires=today - timedelta(days=1))
        soon = _lot(space_1, loc, FoodFactory(space=space_1), expires=today + timedelta(days=3))
        _lot(space_1, loc, FoodFactory(space=space_1), expires=today + timedelta(days=4))
        _lot(space_1, loc, FoodFactory(space=space_1))

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'expiring_soon': 3})) == [soon.id]


@pytest.mark.django_db
def test_list_supermarket_category_that_is_not_a_number_returns_nothing(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        _lot(space_1, loc, FoodFactory(space=space_1, has_category=True))

    r = u1_s1.get(reverse(LIST_URL), {'supermarket_category': 'abc'})

    assert r.status_code == 200
    assert get_result_ids(r) == []


@pytest.mark.django_db
def test_list_expiring_soon_that_is_not_a_number_is_ignored(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    today = date.today()
    with scopes_disabled():
        dated = _lot(space_1, loc, FoodFactory(space=space_1), expires=today + timedelta(days=30))
        undated = _lot(space_1, loc, FoodFactory(space=space_1))

    r = u1_s1.get(reverse(LIST_URL), {'expiring_soon': 'abc'})

    assert r.status_code == 200
    assert sorted(get_result_ids(r)) == sorted([dated.id, undated.id])


@pytest.mark.django_db
def test_list_in_shopping_list_filter(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        listed_food, plain_food = FoodFactory(space=space_1), FoodFactory(space=space_1)
        listed, plain = _lot(space_1, loc, listed_food), _lot(space_1, loc, plain_food)
        ShoppingListEntryFactory(space=space_1, food=listed_food, created_by=user, checked=False)

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'in_shopping_list': 'true'})) == [listed.id]
    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'in_shopping_list': 'false'})) == [plain.id]


@pytest.mark.django_db
def test_list_has_recipe_and_supermarket_category_filters(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        with_recipe_food = FoodFactory(space=space_1, has_recipe=True, has_category=False)
        categorised_food = FoodFactory(space=space_1, has_recipe=False, has_category=True)
        with_recipe = _lot(space_1, loc, with_recipe_food)
        categorised = _lot(space_1, loc, categorised_food)

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'has_recipe': 'true'})) == [with_recipe.id]
    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'supermarket_category': categorised_food.supermarket_category_id})) == [categorised.id]


@pytest.fixture
def pantry_lots(u1_s1, space_1):
    """Six lots named for what they are: expired, expiring within days, and in stock (dated, undated, frozen)."""
    user = auth.get_user(u1_s1)
    today = timezone.localdate()
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=household)
        fridge = InventoryLocationFactory(space=space_1, household=household, name='b fridge', is_freezer=False)
        freezer = InventoryLocationFactory(space=space_1, household=household, name='a freezer', is_freezer=True)

        def lot(name, amount, days, location=fridge):
            food = FoodFactory(space=space_1, name=name, shelf_life_days_frozen=None)
            expires = None if days is None else today + timedelta(days=days)
            return InventoryEntryFactory(space=space_1, food=food, inventory_location=location, amount=amount, expires=expires).id

        return {
            'gone': lot('gone', 6, -2),
            'today': lot('today', 1, 0),
            'soon': lot('soon', 5, 3),
            'apple': lot('apple', 4, 90),
            'zucchini': lot('zucchini', 2, None),
            # frozen with nothing to say how long it keeps: its old date no longer counts
            'mango': lot('mango', 3, -30, freezer),
        }


@pytest.mark.django_db
@pytest.mark.parametrize('ordering, expected', [
    # expired, then expiring soon (a lot that expires today is still good, so it is in this group), then the rest by name
    ('default', ['gone', 'today', 'soon', 'apple', 'mango', 'zucchini']),
    ('name', ['gone', 'today', 'soon', 'apple', 'mango', 'zucchini']),
    ('-name', ['gone', 'today', 'soon', 'zucchini', 'mango', 'apple']),
    ('amount', ['gone', 'today', 'soon', 'zucchini', 'mango', 'apple']),
    ('-amount', ['gone', 'soon', 'today', 'apple', 'mango', 'zucchini']),
    ('location', ['gone', 'today', 'soon', 'mango', 'apple', 'zucchini']),
    ('-expires', ['gone', 'soon', 'today', 'zucchini', 'mango', 'apple']),
])
def test_list_pantry_ordering_keeps_the_groups_together_across_pages(u1_s1, pantry_lots, ordering, expected):
    names = {lot_id: name for name, lot_id in pantry_lots.items()}
    pages = [u1_s1.get(reverse(LIST_URL), {'pantry_ordering': ordering, 'page': page, 'page_size': 4}) for page in (1, 2)]

    assert [names[lot_id] for response in pages for lot_id in get_result_ids(response)] == expected


# Regression coverage (not test-first): the pantry list is serialized for a whole page at once, and these lock in what each
# row says about its food, so the list can be made cheaper without changing a value in it.
@pytest.mark.django_db
def test_list_rows_carry_the_parent_and_full_name_of_their_food(u1_s1, space_1):
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        root = Food.add_root(name='pantry root', space=space_1)
        child = Food.objects.get(pk=root.pk).add_child(name='pantry child', space=space_1)
        child = Food.objects.get(pk=child.pk)
        stocked_root = InventoryEntryFactory(space=space_1, food=Food.objects.get(pk=root.pk), inventory_location=loc, amount=1)
        stocked_child = InventoryEntryFactory(space=space_1, food=child, inventory_location=loc, amount=1)

    rows = {row['id']: row['food'] for row in json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']}

    assert rows[stocked_root.id]['parent'] is None
    assert rows[stocked_root.id]['full_name'] == 'pantry root'
    assert rows[stocked_child.id]['parent'] == root.id
    assert rows[stocked_child.id]['full_name'] == 'pantry root > pantry child'


@pytest.mark.django_db
def test_list_rows_say_whether_their_food_is_on_hand_in_the_household(u1_s1, space_1):
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        stocked = FoodFactory(space=space_1)
        used_up = FoodFactory(space=space_1)
        also_used_up = InventoryEntryFactory(space=space_1, food=used_up, inventory_location=loc, amount=0)
        has_lot = InventoryEntryFactory(space=space_1, food=stocked, inventory_location=loc, amount=2)
        empty_lot_of_stocked = InventoryEntryFactory(space=space_1, food=stocked, inventory_location=loc, amount=0)

    rows = {row['id']: row['food']['food_onhand'] for row in json.loads(u1_s1.get(reverse(LIST_URL), {'empty': 'true'}).content)['results']}

    assert rows[has_lot.id] is True
    assert rows[empty_lot_of_stocked.id] is True  # another lot of the same food is on hand
    assert rows[also_used_up.id] is False


def household_location(client, space):
    """Put the client's user in a household of its own and return a location of it."""
    user = auth.get_user(client)
    household = Household.objects.create(name='grouped', space=space)
    UserSpace.objects.filter(user=user, space=space).update(household=household)
    return InventoryLocationFactory(space=space, household=household)


def grouped(client, **params):
    r = client.get(reverse(GROUPED_URL), params)
    assert r.status_code == 200, r.content
    return json.loads(r.content)


def group_key(row):
    return (row['food']['id'], row['unit']['id'] if row['unit'] else None)


@pytest.mark.django_db
def test_grouped_sums_lots_per_food_and_unit(u1_s1, space_1):
    """One row per (food, unit): lots in different places or with different dates are one row, and the same food in two units, or with no unit, is a row each."""
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        other_loc = InventoryLocationFactory(space=space_1, household=loc.household)
        food = FoodFactory(space=space_1)
        cup, gallon = UnitFactory(space=space_1), UnitFactory(space=space_1)
        InventoryEntryFactory(space=space_1, food=food, unit=cup, inventory_location=loc, amount=Decimal('1.5'), expires=date(2026, 9, 1))
        InventoryEntryFactory(space=space_1, food=food, unit=cup, inventory_location=other_loc, amount=Decimal('2.25'), expires=date(2026, 8, 1))
        InventoryEntryFactory(space=space_1, food=food, unit=gallon, inventory_location=loc, amount=4)
        InventoryEntryFactory(space=space_1, food=food, unit=None, inventory_location=loc, amount=7)

    rows = {group_key(r): r for r in grouped(u1_s1)['results']}
    assert set(rows) == {(food.id, cup.id), (food.id, gallon.id), (food.id, None)}
    assert Decimal(str(rows[(food.id, cup.id)]['amount'])) == Decimal('3.75')
    assert Decimal(str(rows[(food.id, gallon.id)]['amount'])) == 4
    assert Decimal(str(rows[(food.id, None)]['amount'])) == 7


@pytest.mark.django_db
def test_grouped_reports_lot_count_and_earliest_expiry(u1_s1, space_1):
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        food = FoodFactory(space=space_1)
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, expires=date(2026, 9, 1))
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, expires=date(2026, 8, 1))
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1, expires=None)

    row = grouped(u1_s1)['results'][0]
    assert row['lot_count'] == 3
    assert row['earliest_expires'] == '2026-08-01'


@pytest.mark.django_db
def test_grouped_leaves_out_empty_lots_and_other_households(u1_s1, space_1):
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        theirs = InventoryLocationFactory(space=space_1, household=Household.objects.create(name='other', space=space_1))
        food, gone, foreign = (FoodFactory(space=space_1) for _ in range(3))
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2)
        InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=0)
        InventoryEntryFactory(space=space_1, food=gone, inventory_location=loc, amount=0)
        InventoryEntryFactory(space=space_1, food=foreign, inventory_location=theirs, amount=5)

    rows = grouped(u1_s1)['results']
    assert [group_key(r) for r in rows] == [(food.id, None)]
    assert Decimal(str(rows[0]['amount'])) == 2
    assert rows[0]['lot_count'] == 1


@pytest.mark.django_db
def test_grouped_a_group_of_many_lots_is_one_row_with_the_whole_sum(u1_s1, space_1):
    """More lots than a page of the plain list holds (200) still make one row with the full total."""
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        food = FoodFactory(space=space_1)
        InventoryEntry.objects.bulk_create([
            InventoryEntry(space=space_1, food=food, inventory_location=loc, amount=1, created_by=auth.get_user(u1_s1)) for _ in range(250)])

    body = grouped(u1_s1)
    assert body['count'] == 1
    assert Decimal(str(body['results'][0]['amount'])) == 250
    assert body['results'][0]['lot_count'] == 250


@pytest.mark.django_db
def test_grouped_a_page_boundary_never_splits_a_group(u1_s1, space_1):
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        foods = [FoodFactory(space=space_1, name=f'food {i}') for i in range(5)]
        for food in foods:
            for _ in range(3):
                InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=2)

    seen = []
    for page in (1, 2, 3):
        body = grouped(u1_s1, page_size=2, page=page)
        assert body['count'] == 5
        for row in body['results']:
            assert Decimal(str(row['amount'])) == 6 and row['lot_count'] == 3
            seen.append(row['food']['id'])
    assert sorted(seen) == sorted(f.id for f in foods)  # every food once, none repeated across pages


@pytest.mark.django_db
def test_grouped_order_is_by_food_name_then_unit_and_does_not_change_between_calls(u1_s1, space_1):
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        pear, apple = FoodFactory(space=space_1, name='pear'), FoodFactory(space=space_1, name='Apple')
        cup = UnitFactory(space=space_1, name='cup')
        for food in (pear, apple):
            InventoryEntryFactory(space=space_1, food=food, unit=cup, inventory_location=loc, amount=1)
        InventoryEntryFactory(space=space_1, food=apple, unit=None, inventory_location=loc, amount=1)

    first = [group_key(r) for r in grouped(u1_s1)['results']]
    assert first == [(apple.id, None), (apple.id, cup.id), (pear.id, cup.id)]
    assert [group_key(r) for r in grouped(u1_s1)['results']] == first


@pytest.mark.django_db
def test_grouped_food_ids_and_exclude_food_ids(u1_s1, space_1):
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        a, b, c = (FoodFactory(space=space_1) for _ in range(3))
        for food in (a, b, c):
            InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=1)

    assert {r['food']['id'] for r in grouped(u1_s1, food_ids=[a.id, b.id])['results']} == {a.id, b.id}
    assert {r['food']['id'] for r in grouped(u1_s1, exclude_food_ids=[a.id, b.id])['results']} == {c.id}
    assert {r['food']['id'] for r in grouped(u1_s1, food_ids=[a.id, b.id], exclude_food_ids=[b.id])['results']} == {a.id}


@pytest.mark.django_db
def test_grouped_without_a_household_is_empty(u1_s1):
    assert grouped(u1_s1)['results'] == []


@pytest.mark.django_db
@pytest.mark.parametrize('arg', [['a_u', 403], ['u1_s1', 200]])
def test_grouped_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(GROUPED_URL)).status_code == arg[1]


@pytest.mark.django_db
def test_grouped_does_not_show_another_spaces_lots(u1_s1, u1_s2, space_1, space_2):
    with scopes_disabled():
        loc = household_location(u1_s1, space_1)
        household_location(u1_s2, space_2)
        InventoryEntryFactory(space=space_1, food=FoodFactory(space=space_1), inventory_location=loc, amount=1)

    assert grouped(u1_s1)['count'] == 1
    assert grouped(u1_s2)['count'] == 0


@pytest.mark.django_db
def test_grouped_rejects_exclude_food_ids_that_are_not_numbers(u1_s1, space_1):
    with scopes_disabled():
        household_location(u1_s1, space_1)

    r = u1_s1.get(reverse(GROUPED_URL), {'exclude_food_ids': ['x']})

    assert r.status_code == 400
    assert 'exclude_food_ids' in r.content.decode()


DETAIL_URL = 'api:inventoryentry-detail'
OPEN_URL = 'api:inventoryentry-open'


def _lot_of_another_household(space_1):
    with scopes_disabled():
        other = Household.objects.create(name='other', space=space_1)
        return _lot(space_1, InventoryLocationFactory(space=space_1, household=other), FoodFactory(space=space_1))


@pytest.mark.django_db
@pytest.mark.parametrize('client_name, expected', [('a_u', 403), ('g1_s1', 403), ('u1_s1', 200)])
@pytest.mark.parametrize('route', ['list', 'stock-up', 'draw-down'])
def test_the_pantry_routes_need_a_user(route, client_name, expected, request, u1_s1, space_1):
    """Only a user of the space may read or change the pantry: anonymous and guests get 403 on the list, stock-up and draw-down."""
    _household_with_location(u1_s1, space_1)
    c = request.getfixturevalue(client_name)
    if route == 'list':
        response = c.get(reverse(LIST_URL))
    else:
        response = c.post(reverse(STOCK_UP_URL if route == 'stock-up' else DRAW_DOWN_URL), {'items': []}, content_type='application/json')

    assert response.status_code == expected


@pytest.mark.django_db
@pytest.mark.parametrize('client_name', ['a_u', 'g1_s1'])
def test_a_guest_cannot_open_or_change_a_lot(client_name, request, u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        lot = _lot(space_1, loc, FoodFactory(space=space_1))
    c = request.getfixturevalue(client_name)

    assert c.post(reverse(OPEN_URL, args=[lot.id])).status_code == 403
    assert c.patch(reverse(DETAIL_URL, args=[lot.id]), {'amount': 9}, content_type='application/json').status_code == 403
    assert c.delete(reverse(DETAIL_URL, args=[lot.id])).status_code == 403
    with scopes_disabled():
        lot.refresh_from_db()
        assert (lot.amount, lot.opened_at) == (1, None)


@pytest.mark.django_db
def test_a_lot_of_another_household_cannot_be_read_changed_opened_or_deleted(u1_s1, space_1):
    _household_with_location(u1_s1, space_1)
    theirs = _lot_of_another_household(space_1)

    assert u1_s1.get(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404
    assert u1_s1.patch(reverse(DETAIL_URL, args=[theirs.id]), {'amount': 9}, content_type='application/json').status_code == 404
    assert u1_s1.post(reverse(OPEN_URL, args=[theirs.id])).status_code == 404
    assert u1_s1.delete(reverse(OPEN_URL, args=[theirs.id])).status_code == 404
    assert u1_s1.delete(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404
    with scopes_disabled():
        theirs.refresh_from_db()
        assert (theirs.amount, theirs.opened_at) == (1, None)


@pytest.mark.django_db
def test_stock_up_skips_a_food_of_another_space(u1_s1, space_1, space_2):
    """A food of another space is not stocked: the request goes through but creates nothing for it."""
    _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        foreign = FoodFactory(space=space_2)

    r = u1_s1.post(reverse(STOCK_UP_URL), {'items': [{'food': foreign.id, 'amount': 1}]}, content_type='application/json')

    assert r.status_code == 200
    assert r.json()['created'] == 0
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=foreign).exists()


@pytest.mark.django_db
def test_a_lot_that_expires_today_is_not_expired_but_is_expiring_soon(u1_s1, space_1):
    """The expired filter is strictly before today and the expiring-soon window includes today (the bounds the -1 and +5 day tests do not touch)."""
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        today_lot = _lot(space_1, loc, FoodFactory(space=space_1), expires=timezone.localdate())

    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'expired': 'true'})) == []
    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'expired': 'false'})) == [today_lot.id]
    assert get_result_ids(u1_s1.get(reverse(LIST_URL), {'expiring_soon': 3})) == [today_lot.id]


@pytest.mark.django_db
def test_patching_the_amount_down_writes_a_log_with_both_amounts(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        lot = _lot(space_1, loc, FoodFactory(space=space_1))
        lot.amount = 5
        lot.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args=[lot.id]), {'amount': 2}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        log = InventoryLog.objects.get(entry=lot)
        assert (log.booking_type, log.old_amount, log.new_amount) == (InventoryLog.B_REMOVE, 5, 2)


@pytest.mark.django_db
def test_patching_something_other_than_the_amount_or_location_writes_no_log(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        lot = _lot(space_1, loc, FoodFactory(space=space_1))
        unit = UnitFactory(space=space_1)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[lot.id]), {'unit': unit.id}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        lot.refresh_from_db()
        assert lot.unit_id == unit.id
        assert not InventoryLog.objects.filter(entry=lot).exists()


@pytest.mark.django_db
@pytest.mark.parametrize('amount', [0, -3])
def test_stock_up_with_an_amount_that_is_not_positive_is_refused_and_creates_no_lot(amount, u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        food = FoodFactory(space=space_1)

    r = u1_s1.post(reverse(STOCK_UP_URL), {'items': [{'food': food.id, 'amount': amount}]}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=food).exists()


@pytest.mark.django_db
def test_draw_down_with_a_negative_target_is_refused_and_keeps_the_lots(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1)
        lot = InventoryEntryFactory(space=space_1, food=food, inventory_location=loc, amount=4)

    r = u1_s1.post(reverse(DRAW_DOWN_URL), {'items': [{'food': food.id, 'amount': -1}]}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert InventoryEntry.objects.get(id=lot.id).amount == 4


@pytest.mark.django_db
def test_patching_the_amount_up_writes_an_add_log_with_both_amounts(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        lot = _lot(space_1, loc, FoodFactory(space=space_1))
        lot.amount = 2
        lot.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args=[lot.id]), {'amount': 5}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        log = InventoryLog.objects.get(entry=lot)
        assert (log.booking_type, log.old_amount, log.new_amount) == (InventoryLog.B_ADD, 2, 5)


@pytest.mark.django_db
def test_create_that_fails_while_finishing_the_lot_leaves_no_lot_behind(u1_s1, space_1):
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        food = FoodFactory(space=space_1)
    u1_s1.raise_request_exception = False

    with mock.patch('cookbook.helper.inventory_helper.finalize_new_inventory_entry', side_effect=RuntimeError('log failed')):
        r = u1_s1.post(reverse(LIST_URL), _create_body(food, loc, hh), content_type='application/json')

    assert r.status_code == 500
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=food).exists()


@pytest.mark.django_db
def test_list_shows_a_lot_without_a_food(u1_s1, space_1):
    hh, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        lot = InventoryEntry.objects.create(space=space_1, inventory_location=loc, food=None, amount=2, created_by=auth.get_user(u1_s1))
    u1_s1.raise_request_exception = False

    r = u1_s1.get(reverse(LIST_URL))

    assert r.status_code == 200
    assert lot.id in get_result_ids(r)


@pytest.mark.django_db
@pytest.mark.parametrize('url_name, query', [
    ('api:inventoryentry-list', 'inventory_location_id=abc'),
    ('api:inventoryentry-list', 'food_ids=abc'),
    ('api:inventorylog-list', 'entry_id=abc'),
    ('api:inventorylog-list', 'food_id=abc'),
    ('api:recipebookentry-list', 'recipe=abc'),
    ('api:recipebookentry-list', 'book=abc'),
    ('api:mealplan-list', 'meal_type=abc'),
    ('api:mealplan-list', 'recipe=abc'),
    ('api:step-list', 'recipe=abc'),
    ('api:unitconversion-list', 'food_id=abc'),
    ('api:shoppinglistrecipe-list', 'mealplan=abc'),
    ('api:shoppinglistentry-list', 'mealplan=abc'),
    ('api:cooklog-list', 'recipe=abc'),
    ('api:recipeimage-list', 'recipe=abc'),
    ('api:food-list', 'limit=-1'),
])
def test_a_query_value_that_is_no_number_never_gives_a_500(url_name, query, u1_s1, space_1):
    _household_with_location(u1_s1, space_1)
    u1_s1.raise_request_exception = False

    r = u1_s1.get(f'{reverse(url_name)}?{query}')

    assert r.status_code < 500


@pytest.mark.django_db
def test_stock_up_with_an_unknown_unit_is_refused_and_creates_no_lot(u1_s1, space_1, space_2):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        good = FoodFactory(space=space_1)
        foreign_unit = UnitFactory(space=space_2)

    r = u1_s1.post(reverse(STOCK_UP_URL), {'items': [{'food': good.id, 'amount': 2}, {'food': good.id, 'amount': 1, 'unit': foreign_unit.id}]}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=good).exists()


@pytest.mark.django_db
def test_opening_a_lot_that_fails_while_recomputing_the_expiry_leaves_it_unopened(u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        lot = _lot(space_1, loc, FoodFactory(space=space_1))
    u1_s1.raise_request_exception = False

    with mock.patch('cookbook.helper.inventory_helper.recompute_lot_expiry', side_effect=RuntimeError('went wrong')):
        r = u1_s1.post(reverse(OPEN_URL, args=[lot.id]))

    assert r.status_code == 500
    with scopes_disabled():
        assert InventoryEntry.objects.get(id=lot.id).opened_at is None
        assert not InventoryLog.objects.filter(entry=lot, booking_type=InventoryLog.B_OPEN).exists()


@pytest.mark.django_db
def test_create_with_a_location_that_has_no_id_creates_neither_it_nor_a_lot(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1)
        locations, lots = InventoryLocation.objects.count(), InventoryEntry.objects.count()
    body = _create_body(food, loc, hh)
    body['inventory_location'] = {'name': 'made up by the request'}
    u1_s1.raise_request_exception = False

    r = u1_s1.post(reverse(LIST_URL), body, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert (InventoryLocation.objects.count(), InventoryEntry.objects.count()) == (locations, lots)


@pytest.mark.django_db
@pytest.mark.parametrize('query', ['food_id=abc', 'food_id=abc&include_children=true', 'food_ids=abc&include_children=true'])
def test_a_food_id_that_is_no_number_lists_no_lot(query, u1_s1, space_1):
    _, loc = _household_with_location(u1_s1, space_1)
    with scopes_disabled():
        _lot(space_1, loc, FoodFactory(space=space_1))

    r = u1_s1.get(f'{reverse(LIST_URL)}?{query}')

    assert r.status_code == 200
    assert r.json()['count'] == 0


@pytest.mark.django_db
def test_two_lots_with_an_empty_code_can_be_created(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        hh = Household.objects.create(name='h', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=hh)
        loc = InventoryLocationFactory(space=space_1, household=hh)
        food = FoodFactory(space=space_1)

    first = u1_s1.post(reverse(LIST_URL), {**_create_body(food, loc, hh), 'code': ''}, content_type='application/json')
    second = u1_s1.post(reverse(LIST_URL), {**_create_body(food, loc, hh), 'code': ''}, content_type='application/json')

    assert first.status_code == 201
    assert second.status_code == 201
