import json

import pytest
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


@pytest.mark.parametrize('automation_type', [Automation.FOOD_REPLACE, Automation.UNIT_REPLACE, Automation.NAME_REPLACE, Automation.DESCRIPTION_REPLACE, Automation.INSTRUCTION_REPLACE])
@pytest.mark.parametrize('field', ['param_1', 'param_2'])
def test_a_regex_rule_that_does_not_compile_is_refused(automation_type, field, u1_s1):
    body = {'type': automation_type, 'name': 'broken rule', 'param_1': '.*', 'param_2': 'a', 'param_3': 'b', field: '(unclosed'}

    r = u1_s1.post(reverse(LIST_URL), body, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Automation.objects.filter(name='broken rule').exists()


def test_a_rule_that_is_no_regex_type_keeps_any_text_in_its_params(u1_s1):
    r = u1_s1.post(reverse(LIST_URL), {'type': Automation.FOOD_ALIAS, 'name': 'plain alias', 'param_1': '(unclosed', 'param_2': 'x'}, content_type='application/json')

    assert r.status_code == 201


def test_a_regex_rule_that_compiles_is_created(u1_s1):
    r = u1_s1.post(reverse(LIST_URL), {'type': Automation.FOOD_REPLACE, 'name': 'good rule', 'param_1': '.*', 'param_2': '(a|b)+', 'param_3': 'c'}, content_type='application/json')

    assert r.status_code == 201


# ---------------------------------------------------------------------------------------------------------------------
# The cap of enabled rules of a type (D52): the helper applies no more, so no more are accepted
# ---------------------------------------------------------------------------------------------------------------------

CAPPED_TYPES = [Automation.TRANSPOSE_WORDS, Automation.DESCRIPTION_REPLACE, Automation.INSTRUCTION_REPLACE, Automation.FOOD_REPLACE, Automation.UNIT_REPLACE,
                Automation.NAME_REPLACE]


@pytest.fixture
def cap_of_two():
    from unittest.mock import patch
    with patch('cookbook.helper.automation_helper.MAX_RULES_PER_TYPE', 2, create=True):
        yield 2


def _rules_of(space, automation_type, user, count, **extra):
    with scopes_disabled():
        for i in range(count):
            Automation.objects.create(name=f'{automation_type} {i}', type=automation_type, param_1='a', param_2='b', created_by=user, space=space, **extra)


def _post_rule(client, automation_type, **extra):
    return client.post(reverse(LIST_URL), {'type': automation_type, 'name': 'one more', 'param_1': 'a', 'param_2': 'b', **extra}, content_type='application/json')


@pytest.mark.parametrize('automation_type', CAPPED_TYPES)
def test_a_rule_of_a_capped_type_is_refused_when_the_space_has_the_most_enabled(automation_type, u1_s1, space_1, cap_of_two):
    _rules_of(space_1, automation_type, auth.get_user(u1_s1), 2)

    r = _post_rule(u1_s1, automation_type)

    assert r.status_code == 400
    assert '2' in json.loads(r.content)['type'][0]
    with scopes_disabled():
        assert Automation.objects.filter(space=space_1, type=automation_type).count() == 2


@pytest.mark.parametrize('automation_type', CAPPED_TYPES)
def test_a_rule_of_a_capped_type_is_created_below_the_cap(automation_type, u1_s1, space_1, cap_of_two):
    _rules_of(space_1, automation_type, auth.get_user(u1_s1), 1)

    assert _post_rule(u1_s1, automation_type).status_code == 201


@pytest.mark.parametrize('automation_type', [Automation.FOOD_ALIAS, Automation.UNIT_ALIAS, Automation.KEYWORD_ALIAS, Automation.NEVER_UNIT])
def test_alias_rules_are_not_capped(automation_type, u1_s1, space_1, cap_of_two):
    _rules_of(space_1, automation_type, auth.get_user(u1_s1), 3)

    assert _post_rule(u1_s1, automation_type).status_code == 201


def test_disabled_rules_do_not_count_towards_the_cap(u1_s1, space_1, cap_of_two):
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 3, disabled=True)

    assert _post_rule(u1_s1, Automation.NAME_REPLACE).status_code == 201


def test_a_rule_created_disabled_is_allowed_at_the_cap(u1_s1, space_1, cap_of_two):
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 2)

    assert _post_rule(u1_s1, Automation.NAME_REPLACE, disabled=True).status_code == 201


def test_the_rules_of_another_type_or_space_do_not_count_towards_the_cap(u1_s1, u1_s2, space_1, space_2, cap_of_two):
    _rules_of(space_1, Automation.FOOD_REPLACE, auth.get_user(u1_s1), 2)
    _rules_of(space_2, Automation.NAME_REPLACE, auth.get_user(u1_s2), 2)

    assert _post_rule(u1_s1, Automation.NAME_REPLACE).status_code == 201


def test_a_rule_at_the_cap_can_still_be_edited(u1_s1, space_1, cap_of_two):
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 2)
    with scopes_disabled():
        rule = Automation.objects.filter(space=space_1).first()

    r = u1_s1.patch(reverse('api:automation-detail', args=[rule.id]), {'name': 'renamed'}, content_type='application/json')

    assert r.status_code == 200


def test_a_disabled_rule_cannot_be_enabled_at_the_cap(u1_s1, space_1, cap_of_two):
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 2)
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 1, disabled=True)
    with scopes_disabled():
        rule = Automation.objects.get(space=space_1, disabled=True)

    r = u1_s1.patch(reverse('api:automation-detail', args=[rule.id]), {'disabled': False}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert Automation.objects.get(pk=rule.id).disabled is True


def test_a_rule_cannot_change_into_a_full_capped_type(u1_s1, space_1, cap_of_two):
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 2)
    _rules_of(space_1, Automation.FOOD_REPLACE, auth.get_user(u1_s1), 1)
    with scopes_disabled():
        rule = Automation.objects.get(space=space_1, type=Automation.FOOD_REPLACE)

    r = u1_s1.patch(reverse('api:automation-detail', args=[rule.id]), {'type': Automation.NAME_REPLACE}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert Automation.objects.get(pk=rule.id).type == Automation.FOOD_REPLACE


def test_a_rule_can_be_edited_in_a_space_that_is_already_over_the_cap(u1_s1, space_1, cap_of_two):
    _rules_of(space_1, Automation.NAME_REPLACE, auth.get_user(u1_s1), 3)
    with scopes_disabled():
        rule = Automation.objects.filter(space=space_1).first()

    r = u1_s1.patch(reverse('api:automation-detail', args=[rule.id]), {'name': 'renamed'}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert Automation.objects.get(pk=rule.id).name == 'renamed'
