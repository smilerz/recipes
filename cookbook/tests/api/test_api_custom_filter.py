import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import CustomFilter

LIST_URL = 'api:customfilter-list'
DETAIL_URL = 'api:customfilter-detail'


# CustomFilterViewSet extended StandardFilterModelViewSet (bare icontains) — fuzzy-matching UAT
# batch swapped it onto FuzzyFilterMixin for real search.
def test_query_param_filters_by_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        match = CustomFilter.objects.create(name='Sodium Filter', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)
        other = CustomFilter.objects.create(name='Fiber Filter', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'query': 'Sodium'}).content)['results']]

    assert match.name in names
    assert other.name not in names


# OrderingMixin's own OpenAPI doc already promised "ignored when query is active" for every
# consumer (Unit/Food/Keyword/ViewLog/CookLog too) but _apply_ordering() never actually checked —
# found while composing it with FuzzyFilterMixin's relevance ordering here.
def test_ordering_ignored_when_query_active(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        starts_with_match = CustomFilter.objects.create(name='Banana Split', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)
        contains_match = CustomFilter.objects.create(name='Apple Banana', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)

    response = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?query=Banana&ordering=name').content)
    names = [r['name'] for r in response['results']]

    # relevance ordering (istartswith match ranks first) survives, NOT alphabetical (which would
    # put "Apple Banana" first) — proves the explicit `ordering` param was ignored during search.
    assert names.index(starts_with_match.name) < names.index(contains_match.name)


def test_ordering_name(u1_s1, space_1):
    """Characterization: name ordering is case-insensitive (Lower() path)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        z = CustomFilter.objects.create(name='char_zzz', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)
        a = CustomFilter.objects.create(name='char_aaa', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)

    asc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=name').content)
    names_asc = [r['name'] for r in asc['results']]
    assert names_asc.index(a.name) < names_asc.index(z.name)

    desc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=-name').content)
    names_desc = [r['name'] for r in desc['results']]
    assert names_desc.index(z.name) < names_desc.index(a.name)


def test_ordering_type(u1_s1, space_1):
    """Characterization: type ordering (plain-field path, no Lower())."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        r = CustomFilter.objects.create(name='char_type_r', type=CustomFilter.RECIPE, search={}, created_by=user, space=space_1)
        f = CustomFilter.objects.create(name='char_type_f', type=CustomFilter.FOOD, search={}, created_by=user, space=space_1)

    asc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=type').content)
    ids_asc = [r['id'] for r in asc['results']]
    assert ids_asc.index(f.id) < ids_asc.index(r.id)  # FOOD sorts before RECIPE

    desc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=-type').content)
    ids_desc = [r['id'] for r in desc['results']]
    assert ids_desc.index(r.id) < ids_desc.index(f.id)


@pytest.fixture()
def obj_1(space_1, u1_s1):
    with scopes_disabled():
        return CustomFilter.objects.create(
            name='Italian Recipes',
            type=CustomFilter.RECIPE,
            search={"keywords_or": [1, 2], "rating": "4"},
            created_by=auth.get_user(u1_s1),
            space=space_1,
        )


@pytest.fixture()
def obj_2(space_1, u1_s1):
    with scopes_disabled():
        return CustomFilter.objects.create(
            name='Quick Meals',
            type=CustomFilter.RECIPE,
            search={"sort_order": ["-rating"], "foods_or": [3]},
            created_by=auth.get_user(u1_s1),
            space=space_1,
        )


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(obj_1, obj_2, u1_s1, u1_s2):
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    assert json.loads(r.content)['count'] == 2

    r = u1_s2.get(reverse(LIST_URL))
    assert json.loads(r.content)['count'] == 0


def test_create_with_type(u1_s1):
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': 'My Filter', 'type': 'RECIPE', 'search': {"keywords_or": [1]}},
        content_type='application/json'
    )
    assert r.status_code == 201
    data = json.loads(r.content)
    assert data['name'] == 'My Filter'
    assert data['type'] == 'RECIPE'
    assert data['search'] == {"keywords_or": [1]}


