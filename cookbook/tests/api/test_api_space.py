import json

import pytest
from django.contrib import auth
from django.contrib.auth.models import Group
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Space, UserSpace
from recipes import settings

LIST_URL = 'api:space-list'
DETAIL_URL = 'api:space-detail'


@pytest.mark.parametrize("arg", [
    ['a_u', 403, 0],
    ['g1_s1', 200, 1],
    ['u1_s1', 200, 1],
    ['a1_s1', 200, 1],
    ['a2_s1', 200, 1],
])
def test_list_permission(arg, request, space_1, a1_s1):
    space_1.created_by = auth.get_user(a1_s1)
    space_1.save()
    c = request.getfixturevalue(arg[0])
    result = c.get(reverse(LIST_URL))
    assert result.status_code == arg[1]
    if arg[1] == 200:
        assert len(json.loads(result.content)['results']) == arg[2]


def test_list_multiple(u1_s1, space_1, space_2):
    # only member of one space
    u1_response = json.loads(u1_s1.get(reverse(LIST_URL)).content)
    assert len(u1_response['results']) == 1

    # add user to a second space
    us = UserSpace.objects.create(user=auth.get_user(u1_s1), space=space_2)
    us.groups.add(Group.objects.get(name='admin'))
    u1_response = json.loads(u1_s1.get(reverse(LIST_URL)).content)
    assert len(u1_response['results']) == 2

    # test /current/ endpoint to only return active space
    u1_response = json.loads(u1_s1.get(reverse('api:space-current')).content)
    assert u1_response['id'] == space_1.id


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 403],
    ['a1_s2', 404],
])
def test_update(arg, request, space_1, a1_s1):
    space_1.created_by = auth.get_user(a1_s1)
    space_1.save()
    with scopes_disabled():
        c = request.getfixturevalue(arg[0])
        r = c.patch(reverse(DETAIL_URL, args={space_1.id}), {'message': 'new'},
                    content_type='application/json')
        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 200:
            assert response['message'] == 'new'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 201],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2):
    c = request.getfixturevalue(arg[0])
    r = c.post(reverse(LIST_URL), {'name': 'a space made by the test'}, content_type='application/json')
    assert r.status_code == arg[1]
    with scopes_disabled():
        assert Space.objects.filter(name='a space made by the test').count() == (1 if arg[1] == 201 else 0)


def test_delete(u1_s1, u1_s2, a1_s1, space_1):
    space_1.created_by = auth.get_user(a1_s1)
    space_1.save()
    # user cannot delete space
    r = u1_s1.delete(reverse(DETAIL_URL, args={space_1.id}))
    assert r.status_code == 403

    # event the space owner cannot delete his space over the api (this might change later but for now it's only available in the UI)
    r = a1_s1.delete(reverse(DETAIL_URL, args={space_1.id}))
    assert r.status_code == 405
    with scopes_disabled():
        assert Space.objects.filter(pk=space_1.id).exists()


@pytest.mark.parametrize('creator', ['a1_s1', 's1_s1'])
def test_a_new_space_starts_with_the_default_ai_settings_whoever_creates_it(creator, request):
    r = request.getfixturevalue(creator).post(
        reverse(LIST_URL),
        {'name': 'test', 'ai_enabled': not settings.SPACE_AI_ENABLED, 'ai_credits_monthly': settings.SPACE_AI_CREDITS_MONTHLY + 100, 'ai_credits_balance': 100},
        content_type='application/json')

    assert r.status_code == 201
    response = json.loads(r.content)
    assert response['ai_enabled'] == settings.SPACE_AI_ENABLED
    assert response['ai_credits_monthly'] == settings.SPACE_AI_CREDITS_MONTHLY
    assert response['ai_credits_balance'] == 0


def _patch_ai_settings(client, space):
    space.created_by = auth.get_user(client)
    space.ai_enabled = False
    space.ai_credits_monthly = 0
    space.ai_credits_balance = 0
    space.save()

    r = client.patch(reverse(DETAIL_URL, args={space.id}), {'ai_enabled': True, 'ai_credits_monthly': 100, 'ai_credits_balance': 100},
                     content_type='application/json')
    assert r.status_code == 200
    space.refresh_from_db()


