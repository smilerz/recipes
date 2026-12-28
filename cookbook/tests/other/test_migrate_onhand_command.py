from io import StringIO

import pytest
from django.core.management import call_command
from django_scopes import scopes_disabled

from cookbook.models import Household, InventoryEntry, InventoryLocation, InventoryLog, UserSpace
from cookbook.tests.factories import FoodFactory, UserFactory


@pytest.fixture
def onhand_food_two_members(space_1):
    """A food on hand for two users who share one household in space_1."""
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space_1)
        user1 = UserFactory(space=space_1)
        user2 = UserFactory(space=space_1)
        UserSpace.objects.create(user=user1, space=space_1, household=household, active=True)
        UserSpace.objects.create(user=user2, space=space_1, household=household, active=True)
        food = FoodFactory(space=space_1)
        food.onhand_users.add(user1, user2)
    return household, food


@pytest.mark.django_db
def test_migrate_one_entry_per_household(onhand_food_two_members):
    """Two household members on hand for one food -> a single deduped lot for the household."""
    household, food = onhand_food_two_members

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        assert InventoryEntry.objects.filter(
            food=food, inventory_location__household=household, amount__gt=0,
        ).count() == 1


@pytest.mark.django_db
def test_migrate_idempotent(onhand_food_two_members):
    """Re-running the migration creates nothing new."""
    household, food = onhand_food_two_members

    call_command('migrate_onhand_to_inventory')
    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        assert InventoryEntry.objects.filter(
            food=food, inventory_location__household=household, amount__gt=0,
        ).count() == 1


@pytest.mark.django_db
def test_migrate_dry_run_writes_nothing(onhand_food_two_members):
    household, food = onhand_food_two_members

    call_command('migrate_onhand_to_inventory', '--dry-run')

    with scopes_disabled():
        assert InventoryEntry.objects.filter(food=food).count() == 0


@pytest.mark.django_db
def test_migrate_autocreates_default_location(onhand_food_two_members):
    """No InventoryLocation for the household -> a default 'Pantry' one is auto-created."""
    household, food = onhand_food_two_members
    with scopes_disabled():
        assert InventoryLocation.objects.filter(household=household).count() == 0

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        assert InventoryLocation.objects.filter(household=household).count() == 1
        entry = InventoryEntry.objects.get(food=food)
        assert entry.inventory_location.household_id == household.id


@pytest.mark.django_db
def test_migrate_skips_user_without_household(space_1):
    """An onhand user whose UserSpace has no household is reported, not silently migrated."""
    with scopes_disabled():
        user = UserFactory(space=space_1)
        UserSpace.objects.create(user=user, space=space_1, household=None, active=True)
        food = FoodFactory(space=space_1)
        food.onhand_users.add(user)

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        assert InventoryEntry.objects.filter(food=food).count() == 0


@pytest.mark.django_db
def test_migrate_separate_households_each_get_a_lot(space_1):
    """A food on hand for users in two different households gets one lot per household."""
    with scopes_disabled():
        hh_a = Household.objects.create(name='a', space=space_1)
        hh_b = Household.objects.create(name='b', space=space_1)
        user_a = UserFactory(space=space_1)
        user_b = UserFactory(space=space_1)
        UserSpace.objects.create(user=user_a, space=space_1, household=hh_a, active=True)
        UserSpace.objects.create(user=user_b, space=space_1, household=hh_b, active=True)
        food = FoodFactory(space=space_1)
        food.onhand_users.add(user_a, user_b)

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        assert InventoryEntry.objects.filter(food=food, inventory_location__household=hh_a, amount__gt=0).count() == 1
        assert InventoryEntry.objects.filter(food=food, inventory_location__household=hh_b, amount__gt=0).count() == 1


def _run(*args):
    out = StringIO()
    call_command('migrate_onhand_to_inventory', *args, stdout=out)
    return out.getvalue()


@pytest.mark.django_db
def test_migrated_lot_is_one_without_a_unit_by_an_onhand_user_and_is_logged(onhand_food_two_members, space_1):
    """The lot holds an amount of 1 and no unit, belongs to the space, names one of the on hand users and has its add log."""
    household, food = onhand_food_two_members

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        entry = InventoryEntry.objects.get(food=food)
        assert entry.amount == 1
        assert entry.unit is None
        assert entry.space == space_1
        assert entry.created_by in food.onhand_users.all()
        log = InventoryLog.objects.get(entry=entry)
        assert (log.booking_type, log.old_amount, log.new_amount) == (InventoryLog.B_ADD, 0, 1)
        assert log.new_inventory_location == entry.inventory_location


@pytest.mark.django_db
def test_migrate_default_location_is_the_pantry_of_the_household(onhand_food_two_members):
    household, food = onhand_food_two_members

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        location = InventoryLocation.objects.get(household=household)
        assert location.name == 'Pantry'
        assert InventoryEntry.objects.get(food=food).inventory_location == location


@pytest.mark.django_db
def test_migrate_second_run_changes_no_lot_and_adds_no_log(onhand_food_two_members):
    household, food = onhand_food_two_members
    call_command('migrate_onhand_to_inventory')
    with scopes_disabled():
        entry = InventoryEntry.objects.get(food=food)
        before = (entry.id, entry.amount, entry.updated_at)

    call_command('migrate_onhand_to_inventory')

    with scopes_disabled():
        entry = InventoryEntry.objects.get(food=food)
        assert (entry.id, entry.amount, entry.updated_at) == before
        assert InventoryLog.objects.filter(entry=entry).count() == 1
        assert InventoryLocation.objects.filter(household=household).count() == 1


@pytest.mark.django_db
def test_migrate_dry_run_creates_no_location_and_no_log(onhand_food_two_members):
    household, food = onhand_food_two_members

    _run('--dry-run')

    with scopes_disabled():
        assert InventoryLocation.objects.filter(household=household).count() == 0
        assert InventoryLog.objects.count() == 0


@pytest.mark.django_db
def test_migrate_reports_what_it_created_and_what_it_skipped(onhand_food_two_members, space_1):
    household, food = onhand_food_two_members
    with scopes_disabled():
        user = UserFactory(space=space_1)
        UserSpace.objects.create(user=user, space=space_1, household=None, active=True)
        food.onhand_users.add(user)

    assert '1 lots created, 0 skipped (already stocked), 1 skipped (user has no household)' in _run()
    assert '0 lots created, 1 skipped (already stocked), 1 skipped (user has no household)' in _run()


@pytest.mark.django_db
def test_migrate_dry_run_says_what_it_would_do(onhand_food_two_members):
    household, food = onhand_food_two_members

    output = _run('--dry-run')

    assert f'CREATE: {food.name} -> household hh' in output
    assert '[DRY RUN] Done: 1 lots created' in output
