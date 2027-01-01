import datetime
from unittest.mock import patch

import pytest
from django.utils import timezone
from django_scopes import scopes_disabled

from cookbook.helper.inventory_helper import (_suggest_expiry, add_food_to_pantry, apply_shelf_life_expiry,
                                              get_or_create_default_inventory_location, set_food_onhand, zero_food_in_pantry)
from cookbook.models import Food, InventoryEntry, InventoryLocation, InventoryLog
from cookbook.tests.factories import FoodFactory, HouseholdFactory, InventoryEntryFactory, InventoryLocationFactory, UserFactory


@pytest.mark.django_db
def test_add_food_to_pantry_rolls_back_on_log_failure(space_1):
    """The entry + B_ADD log write atomically — a log failure rolls back the entry."""
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        food = FoodFactory(space=space_1)

        with patch('cookbook.helper.inventory_helper.InventoryLog.objects.create', side_effect=RuntimeError('boom')):
            with pytest.raises(RuntimeError):
                add_food_to_pantry(food, user, space_1, household)

        # the entry must not survive the failed log write
        assert not InventoryEntry.objects.filter(food=food).exists()


@pytest.mark.django_db
def test_returns_existing_location(space_1):
    """When the household already has a location, return it and create nothing."""
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        existing = InventoryLocationFactory(space=space_1, household=household, created_by=user)

        result = get_or_create_default_inventory_location(household, user, space_1)

        assert result == existing
        assert InventoryLocation.objects.filter(household=household).count() == 1


@pytest.mark.django_db
def test_creates_pantry_when_none(space_1):
    """When the household has no location, create a 'Pantry' one for it."""
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)

        result = get_or_create_default_inventory_location(household, user, space_1)

        assert result.pk is not None
        assert result.name == 'Pantry'
        assert result.household == household
        assert result.space == space_1
        assert result.created_by == user
        assert InventoryLocation.objects.filter(household=household).count() == 1


@pytest.mark.django_db
def test_idempotent_when_none(space_1):
    """Calling twice when none exists creates exactly one location."""
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)

        first = get_or_create_default_inventory_location(household, user, space_1)
        second = get_or_create_default_inventory_location(household, user, space_1)

        assert first == second
        assert InventoryLocation.objects.filter(household=household).count() == 1


@pytest.mark.django_db
def test_scoped_to_household(space_1):
    """Does not return another household's location."""
    with scopes_disabled():
        household_a = HouseholdFactory(space=space_1)
        household_b = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        loc_b = InventoryLocationFactory(space=space_1, household=household_b, created_by=user)

        result = get_or_create_default_inventory_location(household_a, user, space_1)

        assert result != loc_b
        assert result.household == household_a


@pytest.mark.django_db
def test_add_food_to_pantry_creates_entry_and_log(space_1):
    """add_food_to_pantry creates one InventoryEntry at the default location + a B_ADD log."""
    from cookbook.helper.inventory_helper import add_food_to_pantry
    from cookbook.models import InventoryEntry, InventoryLog
    from cookbook.tests.factories import FoodFactory

    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        food = FoodFactory(space=space_1)

        entry = add_food_to_pantry(food, user, space_1, household)

        assert entry.pk is not None
        assert entry.food == food
        assert entry.amount == 1
        assert entry.inventory_location.household == household
        assert entry.inventory_location.name == 'Pantry'   # auto-created default
        assert entry.code                                  # code assigned like the serializer
        assert InventoryEntry.objects.filter(food=food).count() == 1
        assert InventoryLog.objects.filter(entry=entry, booking_type=InventoryLog.B_ADD).count() == 1


