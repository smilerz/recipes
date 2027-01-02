import json
from unittest.mock import patch

import pytest
from allauth.mfa.models import Authenticator
from django.contrib import auth
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled
from oauth2_provider.models import AccessToken

LIST_URL = 'api:accesstoken-list'
DETAIL_URL = 'api:accesstoken-detail'


@pytest.fixture()
def obj_1(u1_s1):
    return AccessToken.objects.create(user=auth.get_user(u1_s1), scope='test', expires=timezone.now() + timezone.timedelta(days=365 * 5), token='test1')


@pytest.fixture()
def obj_2(u1_s1):
    return AccessToken.objects.create(user=auth.get_user(u1_s1), scope='test', expires=timezone.now() + timezone.timedelta(days=365 * 5), token='test2')


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(obj_1, obj_2, u1_s1, u1_s2, space_2):
    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)) == 2
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)) == 0

    obj_1.user = auth.get_user(u1_s2)
    obj_1.save()

    assert len(json.loads(u1_s1.get(reverse(LIST_URL)).content)) == 1
    assert len(json.loads(u1_s2.get(reverse(LIST_URL)).content)) == 1


def test_token_visibility(u1_s1, obj_1):
    # tokens should only be returned on the first API request (first 15 seconds)
    at = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).content)
    assert at['token'] == obj_1.token
    with scopes_disabled():
        obj_1.created = timezone.now() - timezone.timedelta(seconds=16)
        obj_1.save()
    at = json.loads(u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).content)
    assert at['token'] != obj_1.token


def _token_shown(client, token, age, scope='test'):
    with scopes_disabled():
        token.scope = scope
        token.created = timezone.now() - age
        token.save()
    return json.loads(client.get(reverse(DETAIL_URL, args=[token.id])).content)['token']


@pytest.mark.parametrize("age", [
    timezone.timedelta(days=1, seconds=5),
    timezone.timedelta(days=30, seconds=1),
    timezone.timedelta(days=400),
])
def test_token_stays_hidden_however_old_it_is(u1_s1, obj_1, age):
    # the age is read as a whole, not as its seconds part: a day and 5 seconds is old, not 5 seconds
    assert _token_shown(u1_s1, obj_1, age) == f'tda_************_******_***********{obj_1.token[-4:]}'


def test_token_is_shown_in_full_just_after_it_is_created(u1_s1, obj_1):
    assert _token_shown(u1_s1, obj_1, timezone.timedelta(seconds=5)) == obj_1.token


@pytest.mark.parametrize("scope", ['bookmarklet', 'mealplan'])
def test_bookmarklet_and_mealplan_tokens_are_always_shown_in_full(u1_s1, obj_1, scope):
    assert _token_shown(u1_s1, obj_1, timezone.timedelta(days=100), scope) == obj_1.token


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 404],
    ['u1_s1', 200],
    ['a1_s1', 404],
    ['g1_s2', 404],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_update(arg, request, obj_1):
    c = request.getfixturevalue(arg[0])
    r = c.patch(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        ),
        {'scope': 'read write'},
        content_type='application/json'
    )
    assert r.status_code == arg[1]
    # what was stored: the new scope for the owner, the old one for anyone refused
    assert AccessToken.objects.get(id=obj_1.id).scope == ('read write' if arg[1] == 200 else 'test')


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 201],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2, u2_s1, recipe_1_s1):
    c = request.getfixturevalue(arg[0])
    r = c.post(
        reverse(LIST_URL),
        {'scope': 'read', 'expires': timezone.now() + timezone.timedelta(days=365 * 5)},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['scope'] == 'read'
    # a token is stored for an allowed request, none for a refused one
    assert AccessToken.objects.filter(scope='read').count() == (1 if arg[1] == 201 else 0)


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )
    assert r.status_code == 404
    assert AccessToken.objects.filter(id=obj_1.id).exists()

    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )
    assert r.status_code == 204
    assert not AccessToken.objects.filter(id=obj_1.id).exists()


ROTATE_URL = 'api:accesstoken-rotate'


def make_scoped_token(client, scope='mealplan'):
    return AccessToken.objects.create(user=auth.get_user(client), scope=scope, token=f'tda_rot_{scope}',
                                      expires=timezone.now() + timezone.timedelta(days=365 * 5))


def rotate(client, token, grace_days=None):
    body = {} if grace_days is None else {'grace_days': grace_days}
    return client.post(reverse(ROTATE_URL, args=[token.id]), body, content_type='application/json')


@pytest.mark.parametrize('scope', ['mealplan', 'bookmarklet'])
def test_rotate_returns_a_new_token_of_the_same_scope(u1_s1, scope):
    old = make_scoped_token(u1_s1, scope)

    r = rotate(u1_s1, old, 0)

    assert r.status_code == 200
    new = json.loads(r.content)
    assert new['id'] != old.id
    assert new['scope'] == scope
    assert new['token'] != old.token and new['token'].startswith('tda_')
    assert timezone.datetime.fromisoformat(new['expires']) > timezone.now() + timezone.timedelta(days=365 * 4)


