import pytest
from django.apps import apps
from django.contrib import auth
from django_scopes import scopes_disabled

from cookbook.models import Space
from cookbook.tests.factories import (FoodFactory, InventoryEntryFactory, MealPlanFactory, RecipeFactory,
                                      ShoppingListEntryFactory)


def _space_scoped_models():
    """Every model that points at a space by a foreign key called `space`: the set a space delete has to leave empty."""
    return [m for m in apps.get_models() if m is not Space and any(f.name == 'space' and f.many_to_one and not f.auto_created and f.related_model is Space for f in m._meta.get_fields())]


def _rows_left(space_id):
    return {m.__name__: m.objects.filter(space=space_id).count() for m in _space_scoped_models() if m.objects.filter(space=space_id).exists()}


@pytest.mark.django_db
def test_safe_delete_leaves_nothing_of_the_space_behind(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=user)
        food = FoodFactory(space=space_1)
        MealPlanFactory(space=space_1, created_by=user, recipe=recipe)
        ShoppingListEntryFactory(space=space_1, created_by=user, food=food)
        InventoryEntryFactory(space=space_1, food=food)
        assert _rows_left(space_1.id), 'the fixtures should have put something in the space'

        space_id = space_1.id
        space_1.safe_delete()

        assert not Space.objects.filter(id=space_id).exists()
        assert _rows_left(space_id) == {}


@pytest.mark.django_db
def test_safe_delete_leaves_another_space_alone(u1_s1, u1_s2, space_1, space_2):
    user = auth.get_user(u1_s2)
    with scopes_disabled():
        RecipeFactory(space=space_2, created_by=user)
        before = _rows_left(space_2.id)

        space_1.safe_delete()

        assert Space.objects.filter(id=space_2.id).exists()
        assert _rows_left(space_2.id) == before


@pytest.mark.django_db
def test_safe_delete_that_fails_late_leaves_the_space_whole(u1_s1, space_1):
    from unittest.mock import patch

    from cookbook.models import CookLog, TelegramBot
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, created_by=user)
        CookLog.objects.create(recipe=recipe, created_by=user, space=space_1)
        before = _rows_left(space_1.id)

        with patch.object(TelegramBot.objects, 'filter', side_effect=RuntimeError('late failure')):
            with pytest.raises(RuntimeError):
                space_1.safe_delete()

        assert Space.objects.filter(id=space_1.id).exists()
        assert _rows_left(space_1.id) == before
