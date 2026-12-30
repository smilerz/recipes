import json
from unittest import mock

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import (CookLog, CustomFilter, Food, Ingredient, ShareLink, ShoppingListEntry, ShoppingListRecipe, Step)
from cookbook.tests.factories import IngredientFactory, MealPlanFactory, RecipeFactory

SECRET = 'U2-PRIVATE-SECRET-NAME'


def _private_recipe(space, owner_client, **kwargs):
    with scopes_disabled():
        return RecipeFactory(space=space, created_by=auth.get_user(owner_client), private=True, **kwargs)


def _public_with_step_recipe(space, owner_client, sub):
    with scopes_disabled():
        parent = RecipeFactory(space=space, created_by=auth.get_user(owner_client), steps__count=1)
        parent.steps.add(Step.objects.create(space=space, step_recipe=sub, name='sub step'))
        return parent


class _SyncThread:
    def __init__(self, target=None, args=(), **kwargs):
        self.target, self.args = target, args
        self.daemon = True

    def start(self):
        self.target(*self.args)


def _export_ids(client, payload):
    """POST /api/app-export/ and return the ids of the recipes handed to the exporter."""
    payload = {'all': False, 'recipes': [], 'custom_filter': None} | payload
    captured = []
    integration = mock.Mock()
    integration.do_export.side_effect = lambda recipes, el: captured.extend(r.id for r in recipes)
    with mock.patch('cookbook.views.api.get_integration', return_value=integration), mock.patch('cookbook.views.api.threading.Thread', _SyncThread):
        r = client.post(reverse('api_export'), payload, content_type='application/json')
    assert r.status_code == 200, r.content
    return captured


def test_app_export_of_all_recipes_leaves_out_private_recipes_of_other_users(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, internal=True)
    with scopes_disabled():
        public = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), internal=True)

    ids = _export_ids(u1_s1, {'type': 'default', 'all': True})

    assert public.id in ids
    assert secret.id not in ids


def test_app_export_of_listed_recipes_leaves_out_private_recipes_of_other_users(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, internal=True)
    with scopes_disabled():
        public = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), internal=True)

    ids = _export_ids(u1_s1, {'type': 'default', 'recipes': [{'id': secret.id}, {'id': public.id}]})

    assert public.id in ids
    assert secret.id not in ids


def test_app_export_by_custom_filter_leaves_out_private_recipes_of_other_users(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, internal=True)
    with scopes_disabled():
        public = RecipeFactory(space=space_1, created_by=auth.get_user(u2_s1), internal=True)
        cf = CustomFilter.objects.create(name='everything', search='{}', created_by=auth.get_user(u1_s1), space=space_1)

    ids = _export_ids(u1_s1, {'type': 'default', 'custom_filter': {'id': cf.id, 'name': cf.name, 'search': '{}'}})

    assert public.id in ids
    assert secret.id not in ids


@pytest.mark.parametrize('mode', ['all', 'listed', 'custom_filter'])
def test_app_export_leaves_out_recipes_that_are_not_internal(mode, u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        kept = RecipeFactory(space=space_1, created_by=user, internal=True)
        linked = RecipeFactory(space=space_1, created_by=user, internal=False)
        cf = CustomFilter.objects.create(name='everything', search='{}', created_by=user, space=space_1)
    payload = {
        'all': {'type': 'default', 'all': True},
        'listed': {'type': 'default', 'recipes': [{'id': kept.id}, {'id': linked.id}]},
        'custom_filter': {'type': 'default', 'custom_filter': {'id': cf.id, 'name': cf.name, 'search': '{}'}},
    }[mode]

    ids = _export_ids(u1_s1, payload)

    assert kept.id in ids
    assert linked.id not in ids


def test_related_recipes_endpoint_leaves_out_private_step_recipe_of_other_users(u1_s1, u2_s1, space_1):
    sub = _private_recipe(space_1, u2_s1, name=SECRET)
    parent = _public_with_step_recipe(space_1, u1_s1, sub)

    r = u1_s1.get(reverse('api:recipe-related', args=[parent.id]))

    assert r.status_code == 200
    assert sub.id not in [x['id'] for x in json.loads(r.content)]
    assert SECRET not in r.content.decode()


def test_related_recipes_endpoint_lists_the_users_own_private_step_recipe(u1_s1, space_1):
    sub = _private_recipe(space_1, u1_s1)
    parent = _public_with_step_recipe(space_1, u1_s1, sub)

    r = u1_s1.get(reverse('api:recipe-related', args=[parent.id]))

    assert r.status_code == 200
    assert sub.id in [x['id'] for x in json.loads(r.content)]


def test_related_recipes_endpoint_lists_a_private_step_recipe_shared_with_the_user(u1_s1, u2_s1, space_1):
    sub = _private_recipe(space_1, u2_s1)
    with scopes_disabled():
        sub.shared.add(auth.get_user(u1_s1))
    parent = _public_with_step_recipe(space_1, u1_s1, sub)

    r = u1_s1.get(reverse('api:recipe-related', args=[parent.id]))

    assert r.status_code == 200
    assert sub.id in [x['id'] for x in json.loads(r.content)]


def test_related_recipes_endpoint_leaves_out_private_food_recipe_of_other_users(u1_s1, u2_s1, space_1):
    sub = _private_recipe(space_1, u2_s1, name=SECRET)
    with scopes_disabled():
        parent = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), steps__count=1)
        food = Food.objects.create(name='food made from a private recipe', space=space_1, recipe=sub)
        parent.steps.first().ingredients.add(IngredientFactory(space=space_1, food=food))

    r = u1_s1.get(reverse('api:recipe-related', args=[parent.id]))

    assert r.status_code == 200
    assert sub.id not in [x['id'] for x in json.loads(r.content)]


