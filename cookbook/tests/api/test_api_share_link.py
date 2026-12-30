import json

from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.helper.permission_helper import share_link_valid
from cookbook.models import Recipe


def test_get_share_link(recipe_1_s1, u1_s1, u1_s2, g1_s1, a_u, space_1):
    assert u1_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 200
    assert u1_s2.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 404
    assert g1_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 403
    assert a_u.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 403

    with scopes_disabled():
        sl = json.loads(u1_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk])).content)
        assert share_link_valid(Recipe.objects.filter(pk=sl['pk']).get(), sl['share'])

        space_1.allow_sharing = False
        space_1.save()
        assert u1_s1.get(reverse('api_share_link', args=[recipe_1_s1.pk])).status_code == 403


def _share_secret(client, recipe):
    return json.loads(client.get(reverse('api_share_link', args=[recipe.pk])).content)['share']


def test_a_share_link_lets_a_user_of_another_space_read_the_recipe(recipe_1_s1, u1_s1, u1_s2):
    secret = _share_secret(u1_s1, recipe_1_s1)

    assert u1_s2.get(reverse('api:recipe-detail', args=[recipe_1_s1.pk])).status_code == 404
    r = u1_s2.get(reverse('api:recipe-detail', args=[recipe_1_s1.pk]), {'share': secret})
    assert r.status_code == 200
    assert json.loads(r.content)['id'] == recipe_1_s1.id


def test_a_share_link_does_not_let_a_user_of_another_space_change_or_delete_the_recipe(recipe_1_s1, u1_s1, u1_s2):
    secret = _share_secret(u1_s1, recipe_1_s1)
    url = reverse('api:recipe-detail', args=[recipe_1_s1.pk]) + f'?share={secret}'
    with scopes_disabled():
        name = Recipe.objects.get(pk=recipe_1_s1.pk).name

    assert u1_s2.patch(url, {'name': 'taken over'}, content_type='application/json').status_code in (403, 404)
    assert u1_s2.delete(url).status_code in (403, 404)

    with scopes_disabled():
        assert Recipe.objects.get(pk=recipe_1_s1.pk).name == name
