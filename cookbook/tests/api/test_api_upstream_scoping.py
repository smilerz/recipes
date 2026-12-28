import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import (AiProvider, CustomFilter, Food, Household, InventoryEntry, InventoryLocation, Space, UserPreference, UserSpace)
from cookbook.tests.factories import InventoryEntryFactory, FoodFactory, UserFactory, HouseholdFactory, InventoryLocationFactory, MealTypeFactory


def patch(client, name, pk, data):
    return client.patch(reverse(name, args=[pk]), data, content_type='application/json')


def make_owner(client, space):
    user = auth.get_user(client)
    with scopes_disabled():
        space.created_by = user
        space.save()
    return user


@pytest.mark.django_db
def test_user_space_patch_cannot_rename_a_household_of_another_space(a1_s1, space_1, space_2):
    owner = make_owner(a1_s1, space_1)
    with scopes_disabled():
        foreign = HouseholdFactory(space=space_2, name='original')
        member = UserSpace.objects.get(user=owner, space=space_1)

    r = patch(a1_s1, 'api:userspace-detail', member.pk, {'household': {'id': foreign.pk, 'name': 'Hacked'}})

    assert r.status_code == 400
    assert json.loads(r.content) == {'household': 'This object does not exist in your space.'}
    with scopes_disabled():
        foreign.refresh_from_db()
        member.refresh_from_db()
        assert foreign.name == 'original'
        assert member.household_id != foreign.pk


@pytest.mark.django_db
def test_user_space_patch_cannot_move_a_member_into_a_household_of_another_space_by_id(a1_s1, space_1, space_2):
    owner = make_owner(a1_s1, space_1)
    with scopes_disabled():
        foreign = HouseholdFactory(space=space_2, name='original')
        member = UserSpace.objects.get(user=owner, space=space_1)

    r = patch(a1_s1, 'api:userspace-detail', member.pk, {'household': foreign.pk})

    with scopes_disabled():
        member.refresh_from_db()
        assert member.household_id != foreign.pk
    assert r.status_code in (400, 403, 404)


@pytest.mark.django_db
def test_user_preference_patch_cannot_rename_a_meal_type_of_another_space(u1_s1, space_2):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        foreign = MealTypeFactory(space=space_2, name='original')

    patch(u1_s1, 'api:userpreference-detail', user.pk, {'default_meal_type': {'id': foreign.pk, 'name': 'Hacked'}})

    with scopes_disabled():
        foreign.refresh_from_db()
        assert foreign.name == 'original'
        assert UserPreference.objects.get(user=user).default_meal_type_id != foreign.pk


@pytest.mark.django_db
def test_recipe_book_patch_cannot_rename_a_custom_filter_of_another_space(u1_s1, space_1, space_2):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        other_user = UserFactory(space=space_2)
        foreign = CustomFilter.objects.create(name='original', type='RECIPE', search='{}', created_by=other_user, space=space_2)
    created = u1_s1.post(reverse('api:recipebook-list'), {'name': 'book', 'description': '', 'shared': []}, content_type='application/json')
    assert created.status_code == 201
    book_id = json.loads(created.content)['id']

    patch(u1_s1, 'api:recipebook-detail', book_id, {'filter': {'id': foreign.pk, 'name': 'Hacked'}})

    with scopes_disabled():
        foreign.refresh_from_db()
        assert foreign.name == 'original'
    assert user


@pytest.mark.django_db
def test_inventory_location_patch_cannot_rename_a_household_of_another_space(u1_s1, space_1, space_2):
    with scopes_disabled():
        mine = Household.objects.create(name='mine', space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u1_s1), space=space_1).update(household=mine)
        loc = InventoryLocationFactory(space=space_1, household=mine)
        foreign = HouseholdFactory(space=space_2, name='original')

    r = patch(u1_s1, 'api:inventorylocation-detail', loc.pk, {'household': {'id': foreign.pk, 'name': 'Hacked'}})

    assert r.status_code == 400
    with scopes_disabled():
        foreign.refresh_from_db()
        loc.refresh_from_db()
        assert foreign.name == 'original'
        assert loc.household_id != foreign.pk


@pytest.mark.django_db
def test_food_patch_cannot_rename_a_substitute_food_of_another_space(u1_s1, space_1, space_2):
    with scopes_disabled():
        food = FoodFactory(space=space_1)
        foreign = FoodFactory(space=space_2, name='original')

    u1_s1.raise_request_exception = False
    r = patch(u1_s1, 'api:food-detail', food.pk, {'substitute': [{'id': foreign.pk, 'name': 'Hacked'}]})

    assert r.status_code in (400, 403, 404)
    with scopes_disabled():
        foreign.refresh_from_db()
        assert foreign.name == 'original'
        assert not Food.objects.get(pk=food.pk).substitute.filter(pk=foreign.pk).exists()


