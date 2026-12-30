import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Food


@pytest.fixture()
def admin_client(s1_s1):
    """Promote the Tandoor superuser to is_staff so Django admin will let
    them in (admin requires is_staff regardless of is_superuser)."""
    user = auth.get_user(s1_s1)
    user.is_staff = True
    user.save()
    return s1_s1


@pytest.mark.django_db
def test_admin_food_change_view_loads(admin_client, space_1):
    """Admin change view for Food must render (200) under Django >= 5.2."""
    with scopes_disabled():
        food = Food.add_root(name='Test Food', space=space_1)
    url = reverse('admin:cookbook_food_change', args=[food.pk])
    response = admin_client.get(url)
    assert response.status_code == 200, (
        f"admin change view returned {response.status_code} — "
        "treebeard movenodeform_factory likely rejecting Django 5.2 'change' kwarg"
    )


@pytest.mark.django_db
def test_admin_food_add_view_loads(admin_client):
    """Admin add view for Food must render (200) under Django >= 5.2."""
    url = reverse('admin:cookbook_food_add')
    response = admin_client.get(url)
    assert response.status_code == 200


@pytest.mark.django_db
def test_admin_food_add_creates_the_food(admin_client, space_1):
    url = reverse('admin:cookbook_food_add')
    fields = admin_client.get(url).context['adminform'].form.fields
    assert 'name' in fields and 'space' in fields

    response = admin_client.post(url, {'name': 'Admin Food', 'space': space_1.id, 'treebeard_position': 'first-child', 'treebeard_ref_node': ''})

    assert response.status_code == 302
    with scopes_disabled():
        assert Food.objects.get(name='Admin Food').space == space_1


@pytest.mark.django_db
def test_admin_food_add_without_a_name_creates_nothing(admin_client, space_1):
    response = admin_client.post(reverse('admin:cookbook_food_add'), {'name': '', 'space': space_1.id, 'treebeard_position': 'first-child', 'treebeard_ref_node': ''})

    assert response.status_code == 200
    with scopes_disabled():
        assert Food.objects.count() == 0
