import pytest
from django.urls import reverse
from django_scopes import scopes_disabled


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
    ['g1_s2', 403],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_external_link_permission(arg, request, ext_recipe_1_s1):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse('api_get_external_file_link', args=[ext_recipe_1_s1.pk])).status_code == arg[1]


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 200],
    ['u1_s1', 200],
    ['a1_s1', 200],
    ['g1_s2', 404],
    ['u1_s2', 404],
    ['a1_s2', 404],
])
def test_external_file_permission(arg, request, ext_recipe_1_s1):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse('api_get_recipe_file', args=[ext_recipe_1_s1.pk])).status_code == arg[1]


def test_external_link_of_a_recipe_without_a_storage_is_a_400_not_a_500(u1_s1, ext_recipe_1_s1):
    u1_s1.raise_request_exception = False
    with scopes_disabled():
        ext_recipe_1_s1.storage = None
        ext_recipe_1_s1.link = None
        ext_recipe_1_s1.save()

    r = u1_s1.get(reverse('api_get_external_file_link', args=[ext_recipe_1_s1.pk]))

    assert r.status_code == 400
