import json

import pytest
from django.contrib import auth
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Household, RecipeBook, UserFile, UserSpace

LIST_URL = 'api:recipebook-list'
DETAIL_URL = 'api:recipebook-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1):
    return RecipeBook.objects.get_or_create(name='test_1',
                                            created_by=auth.get_user(u1_s1),
                                            space=space_1)[0]


@pytest.fixture
def obj_2(space_1, u1_s1):
    return RecipeBook.objects.get_or_create(name='test_2',
                                            created_by=auth.get_user(u1_s1),
                                            space=space_1)[0]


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
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 2
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0

    obj_1.space = space_2
    obj_1.save()

    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0


def test_list_filter(obj_1, obj_2, u1_s1):
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    response = json.loads(r.content)
    assert response['count'] == 2

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?limit=1').content)
    assert response['count'] == 1

    response = json.loads(
        u1_s1.get(f'{reverse(LIST_URL)}?query=chicken').content)
    assert response['count'] == 0

    response = json.loads(
        u1_s1.get(f'{reverse(LIST_URL)}?query={obj_1.name[4:]}').content)
    assert response['count'] == 1
    assert response['results'][0]['name'] == obj_1.name


def test_list_ordering(space_1, u1_s1):
    RecipeBook.objects.create(name='+3 book1', created_by=auth.get_user(u1_s1), space=space_1, order=3)
    RecipeBook.objects.create(name='+1 book2', created_by=auth.get_user(u1_s1), space=space_1, order=1)
    RecipeBook.objects.create(name='+2 book3', created_by=auth.get_user(u1_s1), space=space_1, order=2)
    RecipeBook.objects.create(name='+0 book4', created_by=auth.get_user(u1_s1), space=space_1, order=0)
    RecipeBook.objects.create(name='-1 book5', created_by=auth.get_user(u1_s1), space=space_1, order=-1)
    RecipeBook.objects.create(name='+0 book6', created_by=auth.get_user(u1_s1), space=space_1, order=0)

    response = json.loads(u1_s1.get(reverse(LIST_URL)).content)
    assert response['count'] == 6
    assert response['results'][0]['name'] == '-1 book5'
    assert response['results'][1]['name'] == '+0 book4'
    assert response['results'][2]['name'] == '+0 book6'
    assert response['results'][3]['name'] == '+1 book2'
    assert response['results'][4]['name'] == '+2 book3'
    assert response['results'][5]['name'] == '+3 book1'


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
    r = c.patch(reverse(DETAIL_URL, args={obj_1.id}), {'name': 'new'}, content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 200:
        assert response['name'] == 'new'


def test_book_image_set_and_read(u1_s1, obj_1, space_1):
    """image (restoration of the same feature dropped alongside food_image during a
    chain rebaseline, see commit 386adfe19) is writable via a nested {id} write and
    read back with a preview link."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        uf = UserFile.objects.create(name='book_cover', file=SimpleUploadedFile('c.txt', b'x'), created_by=user, space=space_1)

    r = u1_s1.patch(reverse(DETAIL_URL, args={obj_1.id}), {'image': {'id': uf.id}}, content_type='application/json')
    assert r.status_code == 200
    assert json.loads(r.content)['image']['id'] == uf.id

    fetched = json.loads(u1_s1.get(reverse(DETAIL_URL, args={obj_1.id})).content)
    assert fetched['image']['id'] == uf.id
    assert 'preview' in fetched['image']


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 201],
    ['u1_s1', 201],
    ['a1_s1', 201],
])
def test_add(arg, request, u1_s2):
    c = request.getfixturevalue(arg[0])
    r = c.post(reverse(LIST_URL), {
        'name': 'test',
        'shared': []
    },
               content_type='application/json')
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['name'] == 'test'
        r = c.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 200
        r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(reverse(DETAIL_URL, args={obj_1.id}))
    assert r.status_code == 404

    r = u1_s1.delete(reverse(DETAIL_URL, args={obj_1.id}))

    assert r.status_code == 204
    with scopes_disabled():
        assert RecipeBook.objects.count() == 0


def test_household_visibility(obj_1, u1_s1, u2_s1, space_1):
    """Household members should NOT see each other's recipe books"""
    user1 = auth.get_user(u1_s1)
    user2 = auth.get_user(u2_s1)

    # user2 can't see user1's book
    assert json.loads(u2_s1.get(reverse(LIST_URL)).content)['count'] == 0
    assert u2_s1.get(reverse(DETAIL_URL, args={obj_1.id})).status_code == 404

    # put both users in the same household
    with scopes_disabled():
        household = Household.objects.create(name='test', space=space_1)
        UserSpace.objects.filter(user__in=[user1, user2], space=space_1).update(household=household)

    # user2 still should NOT see user1's book (books are private)
    assert json.loads(u2_s1.get(reverse(LIST_URL)).content)['count'] == 0
    assert u2_s1.get(reverse(DETAIL_URL, args={obj_1.id})).status_code == 404


@pytest.mark.parametrize('victim_fixture', ['u2_s1', 'u1_s2'])
def test_sharing_a_book_does_not_rewrite_the_name_of_the_user_it_names(obj_1, u1_s1, victim_fixture, request):
    victim = auth.get_user(request.getfixturevalue(victim_fixture))
    with scopes_disabled():
        victim.first_name, victim.last_name = 'Real', 'Person'
        victim.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'shared': [{'id': victim.id, 'first_name': 'Hacked', 'last_name': 'Name'}]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        victim.refresh_from_db()
        assert (victim.first_name, victim.last_name) == ('Real', 'Person')


def test_sharing_a_book_stores_only_users_of_its_space(obj_1, u1_s1, u2_s1, u1_s2):
    members, outsider = auth.get_user(u2_s1), auth.get_user(u1_s2)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'shared': [{'id': outsider.id}, {'id': members.id}]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert list(obj_1.shared.values_list('id', flat=True)) == [members.id]


def test_sharing_a_book_accepts_the_id_of_a_member_sent_as_text(obj_1, u1_s1, u2_s1):
    member = auth.get_user(u2_s1)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'shared': [{'id': str(member.id)}]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert list(obj_1.shared.values_list('id', flat=True)) == [member.id]


def test_a_user_the_book_is_shared_with_can_read_but_not_change_or_delete_it(obj_1, u2_s1):
    with scopes_disabled():
        obj_1.shared.add(auth.get_user(u2_s1))

    assert u2_s1.get(reverse(DETAIL_URL, args=[obj_1.id])).status_code == 200
    assert u2_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'name': 'taken'}, content_type='application/json').status_code == 403
    assert u2_s1.delete(reverse(DETAIL_URL, args=[obj_1.id])).status_code == 403
    with scopes_disabled():
        assert RecipeBook.objects.get(id=obj_1.id).name == 'test_1'


