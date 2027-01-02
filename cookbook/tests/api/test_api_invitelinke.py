import json
from smtplib import SMTPException
from unittest.mock import patch

import pytest
from django.contrib import auth
from django.contrib.auth.models import Group
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import InviteLink

LIST_URL = 'api:invitelink-list'
DETAIL_URL = 'api:invitelink-detail'


def _make_owner(space, client):
    """The space's creator, who alone may manage its invite links. Setup only: the requests of a test run outside scopes_disabled()."""
    with scopes_disabled():
        space.created_by = auth.get_user(client)
        space.save()


def _guest_group_id():
    return Group.objects.get(name='guest').id


@pytest.mark.parametrize("arg", [
    ['a_u', 403, 0],
    ['g1_s1', 403, 0],
    ['u1_s1', 403, 0],
    ['a1_s1', 200, 1],
    ['a2_s1', 403, 0],
])
def test_list_permission(arg, request, space_1, g1_s1, u1_s1, a1_s1, ids=lambda arg: arg[0]):
    _make_owner(space_1, a1_s1)
    with scopes_disabled():
        InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1)

    c = request.getfixturevalue(arg[0])
    result = c.get(reverse(LIST_URL))
    assert result.status_code == arg[1]
    if arg[1] == 200:
        assert len(json.loads(result.content)['results']) == arg[2]


def test_list_bad_limit_returns_400(a1_s1, space_1):
    _make_owner(space_1, a1_s1)
    r = a1_s1.get(f'{reverse(LIST_URL)}?limit=notanumber')
    assert r.status_code == 400
    assert json.loads(r.content)['detail'] == 'Parameter limit incorrectly formatted'


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 403],
    ['a1_s2', 403],
])
def test_update(arg, request, space_1, u1_s1, a1_s1, ids=lambda arg: arg[0]):
    _make_owner(space_1, a1_s1)
    with scopes_disabled():
        il = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1)
        c = request.getfixturevalue(arg[0])

    r = c.patch(reverse(DETAIL_URL, args={il.id}), {'email': 'test@mail.de'}, content_type='application/json')

    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert json.loads(r.content)['email'] == 'test@mail.de'
    with scopes_disabled():
        il.refresh_from_db()
        assert il.email == ('test@mail.de' if arg[1] == 200 else '')


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 201],
    ['a2_s1', 403],
])
def test_add(arg, request, a1_s1, space_1):
    _make_owner(space_1, a1_s1)
    with scopes_disabled():
        c = request.getfixturevalue(arg[0])
        admin_group = Group.objects.get(name='admin')

    r = c.post(reverse(LIST_URL), {'group': {'id': admin_group.id, 'name': 'admin'}}, content_type='application/json')

    assert r.status_code == arg[1]
    with scopes_disabled():
        # an allowed request makes one link in the space for the group asked for; a refused one makes none
        links = list(InviteLink.objects.filter(space=space_1).values_list('group_id', 'created_by_id'))
        assert links == ([(admin_group.id, auth.get_user(a1_s1).id)] if arg[1] == 201 else [])


def test_delete(u1_s1, u1_s2, a1_s1, a2_s1, space_1):
    _make_owner(space_1, a1_s1)
    with scopes_disabled():
        il = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1)

    # user cant delete
    assert u1_s1.delete(reverse(DETAIL_URL, args={il.id})).status_code == 403
    # admin cant delete
    assert a2_s1.delete(reverse(DETAIL_URL, args={il.id})).status_code == 403
    with scopes_disabled():
        assert InviteLink.objects.filter(id=il.id).exists()

    # owner can delete
    assert a1_s1.delete(reverse(DETAIL_URL, args={il.id})).status_code == 204
    with scopes_disabled():
        assert not InviteLink.objects.filter(id=il.id).exists()


# ============================================================================
# Email Status Tests (#1063)
# These tests verify that the API response includes email_sent field
# to indicate whether the invite email was successfully sent.
# ============================================================================

def _post_invite(client, **extra):
    return client.post(reverse(LIST_URL), {'group': {'id': Group.objects.get(name='admin').id, 'name': 'admin'}, **extra}, content_type='application/json')


def test_invite_link_email_sent_true_when_configured(a1_s1, space_1, mailoutbox):
    """API response should include email_sent=True when email is configured and sent."""
    _make_owner(space_1, a1_s1)

    # Patch EMAIL_HOST at serializer module level (it's imported at module load time)
    with patch('cookbook.serializer.EMAIL_HOST', 'localhost'):
        r = _post_invite(a1_s1, email='test@example.com')

    assert r.status_code == 201
    response = json.loads(r.content)
    assert response['email_sent'] is True
    assert len(mailoutbox) == 1
    assert mailoutbox[0].to == ['test@example.com']


