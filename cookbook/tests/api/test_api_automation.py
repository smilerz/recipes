import json

from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Automation

LIST_URL = 'api:automation-list'
STATS_URL = 'api:automation-stats'


def get_stats(client):
    """Helper to GET the dedicated automation stats endpoint and return parsed results."""
    r = client.get(reverse(STATS_URL))
    assert r.status_code == 200
    return json.loads(r.content)


def test_stats_count_only_the_automations_of_the_space(u1_s1, space_2):
    user = auth.get_user(u1_s1)
    baseline = get_stats(u1_s1)
    with scopes_disabled():
        Automation.objects.create(name='other_on', type=Automation.FOOD_ALIAS, disabled=False, created_by=user, space=space_2)
        Automation.objects.create(name='other_off', type=Automation.FOOD_ALIAS, disabled=True, created_by=user, space=space_2)

    assert get_stats(u1_s1) == baseline


def test_stats_enabled_disabled_counts(u1_s1, space_1):
    """enabled/disabled split the automations by the disabled flag; total counts all."""
    user = auth.get_user(u1_s1)
    baseline = get_stats(u1_s1)
    Automation.objects.create(name='a_on', type=Automation.FOOD_ALIAS, disabled=False, created_by=user, space=space_1)
    Automation.objects.create(name='a_on_2', type=Automation.FOOD_ALIAS, disabled=False, created_by=user, space=space_1)
    Automation.objects.create(name='a_off', type=Automation.FOOD_ALIAS, disabled=True, created_by=user, space=space_1)

    stats = get_stats(u1_s1)
    assert stats['total'] == baseline['total'] + 3
    assert stats['enabled'] == baseline['enabled'] + 2
    assert stats['disabled'] == baseline['disabled'] + 1


# AutomationViewSet extended StandardFilterModelViewSet (bare icontains) — fuzzy-matching UAT batch
# swapped it onto FuzzyFilterMixin for real search.
def test_query_param_filters_by_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    match = Automation.objects.create(name='Sodium Alias', type=Automation.FOOD_ALIAS, created_by=user, space=space_1)
    other = Automation.objects.create(name='Fiber Alias', type=Automation.FOOD_ALIAS, created_by=user, space=space_1)

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'query': 'Sodium'}).content)['results']]

    assert match.name in names
    assert other.name not in names


def test_ordering_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    Automation.objects.create(name='zzz_auto', type=Automation.FOOD_ALIAS, created_by=user, space=space_1)
    Automation.objects.create(name='aaa_auto', type=Automation.FOOD_ALIAS, created_by=user, space=space_1)

    asc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=name').content)
    assert asc['results'][0]['name'] == 'aaa_auto'

    desc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=-name').content)
    assert desc['results'][0]['name'] == 'zzz_auto'
