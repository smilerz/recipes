import datetime
import json
from io import BytesIO
from unittest.mock import MagicMock, patch

import pytest
from django.contrib import auth
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import RequestFactory
from django.urls import reverse
from django.utils import timezone
from django_scopes import scope, scopes_disabled
from PIL import Image

from cookbook.helper.image_processing import rescale_image_jpeg, strip_image_meta
from cookbook.helper.ingredient_parser import IngredientParser
from cookbook.models import AiProvider, MealPlan, PropertyType
from cookbook.tests.factories import FoodFactory, MealPlanFactory, MealTypeFactory, RecipeFactory, StepFactory


def jpeg_with_orientation_6(width=100, height=50):
    img = Image.new('RGB', (width, height), (255, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise to display
    buffer = BytesIO()
    img.save(buffer, 'JPEG', exif=exif)
    buffer.seek(0)
    return buffer


def test_ical_export_declares_calendar_version_2_0(space_1, u1_s1):
    with scopes_disabled():
        MealPlanFactory.create(space=space_1, created_by=auth.get_user(u1_s1))
    response = u1_s1.get(reverse('api:mealplan-ical'))
    assert response.status_code == 200
    lines = response.content.decode().splitlines()
    assert 'VERSION:2.0' in lines


def test_resized_jpeg_with_exif_orientation_6_comes_out_rotated():
    result = Image.open(rescale_image_jpeg(jpeg_with_orientation_6(100, 50), base_width=50))
    # 100x50 landscape rotated upright is 50x100 portrait
    assert result.size[1] > result.size[0]


def test_stripped_jpeg_with_exif_orientation_6_comes_out_rotated():
    result = Image.open(strip_image_meta(jpeg_with_orientation_6(100, 50), 'JPEG'))
    assert result.size == (50, 100)


def test_auto_plan_sets_meal_type_time_on_each_meal_plan(space_1, u1_s1):
    with scopes_disabled():
        user = auth.get_user(u1_s1)
        meal_type = MealTypeFactory.create(space=space_1, created_by=user, time=datetime.time(18, 0))
        RecipeFactory.create(space=space_1, internal=True, created_by=user)
    tz = timezone.get_current_timezone()
    start = datetime.datetime(2026, 6, 1, 0, 0, tzinfo=tz)
    end = datetime.datetime(2026, 6, 2, 0, 0, tzinfo=tz)
    response = u1_s1.post(
        reverse('api:auto-plan-list'),
        json.dumps({
            'start_date': start.isoformat(), 'end_date': end.isoformat(), 'meal_type_id': meal_type.id,
            'servings': 1, 'addshopping': False, 'keywords': [], 'keyword_mode': 'and',
        }),
        content_type='application/json',
    )
    assert response.status_code == 200, response.content
    with scopes_disabled():
        plans = list(MealPlan.objects.filter(space=space_1, meal_type=meal_type))
    assert len(plans) == 2
    for plan in plans:
        assert timezone.localtime(plan.from_date).time() == datetime.time(18, 0)


@pytest.mark.parametrize('text', ['1 cup/240 ml flour', '1 cup (240 ml) flour'])
def test_ingredient_parser_keeps_the_second_measurement_in_the_note(text, u1_s1):
    user = auth.get_user(u1_s1)
    space = user.userspace_set.first().space
    request = RequestFactory()
    request.user = user
    request.space = space
    parser = IngredientParser(request, False, ignore_automations=True)
    with scope(space=space):
        assert parser.parse(text) == (1, 'cup', 'flour', '240 ml')


# ---- AI import ----

@pytest.fixture
def ai_space(space_1):
    provider = AiProvider.objects.create(name='test_provider', space=space_1, api_key='test-key', model_name='test-model')
    space_1.ai_provider = provider
    space_1.save()
    return space_1


def ai_reply(text):
    reply = MagicMock()
    reply.choices[0].message.content = text
    return reply


PAYLOAD = {'ok': True}
FENCED_REPLIES = [
    '```json\n{"ok": true}\n```',
    'Here is the result:\n```json\n{"ok": true}\n```\nHope that helps!',
]


@pytest.mark.django_db
@pytest.mark.parametrize('reply', FENCED_REPLIES)
@patch('cookbook.views.api.completion')
def test_food_ai_properties_parses_a_json_reply_wrapped_in_a_fence(mock_completion, reply, ai_space, a1_s1):
    with scopes_disabled():
        food = FoodFactory.create(space=ai_space)
        PropertyType.objects.create(name='p', space=ai_space)
    mock_completion.return_value = ai_reply(reply)
    response = a1_s1.post(
        f'{reverse("api:food-aiproperties", kwargs={"pk": food.pk})}?provider={ai_space.ai_provider.pk}',
        json.dumps({'name': food.name}), content_type='application/json')
    assert response.status_code == 200
    assert json.loads(response.content) == PAYLOAD


@pytest.mark.django_db
@pytest.mark.parametrize('reply', FENCED_REPLIES)
@patch('cookbook.views.api.completion')
def test_recipe_ai_properties_parses_a_json_reply_wrapped_in_a_fence(mock_completion, reply, ai_space, a1_s1):
    with scopes_disabled():
        recipe = RecipeFactory.create(space=ai_space)
    mock_completion.return_value = ai_reply(reply)
    response = a1_s1.post(
        f'{reverse("api:recipe-aiproperties", kwargs={"pk": recipe.pk})}?provider={ai_space.ai_provider.pk}',
        json.dumps({'name': recipe.name}), content_type='application/json')
    assert response.status_code == 200
    assert json.loads(response.content) == PAYLOAD


@pytest.mark.django_db
@pytest.mark.parametrize('reply', FENCED_REPLIES)
@patch('cookbook.views.api.completion')
def test_ai_step_sort_parses_a_json_reply_wrapped_in_a_fence(mock_completion, reply, ai_space, a1_s1):
    with scopes_disabled():
        recipe = RecipeFactory.create(space=ai_space)
        recipe.steps.add(StepFactory.create(space=ai_space, ingredients__count=0))
    mock_completion.return_value = ai_reply(reply)
    response = a1_s1.post(
        f'{reverse("api_ai_step_sort")}?provider={ai_space.ai_provider.pk}',
        json.dumps({'name': recipe.name}), content_type='application/json')
    assert response.status_code == 200
    assert json.loads(response.content) == PAYLOAD


RECIPE_JSON = {'@context': 'https://schema.org', '@type': 'Recipe', 'name': 'AI Soup', 'recipeIngredient': ['1 cup water'],
               'recipeInstructions': 'Boil.'}


@pytest.mark.django_db
@pytest.mark.parametrize('reply', [
    '```json\n' + json.dumps(RECIPE_JSON) + '\n```',
    'Sure!\n```json\n' + json.dumps(RECIPE_JSON) + '\n```\nEnjoy.',
])
@patch('cookbook.views.api.completion')
def test_ai_import_parses_a_json_reply_wrapped_in_a_fence(mock_completion, reply, ai_space, a1_s1):
    mock_completion.return_value = ai_reply(reply)
    upload = SimpleUploadedFile('r.jpg', jpeg_with_orientation_6().getvalue(), content_type='image/jpeg')
    response = a1_s1.post(reverse('api_ai_import'), {'ai_provider_id': ai_space.ai_provider.pk, 'file': upload, 'recipe_id': ''})
    assert response.status_code == 200, response.content
    assert json.loads(response.content)['recipe']['name'] == 'AI Soup'


@pytest.mark.django_db
@patch('cookbook.views.api.completion')
def test_ai_import_sends_a_jpeg_upload_with_the_lowercase_media_type(mock_completion, ai_space, a1_s1):
    mock_completion.return_value = ai_reply(json.dumps(RECIPE_JSON))
    upload = SimpleUploadedFile('r.jpg', jpeg_with_orientation_6().getvalue(), content_type='image/jpeg')
    a1_s1.post(reverse('api_ai_import'), {'ai_provider_id': ai_space.ai_provider.pk, 'file': upload, 'recipe_id': ''})
    content = mock_completion.call_args.kwargs['messages'][0]['content']
    url = [c for c in content if c['type'] == 'image_url'][0]['image_url']
    assert url.startswith('data:image/jpeg;base64,')