def test_invite_link_email_sent_false_when_not_configured(a1_s1, space_1, mailoutbox):
    """API response should include email_sent=False when EMAIL_HOST is empty."""
    _make_owner(space_1, a1_s1)

    with patch('cookbook.serializer.EMAIL_HOST', ''):
        r = _post_invite(a1_s1, email='test@example.com')

    assert r.status_code == 201
    assert json.loads(r.content)['email_sent'] is False
    assert mailoutbox == []


def test_invite_link_created_even_when_email_fails(a1_s1, space_1, capsys):
    """The link is created and the failure is reported (response and printed for the admin) when the mail cannot be sent."""
    _make_owner(space_1, a1_s1)

    with patch('cookbook.serializer.EMAIL_HOST', 'localhost'):
        with patch('cookbook.serializer.send_mail', side_effect=SMTPException('Auth failed')):
            r = _post_invite(a1_s1, email='test@example.com')

    assert r.status_code == 201  # Link still created
    assert json.loads(r.content)['email_sent'] is False
    with scopes_disabled():
        assert InviteLink.objects.filter(space=space_1, email='test@example.com').count() == 1
    captured = capsys.readouterr()
    assert 'Failed to send invite email' in captured.out
    assert 'test@example.com' in captured.out


def test_invite_link_email_sent_false_when_no_email_provided(a1_s1, space_1, mailoutbox):
    """API response should include email_sent=False when no email is provided."""
    _make_owner(space_1, a1_s1)

    with patch('cookbook.serializer.EMAIL_HOST', 'localhost'):
        r = _post_invite(a1_s1)  # No email provided

    assert r.status_code == 201
    assert json.loads(r.content)['email_sent'] is False
    assert mailoutbox == []


def test_list_leaves_out_used_links_unless_asked_and_filters_by_internal_note(a1_s1, u1_s1, space_1):
    _make_owner(space_1, a1_s1)
    with scopes_disabled():
        fresh = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1, internal_note='for anna')
        other = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1, internal_note='for bob')
        used = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1, internal_note='for anna', used_by=auth.get_user(u1_s1))

    def ids(**params):
        return {r['id'] for r in json.loads(a1_s1.get(reverse(LIST_URL), params).content)['results']}

    assert ids() == {fresh.id, other.id}
    assert ids(used='true') == {fresh.id, other.id, used.id}
    assert ids(internal_note='for anna') == {fresh.id}
    assert ids(internal_note='for anna', used='true') == {fresh.id, used.id}


def test_list_shows_only_the_links_of_the_space_of_the_caller(a1_s1, a1_s2, space_1, space_2):
    _make_owner(space_1, a1_s1)
    _make_owner(space_2, a1_s2)
    with scopes_disabled():
        mine = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1)
        theirs = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s2), space=space_2)

    assert [r['id'] for r in json.loads(a1_s1.get(reverse(LIST_URL)).content)['results']] == [mine.id]
    assert [r['id'] for r in json.loads(a1_s2.get(reverse(LIST_URL)).content)['results']] == [theirs.id]
    assert a1_s1.get(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404


def test_add_refuses_a_group_that_does_not_exist(a1_s1, space_1):
    _make_owner(space_1, a1_s1)

    r = a1_s1.post(reverse(LIST_URL), {'group': {'id': 99999, 'name': 'nope'}}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not InviteLink.objects.filter(space=space_1).exists()


def test_add_refuses_an_email_address_that_is_not_an_address(a1_s1, space_1):
    _make_owner(space_1, a1_s1)

    r = _post_invite(a1_s1, email='not-an-email')

    assert r.status_code == 400
    assert 'email' in json.loads(r.content)
    with scopes_disabled():
        assert not InviteLink.objects.filter(space=space_1).exists()


def test_add_keeps_the_date_until_which_the_link_is_valid(a1_s1, space_1):
    _make_owner(space_1, a1_s1)

    r = _post_invite(a1_s1, valid_until='2031-01-01')

    assert r.status_code == 201
    with scopes_disabled():
        assert str(InviteLink.objects.get(space=space_1).valid_until) == '2031-01-01'


def test_random_false_does_not_randomise_a_limited_list(a1_s1, space_1):
    _make_owner(space_1, a1_s1)
    with scopes_disabled():
        for _ in range(8):
            InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(a1_s1), space=space_1)

    for _ in range(6):
        r = a1_s1.get(f'{reverse(LIST_URL)}?random=false&limit=8')
        ids = [i['id'] for i in json.loads(r.content)['results']]
        assert len(ids) == 8 and ids == sorted(ids)


def test_an_invite_link_cannot_be_used_to_join_a_space_that_is_full(u1_s2, a1_s1, space_1):
    from django.contrib.auth.models import Group
    from cookbook.models import InviteLink, UserSpace
    with scopes_disabled():
        space_1.max_users = UserSpace.objects.filter(space=space_1).count()
        space_1.save()
        link = InviteLink.objects.create(group=Group.objects.get(name='user'), created_by=auth.get_user(a1_s1), space=space_1)

    u1_s2.get(reverse('view_invite', args=[str(link.uuid)]))

    with scopes_disabled():
        assert not UserSpace.objects.filter(user=auth.get_user(u1_s2), space=space_1).exists()
        assert UserSpace.objects.filter(user=auth.get_user(u1_s2), active=True).count() == 1  # the refused visitor keeps their own space
        link.refresh_from_db()
        assert link.used_by is None


def test_a_reusable_invite_link_joins_again_when_a_seat_is_free(u1_s2, a1_s1, space_1):
    from django.contrib.auth.models import Group
    from cookbook.models import InviteLink, UserSpace
    with scopes_disabled():
        space_1.max_users = UserSpace.objects.filter(space=space_1).count() + 1
        space_1.save()
        link = InviteLink.objects.create(group=Group.objects.get(name='user'), created_by=auth.get_user(a1_s1), space=space_1, reusable=True)

    u1_s2.get(reverse('view_invite', args=[str(link.uuid)]))

    with scopes_disabled():
        assert UserSpace.objects.filter(user=auth.get_user(u1_s2), space=space_1).exists()


def test_accepting_an_invite_link_keeps_the_permission_answer_of_the_active_space(u1_s1, a1_s2, space_1, space_2):
    from django.contrib.auth.models import Group
    from django.core.cache import cache
    from cookbook.helper.permission_helper import has_group_permission
    from cookbook.models import InviteLink
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        link = InviteLink.objects.create(group=Group.objects.get(name='guest'), created_by=auth.get_user(a1_s2), space=space_2)
    cache.clear()
    assert has_group_permission(user, ('user',))

    u1_s1.get(reverse('view_invite', args=[str(link.uuid)]))

    assert has_group_permission(user, ('user',))  # the active space, and so the answer, stays the old one (owner answer D47 Q044)


def _a_fresh_and_a_used_link(client, space):
    _make_owner(space, client)
    with scopes_disabled():
        fresh = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(client), space=space)
        used = InviteLink.objects.create(group_id=_guest_group_id(), created_by=auth.get_user(client), space=space, used_by=auth.get_user(client))
    return fresh, used