def test_adding_a_recipe_to_the_shopping_list_skips_ingredients_of_private_sub_recipes_of_other_users(u1_s1, u2_s1, space_1):
    sub = _private_recipe(space_1, u2_s1, name=SECRET)
    parent = _public_with_step_recipe(space_1, u1_s1, sub)
    with scopes_disabled():
        up = auth.get_user(u1_s1).userpreference
        up.mealplan_autoinclude_related = True
        up.save()
        secret_food_ids = set(Ingredient.objects.filter(step__recipe=sub).values_list('food_id', flat=True))
    assert secret_food_ids

    r = u1_s1.put(reverse('api:recipe-shopping', args=[parent.id]), {'servings': 1}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(food_id__in=secret_food_ids).exists()


def test_shopping_with_ingredient_ids_refuses_ingredients_of_private_recipes_of_other_users(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1)
    with scopes_disabled():
        foreign_ing = Ingredient.objects.filter(step__recipe=secret).first()
        own = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))

    u1_s1.put(reverse('api:recipe-shopping', args=[own.id]), {'servings': 1, 'ingredients': [foreign_ing.id]}, content_type='application/json')

    with scopes_disabled():
        assert not ShoppingListEntry.objects.filter(ingredient=foreign_ing).exists()
        assert not ShoppingListEntry.objects.filter(food=foreign_ing.food, created_by=auth.get_user(u1_s1)).exists()


def test_shopping_list_entry_refuses_a_meal_plan_of_another_space(u1_s1, u1_s2, space_1, space_2):
    with scopes_disabled():
        foreign = MealPlanFactory(space=space_2, created_by=auth.get_user(u1_s2))

    u1_s1.post(reverse('api:shoppinglistentry-list'), {'food': {'name': 'probe food'}, 'amount': 1, 'mealplan_id': foreign.id}, content_type='application/json')

    with scopes_disabled():
        assert not ShoppingListRecipe.objects.filter(mealplan_id=foreign.id).exists()


def test_cook_log_list_hides_entries_of_private_recipes_of_other_users(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, name=SECRET)
    with scopes_disabled():
        CookLog.objects.create(recipe=secret, created_by=auth.get_user(u2_s1), space=space_1, rating=5)

    r = u1_s1.get(reverse('api:cooklog-list'))

    assert r.status_code == 200
    assert SECRET not in r.content.decode()


def test_cook_log_cannot_be_created_for_a_private_recipe_of_another_user(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, name=SECRET)

    r = u1_s1.post(reverse('api:cooklog-list'), {'recipe': secret.id, 'rating': 5}, content_type='application/json')

    assert r.status_code == 400
    assert SECRET not in r.content.decode()
    with scopes_disabled():
        assert not CookLog.objects.filter(recipe=secret).exists()


def test_food_cannot_be_linked_to_a_private_recipe_of_another_user(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, name=SECRET)

    r = u1_s1.post(reverse('api:food-list'), {'name': 'food linked to a secret', 'recipe': {'id': secret.id, 'name': secret.name}}, content_type='application/json')

    assert r.status_code == 400
    assert SECRET not in r.content.decode()
    with scopes_disabled():
        assert not Food.objects.filter(recipe=secret).exists()