def test_rotate_without_grace_stops_the_old_token_at_once(u1_s1):
    old = make_scoped_token(u1_s1)

    rotate(u1_s1, old, 0)

    old.refresh_from_db()
    assert old.expires <= timezone.now()
    assert not old.is_valid()


def test_rotate_with_grace_keeps_the_old_token_working_for_that_long(u1_s1):
    old = make_scoped_token(u1_s1)

    rotate(u1_s1, old, 7)

    old.refresh_from_db()
    assert old.is_valid()
    assert timezone.timedelta(days=6) < old.expires - timezone.now() <= timezone.timedelta(days=7)


def test_rotate_never_lengthens_an_old_token_that_expires_sooner_than_the_grace(u1_s1):
    old = make_scoped_token(u1_s1)
    old.expires = timezone.now() + timezone.timedelta(days=2)
    old.save()

    rotate(u1_s1, old, 30)

    old.refresh_from_db()
    assert old.expires - timezone.now() <= timezone.timedelta(days=2)


def test_rotate_defaults_to_stopping_the_old_token_at_once(u1_s1):
    old = make_scoped_token(u1_s1)

    rotate(u1_s1, old)

    old.refresh_from_db()
    assert not old.is_valid()


@pytest.mark.parametrize('grace_days', [-1, 31, 'a'])
def test_rotate_rejects_a_grace_outside_0_to_30(u1_s1, grace_days):
    old = make_scoped_token(u1_s1)

    assert rotate(u1_s1, old, grace_days).status_code == 400
    old.refresh_from_db()
    assert old.is_valid()
    assert AccessToken.objects.filter(user=old.user).count() == 1


@pytest.mark.parametrize('scope', ['read write app', 'test'])
def test_rotate_only_replaces_the_link_tokens(u1_s1, scope):
    old = make_scoped_token(u1_s1, scope)

    assert rotate(u1_s1, old, 0).status_code == 400
    old.refresh_from_db()
    assert old.is_valid()


def test_rotate_is_for_the_owner_only(u1_s1, u1_s2):
    old = make_scoped_token(u1_s1)

    assert rotate(u1_s2, old, 0).status_code == 404
    old.refresh_from_db()
    assert old.is_valid()


def test_rotate_is_not_open_to_a_space_admin_for_the_token_of_another_user(u1_s1, a1_s1):
    old = make_scoped_token(u1_s1)

    assert rotate(a1_s1, old, 0).status_code == 404
    old.refresh_from_db()
    assert old.is_valid()
    assert AccessToken.objects.filter(user=old.user).count() == 1


def test_rotating_an_expired_link_token_gives_a_working_one(u1_s1, a_u):
    old = make_scoped_token(u1_s1)
    old.expires = timezone.now() - timezone.timedelta(days=1)
    old.save()

    r = rotate(u1_s1, old, 0)

    assert r.status_code == 200
    assert a_u.get(reverse(ICAL_URL), {'access_token': json.loads(r.content)['token']}).status_code == 200


def test_rotate_needs_a_login(a_u, u1_s1):
    old = make_scoped_token(u1_s1)

    assert rotate(a_u, old, 0).status_code == 403


ICAL_URL = 'api:mealplan-ical'


def test_rotate_accepts_the_longest_grace_of_30_days(u1_s1):
    old = make_scoped_token(u1_s1)

    assert rotate(u1_s1, old, 30).status_code == 200

    old.refresh_from_db()
    assert timezone.timedelta(days=29) < old.expires - timezone.now() <= timezone.timedelta(days=30)


