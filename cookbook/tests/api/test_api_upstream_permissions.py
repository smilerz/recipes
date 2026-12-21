from datetime import timedelta

import pytest
from django.contrib import auth
from django.contrib.auth.models import Group
from django.db.models import ProtectedError
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled
from oauth2_provider.models import AccessToken
from rest_framework.test import APIClient

from cookbook.models import (CookLog, InviteLink, MealType, Recipe, ShoppingListEntry, ShoppingListRecipe, UserSpace)
from cookbook.tests.factories import FoodFactory, RecipeFactory


def token_client(client, scope, name):
    user = auth.get_user(client)
    token = AccessToken.objects.create(user=user, scope=scope, token=name, expires=timezone.now() + timedelta(days=1))
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f'Bearer {token.token}')
    return c


def private_recipe(recipe, shared_with=None):
    with scopes_disabled():
        recipe.private = True
        recipe.save()
        if shared_with:
            recipe.shared.add(auth.get_user(shared_with))
    return recipe


# ---------------------------------------------------------------- 7373b7b3e

def auto_plan_payload(client, space_1):
    with scopes_disabled():
        meal_type = MealType.objects.create(name='autoplan_perm', space=space_1, created_by=auth.get_user(client))
    return {'start_date': '2030-01-01T12:00:00Z', 'end_date': '2030-01-02T12:00:00Z', 'meal_type_id': meal_type.id,
            'servings': 2, 'addshopping': False}


def test_auto_plan_refuses_a_read_only_token(u1_s1, space_1, recipe_1_s1):
    c = token_client(u1_s1, 'read', 'autoplan_ro')
    r = c.post(reverse('api:auto-plan-list'), auto_plan_payload(u1_s1, space_1), format='json')
    assert r.status_code == 403


def test_a_user_cannot_change_another_users_cook_log(u1_s1, u2_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        log = CookLog.objects.create(recipe=recipe_1_s1, created_by=auth.get_user(u1_s1), space=space_1, comment='mine')
    r = u2_s1.patch(reverse('api:cooklog-detail', args=[log.id]), {'comment': 'hijacked'}, content_type='application/json')
    assert r.status_code in (403, 404)
    with scopes_disabled():
        assert CookLog.objects.get(pk=log.pk).comment == 'mine'


def test_a_user_cannot_delete_another_users_cook_log(u1_s1, u2_s1, space_1, recipe_1_s1):
    with scopes_disabled():
        log = CookLog.objects.create(recipe=recipe_1_s1, created_by=auth.get_user(u1_s1), space=space_1)
    r = u2_s1.delete(reverse('api:cooklog-detail', args=[log.id]))
    assert r.status_code in (403, 404)
    with scopes_disabled():
        assert CookLog.objects.filter(pk=log.pk).exists()


def test_a_cook_log_cannot_name_a_private_recipe_the_user_cannot_see(u1_s1, u2_s1, recipe_1_s1):
    private_recipe(recipe_1_s1)
    r = u2_s1.post(reverse('api:cooklog-list'), {'recipe': recipe_1_s1.id, 'rating': 3}, content_type='application/json')
    assert r.status_code in (400, 403, 404)
    assert recipe_1_s1.name not in r.content.decode()


# ---------------------------------------------------------------- a6a591c4e

def test_a_token_without_the_read_scope_cannot_list_spaces(u1_s1):
    c = token_client(u1_s1, 'mealplan', 'space_mealplan_scope')
    assert c.get(reverse('api:space-list')).status_code == 403


def test_a_user_a_recipe_is_shared_with_cannot_make_it_public_by_batch_update(u1_s1, u2_s1, recipe_1_s1):
    private_recipe(recipe_1_s1, shared_with=u2_s1)
    r = u2_s1.put(reverse('api:recipe-batch-update'), {'recipes': [recipe_1_s1.id], 'private': False}, content_type='application/json')
    assert r.status_code in (200, 403)
    with scopes_disabled():
        assert Recipe.objects.get(pk=recipe_1_s1.pk).private is True


def test_a_user_a_recipe_is_shared_with_cannot_change_who_it_is_shared_with_by_batch_update(u1_s1, u2_s1, recipe_1_s1):
    private_recipe(recipe_1_s1, shared_with=u2_s1)
    u2 = auth.get_user(u2_s1)
    r = u2_s1.put(reverse('api:recipe-batch-update'), {'recipes': [recipe_1_s1.id], 'shared_remove_all': True}, content_type='application/json')
    assert r.status_code in (200, 403)
    with scopes_disabled():
        assert Recipe.objects.get(pk=recipe_1_s1.pk).shared.filter(pk=u2.pk).exists()


# ---------------------------------------------------------------- 18bbd176c

def test_deleting_an_invite_link_a_member_joined_with_is_refused_not_a_server_error(a1_s1, u2_s1, space_1):
    with scopes_disabled():
        space_1.created_by = auth.get_user(a1_s1)
        space_1.save()
        link = InviteLink.objects.create(group=Group.objects.get(name='user'), created_by=auth.get_user(a1_s1), space=space_1)
        UserSpace.objects.filter(user=auth.get_user(u2_s1), space=space_1).update(invite_link=link)
    try:
        r = a1_s1.delete(reverse('api:invitelink-detail', args=[link.id]))
    except ProtectedError:
        pytest.fail('deleting a used invite link raised an unhandled ProtectedError (500)')
    assert 400 <= r.status_code < 500


def test_shopping_bulk_refuses_a_read_only_token(u1_s1, space_1):
    with scopes_disabled():
        entry = ShoppingListEntry.objects.create(food=FoodFactory(space=space_1), amount=1, created_by=auth.get_user(u1_s1), space=space_1)
    c = token_client(u1_s1, 'read', 'shopping_bulk_ro')

    r = c.post(reverse('api:shoppinglistentry-bulk'), {'ids': [entry.id], 'checked': True}, format='json')

    assert r.status_code == 403
    with scopes_disabled():
        assert not ShoppingListEntry.objects.get(pk=entry.pk).checked


def test_shopping_bulk_create_entries_refuses_a_read_only_token(u1_s1, space_1):
    with scopes_disabled():
        slr = ShoppingListRecipe.objects.create(recipe=RecipeFactory(space=space_1), servings=1, created_by=auth.get_user(u1_s1), space=space_1)
    c = token_client(u1_s1, 'read', 'shopping_bulk_create_ro')

    r = c.post(reverse('api:shoppinglistrecipe-bulk-create-entries', args=[slr.id]), {'entries': []}, format='json')

    assert r.status_code == 403


def test_shopping_bulk_still_works_with_a_write_token(u1_s1, space_1):
    with scopes_disabled():
        entry = ShoppingListEntry.objects.create(food=FoodFactory(space=space_1), amount=1, created_by=auth.get_user(u1_s1), space=space_1)
    c = token_client(u1_s1, 'read write', 'shopping_bulk_rw')

    r = c.post(reverse('api:shoppinglistentry-bulk'), {'ids': [entry.id], 'checked': True}, format='json')

    assert r.status_code == 200, r.content