@pytest.mark.django_db
def test_space_patch_cannot_use_an_ai_provider_of_another_space(a1_s1, space_1, space_2):
    make_owner(a1_s1, space_1)
    with scopes_disabled():
        foreign = AiProvider.objects.create(name='original', space=space_2, api_key='k', model_name='m')

    r = patch(a1_s1, 'api:space-detail', space_1.pk, {'ai_default_provider': {'id': foreign.pk, 'name': 'Hacked'}})

    assert r.status_code == 400
    assert json.loads(r.content) == {'aiprovider': 'This object does not exist in your space.'}
    with scopes_disabled():
        foreign.refresh_from_db()
        assert foreign.name == 'original'
        assert Space.objects.get(pk=space_1.pk).ai_default_provider_id != foreign.pk


@pytest.mark.django_db
def test_inventory_location_list_only_shows_the_locations_of_the_users_household(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        mine = Household.objects.create(name='mine', space=space_1)
        theirs = Household.objects.create(name='theirs', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=mine)
        my_loc = InventoryLocationFactory(space=space_1, household=mine)
        their_loc = InventoryLocationFactory(space=space_1, household=theirs)

    ids = [x['id'] for x in json.loads(u1_s1.get(reverse('api:inventorylocation-list')).content)['results']]

    assert my_loc.pk in ids
    assert their_loc.pk not in ids


@pytest.mark.django_db
def test_inventory_entry_cannot_be_created_in_a_location_of_another_household(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        mine = Household.objects.create(name='mine', space=space_1)
        theirs = Household.objects.create(name='theirs', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=mine)
        their_loc = InventoryLocationFactory(space=space_1, household=theirs)
        food = FoodFactory(space=space_1)

    r = u1_s1.post(reverse('api:inventoryentry-list'), {
        'inventory_location': {'id': their_loc.pk, 'name': their_loc.name, 'household': {'id': theirs.pk, 'name': theirs.name}},
        'food': {'id': food.pk, 'name': food.name},
        'unit': None,
        'amount': 1,
    }, content_type='application/json')

    with scopes_disabled():
        assert not InventoryEntry.objects.filter(inventory_location=their_loc).exists()
    assert r.status_code == 400
    assert 'inventory_location' in json.loads(r.content)


@pytest.mark.django_db
@pytest.mark.parametrize('no_household_id', [False, True], ids=['household_by_id', 'household_without_id'])
def test_inventory_entry_cannot_create_a_new_location_in_another_household(no_household_id, u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        mine = Household.objects.create(name='mine', space=space_1)
        theirs = Household.objects.create(name='theirs', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=mine)
        food = FoodFactory(space=space_1)

    r = u1_s1.post(reverse('api:inventoryentry-list'), {
        'inventory_location': {'name': 'new location', 'household': {'name': 'brand new'} if no_household_id else {'id': theirs.pk, 'name': theirs.name}},
        'food': {'id': food.pk, 'name': food.name},
        'unit': None,
        'amount': 1,
    }, content_type='application/json')

    assert r.status_code == 400
    assert json.loads(r.content) == {'inventory_location': {'household': ['A location can only belong to your own household.']}}
    with scopes_disabled():
        assert not InventoryEntry.objects.filter(food=food).exists()
        assert not InventoryLocation.objects.filter(name='new location').exists()
        assert not Household.objects.filter(name='brand new').exists()


@pytest.mark.django_db
def test_inventory_entry_cannot_be_moved_to_a_location_of_another_household(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        mine = Household.objects.create(name='mine', space=space_1)
        theirs = Household.objects.create(name='theirs', space=space_1)
        UserSpace.objects.filter(user=user, space=space_1).update(household=mine)
        my_loc = InventoryLocationFactory(space=space_1, household=mine)
        their_loc = InventoryLocationFactory(space=space_1, household=theirs)
        entry = InventoryEntryFactory(space=space_1, inventory_location=my_loc, created_by=user)

    r = u1_s1.patch(reverse('api:inventoryentry-detail', args=[entry.pk]),
                    {'inventory_location': {'id': their_loc.pk, 'name': their_loc.name, 'household': {'id': theirs.pk, 'name': theirs.name}}},
                    content_type='application/json')

    with scopes_disabled():
        assert InventoryEntry.objects.get(pk=entry.pk).inventory_location_id == my_loc.pk
    assert r.status_code == 400
    assert 'inventory_location' in json.loads(r.content)
