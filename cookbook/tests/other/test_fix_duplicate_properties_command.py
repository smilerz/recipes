import pytest
from django.core.management import call_command
from django_scopes import scopes_disabled

from cookbook.models import Property, PropertyType
from cookbook.tests.factories import FoodFactory


@pytest.fixture
def food_with_two_fats_and_a_protein(space_1):
    """A food with two properties of one type (the second added later) and one of another type, and an untouched food."""
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        protein = PropertyType.objects.create(name='protein', space=space_1)
        food = FoodFactory(space=space_1)
        first_fat = Property.objects.create(property_type=fat, property_amount=1, space=space_1)
        second_fat = Property.objects.create(property_type=fat, property_amount=2, space=space_1)
        a_protein = Property.objects.create(property_type=protein, property_amount=3, space=space_1)
        food.properties.add(first_fat, second_fat, a_protein)
        other_food = FoodFactory(space=space_1)
        other_fat = Property.objects.create(property_type=fat, property_amount=4, space=space_1)
        other_food.properties.add(other_fat)
    return food, first_fat, second_fat, a_protein, other_fat


def _property_ids(food):
    with scopes_disabled():
        return set(food.properties.values_list('id', flat=True))


def test_the_dry_run_deletes_nothing(food_with_two_fats_and_a_protein):
    food, first_fat, second_fat, a_protein, _ = food_with_two_fats_and_a_protein
    call_command('fix_duplicate_properties', '--dry-run')

    assert _property_ids(food) == {first_fat.id, second_fat.id, a_protein.id}


def test_a_food_keeps_the_first_property_of_each_type_and_loses_the_later_duplicates(food_with_two_fats_and_a_protein):
    food, first_fat, second_fat, a_protein, other_fat = food_with_two_fats_and_a_protein

    call_command('fix_duplicate_properties')

    assert _property_ids(food) == {first_fat.id, a_protein.id}
    with scopes_disabled():
        assert not Property.objects.filter(id=second_fat.id).exists()
        assert Property.objects.filter(id=other_fat.id).exists()
