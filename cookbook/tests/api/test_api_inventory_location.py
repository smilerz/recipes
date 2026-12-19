import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import UserSpace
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
