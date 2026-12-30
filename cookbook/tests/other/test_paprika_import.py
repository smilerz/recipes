import base64
import gzip
import json
from io import BytesIO
from unittest.mock import Mock, patch

import pytest
from django.contrib import auth
from django.test import RequestFactory
from django_scopes import scope
from PIL import Image as PILImage

from cookbook.integration.paprika import Paprika
from cookbook.models import Recipe


def _png_bytes():
    buf = BytesIO()
    PILImage.new('RGB', (10, 10), (255, 0, 0)).save(buf, format='PNG')
    return buf.getvalue()


def _paprika_file(**overrides):
    recipe = {
        'name': 'Paprika soup', 'directions': 'Boil it.', 'notes': '', 'nutritional_info': '', 'source': '', 'source_url': '',
        'cook_time': '', 'prep_time': '', 'ingredients': '2 cups water',
    } | overrides
    return BytesIO(gzip.compress(json.dumps(recipe).encode()))


def _import(u1_s1, file):
    user = auth.get_user(u1_s1)
    request = RequestFactory()
    request.user = user
    request.space = user.userspace_set.first().space
    with scope(space=request.space):
        recipe = Paprika(request, 'paprika').get_recipe_from_file(file)
        return Recipe.objects.get(pk=recipe.pk), list(recipe.images.all())


def test_a_paprika_recipe_without_an_image_imports_without_one(u1_s1):
    recipe, images = _import(u1_s1, _paprika_file())

    assert recipe.name == 'Paprika soup'
    assert images == []


def test_a_failed_image_download_falls_back_to_the_photo_in_the_file(u1_s1):
    photo = base64.b64encode(_png_bytes()).decode()

    with patch('cookbook.integration.paprika.safe_request', side_effect=ConnectionError('no route')):
        recipe, images = _import(u1_s1, _paprika_file(image_url='https://example.test/soup.jpg', photo_data=photo))

    assert recipe.name == 'Paprika soup'
    assert len(images) == 1
    assert images[0].is_primary is True


def test_an_empty_image_download_falls_back_to_the_photo_in_the_file(u1_s1):
    photo = base64.b64encode(_png_bytes()).decode()

    with patch('cookbook.integration.paprika.safe_request', return_value=Mock(status_code=200, content=b'')):
        recipe, images = _import(u1_s1, _paprika_file(image_url='https://example.test/soup.jpg', photo_data=photo))

    assert len(images) == 1


def test_a_downloaded_image_is_used_instead_of_the_photo_in_the_file(u1_s1):
    with patch('cookbook.integration.paprika.safe_request', return_value=Mock(status_code=200, content=_png_bytes())) as download:
        recipe, images = _import(u1_s1, _paprika_file(image_url='https://example.test/soup.jpg', photo_data=base64.b64encode(b'not an image').decode()))

    download.assert_called_once()
    assert len(images) == 1


@pytest.mark.parametrize('status', [404, 500])
def test_a_failed_download_status_falls_back_to_the_photo_in_the_file(status, u1_s1):
    photo = base64.b64encode(_png_bytes()).decode()

    with patch('cookbook.integration.paprika.safe_request', return_value=Mock(status_code=status, content=b'<html>')):
        recipe, images = _import(u1_s1, _paprika_file(image_url='https://example.test/soup.jpg', photo_data=photo))

    assert len(images) == 1
