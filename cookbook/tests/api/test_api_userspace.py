import json

import pytest
from django.contrib import auth
from django.contrib.auth.models import Group, User
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import UserSpace

LIST_URL = 'api:userspace-list'
DETAIL_URL = 'api:userspace-detail'
CREATE_USER_URL = 'api:userspace-create-user'


@pytest.mark.parametrize("arg", [
    ['a_u', 403, 0],
    ['g1_s1', 200, 1],  # sees only own user space
    ['u1_s1', 200, 1],
    ['a1_s1', 200, 4],  # admins can see all other members
    ['a2_s1', 200, 4],
])
def test_list_permission(arg, request, space_1, g1_s1, u1_s1, a1_s1, a2_s1):
    space_1.created_by = auth.get_user(a1_s1)
    space_1.save()

    c = request.getfixturevalue(arg[0])
    result = c.get(reverse(LIST_URL))
    assert result.status_code == arg[1]
    if arg[1] == 200:
        assert len(json.loads(result.content)['results']) == arg[2]


def test_list_all_personal(space_2, u1_s1):
    result = u1_s1.get(reverse('api:userspace-all-personal'))
    assert result.status_code == 200
    assert len(json.loads(result.content)) == 1

    UserSpace.objects.create(user=auth.get_user(u1_s1), space=space_2)

    result = u1_s1.get(reverse('api:userspace-all-personal'))
    assert result.status_code == 200
    assert len(json.loads(result.content)) == 2


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 403],
    ['a1_s2', 403],
])
def test_update(arg, request, space_1, u1_s1, a1_s1):
    with scopes_disabled():
        space_1.created_by = auth.get_user(a1_s1)
        space_1.save()

        user_space = auth.get_user(u1_s1).userspace_set.first()
        admin_group = {'id': Group.objects.get(name='admin').id, 'name': 'admin'}

        c = request.getfixturevalue(arg[0])
        r = c.patch(
            reverse(
                DETAIL_URL,
                args={user_space.id}
            ),
            {'groups': [admin_group]},
            content_type='application/json'
        )
        response = json.loads(r.content)
        assert r.status_code == arg[1]
        if r.status_code == 200:
            assert response['groups'] == [admin_group]


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 403],
])
def test_add(arg, request, u1_s1, space_1):
    c = request.getfixturevalue(arg[0])
    with scopes_disabled():
        userspaces_before = UserSpace.objects.count()
    r = c.post(
        reverse(LIST_URL),
        {'user': {'id': auth.get_user(u1_s1).id, 'space': space_1.id}},
        content_type='application/json'
    )
    assert r.status_code == arg[1]
    with scopes_disabled():
        assert UserSpace.objects.count() == userspaces_before


@pytest.mark.parametrize("deleter", ['u1_s1', 'a1_s1'])
def test_a_userspace_is_deleted_by_its_own_user_and_by_a_space_admin_but_not_by_others(deleter, request, u1_s1, u2_s1, u1_s2, a1_s1, space_1):
    """A member may leave the space and a space admin may remove a member; another member of the same space or a member of another space may not (404), and nothing changes."""
    space_1.created_by = auth.get_user(a1_s1)
    space_1.save()
    userspace_id = auth.get_user(u1_s1).userspace_set.first().id

    assert u2_s1.delete(reverse(DETAIL_URL, args={userspace_id})).status_code == 404
    assert u1_s2.delete(reverse(DETAIL_URL, args={userspace_id})).status_code == 404
    with scopes_disabled():
        assert UserSpace.objects.filter(id=userspace_id).exists()

    assert request.getfixturevalue(deleter).delete(reverse(DETAIL_URL, args={userspace_id})).status_code == 204
    with scopes_disabled():
        assert not UserSpace.objects.filter(id=userspace_id).exists()


def test_delete_space_owner_blocked(a1_s1, space_1):
    """Deleting the space owner's own UserSpace is forbidden and must return
    a clean 403, not a 500 (pattern-012)."""
    owner = auth.get_user(a1_s1)
    with scopes_disabled():
        space_1.created_by = owner
        space_1.save()
        owner_userspace = owner.userspace_set.get(space=space_1)

    r = a1_s1.delete(reverse(DETAIL_URL, args={owner_userspace.id}))
    assert r.status_code == 403
    with scopes_disabled():
        assert UserSpace.objects.filter(pk=owner_userspace.id).exists()


