import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import InventoryLocation, UserSpace
from cookbook.tests.factories import HouseholdFactory, InventoryLocationFactory

LIST_URL = 'api:inventorylocation-list'


def household_of(client, space):
    """The household the test user belongs to; a household sees only its own locations."""
    with scopes_disabled():
        household = HouseholdFactory(space=space)
        UserSpace.objects.filter(user=auth.get_user(client), space=space).update(household=household)
    return household


def get_result_names(response):
    return [e['name'] for e in json.loads(response.content)['results']]


# Defect found during UAT: InventoryLocationViewSet.get_queryset() was a bare
# `.filter(space=...)` — no `query` param handling (unlike sibling model viewsets, which extend
# FuzzyFilterMixin) and no ORDER BY, so location pickers silently returned "No Results" for a
# location outside the default page, and the reachable subset was non-deterministic across
# requests once a space had more locations than the page size.
@pytest.mark.django_db
def test_query_param_filters_by_name(u1_s1, space_1):
    household = household_of(u1_s1, space_1)
    match = InventoryLocationFactory(space=space_1, household=household, name='UAT-PEL Pantry')
    other = InventoryLocationFactory(space=space_1, household=household, name='Bar Cart')

    names = get_result_names(u1_s1.get(reverse(LIST_URL), {'query': 'UAT-PEL Pantry'}))

    assert match.name in names
    assert other.name not in names


@pytest.mark.django_db
def test_list_is_deterministically_ordered_by_name(u1_s1, space_1):
    household = household_of(u1_s1, space_1)
    InventoryLocationFactory(space=space_1, household=household, name='Zebra Shelf')
    InventoryLocationFactory(space=space_1, household=household, name='Apple Bin')
    InventoryLocationFactory(space=space_1, household=household, name='Mango Rack')

    names = get_result_names(u1_s1.get(reverse(LIST_URL), {'page_size': 100}))

    assert len(names) >= 3
    assert names == sorted(names, key=str.lower)


# A household's locations belong to that household: reading them is already limited to it (see test_api_upstream_scoping), and so is writing them.
DETAIL_URL = 'api:inventorylocation-detail'


def household_data(household):
    return {'id': household.pk, 'name': household.name}


def own_and_other_household(client, space):
    mine = household_of(client, space)
    with scopes_disabled():
        theirs = HouseholdFactory(space=space)
    return mine, theirs


@pytest.mark.django_db
def test_a_location_can_be_created_in_the_users_own_household(u1_s1, space_1):
    mine, _ = own_and_other_household(u1_s1, space_1)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'Cellar', 'is_freezer': False, 'household': household_data(mine)}, content_type='application/json')

    assert r.status_code == 201, r.content
    assert json.loads(r.content)['household']['id'] == mine.pk


@pytest.mark.django_db
def test_a_location_cannot_be_created_in_another_household(u1_s1, space_1):
    _, theirs = own_and_other_household(u1_s1, space_1)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'Sneaky', 'is_freezer': False, 'household': household_data(theirs)}, content_type='application/json')

    assert r.status_code == 400, r.content
    with scopes_disabled():
        assert not InventoryLocation.objects.filter(name='Sneaky').exists()


@pytest.mark.django_db
def test_a_location_cannot_be_created_by_a_user_without_a_household(u1_s1, space_1):
    with scopes_disabled():
        theirs = HouseholdFactory(space=space_1)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'Sneaky', 'is_freezer': False, 'household': household_data(theirs)}, content_type='application/json')

    assert r.status_code == 400, r.content
    with scopes_disabled():
        assert not InventoryLocation.objects.filter(name='Sneaky').exists()


@pytest.mark.django_db
def test_a_location_cannot_be_moved_to_another_household(u1_s1, space_1):
    mine, theirs = own_and_other_household(u1_s1, space_1)
    with scopes_disabled():
        location = InventoryLocationFactory(space=space_1, household=mine)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[location.pk]), {'household': household_data(theirs)}, content_type='application/json')

    assert r.status_code == 400, r.content
    with scopes_disabled():
        location.refresh_from_db()
        assert location.household_id == mine.pk


@pytest.mark.django_db
def test_a_location_of_the_users_own_household_can_be_renamed(u1_s1, space_1):
    mine, _ = own_and_other_household(u1_s1, space_1)
    with scopes_disabled():
        location = InventoryLocationFactory(space=space_1, household=mine, name='Old')

    r = u1_s1.patch(reverse(DETAIL_URL, args=[location.pk]), {'name': 'New'}, content_type='application/json')

    assert r.status_code == 200, r.content
    with scopes_disabled():
        location.refresh_from_db()
        assert location.name == 'New'


@pytest.mark.django_db
def test_a_location_of_another_household_cannot_be_renamed(u1_s1, space_1):
    _, theirs = own_and_other_household(u1_s1, space_1)
    with scopes_disabled():
        location = InventoryLocationFactory(space=space_1, household=theirs, name='Theirs')

    r = u1_s1.patch(reverse(DETAIL_URL, args=[location.pk]), {'name': 'Mine now'}, content_type='application/json')

    assert r.status_code == 404
    with scopes_disabled():
        location.refresh_from_db()
        assert location.name == 'Theirs'


@pytest.mark.django_db
def test_a_location_of_another_household_cannot_be_deleted(u1_s1, space_1):
    _, theirs = own_and_other_household(u1_s1, space_1)
    with scopes_disabled():
        location = InventoryLocationFactory(space=space_1, household=theirs)

    r = u1_s1.delete(reverse(DETAIL_URL, args=[location.pk]))

    assert r.status_code == 404
    with scopes_disabled():
        assert InventoryLocation.objects.filter(pk=location.pk).exists()


@pytest.mark.parametrize('client_name, status', [('a_u', 403), ('g1_s1', 403), ('u1_s1', 200)])
def test_list_permission(client_name, status, request):
    assert request.getfixturevalue(client_name).get(reverse(LIST_URL)).status_code == status


@pytest.mark.django_db
def test_a_location_of_the_users_own_household_can_be_deleted(u1_s1, space_1):
    mine, _ = own_and_other_household(u1_s1, space_1)
    with scopes_disabled():
        location = InventoryLocationFactory(space=space_1, household=mine)

    assert u1_s1.delete(reverse('api:inventorylocation-detail', args=[location.id])).status_code == 204
    with scopes_disabled():
        assert not InventoryLocation.objects.filter(id=location.id).exists()


@pytest.mark.django_db
def test_a_user_of_another_space_cannot_see_or_change_a_location(u1_s1, u1_s2, space_1, space_2):
    mine = household_of(u1_s1, space_1)
    household_of(u1_s2, space_2)
    with scopes_disabled():
        location = InventoryLocationFactory(space=space_1, household=mine)
    url = reverse('api:inventorylocation-detail', args=[location.id])

    assert location.id not in [row['id'] for row in json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']]
    assert u1_s2.get(url).status_code == 404
    assert u1_s2.patch(url, {'name': 'taken'}, content_type='application/json').status_code == 404
    assert u1_s2.delete(url).status_code == 404
    with scopes_disabled():
        assert InventoryLocation.objects.get(id=location.id).name == location.name