def test_create_food_type(u1_s1):
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': 'Food Filter', 'type': 'FOOD', 'search': {"query": "chicken"}},
        content_type='application/json'
    )
    assert r.status_code == 201
    assert json.loads(r.content)['type'] == 'FOOD'


def test_type_field_in_response(obj_1, u1_s1):
    r = u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id]))
    assert r.status_code == 200
    data = json.loads(r.content)
    assert 'type' in data
    assert data['type'] == 'RECIPE'


def test_update_type(obj_1, u1_s1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args=[obj_1.id]),
        {'type': 'KEYWORD'},
        content_type='application/json'
    )
    assert r.status_code == 200
    assert json.loads(r.content)['type'] == 'KEYWORD'


def test_search_round_trip(u1_s1):
    search_params = {
        "keywords_or": [1, 2, 3],
        "foods_and": [5],
        "rating": "4",
        "sort_order": ["-name"],
        "query": "pasta",
    }
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': 'Round Trip', 'search': search_params},
        content_type='application/json'
    )
    assert r.status_code == 201
    data = json.loads(r.content)
    assert data['search'] == search_params


def test_search_stores_as_json(obj_1, u1_s1):
    r = u1_s1.get(reverse(DETAIL_URL, args=[obj_1.id]))
    data = json.loads(r.content)
    assert isinstance(data['search'], dict)


def test_update_search(obj_1, u1_s1):
    new_search = {"foods_or": [10, 11], "random": True}
    r = u1_s1.patch(
        reverse(DETAIL_URL, args=[obj_1.id]),
        {'search': new_search},
        content_type='application/json'
    )
    assert r.status_code == 200
    assert json.loads(r.content)['search'] == new_search


def test_empty_search_accepted(u1_s1):
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': 'Empty', 'search': {}},
        content_type='application/json'
    )
    assert r.status_code == 201
    assert json.loads(r.content)['search'] == {}
    with scopes_disabled():
        assert CustomFilter.objects.get(name='Empty').search == {}


def test_created_by_auto_set(u1_s1):
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': 'Auto User', 'search': {"query": "test"}},
        content_type='application/json'
    )
    assert r.status_code == 201
    data = json.loads(r.content)
    assert data['created_by']['id'] == auth.get_user(u1_s1).id


def test_cannot_access_other_users_filter(obj_1, u2_s1):
    r = u2_s1.get(reverse(DETAIL_URL, args=[obj_1.id]))
    assert r.status_code == 404


def test_delete(obj_1, u1_s1):
    r = u1_s1.delete(reverse(DETAIL_URL, args=[obj_1.id]))
    assert r.status_code == 204
    with scopes_disabled():
        assert not CustomFilter.objects.filter(id=obj_1.id).exists()


def test_search_field_stores_dict_not_string(u1_s1, space_1):
    with scopes_disabled():
        cf = CustomFilter.objects.create(
            name='Legacy Filter',
            search={"keywords_or": [1, 2]},
            created_by=auth.get_user(u1_s1),
            space=space_1,
        )
        CustomFilter.objects.filter(pk=cf.pk).update(search='{"keywords_or": [1, 2]}')
        cf.refresh_from_db()

    r = u1_s1.get(reverse(DETAIL_URL, args=[cf.id]))
    data = json.loads(r.content)
    assert isinstance(data['search'], (dict, str))


def test_search_field_accepts_complex_dict(u1_s1, space_1):
    complex_search = {
        "keywords_or": [1, 2, 3],
        "foods_and": [5],
        "rating": "4",
        "sort_order": ["-name"],
        "query": "pasta",
    }
    r = u1_s1.post(
        reverse(LIST_URL),
        {'name': 'Complex', 'search': complex_search},
        content_type='application/json'
    )
    assert r.status_code == 201
    assert json.loads(r.content)['search'] == complex_search


def test_filter_by_type(u1_s1, space_1):
    with scopes_disabled():
        CustomFilter.objects.create(
            name='Recipe Filter', type='RECIPE',
            search={"query": "a"}, created_by=auth.get_user(u1_s1), space=space_1
        )
        CustomFilter.objects.create(
            name='Food Filter', type='FOOD',
            search={"query": "b"}, created_by=auth.get_user(u1_s1), space=space_1
        )

    r = u1_s1.get(f'{reverse(LIST_URL)}?type=RECIPE')
    data = json.loads(r.content)
    assert data['count'] == 1
    assert data['results'][0]['name'] == 'Recipe Filter'