@pytest.mark.parametrize("value", ['false', 'False', '0', 'no', ''])
def test_used_read_as_false_leaves_out_the_used_links(value, a1_s1, space_1):
    fresh, used = _a_fresh_and_a_used_link(a1_s1, space_1)

    r = a1_s1.get(reverse(LIST_URL), {'used': value})

    assert r.status_code == 200
    assert {x['id'] for x in json.loads(r.content)['results']} == {fresh.id}


@pytest.mark.parametrize("value", ['true', 'True', 'TRUE', '1', 'yes'])
def test_used_read_as_true_also_returns_the_used_links(value, a1_s1, space_1):
    fresh, used = _a_fresh_and_a_used_link(a1_s1, space_1)

    r = a1_s1.get(reverse(LIST_URL), {'used': value})

    assert r.status_code == 200
    assert {x['id'] for x in json.loads(r.content)['results']} == {fresh.id, used.id}


def test_used_that_is_not_a_boolean_is_refused(a1_s1, space_1):
    _a_fresh_and_a_used_link(a1_s1, space_1)

    r = a1_s1.get(reverse(LIST_URL), {'used': 'maybe'})

    assert r.status_code == 400


def test_the_invite_link_list_declares_used_and_not_unused():
    from drf_spectacular.generators import SchemaGenerator

    schema = SchemaGenerator().get_schema(request=None, public=True)
    params = {p['name']: p for p in schema['paths']['/api/invite-link/']['get'].get('parameters', [])}

    assert 'unused' not in params
    assert params['used']['schema']['type'] == 'boolean'


def test_accepting_an_invite_link_joins_the_space_and_keeps_the_active_space(u1_s2, a1_s1, space_1, space_2):
    from django.contrib.auth.models import Group
    from cookbook.models import InviteLink, UserSpace
    user = auth.get_user(u1_s2)
    with scopes_disabled():
        link = InviteLink.objects.create(group=Group.objects.get(name='user'), created_by=auth.get_user(a1_s1), space=space_1)

    u1_s2.get(reverse('view_invite', args=[str(link.uuid)]))

    with scopes_disabled():
        assert UserSpace.objects.filter(user=user, space=space_1, active=False).exists()
        assert list(UserSpace.objects.filter(user=user, active=True).values_list('space_id', flat=True)) == [space_2.id]


def test_accepting_an_invite_link_activates_the_space_of_a_user_that_has_no_active_space(u1_s2, a1_s1, space_1):
    from django.contrib.auth.models import Group
    from cookbook.models import InviteLink, UserSpace
    user = auth.get_user(u1_s2)
    with scopes_disabled():
        UserSpace.objects.filter(user=user).update(active=False)
        link = InviteLink.objects.create(group=Group.objects.get(name='user'), created_by=auth.get_user(a1_s1), space=space_1)

    u1_s2.get(reverse('view_invite', args=[str(link.uuid)]))

    with scopes_disabled():
        assert list(UserSpace.objects.filter(user=user, active=True).values_list('space_id', flat=True)) == [space_1.id]
