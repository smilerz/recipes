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