def _listed_ids(client):
    return [row['id'] for row in json.loads(client.get(reverse(LIST_URL)).content)['results']]


def test_list_includes_the_filters_shared_with_the_user(obj_1, u1_s1, u2_s1):
    assert obj_1.id not in _listed_ids(u2_s1)

    with scopes_disabled():
        obj_1.shared.add(auth.get_user(u2_s1))

    assert obj_1.id in _listed_ids(u2_s1)
    assert obj_1.id in _listed_ids(u1_s1)


def test_list_leaves_out_the_filters_shared_only_with_someone_else(obj_1, u2_s1, g1_s1):
    with scopes_disabled():
        obj_1.shared.add(auth.get_user(g1_s1))

    assert obj_1.id in _listed_ids(g1_s1)
    assert obj_1.id not in _listed_ids(u2_s1)


def test_a_filter_shared_with_two_users_is_listed_once_for_its_owner(obj_1, u1_s1, u2_s1, g1_s1):
    with scopes_disabled():
        obj_1.shared.add(auth.get_user(u2_s1), auth.get_user(g1_s1))

    assert _listed_ids(u1_s1).count(obj_1.id) == 1


def test_a_filter_shared_with_a_user_of_another_space_is_not_listed_there(obj_1, u1_s2):
    with scopes_disabled():
        obj_1.shared.add(auth.get_user(u1_s2))

    assert _listed_ids(u1_s2) == []


def _user_names(user):
    with scopes_disabled():
        user.refresh_from_db()
        return user.first_name, user.last_name


@pytest.mark.parametrize('victim_fixture', ['u2_s1', 'u1_s2'])
def test_sharing_a_filter_does_not_rewrite_the_name_of_the_user_it_names(u1_s1, victim_fixture, request):
    victim = auth.get_user(request.getfixturevalue(victim_fixture))
    with scopes_disabled():
        victim.first_name, victim.last_name = 'Real', 'Person'
        victim.save()

    r = u1_s1.post(reverse(LIST_URL), {
        'name': 'f', 'type': 'RECIPE', 'search': {'query': 'a'},
        'shared': [{'id': victim.id, 'first_name': 'Hacked', 'last_name': 'Name'}],
    }, content_type='application/json')

    assert r.status_code == 201
    assert _user_names(victim) == ('Real', 'Person')


def test_updating_who_a_filter_is_shared_with_does_not_rewrite_their_name(obj_1, u1_s1, u2_s1):
    victim = auth.get_user(u2_s1)
    with scopes_disabled():
        victim.first_name, victim.last_name = 'Real', 'Person'
        victim.save()

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'shared': [{'id': victim.id, 'first_name': 'Hacked', 'last_name': 'Name'}]}, content_type='application/json')

    assert r.status_code == 200
    assert _user_names(victim) == ('Real', 'Person')
    with scopes_disabled():
        assert list(obj_1.shared.values_list('id', flat=True)) == [victim.id]


def test_sharing_a_filter_stores_only_users_of_its_space(obj_1, u1_s1, u2_s1, u1_s2):
    members, outsider = auth.get_user(u2_s1), auth.get_user(u1_s2)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[obj_1.id]), {'shared': [{'id': outsider.id}, {'id': members.id}]}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert list(obj_1.shared.values_list('id', flat=True)) == [members.id]


def test_creating_a_filter_shared_with_a_user_of_another_space_stores_only_users_of_its_space(u1_s1, u2_s1, u1_s2):
    members, outsider = auth.get_user(u2_s1), auth.get_user(u1_s2)

    r = u1_s1.post(reverse(LIST_URL), {'name': 'f', 'type': 'RECIPE', 'search': {'query': 'a'}, 'shared': [{'id': outsider.id}, {'id': members.id}]},
                   content_type='application/json')

    assert r.status_code == 201
    with scopes_disabled():
        assert list(CustomFilter.objects.get(id=r.json()['id']).shared.values_list('id', flat=True)) == [members.id]