@pytest.mark.django_db
def test_finalize_new_inventory_entry_assigns_code_and_logs(space_1):
    """The shared finalizer (used by BOTH InventoryEntrySerializer.create and add_food_to_pantry)
    assigns a code and writes exactly one B_ADD log — single source of truth."""
    from cookbook.helper.inventory_helper import finalize_new_inventory_entry
    from cookbook.models import InventoryLog
    from cookbook.tests.factories import InventoryEntryFactory

    with scopes_disabled():
        entry = InventoryEntryFactory(space=space_1, amount=3)
        entry.code = None
        entry.save()

        result = finalize_new_inventory_entry(entry)

        assert result is entry
        assert entry.code
        logs = InventoryLog.objects.filter(entry=entry, booking_type=InventoryLog.B_ADD)
        assert logs.count() == 1
        log = logs.first()
        assert log.old_amount == 0
        assert log.new_amount == 3
        assert log.new_inventory_location == entry.inventory_location
        assert log.old_inventory_location == entry.inventory_location


TODAY = datetime.date(2026, 6, 1)
OPENED = datetime.date(2026, 5, 20)


def _days(n, start=TODAY):
    return start + datetime.timedelta(days=n)


def test_suggest_expiry_of_no_food_is_nothing():
    assert _suggest_expiry(None, None, None, TODAY) is None


def test_suggest_expiry_of_a_sealed_lot_counts_the_shelf_life_from_today():
    food = Food(shelf_life_days=7, shelf_life_days_opened=3, shelf_life_days_frozen=180)

    assert _suggest_expiry(food, InventoryLocation(is_freezer=False), None, TODAY) == _days(7)


def test_suggest_expiry_of_an_opened_lot_counts_the_opened_shelf_life_from_the_day_it_was_opened():
    food = Food(shelf_life_days=7, shelf_life_days_opened=3, shelf_life_days_frozen=180)

    assert _suggest_expiry(food, InventoryLocation(is_freezer=False), OPENED, TODAY) == _days(3, OPENED)


def test_suggest_expiry_in_a_freezer_uses_the_frozen_shelf_life_even_when_opened():
    food = Food(shelf_life_days=7, shelf_life_days_opened=3, shelf_life_days_frozen=180)

    assert _suggest_expiry(food, InventoryLocation(is_freezer=True), OPENED, TODAY) == _days(180)


def test_suggest_expiry_in_a_freezer_without_a_frozen_shelf_life_suggests_nothing():
    food = Food(shelf_life_days=7, shelf_life_days_opened=3)

    assert _suggest_expiry(food, InventoryLocation(is_freezer=True), None, TODAY) is None


def test_suggest_expiry_of_an_opened_lot_without_an_opened_shelf_life_suggests_nothing():
    food = Food(shelf_life_days=7)

    assert _suggest_expiry(food, InventoryLocation(is_freezer=False), OPENED, TODAY) is None


def test_suggest_expiry_of_a_food_without_a_shelf_life_suggests_nothing():
    assert _suggest_expiry(Food(), InventoryLocation(is_freezer=False), None, TODAY) is None


def test_apply_shelf_life_expiry_keeps_the_date_the_caller_gave():
    given = datetime.date(2030, 1, 1)

    assert apply_shelf_life_expiry(Food(shelf_life_days=7), given, InventoryLocation(is_freezer=False)) == given


def test_apply_shelf_life_expiry_suggests_a_date_when_none_is_given():
    before = timezone.localdate()
    suggested = apply_shelf_life_expiry(Food(shelf_life_days=7), None, InventoryLocation(is_freezer=False))
    after = timezone.localdate()

    assert _days(7, before) <= suggested <= _days(7, after)


@pytest.fixture
def pantry(space_1):
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        location = InventoryLocationFactory(space=space_1, household=household, created_by=user)
        return {'household': household, 'user': user, 'location': location, 'food': FoodFactory(space=space_1)}


def _lot(space, pantry, amount, location=None):
    return InventoryEntryFactory(
        space=space, food=pantry['food'], amount=amount, created_by=pantry['user'],
        inventory_location=location or pantry['location'],
    )