def _recipe_put_payload(recipe_client, recipe, steps):
    r = recipe_client.get(reverse('api:recipe-detail', args=[recipe.id]))
    data = json.loads(r.content)
    data['steps'] = steps
    return data


def test_recipe_update_refuses_a_step_of_another_users_private_recipe(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, name=SECRET)
    with scopes_disabled():
        own = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))
        foreign_step = secret.steps.first()
        foreign_text = foreign_step.instruction
    payload = _recipe_put_payload(u1_s1, own, [{'id': foreign_step.id, 'name': 'taken', 'instruction': 'overwritten', 'ingredients': []}])

    r = u1_s1.put(reverse('api:recipe-detail', args=[own.id]), payload, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        foreign_step.refresh_from_db()
        assert foreign_step.instruction == foreign_text
        assert not own.steps.filter(id=foreign_step.id).exists()


def test_recipe_update_refuses_an_ingredient_of_another_users_private_recipe(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, name=SECRET)
    with scopes_disabled():
        own = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))
        own_step = own.steps.first()
        foreign_ing = Ingredient.objects.filter(step__recipe=secret).first()
        foreign_amount = foreign_ing.amount
    step = {'id': own_step.id, 'name': own_step.name, 'instruction': own_step.instruction,
            'ingredients': [{'id': foreign_ing.id, 'food': {'id': foreign_ing.food_id, 'name': foreign_ing.food.name}, 'unit': None, 'amount': 999, 'note': '', 'order': 0,
                             'is_header': False, 'no_amount': False}]}
    payload = _recipe_put_payload(u1_s1, own, [step])

    r = u1_s1.put(reverse('api:recipe-detail', args=[own.id]), payload, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        foreign_ing.refresh_from_db()
        assert foreign_ing.amount == foreign_amount
        assert not own_step.ingredients.filter(id=foreign_ing.id).exists()


def test_recipe_update_refuses_a_private_step_recipe_of_another_user(u1_s1, u2_s1, space_1):
    secret = _private_recipe(space_1, u2_s1, name=SECRET)
    with scopes_disabled():
        own = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1))
        own_step = own.steps.first()
    step = {'id': own_step.id, 'name': own_step.name, 'instruction': own_step.instruction, 'ingredients': [], 'step_recipe': secret.id}
    payload = _recipe_put_payload(u1_s1, own, [step])

    r = u1_s1.put(reverse('api:recipe-detail', args=[own.id]), payload, content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        own_step.refresh_from_db()
        assert own_step.step_recipe_id is None


def test_share_link_does_not_expose_a_private_sub_recipe_it_does_not_cover(u1_s1, u2_s1, a_u, space_1):
    sub = _private_recipe(space_1, u2_s1, name=SECRET)
    parent = _public_with_step_recipe(space_1, u1_s1, sub)
    with scopes_disabled():
        link = ShareLink.objects.create(recipe=parent, created_by=auth.get_user(u1_s1), space=space_1)

    r = a_u.get(reverse('api:recipe-detail', args=[parent.id]) + f'?share={link.uuid}')

    assert r.status_code == 200
    assert SECRET not in r.content.decode()


def test_share_link_of_one_recipe_does_not_open_a_private_sub_recipe_directly(u1_s1, u2_s1, a_u, space_1):
    sub = _private_recipe(space_1, u2_s1, name=SECRET)
    parent = _public_with_step_recipe(space_1, u1_s1, sub)
    with scopes_disabled():
        link = ShareLink.objects.create(recipe=parent, created_by=auth.get_user(u1_s1), space=space_1)

    r = a_u.get(reverse('api:recipe-detail', args=[sub.id]) + f'?share={link.uuid}')

    assert r.status_code == 404
    assert SECRET not in r.content.decode()


def _share_link(space, owner_client, recipe):
    with scopes_disabled():
        return ShareLink.objects.create(recipe=recipe, created_by=auth.get_user(owner_client), space=space)


def test_a_share_link_does_not_let_another_user_change_a_private_recipe(u1_s1, u2_s1, space_1):
    recipe = _private_recipe(space_1, u1_s1, name='Original')
    link = _share_link(space_1, u1_s1, recipe)

    r = u2_s1.patch(reverse('api:recipe-detail', args=[recipe.id]) + f'?share={link.uuid}', {'name': 'Hijacked'}, content_type='application/json')

    assert r.status_code == 403, r.content
    with scopes_disabled():
        recipe.refresh_from_db()
        assert recipe.name == 'Original'


def test_a_share_link_does_not_let_another_user_delete_a_private_recipe(u1_s1, u2_s1, space_1):
    recipe = _private_recipe(space_1, u1_s1)
    link = _share_link(space_1, u1_s1, recipe)

    r = u2_s1.delete(reverse('api:recipe-detail', args=[recipe.id]) + f'?share={link.uuid}')

    assert r.status_code == 403, r.content
    with scopes_disabled():
        assert type(recipe).objects.filter(pk=recipe.pk).exists()


def test_a_share_link_still_lets_another_user_read_a_private_recipe(u1_s1, u2_s1, space_1):
    recipe = _private_recipe(space_1, u1_s1)
    link = _share_link(space_1, u1_s1, recipe)

    r = u2_s1.get(reverse('api:recipe-detail', args=[recipe.id]) + f'?share={link.uuid}')
    assert r.status_code == 200
    assert json.loads(r.content)['id'] == recipe.id


def _household_shopping_row_of_a_private_recipe(space, owner_client, mate_client):
    """The owner of a private recipe has it on the shopping list; a household mate sees that list."""
    from cookbook.helper.permission_helper import invalidate_household_cache
    from cookbook.models import Household, UserSpace
    from cookbook.tests.factories import FoodFactory
    recipe = _private_recipe(space, owner_client, name=SECRET)
    with scopes_disabled():
        household = Household.objects.create(name='hh', space=space)
        for client in (owner_client, mate_client):
            UserSpace.objects.filter(user=auth.get_user(client), space=space).update(household=household)
        for us in UserSpace.objects.filter(space=space, household=household):
            invalidate_household_cache(us)
        slr = ShoppingListRecipe.objects.create(recipe=recipe, name=SECRET, servings=1, created_by=auth.get_user(owner_client), space=space)
        food = FoodFactory(space=space, name='household shared food')
        entry = ShoppingListEntry.objects.create(food=food, amount=1, created_by=auth.get_user(owner_client), space=space, list_recipe=slr)
    return recipe, slr, entry


def test_a_household_mate_does_not_see_the_name_of_a_private_recipe_in_the_shopping_recipes(u1_s1, u2_s1, space_1):
    _, slr, _ = _household_shopping_row_of_a_private_recipe(space_1, u1_s1, u2_s1)

    r = u2_s1.get(reverse('api:shoppinglistrecipe-list'))

    assert SECRET not in r.content.decode()


def test_a_household_mate_does_not_see_the_name_of_a_private_recipe_in_the_shopping_entries(u1_s1, u2_s1, space_1):
    _, _, entry = _household_shopping_row_of_a_private_recipe(space_1, u1_s1, u2_s1)

    r = u2_s1.get(reverse('api:shoppinglistentry-list'))
    body = r.content.decode()

    assert 'household shared food' in body  # the item stays on the shared list
    assert SECRET not in body


def test_the_owner_of_a_private_recipe_still_sees_its_name_on_the_shopping_list(u1_s1, u2_s1, space_1):
    _household_shopping_row_of_a_private_recipe(space_1, u1_s1, u2_s1)

    assert SECRET in u1_s1.get(reverse('api:shoppinglistentry-list')).content.decode()


def test_a_household_mate_a_private_recipe_is_shared_with_still_sees_its_name_on_the_shopping_list(u1_s1, u2_s1, space_1):
    recipe, _, _ = _household_shopping_row_of_a_private_recipe(space_1, u1_s1, u2_s1)
    with scopes_disabled():
        recipe.shared.add(auth.get_user(u2_s1))

    assert SECRET in u2_s1.get(reverse('api:shoppinglistentry-list')).content.decode()


def test_a_hidden_private_recipe_row_leaves_nothing_the_shopping_page_would_dereference(u1_s1, u2_s1, space_1):
    """The page reads recipe_data / meal_plan_data wherever recipe / mealplan is set, so a hidden row has none of the four."""
    _, slr, _ = _household_shopping_row_of_a_private_recipe(space_1, u1_s1, u2_s1)
    with scopes_disabled():
        slr.mealplan = MealPlanFactory(space=space_1, created_by=auth.get_user(u1_s1))
        slr.save()

    row = json.loads(u2_s1.get(reverse('api:shoppinglistrecipe-list')).content)['results'][0]

    assert row['recipe'] is None and row['recipe_data'] is None
    assert row['mealplan'] is None and row['meal_plan_data'] is None
