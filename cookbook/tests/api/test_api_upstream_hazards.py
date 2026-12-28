import json
from datetime import timedelta
from io import BytesIO

from django.contrib import auth
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled
from oauth2_provider.models import AccessToken
from PIL import Image
from rest_framework.test import APIClient

from cookbook.helper.image_processing import handle_image
from cookbook.models import ExportLog, Keyword
from cookbook.tests.conftest import get_random_recipe


def uid(client):
    return auth.get_user(client).id


def results(response):
    content = json.loads(response.content)
    return content['results'] if isinstance(content, dict) and 'results' in content else content


def test_a_keyword_count_does_not_include_private_recipes_the_viewer_cannot_see(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        keyword = Keyword.objects.create(name='hazard_kw', space=space_1)
        recipe = get_random_recipe(space_1, u1_s1)
        recipe.keywords.add(keyword)
        recipe.private = True
        recipe.save()
    rows = [k for k in results(u2_s1.get(reverse('api:keyword-list'), {'extended': 'true'})) if k['id'] == keyword.id]
    assert rows and rows[0]['numrecipe'] == 0


def test_an_image_is_processed_as_the_format_it_really_is_not_the_one_claimed():
    buf = BytesIO()
    Image.new('RGB', (40, 40), 'red').save(buf, 'PNG')
    upload = SimpleUploadedFile('x.jpg', buf.getvalue(), content_type='image/jpeg')
    result = handle_image(None, upload, '.jpeg')
    assert result is not None
    data = result.getvalue() if hasattr(result, 'getvalue') else result.read()
    assert Image.open(BytesIO(data)).format == 'PNG'


def test_an_access_token_with_an_absurd_or_past_expiry_is_refused(u1_s1):
    far = u1_s1.post(reverse('api:accesstoken-list'), {'scope': 'read', 'expires': '9999-01-01T00:00:00Z'}, content_type='application/json')
    past = u1_s1.post(reverse('api:accesstoken-list'), {'scope': 'read', 'expires': '2000-01-01T00:00:00Z'}, content_type='application/json')
    assert (far.status_code, past.status_code) == (400, 400)
    expected = {'expires': ['The expiry has to be in the future, and at most 10 years ahead.']}
    assert (json.loads(far.content), json.loads(past.content)) == (expected, expected)
    with scopes_disabled():
        assert not AccessToken.objects.filter(user=auth.get_user(u1_s1)).exists()


def test_another_space_member_cannot_download_an_export_file_they_did_not_create(u1_s1, u2_s1, space_1):
    with scopes_disabled():
        log = ExportLog.objects.create(type='default', running=False, created_by=User.objects.get(id=uid(u1_s1)), space=space_1)
    cache.set(f'export_file_{log.pk}', {'file': b'secret export', 'filename': 'e.zip'}, 60)
    try:
        assert u1_s1.get(reverse('view_export_file', args=[log.pk])).status_code == 200
        r = u2_s1.get(reverse('view_export_file', args=[log.pk]))
        assert r.status_code == 404
        assert b'secret export' not in r.content
    finally:
        cache.delete(f'export_file_{log.pk}')


def test_an_inactive_user_cannot_use_the_api_with_a_bearer_token(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    token = AccessToken.objects.create(user=user, scope='read write', token='hazard_inactive', expires=timezone.now() + timedelta(days=1))
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f'Bearer {token.token}')
    assert c.get(reverse('api:recipe-list')).status_code == 200
    user.is_active = False
    user.save()
    assert c.get(reverse('api:recipe-list')).status_code == 403