def test_batch_update_ignores_household_from_another_space(u1_s1, space_1, space_2):
    from cookbook.tests.factories import HouseholdFactory
    user = auth.get_user(u1_s1)
    space_1.created_by = user
    space_1.save()
    with scopes_disabled():
        user_space = UserSpace.objects.get(user=user, space=space_1)
        foreign_household = HouseholdFactory(space=space_2)

    r = u1_s1.put(reverse('api:userspace-batch-update'), {'user_spaces': [user_space.id], 'household': foreign_household.id}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        user_space.refresh_from_db()
        assert user_space.household_id != foreign_household.id


def test_batch_update_sets_household_from_the_same_space(u1_s1, space_1):
    from cookbook.tests.factories import HouseholdFactory
    user = auth.get_user(u1_s1)
    space_1.created_by = user
    space_1.save()
    with scopes_disabled():
        user_space = UserSpace.objects.get(user=user, space=space_1)
        household = HouseholdFactory(space=space_1)

    r = u1_s1.put(reverse('api:userspace-batch-update'), {'user_spaces': [user_space.id], 'household': household.id}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        user_space.refresh_from_db()
        assert user_space.household_id == household.id


STRONG = 'Tr0ub4dor-and-3-horses'


def make_owner(space, client):
    space.created_by = auth.get_user(client)
    space.save()


def post(client, **overrides):
    data = {'username': 'newcook', 'password': STRONG, 'group': 'user'}
    data.update(overrides)
    return client.post(reverse(CREATE_USER_URL), data, content_type='application/json')


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 201],
])
def test_create_user_permission(arg, request, space_1, a1_s1, u1_s1, g1_s1):
    make_owner(space_1, a1_s1)
    c = request.getfixturevalue(arg[0])
    assert post(c).status_code == arg[1]


def test_created_user_can_log_in_and_joins_the_requesters_space(space_1, space_2, a1_s1, client):
    make_owner(space_1, a1_s1)
    response = post(a1_s1, username='newcook', group='user')
    assert response.status_code == 201

    with scopes_disabled():
        user = User.objects.get(username='newcook')
        assert user.check_password(STRONG)
        user_space = UserSpace.objects.get(user=user)
        assert user_space.space == space_1
        assert user_space.active
        assert list(user_space.groups.values_list('name', flat=True)) == ['user']
    assert client.login(username='newcook', password=STRONG)


def test_admin_of_another_space_cannot_create_into_this_space(space_1, space_2, a1_s1, a1_s2):
    make_owner(space_1, a1_s1)
    response = post(a1_s2)
    assert response.status_code == 201
    with scopes_disabled():
        assert UserSpace.objects.get(user__username='newcook').space == space_2


@pytest.mark.parametrize("password", [
    'password',  # common
    '12345678901',  # numeric only
    'short1A',  # too short
    'newcook99',  # too similar to the username
])
def test_weak_password_is_rejected_and_nothing_is_created(password, space_1, a1_s1):
    make_owner(space_1, a1_s1)
    response = post(a1_s1, password=password)
    assert response.status_code == 400
    assert 'password' in json.loads(response.content)
    with scopes_disabled():
        assert not User.objects.filter(username='newcook').exists()


def test_duplicate_username_is_rejected(space_1, a1_s1, u1_s1):
    make_owner(space_1, a1_s1)
    existing = auth.get_user(u1_s1).username
    response = post(a1_s1, username=existing)
    assert response.status_code == 400
    assert 'username' in json.loads(response.content)


def test_unknown_group_is_rejected(space_1, a1_s1):
    make_owner(space_1, a1_s1)
    r = post(a1_s1, group='superuser')
    assert r.status_code == 400
    assert json.loads(r.content) == {'group': ['"superuser" is not a valid choice.']}
    with scopes_disabled():
        assert not User.objects.filter(username='newcook').exists()


def test_space_user_limit_is_enforced(space_1, a1_s1, u1_s1):
    make_owner(space_1, a1_s1)
    with scopes_disabled():
        space_1.max_users = UserSpace.objects.filter(space=space_1).count()
        space_1.save()
    response = post(a1_s1)
    assert response.status_code == 400
    with scopes_disabled():
        assert not User.objects.filter(username='newcook').exists()


