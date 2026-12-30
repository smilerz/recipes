import json
from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

import pytest
from django.contrib import auth
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled
from oauth2_provider.models import AccessToken
from PIL import Image
from rest_framework.test import APIClient

from cookbook.helper.image_processing import handle_image
from cookbook.models import (AiProvider, ConnectorConfig, PropertyType, Recipe, ShareLink, Storage)
from cookbook.tests.factories import FoodFactory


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


# ---------------------------------------------------------------- 35b0410b0

def test_a_user_cannot_set_the_file_path_of_a_recipe(u1_s1, recipe_1_s1):
    with scopes_disabled():
        before = Recipe.objects.get(pk=recipe_1_s1.pk).file_path
    u1_s1.patch(reverse('api:recipe-detail', args=[recipe_1_s1.id]), {'file_path': '/etc/passwd'}, content_type='application/json')
    with scopes_disabled():
        assert Recipe.objects.get(pk=recipe_1_s1.pk).file_path == before


# ---------------------------------------------------------------- 40f34e245

def test_changing_a_storage_url_does_not_send_the_stored_credentials_to_the_new_url(a1_s1, space_1):
    with scopes_disabled():
        s = Storage.objects.create(name='s', method=Storage.NEXTCLOUD, username='u', password='secret-pw', token='secret-token',
                                   url='https://good.example.com', created_by=auth.get_user(a1_s1), space=space_1)
    r = a1_s1.patch(reverse('api:storage-detail', args=[s.id]), {'url': 'https://evil.example.com'}, content_type='application/json')
    with scopes_disabled():
        s.refresh_from_db()
    refused = r.status_code >= 400 and s.url == 'https://good.example.com'
    cleared = not s.password and not s.token
    assert refused or cleared