@pytest.mark.django_db
def test_zero_food_in_pantry_zeroes_every_lot_of_the_household_and_logs_each(space_1, pantry):
    with scopes_disabled():
        first, second = _lot(space_1, pantry, 2), _lot(space_1, pantry, 5)

        zero_food_in_pantry(pantry['food'], pantry['household'])

        first.refresh_from_db()
        second.refresh_from_db()
        assert (first.amount, second.amount) == (0, 0)
        logs = InventoryLog.objects.filter(booking_type=InventoryLog.B_REMOVE)
        assert {(log.entry_id, log.old_amount, log.new_amount) for log in logs} == {(first.id, 2, 0), (second.id, 5, 0)}


@pytest.mark.django_db
def test_zero_food_in_pantry_leaves_the_lots_of_another_household_alone(space_1, pantry):
    with scopes_disabled():
        other = InventoryLocationFactory(space=space_1, household=HouseholdFactory(space=space_1), created_by=pantry['user'])
        elsewhere = _lot(space_1, pantry, 4, location=other)

        zero_food_in_pantry(pantry['food'], pantry['household'])

        elsewhere.refresh_from_db()
        assert elsewhere.amount == 4
        assert not InventoryLog.objects.filter(entry=elsewhere).exists()


@pytest.mark.django_db
def test_zero_food_in_pantry_writes_no_log_for_a_lot_that_is_already_empty(space_1, pantry):
    with scopes_disabled():
        empty = _lot(space_1, pantry, 0)

        zero_food_in_pantry(pantry['food'], pantry['household'])

        assert not InventoryLog.objects.filter(entry=empty).exists()


def _set_onhand(space, pantry, onhand, shared_users=()):
    set_food_onhand(pantry['food'], onhand, user=pantry['user'], space=space,
                    household=pantry['household'], shared_users=list(shared_users), location=pantry['location'])


@pytest.mark.django_db
def test_set_food_onhand_true_adds_one_lot_and_a_second_call_adds_no_more(space_1, pantry):
    with scopes_disabled():
        _set_onhand(space_1, pantry, True)
        _set_onhand(space_1, pantry, True)

        assert InventoryEntry.objects.filter(food=pantry['food'], amount__gt=0).count() == 1


@pytest.mark.django_db
def test_set_food_onhand_true_adds_a_lot_when_only_another_household_has_the_food(space_1, pantry):
    with scopes_disabled():
        other = InventoryLocationFactory(space=space_1, household=HouseholdFactory(space=space_1), created_by=pantry['user'])
        _lot(space_1, pantry, 4, location=other)

        _set_onhand(space_1, pantry, True)

        assert InventoryEntry.objects.filter(food=pantry['food'], inventory_location=pantry['location'], amount__gt=0).count() == 1


@pytest.mark.django_db
def test_set_food_onhand_false_empties_the_lots_of_the_household(space_1, pantry):
    with scopes_disabled():
        lot = _lot(space_1, pantry, 3)

        _set_onhand(space_1, pantry, False)

        lot.refresh_from_db()
        assert lot.amount == 0


@pytest.mark.django_db
def test_set_food_onhand_clears_the_legacy_onhand_users_it_is_given_and_no_others(space_1, pantry):
    with scopes_disabled():
        sharer, bystander = UserFactory(space=space_1), UserFactory(space=space_1)
        pantry['food'].onhand_users.add(sharer, bystander)

        _set_onhand(space_1, pantry, True, shared_users=[sharer])

        assert set(pantry['food'].onhand_users.all()) == {bystander}


@pytest.mark.django_db
def test_default_location_is_not_a_freezer_when_the_household_has_another(space_1):
    """A food added without a location goes to the pantry, not to the freezer that happens to have the lowest id."""
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        InventoryLocationFactory(space=space_1, household=household, created_by=user, is_freezer=True)
        pantry = InventoryLocationFactory(space=space_1, household=household, created_by=user, is_freezer=False)

        assert get_or_create_default_inventory_location(household, user, space_1) == pantry


@pytest.mark.django_db
def test_default_location_is_the_freezer_when_it_is_the_only_one(space_1):
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        user = UserFactory(space=space_1)
        freezer = InventoryLocationFactory(space=space_1, household=household, created_by=user, is_freezer=True)

        assert get_or_create_default_inventory_location(household, user, space_1) == freezer