def test_a_link_token_cannot_rotate_itself(u1_s1, a_u):
    old = make_scoped_token(u1_s1)

    r = a_u.post(reverse(ROTATE_URL, args=[old.id]), {'grace_days': 0}, content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {old.token}')

    assert r.status_code == 403
    old.refresh_from_db()
    assert old.is_valid()
    assert AccessToken.objects.filter(user=old.user).count() == 1


def test_the_old_link_stops_working_once_it_is_replaced_without_grace(u1_s1, a_u):
    old = make_scoped_token(u1_s1)
    assert a_u.get(reverse(ICAL_URL), {'access_token': old.token}).status_code == 200

    new = json.loads(rotate(u1_s1, old, 0).content)

    assert a_u.get(reverse(ICAL_URL), {'access_token': old.token}).status_code == 403
    assert a_u.get(reverse(ICAL_URL), {'access_token': new['token']}).status_code == 200


def test_both_links_work_during_the_grace_period(u1_s1, a_u):
    old = make_scoped_token(u1_s1)

    new = json.loads(rotate(u1_s1, old, 7).content)

    assert a_u.get(reverse(ICAL_URL), {'access_token': old.token}).status_code == 200
    assert a_u.get(reverse(ICAL_URL), {'access_token': new['token']}).status_code == 200


PASSWORD_TOKEN_URL = '/api-token-auth/'
THROTTLE_KEY = 'throttle_anon_127.0.0.1'


@pytest.fixture()
def password_user(u1_s1):
    """A user whose password is known, with the token throttle (a cache counter of the test client's address) reset."""
    cache.delete(THROTTLE_KEY)
    user = auth.get_user(u1_s1)
    user.set_password('a-known-password')
    user.save()
    yield user
    cache.delete(THROTTLE_KEY)


def _ask_for_a_token(client, user):
    return client.post(PASSWORD_TOKEN_URL, {'username': user.username, 'password': 'a-known-password'})


def test_the_password_token_endpoint_gives_a_token_to_a_user_without_a_second_factor(a_u, password_user):
    r = _ask_for_a_token(a_u, password_user)

    assert r.status_code == 200
    assert r.json()['token'].startswith('tda_')


def test_the_password_token_response_holds_only_the_token_fields(a_u, password_user):
    r = _ask_for_a_token(a_u, password_user)

    assert r.status_code == 200
    assert set(r.json()) == {'id', 'token', 'scope', 'expires', 'user_id'}


@pytest.mark.parametrize('type_', [Authenticator.Type.TOTP, Authenticator.Type.WEBAUTHN])
def test_the_password_token_endpoint_refuses_a_user_who_has_a_second_factor(a_u, password_user, type_):
    Authenticator.objects.create(user=password_user, type=type_, data={})

    r = _ask_for_a_token(a_u, password_user)

    assert r.status_code == 403
    assert not AccessToken.objects.filter(user=password_user).exists()


def test_the_password_token_endpoint_ignores_recovery_codes_alone(a_u, password_user):
    Authenticator.objects.create(user=password_user, type=Authenticator.Type.RECOVERY_CODES, data={})

    r = _ask_for_a_token(a_u, password_user)
    assert r.status_code == 200
    assert json.loads(r.content)['token'].startswith('tda_')


@override_settings(SOCIALACCOUNT_ONLY=True)
def test_the_password_token_endpoint_is_closed_when_only_social_login_is_allowed(a_u, password_user):
    r = _ask_for_a_token(a_u, password_user)

    assert r.status_code == 403
    assert not AccessToken.objects.filter(user=password_user).exists()


def test_a_rotation_that_cannot_stop_the_old_token_leaves_no_new_token(u1_s1):
    old = make_scoped_token(u1_s1)
    expires = old.expires
    real_save = AccessToken.save

    def failing_save(self, *args, **kwargs):
        if kwargs.get('update_fields'):
            raise RuntimeError('stopping the old token failed')
        return real_save(self, *args, **kwargs)

    with patch.object(AccessToken, 'save', failing_save), pytest.raises(RuntimeError):
        rotate(u1_s1, old, 0)

    assert AccessToken.objects.filter(user=old.user).count() == 1
    old.refresh_from_db()
    assert old.expires == expires


@pytest.mark.parametrize('scope', ['read', 'write', 'bookmarklet', 'mealplan', 'read write', 'read write mealplan'])
def test_a_token_is_created_with_scopes_the_server_knows(scope, u1_s1):
    r = u1_s1.post(reverse(LIST_URL), {'scope': scope, 'expires': timezone.now() + timezone.timedelta(days=30)}, content_type='application/json')

    assert r.status_code == 201, r.content
    assert json.loads(r.content)['scope'] == scope


@pytest.mark.parametrize('scope', ['lorem ipsum', 'admin', 'read admin', 'test', '', '   ', 'read,write'])
def test_a_token_is_not_created_with_a_scope_the_server_does_not_know(scope, u1_s1):
    r = u1_s1.post(reverse(LIST_URL), {'scope': scope, 'expires': timezone.now() + timezone.timedelta(days=30)}, content_type='application/json')

    assert r.status_code == 400, r.content
    assert 'scope' in json.loads(r.content)
    assert not AccessToken.objects.filter(user=auth.get_user(u1_s1), scope=scope).exists()


def test_a_scope_that_is_not_known_is_not_set_on_a_token(u1_s1, obj_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'scope': 'lorem ipsum'}, content_type='application/json')

    assert r.status_code == 400, r.content
    assert AccessToken.objects.get(id=obj_1.id).scope == 'test'


def test_a_token_that_holds_another_scope_can_still_change_its_other_fields(u1_s1, obj_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'scope': 'test', 'expires': timezone.now() + timezone.timedelta(days=30)}, content_type='application/json')

    assert r.status_code == 200, r.content
