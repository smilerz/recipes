import json
from io import BytesIO
from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django_scopes import scopes_disabled
from PIL import Image

from cookbook.models import AiProvider, PropertyType
from cookbook.tests.factories import FoodFactory, RecipeFactory, StepFactory


def jpeg_with_orientation_6(width=100, height=50):
    img = Image.new('RGB', (width, height), (255, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise to display
    buffer = BytesIO()
    img.save(buffer, 'JPEG', exif=exif)
    buffer.seek(0)
    return buffer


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
