import datetime
import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled

from cookbook.models import Recipe, ViewLog

LIST_URL = 'api:viewlog-list'
DETAIL_URL = 'api:viewlog-detail'


@pytest.fixture()
def obj_1(space_1, u1_s1, recipe_1_s1):
    return ViewLog.objects.create(recipe=recipe_1_s1, created_by=auth.get_user(u1_s1), space=space_1)


@pytest.fixture
def obj_2(space_1, u1_s1, recipe_1_s1):
    return ViewLog.objects.create(recipe=recipe_1_s1, created_by=auth.get_user(u1_s1), space=space_1)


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


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 404],
    ['u1_s1', 200],
    ['a1_s1', 404],
    ['g1_s2', 404],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
# TODO: should logs be updateable at all?
def test_update(arg, request, obj_1, space_1, u1_s1):
    from cookbook.tests.factories import RecipeFactory
    with scopes_disabled():
        other_recipe = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))
    first_recipe_id = obj_1.recipe_id
    c = request.getfixturevalue(arg[0])
    r = c.patch(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        ),
        {'recipe': other_recipe.id},
        content_type='application/json'
    )
    assert r.status_code == arg[1]
    with scopes_disabled():
        stored_recipe_id = ViewLog.objects.get(id=obj_1.id).recipe_id
    assert stored_recipe_id == (other_recipe.id if arg[1] == 200 else first_recipe_id)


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
        {'recipe': recipe_1_s1.id},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == arg[1]
    if r.status_code == 201:
        assert response['recipe'] == recipe_1_s1.id
        r = c.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 200
        r = u2_s1.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404
        r = u1_s2.get(reverse(DETAIL_URL, args={response['id']}))
        assert r.status_code == 404


def test_delete(u1_s1, u1_s2, obj_1):
    r = u1_s2.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )
    assert r.status_code == 404

    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={obj_1.id}
        )
    )

    assert r.status_code == 204
    with scopes_disabled():
        assert ViewLog.objects.count() == 0


def test_ordering_recipe_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    recipe_zzz = Recipe.objects.create(name='zzz_recipe', created_by=user, space=space_1)
    recipe_aaa = Recipe.objects.create(name='aaa_recipe', created_by=user, space=space_1)
    ViewLog.objects.create(recipe=recipe_zzz, created_by=user, space=space_1)
    ViewLog.objects.create(recipe=recipe_aaa, created_by=user, space=space_1)

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=recipe__name').content)
    assert r['results'][0]['recipe'] == recipe_aaa.id


def test_query_filters_by_recipe_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    recipe_pasta = Recipe.objects.create(name='Pasta Bake', created_by=user, space=space_1)
    recipe_soup = Recipe.objects.create(name='Tomato Soup', created_by=user, space=space_1)
    ViewLog.objects.create(recipe=recipe_pasta, created_by=user, space=space_1)
    ViewLog.objects.create(recipe=recipe_soup, created_by=user, space=space_1)

    r = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?query=pasta').content)
    assert r['count'] == 1
    assert r['results'][0]['recipe'] == recipe_pasta.id


def test_list_includes_recipe_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    recipe = Recipe.objects.create(name='Pasta Bake', created_by=user, space=space_1)
    ViewLog.objects.create(recipe=recipe, created_by=user, space=space_1)
    r = json.loads(u1_s1.get(reverse(LIST_URL)).content)
    assert r['results'][0]['recipe_name'] == 'Pasta Bake'


def _view(client, recipe):
    r = client.post(reverse(LIST_URL), {'recipe': recipe.id}, content_type='application/json')
    assert r.status_code == 201
    return json.loads(r.content)['id']


def test_viewing_a_recipe_again_within_five_minutes_reuses_the_log(u1_s1, recipe_1_s1):
    first = _view(u1_s1, recipe_1_s1)
    second = _view(u1_s1, recipe_1_s1)

    assert second == first
    with scopes_disabled():
        assert ViewLog.objects.filter(recipe=recipe_1_s1).count() == 1


def test_viewing_a_recipe_again_after_five_minutes_makes_a_new_log(u1_s1, recipe_1_s1):
    first = _view(u1_s1, recipe_1_s1)
    with scopes_disabled():
        ViewLog.objects.filter(pk=first).update(created_at=timezone.now() - datetime.timedelta(minutes=6))

    second = _view(u1_s1, recipe_1_s1)

    assert second != first
    with scopes_disabled():
        assert ViewLog.objects.filter(recipe=recipe_1_s1).count() == 2


def test_two_users_viewing_the_same_recipe_each_get_a_log(u1_s1, u2_s1, recipe_1_s1):
    first = _view(u1_s1, recipe_1_s1)
    second = _view(u2_s1, recipe_1_s1)

    assert second != first
    with scopes_disabled():
        assert ViewLog.objects.get(pk=first).created_by == auth.get_user(u1_s1)
        assert ViewLog.objects.get(pk=second).created_by == auth.get_user(u2_s1)


def test_viewing_two_recipes_within_five_minutes_logs_both(u1_s1, recipe_1_s1, space_1):
    with scopes_disabled():
        other = Recipe.objects.create(name='view log other', space=space_1, created_by=auth.get_user(u1_s1))

    assert _view(u1_s1, recipe_1_s1) != _view(u1_s1, other)