def test_the_owner_cannot_change_the_ai_settings_of_the_space(space_1, a1_s1):
    _patch_ai_settings(a1_s1, space_1)

    assert space_1.ai_enabled is False
    assert space_1.ai_credits_monthly == 0
    assert space_1.ai_credits_balance == 0


def test_a_superuser_can_change_the_ai_settings_of_the_space(space_1, s1_s1):
    _patch_ai_settings(s1_s1, space_1)

    assert space_1.ai_enabled is True
    assert space_1.ai_credits_monthly == 100
    assert space_1.ai_credits_balance == 100


def test_creating_a_space_beyond_the_number_a_user_may_own_is_refused(a1_s1):
    from cookbook.models import UserPreference
    user = auth.get_user(a1_s1)
    with scopes_disabled():
        UserPreference.objects.filter(user=user).update(max_owned_spaces=1)

    first = a1_s1.post(reverse(LIST_URL), {'name': 'one'}, content_type='application/json')
    second = a1_s1.post(reverse(LIST_URL), {'name': 'two'}, content_type='application/json')

    assert first.status_code == 201
    assert second.status_code == 400
    assert '(1)' in second.content.decode()
    with scopes_disabled():
        assert Space.objects.filter(created_by=user, name__in=['one', 'two']).count() == 1


def test_the_owner_cannot_raise_the_limits_of_the_space(space_1, a1_s1):
    space_1.created_by = auth.get_user(a1_s1)
    space_1.max_users, space_1.max_recipes, space_1.max_file_storage_mb = 1, 2, 3
    space_1.save()

    r = a1_s1.patch(reverse(DETAIL_URL, args={space_1.id}), {'max_users': 99, 'max_recipes': 99, 'max_file_storage_mb': 99}, content_type='application/json')

    assert r.status_code == 200
    space_1.refresh_from_db()
    assert (space_1.max_users, space_1.max_recipes, space_1.max_file_storage_mb) == (1, 2, 3)


def test_a_guest_does_not_see_the_ai_credit_balance_of_the_space(g1_s1, space_1):
    r = g1_s1.get(reverse(DETAIL_URL, args={space_1.id}))

    assert r.status_code == 200, r.content
    assert 'ai_credits_balance' not in json.loads(r.content)


def test_a_guest_does_not_see_the_ai_credit_balance_in_the_space_list(g1_s1, space_1):
    r = g1_s1.get(reverse(LIST_URL))

    assert r.status_code == 200, r.content
    assert all('ai_credits_balance' not in space for space in json.loads(r.content)['results'])


@pytest.mark.parametrize('who', ['u1_s1', 'a1_s1'])
def test_a_user_and_an_admin_see_the_ai_credit_balance_of_the_space(who, request, space_1):
    with scopes_disabled():
        space_1.ai_credits_balance = 42
        space_1.save()
    c = request.getfixturevalue(who)

    r = c.get(reverse(DETAIL_URL, args={space_1.id}))

    assert r.status_code == 200, r.content
    assert json.loads(r.content)['ai_credits_balance'] == 42


def test_a_guest_of_a_space_does_not_see_its_balance_even_when_they_are_an_admin_of_the_active_space(g1_s1, space_1, space_2):
    user = auth.get_user(g1_s1)
    with scopes_disabled():
        space_2.ai_credits_balance = 7
        space_2.save()
        UserSpace.objects.filter(user=user).update(active=False)  # space 1, where they are a guest, stops being the active one
        admin_in_2 = UserSpace.objects.create(user=user, space=space_2, active=True)
        admin_in_2.groups.add(Group.objects.get(name='admin'))

    results = json.loads(g1_s1.get(reverse(LIST_URL)).content)['results']

    by_id = {space['id']: space for space in results}
    assert 'ai_credits_balance' not in by_id[space_1.id]
    assert by_id[space_2.id]['ai_credits_balance'] == 7