def test_only_the_space_owner_can_create_an_admin(space_1, a1_s1, a2_s1):
    make_owner(space_1, a1_s1)
    r = post(a2_s1, group='admin')
    assert r.status_code == 403
    assert json.loads(r.content)['detail'] == 'Only the space owner can create admins.'
    with scopes_disabled():
        assert not User.objects.filter(username='newcook').exists()

    assert post(a2_s1, group='user').status_code == 201
    assert post(a1_s1, username='newadmin', group='admin').status_code == 201
    with scopes_disabled():
        assert list(UserSpace.objects.get(user__username='newcook').groups.values_list('name', flat=True)) == ['user']
        assert list(UserSpace.objects.get(user__username='newadmin').groups.values_list('name', flat=True)) == ['admin']


BATCH_URL = 'api:userspace-batch-update'


def _put_batch(client, **data):
    return client.put(reverse(BATCH_URL), data, content_type='application/json')


def test_batch_update_is_refused_to_someone_who_is_not_the_space_owner(a1_s1, u1_s1, space_1):
    from cookbook.tests.factories import HouseholdFactory
    with scopes_disabled():
        target = UserSpace.objects.get(user=auth.get_user(u1_s1), space=space_1)
        household = HouseholdFactory(space=space_1)

    r = _put_batch(a1_s1, user_spaces=[target.id], household=household.id)

    assert r.status_code == 403
    with scopes_disabled():
        target.refresh_from_db()
        assert target.household_id is None


def test_batch_update_group_set_replaces_the_groups_of_userspaces_of_this_space_only(u1_s1, u2_s1, u1_s2, space_1, space_2):
    owner = auth.get_user(u1_s1)
    space_1.created_by = owner
    space_1.save()
    guest = Group.objects.get(name='guest')
    with scopes_disabled():
        mine = UserSpace.objects.get(user=auth.get_user(u2_s1), space=space_1)
        theirs = UserSpace.objects.get(user=auth.get_user(u1_s2), space=space_2)
        before_theirs = set(theirs.groups.values_list('id', flat=True))

    r = _put_batch(u1_s1, user_spaces=[mine.id, theirs.id], group_set=[guest.id])

    assert r.status_code == 200
    with scopes_disabled():
        assert set(mine.groups.values_list('id', flat=True)) == {guest.id}
        assert set(theirs.groups.values_list('id', flat=True)) == before_theirs


def test_batch_update_household_null_takes_the_userspace_out_of_its_household(u1_s1, space_1):
    from cookbook.tests.factories import HouseholdFactory
    user = auth.get_user(u1_s1)
    space_1.created_by = user
    space_1.save()
    with scopes_disabled():
        household = HouseholdFactory(space=space_1)
        target = UserSpace.objects.get(user=user, space=space_1)
        target.household = household
        target.save()

    r = _put_batch(u1_s1, user_spaces=[target.id], household=None)

    assert r.status_code == 200
    with scopes_disabled():
        target.refresh_from_db()
        assert target.household_id is None


def test_deleting_a_userspace_that_does_not_exist_answers_404(a1_s1):
    a1_s1.raise_request_exception = False

    assert a1_s1.delete(reverse(DETAIL_URL, args=[987654321])).status_code == 404


def test_switching_to_a_space_that_does_not_exist_answers_404(u1_s1):
    assert u1_s1.post(reverse('api_switch_active_space', args=[987654321])).status_code == 404


def test_the_owner_cannot_make_a_second_user_space_of_a_member_active(a1_s1, u1_s1, space_1, space_2):
    with scopes_disabled():
        space_1.created_by = auth.get_user(a1_s1)
        space_1.save()
        member = auth.get_user(u1_s1)
        here = member.userspace_set.get(space=space_1)
        UserSpace.objects.filter(pk=here.id).update(active=False)
        elsewhere = UserSpace.objects.create(user=member, space=space_2, active=True)

    r = a1_s1.patch(reverse(DETAIL_URL, args=[here.id]), {'active': True}, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert list(UserSpace.objects.filter(user=member, active=True).values_list('id', flat=True)) == [elsewhere.id]