def test_patching_the_storage_with_the_same_url_keeps_the_stored_credentials(a1_s1, space_1):
    with scopes_disabled():
        s = Storage.objects.create(name='s', method=Storage.NEXTCLOUD, username='u', password='secret-pw', token='secret-token',
                                   url='https://good.example.com', created_by=auth.get_user(a1_s1), space=space_1)

    r = a1_s1.patch(reverse('api:storage-detail', args=[s.id]), {'url': 'https://good.example.com', 'name': 'renamed'}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        s.refresh_from_db()
    assert (s.name, s.password, s.token) == ('renamed', 'secret-pw', 'secret-token')


def test_a_credential_sent_with_the_new_storage_url_is_kept(a1_s1, space_1):
    with scopes_disabled():
        s = Storage.objects.create(name='s', method=Storage.NEXTCLOUD, username='u', password='secret-pw', token='secret-token',
                                   url='https://good.example.com', created_by=auth.get_user(a1_s1), space=space_1)

    r = a1_s1.patch(reverse('api:storage-detail', args=[s.id]), {'url': 'https://new.example.com', 'token': 'new-token'}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        s.refresh_from_db()
    assert (s.url, s.token) == ('https://new.example.com', 'new-token')
    assert not s.password  # the one that was not sent again is cleared


def test_changing_a_connector_url_does_not_send_the_stored_token_to_the_new_url(a1_s1, space_1):
    with scopes_disabled():
        c = ConnectorConfig.objects.create(name='c', url='https://good.example.com', token='secret-token', todo_entity='todo.x',
                                           created_by=auth.get_user(a1_s1), space=space_1)
    r = a1_s1.patch(reverse('api:connectorconfig-detail', args=[c.id]), {'url': 'https://evil.example.com'}, content_type='application/json')
    with scopes_disabled():
        c.refresh_from_db()
    refused = r.status_code >= 400 and c.url == 'https://good.example.com'
    assert refused or not c.token


def test_changing_an_ai_provider_url_does_not_send_the_stored_key_to_the_new_url(a1_s1, space_1):
    with scopes_disabled():
        p = AiProvider.objects.create(name='p', space=space_1, api_key='secret-key', model_name='m', url='https://good.example.com')
    r = a1_s1.patch(reverse('api:aiprovider-detail', args=[p.id]), {'url': 'https://evil.example.com'}, content_type='application/json')
    with scopes_disabled():
        p.refresh_from_db()
    refused = r.status_code >= 400 and p.url == 'https://good.example.com'
    assert refused or not p.api_key


@pytest.mark.parametrize('bad_url', ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<script>1</script>'])
def test_a_recipe_source_url_must_be_a_web_address(u1_s1, recipe_1_s1, bad_url):
    r = u1_s1.patch(reverse('api:recipe-detail', args=[recipe_1_s1.id]), {'source_url': bad_url}, content_type='application/json')
    assert r.status_code == 400
    with scopes_disabled():
        assert Recipe.objects.get(pk=recipe_1_s1.pk).source_url != bad_url


# ---------------------------------------------------------------- fcf0b1d64

@patch('cookbook.views.api.completion')
def test_an_ai_provider_without_a_url_cannot_reach_a_local_model_server(mock_completion, a1_s1, space_1):
    with scopes_disabled():
        provider = AiProvider.objects.create(name='local', space=space_1, api_key='k', model_name='ollama/llama3', url=None)
        space_1.ai_provider = provider
        space_1.save()
        food = FoodFactory.create(space=space_1)
        PropertyType.objects.create(name='prop', space=space_1)
    r = a1_s1.post(f"{reverse('api:food-aiproperties', kwargs={'pk': food.pk})}?provider={provider.pk}",
                   json.dumps({'name': food.name}), content_type='application/json')
    assert not mock_completion.called
    assert r.status_code >= 400


# ---------------------------------------------------------------- f3fc4f48a

def test_an_image_with_an_enormous_pixel_count_is_refused():
    buf = BytesIO()
    Image.new('1', (9000, 9000)).save(buf, 'PNG')
    upload = SimpleUploadedFile('big.png', buf.getvalue(), content_type='image/png')
    assert handle_image(None, upload, '.png') is None


def _upload(width, height, image_format, name, mode='L'):
    buf = BytesIO()
    Image.new(mode, (width, height)).save(buf, image_format)
    return SimpleUploadedFile(name, buf.getvalue(), content_type=f'image/{image_format.lower()}')


def test_the_default_photo_of_a_current_iphone_is_accepted():
    # 5712 x 4284 is the 24 MP size the main camera of an iPhone 15 and later takes by default
    assert handle_image(None, _upload(5712, 4284, 'JPEG', 'iphone.jpg'), '.jpg') is not None


def test_a_jpeg_far_larger_than_the_page_needs_is_shrunk_to_the_stored_width():
    result = handle_image(None, _upload(9000, 9000, 'JPEG', 'huge.jpg'), '.jpg')
    assert result is not None
    assert Image.open(result).width == 1020


def test_a_large_jpeg_is_decoded_at_a_reduced_size_not_in_full():
    from PIL.JpegImagePlugin import JpegImageFile
    with patch.object(JpegImageFile, 'draft', autospec=True, side_effect=JpegImageFile.draft) as draft:
        assert handle_image(None, _upload(9000, 9000, 'JPEG', 'huge.jpg'), '.jpg') is not None
    assert draft.called


def test_a_jpeg_over_a_hundred_megapixels_is_refused():
    assert handle_image(None, _upload(10100, 10100, 'JPEG', 'absurd.jpg'), '.jpg') is None


def test_a_png_that_cannot_be_decoded_at_a_reduced_size_is_refused_above_64_megapixels():
    assert handle_image(None, _upload(8100, 8100, 'PNG', 'big.png', mode='1'), '.png') is None


def test_a_valid_share_link_does_not_let_a_user_mint_links_for_a_private_recipe(u1_s1, u2_s1, space_1, recipe_1_s1):
    private_recipe(recipe_1_s1)
    with scopes_disabled():
        link = ShareLink.objects.create(recipe=recipe_1_s1, created_by=auth.get_user(u1_s1), space=space_1)
        before = ShareLink.objects.count()
    r = u2_s1.get(f"{reverse('api_share_link', args=[recipe_1_s1.id])}?share={link.uuid}")
    assert r.status_code == 403
    with scopes_disabled():
        assert ShareLink.objects.count() == before