@pytest.mark.parametrize('order_field', ['ID', 'NAME', 'Order'])
def test_order_field_in_capitals_orders_like_its_lowercase(order_field, u1_s1):
    u1_s1.raise_request_exception = False

    r = u1_s1.get(f'{reverse(LIST_URL)}?order_field={order_field}')

    assert r.status_code == 200


def test_a_book_cannot_rewrite_the_saved_filter_of_someone_else(u1_s1, u2_s1, space_1, obj_1):
    from cookbook.models import CustomFilter
    with scopes_disabled():
        theirs = CustomFilter.objects.create(name='their filter', search='{"keywords": []}', created_by=auth.get_user(u2_s1), space=space_1)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'filter': {'id': theirs.id, 'name': 'taken over', 'search': '{}'}}, content_type='application/json')

    with scopes_disabled():
        theirs.refresh_from_db()
        assert (theirs.name, theirs.search) == ('their filter', '{"keywords": []}')
    assert r.status_code == 400


def test_a_book_can_use_a_saved_filter_shared_with_its_user_without_changing_it(u1_s1, u2_s1, space_1, obj_1):
    from cookbook.models import CustomFilter
    with scopes_disabled():
        theirs = CustomFilter.objects.create(name='their filter', search='{"keywords": []}', created_by=auth.get_user(u2_s1), space=space_1)
        theirs.shared.add(auth.get_user(u1_s1))

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'filter': {'id': theirs.id, 'name': 'taken over', 'search': '{}', 'shared': [], 'created_by': {'id': auth.get_user(u1_s1).id}}}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        theirs.refresh_from_db()
        obj_1.refresh_from_db()
        assert (theirs.name, theirs.search) == ('their filter', '{"keywords": []}')
        assert obj_1.filter_id == theirs.id


@pytest.mark.parametrize('bad', ['abc', [1], {'x': 1}])
def test_a_book_with_a_filter_id_that_is_no_number_answers_400(bad, u1_s1, obj_1):
    u1_s1.raise_request_exception = False

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'filter': {'id': bad, 'name': 'x', 'search': '{}'}}, content_type='application/json')

    assert r.status_code == 400
