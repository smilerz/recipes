import json
from unittest import mock

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import ExportLog, Step, ViewLog
from cookbook.tests.factories import RecipeFactory

SECRET = 'EXTRAS-PRIVATE-SECRET-NAME'


def _ids(response):
    return {r['id'] for r in json.loads(response.content)}


@pytest.mark.django_db
def test_a_recipe_does_not_embed_a_private_sub_recipe_the_viewer_cannot_see(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        sub = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), private=True, name=SECRET, steps__count=1)
        parent = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), private=False, steps__count=1)
        parent.steps.add(Step.objects.create(space=space_1, step_recipe=sub, name='sub step'))

    r = u2_s1.get(reverse('api:recipe-detail', args=[parent.id]))

    assert r.status_code == 200
    assert SECRET not in r.content.decode()
    for step in json.loads(r.content)['steps']:
        assert not step.get('step_recipe_data')


@pytest.mark.django_db
def test_a_view_log_cannot_name_a_private_recipe_the_user_cannot_see(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        secret = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), private=True, name=SECRET)

    r = u2_s1.post(reverse('api:viewlog-list'), {'recipe': secret.id}, content_type='application/json')

    assert r.status_code == 400
    assert SECRET not in r.content.decode()
    with scopes_disabled():
        assert not ViewLog.objects.filter(recipe=secret).exists()


@pytest.mark.django_db
def test_the_view_log_list_does_not_expose_the_name_of_a_private_recipe_of_another_user(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        secret = RecipeFactory(space=space_1, created_by=auth.get_user(u1_s1), private=True, name=SECRET)
        ViewLog.objects.create(recipe=secret, created_by=auth.get_user(u2_s1), space=space_1)

    r = u2_s1.get(reverse('api:viewlog-list'))

    assert r.status_code == 200
    assert SECRET not in r.content.decode()


@pytest.mark.django_db
def test_related_recipes_two_levels_deep_include_the_sub_recipe_of_a_sub_recipe(u1_s1, space_1):
    # Assumption: levels=2 means recipes referenced by the recipe (level 1) plus the ones those reference (level 2).
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        # pad step ids so no step id coincides with a recipe id of the chain
        for _ in range(7):
            Step.objects.create(space=space_1, name='pad')
        child = RecipeFactory(space=space_1, created_by=user, steps__count=1)
        parent = RecipeFactory(space=space_1, created_by=user, steps__count=1)
        grand = RecipeFactory(space=space_1, created_by=user, steps__count=1)
        parent.steps.add(Step.objects.create(space=space_1, step_recipe=child, name='to child'))
        grand.steps.add(Step.objects.create(space=space_1, step_recipe=parent, name='to parent'))
        parent_step_ids = set(parent.steps.values_list('id', flat=True))
        assert parent.id not in parent_step_ids

    r = u1_s1.get(reverse('api:recipe-related', args=[grand.id]) + '?levels=2')

    assert r.status_code == 200
    assert {parent.id, child.id} <= _ids(r)


@pytest.mark.django_db
@pytest.mark.parametrize('payload, exports_the_recipe', [
    ({'type': 'default'}, False),
    ({'type': 'default', 'all': True}, True),
    ({'type': 'default', 'recipes': []}, False),
])
def test_app_export_with_omitted_keys_starts_an_export_of_the_right_recipes(u1_s1, recipe_1_s1, payload, exports_the_recipe):
    integration = mock.Mock()
    with mock.patch('cookbook.views.api.get_integration', return_value=integration), mock.patch('cookbook.views.api.threading.Thread') as thread:
        r = u1_s1.post(reverse('api_export'), payload, content_type='application/json')
    assert r.status_code == 200, r.content[:200]
    assert thread.call_args.kwargs['target'] == integration.do_export
    recipes, export_log = thread.call_args.kwargs['args']
    with scopes_disabled():
        assert [recipe.id for recipe in recipes] == ([recipe_1_s1.id] if exports_the_recipe else [])
        assert ExportLog.objects.filter(pk=export_log.pk, type='default').exists()


@pytest.mark.django_db
def test_ai_import_without_a_file_is_handled_with_a_message(u1_s1, space_1):
    from cookbook.models import AiProvider
    provider = AiProvider.objects.create(name='p', space=space_1, api_key='k', model_name='m')
    space_1.ai_provider = provider
    space_1.save()
    # contract found: the view has a text-only branch (`elif validated_data['text']`), so text without a file is meant to work
    reply = mock.MagicMock()
    recipe_json = {'@context': 'https://schema.org', '@type': 'Recipe', 'name': 'AI Soup', 'recipeIngredient': ['1 cup water'], 'recipeInstructions': 'Boil.'}
    reply.choices[0].message.content = json.dumps(recipe_json)
    with mock.patch('cookbook.views.api.completion', return_value=reply):
        r = u1_s1.post(reverse('api_ai_import'), {'ai_provider_id': provider.id, 'text': 'AI Soup: boil water'})
    assert r.status_code == 200, r.content[:300]
    assert json.loads(r.content)['recipe']['name'] == 'AI Soup'


@pytest.mark.django_db
@pytest.mark.parametrize('payload', [
    {'type': 'bogus', 'all': True},
    {'type': '', 'all': True},
    {'type': 'pdf', 'all': True},
    {'type': 'default', 'custom_filter': {'name': 'no id', 'search': '{}'}},
    {'type': 'default', 'custom_filter': {'id': 99999999, 'name': 'not mine', 'search': '{}'}},
    {'type': 'default', 'recipes': [{'name': 'no id'}]},
])
def test_app_export_that_cannot_be_started_answers_400_and_leaves_no_running_log(u1_s1, recipe_1_s1, payload):
    u1_s1.raise_request_exception = False
    with mock.patch('cookbook.views.api.threading.Thread') as thread:
        r = u1_s1.post(reverse('api_export'), payload, content_type='application/json')

    assert r.status_code == 400, r.content[:200]
    assert thread.call_count == 0
    with scopes_disabled():
        assert not ExportLog.objects.filter(running=True).exists()


@pytest.mark.django_db
@pytest.mark.parametrize('payload', [{}, {'all': True}, {'recipes': []}])
def test_app_export_without_a_type_answers_400(u1_s1, recipe_1_s1, payload):
    u1_s1.raise_request_exception = False
    with mock.patch('cookbook.views.api.threading.Thread') as thread:
        r = u1_s1.post(reverse('api_export'), payload, content_type='application/json')

    assert r.status_code == 400, r.content[:200]
    assert thread.call_count == 0
