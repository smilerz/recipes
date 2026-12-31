from decimal import Decimal
from types import SimpleNamespace

from django.contrib import auth
from django.core.cache import caches
from django.db.models import ProtectedError
from django_scopes import scopes_disabled
import pytest

from cookbook.helper.cache_helper import CacheHelper
from cookbook.helper.property_helper import FoodPropertyHelper
from cookbook.models import Food, Property, PropertyType, Recipe, Step, Unit, UnitConversion


@pytest.fixture
def properties(space_1, u1_s1):
    """Two foods of 100 g with fat, nuts and price properties, and the units to use them in."""
    with scopes_disabled():
        unit_gram = Unit.objects.create(name='gram', base_unit='g', space=space_1)
        unit_kg = Unit.objects.create(name='kg', base_unit='kg', space=space_1)
        unit_pcs = Unit.objects.create(name='pcs', base_unit='', space=space_1)
        Unit.objects.create(name='fl. oz 1', base_unit='imperial_fluid_ounce', space=space_1)  # US and UK use different volume systems (US vs imperial)
        Unit.objects.create(name='fl. oz 2', base_unit='fluid_ounce', space=space_1)
        Unit.objects.create(name='Fantasy Unit', base_unit='', space=space_1)

        food_1 = Food.objects.create(name='food_1', space=space_1, properties_food_unit=unit_gram, properties_food_amount=100)
        food_2 = Food.objects.create(name='food_2', space=space_1, properties_food_unit=unit_gram, properties_food_amount=100)

        property_fat = PropertyType.objects.create(name='property_fat', space=space_1)
        PropertyType.objects.create(name='property_calories', space=space_1)
        property_nuts = PropertyType.objects.create(name='property_nuts', space=space_1)
        property_price = PropertyType.objects.create(name='property_price', space=space_1)

        food_1.properties.add(
            Property.objects.create(property_amount=50, property_type=property_fat, space=space_1),
            Property.objects.create(property_amount=1, property_type=property_nuts, space=space_1),
            Property.objects.create(property_amount=7.50, property_type=property_price, space=space_1),
        )
        food_2.properties.add(
            Property.objects.create(property_amount=25, property_type=property_fat, space=space_1),
            Property.objects.create(property_amount=0, property_type=property_nuts, space=space_1),
            Property.objects.create(property_amount=2.50, property_type=property_price, space=space_1),
        )
        return SimpleNamespace(gram=unit_gram, kg=unit_kg, pcs=unit_pcs, food_1=food_1, food_2=food_2, fat=property_fat, user=auth.get_user(u1_s1))


def _recipe(space, properties, name, *steps):
    """A recipe with one step per given list of (amount, unit, food) ingredients."""
    recipe = Recipe.objects.create(name=name, waiting_time=0, working_time=0, space=space, created_by=properties.user)
    for ingredients in steps:
        step = Step.objects.create(instruction='instruction', space=space)
        for amount, unit, food in ingredients:
            step.ingredients.create(amount=amount, unit=unit, food=food, space=space)
        recipe.steps.add(step)
    return recipe


def _convert(space, properties, base_amount, base_unit, converted_unit):
    return UnitConversion.objects.create(base_amount=base_amount, base_unit=base_unit, converted_amount=1, converted_unit=converted_unit,
                                         space=space, created_by=properties.user)


def _properties_of(space, recipe):
    return FoodPropertyHelper(space).calculate_recipe_properties(recipe)


def test_the_properties_of_a_recipe_add_up_over_its_steps_in_the_same_unit(space_1, properties):
    with scopes_disabled():
        recipe = _recipe(space_1, properties, 'recipe_1',
                         [(500, properties.gram, properties.food_1), (1000, properties.gram, properties.food_2)],
                         [(50, properties.gram, properties.food_1)])

        fat = _properties_of(space_1, recipe)[properties.fat.id]

        assert fat['name'] == properties.fat.name
        assert abs(fat['total_value'] - Decimal(525)) < 0.0001
        assert abs(fat['food_values'][properties.food_1.id]['value'] - Decimal(275)) < 0.0001
        assert abs(fat['food_values'][properties.food_2.id]['value'] - Decimal(250)) < 0.0001


def test_a_property_is_not_counted_when_the_unit_cannot_be_converted(space_1, properties):
    with scopes_disabled():
        recipe = _recipe(space_1, properties, 'recipe_2', [(5, properties.pcs, properties.food_1), (10, properties.pcs, properties.food_2)])

        fat = _properties_of(space_1, recipe)[properties.fat.id]

        assert fat['name'] == properties.fat.name
        assert abs(fat['total_value']) < 0.0001
        assert fat['food_values'][properties.food_1.id]['value'] is None


@pytest.mark.parametrize('base_amount, base_unit', [(100, 'gram'), (0.1, 'kg')], ids=['one piece is 100 g', 'one piece is 0.1 kg'])
def test_a_unit_conversion_makes_the_pieces_count(space_1, properties, base_amount, base_unit):
    with scopes_disabled():
        recipe = _recipe(space_1, properties, 'recipe_2', [(5, properties.pcs, properties.food_1), (10, properties.pcs, properties.food_2)])
        _convert(space_1, properties, base_amount, getattr(properties, base_unit), properties.pcs)

        fat = _properties_of(space_1, recipe)[properties.fat.id]

        assert fat['name'] == properties.fat.name
        assert abs(fat['total_value'] - Decimal(500)) < 0.0001
        assert abs(fat['food_values'][properties.food_1.id]['value'] - Decimal(250)) < 0.0001
        assert abs(fat['food_values'][properties.food_2.id]['value'] - Decimal(250)) < 0.0001


def test_a_food_without_a_reference_amount_adds_nothing(space_1, properties):
    with scopes_disabled():
        recipe = _recipe(space_1, properties, 'recipe_1',
                         [(500, properties.gram, properties.food_1), (1000, properties.gram, properties.food_2)],
                         [(50, properties.gram, properties.food_1)])
        properties.food_1.properties_food_unit = None
        properties.food_1.save()
        properties.food_2.properties_food_amount = 0
        properties.food_2.save()

        fat = _properties_of(space_1, recipe)[properties.fat.id]

        assert fat['name'] == properties.fat.name
        assert fat['total_value'] == 0


def test_the_properties_of_another_space_are_not_counted(space_1, space_2, properties):
    with scopes_disabled():
        recipe = _recipe(space_1, properties, 'recipe_2', [(5, properties.pcs, properties.food_1), (10, properties.pcs, properties.food_2)])
        properties.fat.space = space_2
        properties.fat.save()
        caches['default'].delete(CacheHelper(space_1).PROPERTY_TYPE_CACHE_KEY)  # clear cache as objects won't change space in reality

        assert properties.fat.id not in _properties_of(space_1, recipe)


# Deleting a food or a recipe takes the property rows it owned with it. They used to stay behind with nothing pointing at them, and then
# kept their property type from ever being deleted (the type is protected while a property row uses it).

def _property(space, property_type, amount=1):
    return Property.objects.create(property_amount=amount, property_type=property_type, space=space)


def test_deleting_a_food_deletes_its_properties(space_1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        food = Food.objects.create(name='butter', space=space_1)
        food.properties.add(_property(space_1, fat, 80), _property(space_1, fat, 1))

        food.delete()

        assert Property.objects.filter(property_type=fat).count() == 0


def test_a_property_type_can_be_deleted_once_its_food_is_gone(space_1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        food = Food.objects.create(name='butter', space=space_1)
        food.properties.add(_property(space_1, fat))

        food.delete()
        fat.delete()

        assert not PropertyType.objects.filter(pk=fat.pk).exists()


def test_deleting_a_recipe_deletes_its_properties(space_1, u1_s1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        recipe = Recipe.objects.create(name='soup', waiting_time=0, working_time=0, space=space_1, created_by=auth.get_user(u1_s1))
        recipe.properties.add(_property(space_1, fat))

        recipe.delete()

        assert Property.objects.filter(property_type=fat).count() == 0


def test_a_property_shared_with_another_owner_stays(space_1, u1_s1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        shared = _property(space_1, fat)
        food = Food.objects.create(name='butter', space=space_1)
        other_food = Food.objects.create(name='cream', space=space_1)
        recipe = Recipe.objects.create(name='soup', waiting_time=0, working_time=0, space=space_1, created_by=auth.get_user(u1_s1))
        food.properties.add(shared)
        other_food.properties.add(shared)
        recipe.properties.add(shared)

        food.delete()
        assert Property.objects.filter(pk=shared.pk).exists()

        other_food.delete()
        assert Property.objects.filter(pk=shared.pk).exists()

        recipe.delete()
        assert not Property.objects.filter(pk=shared.pk).exists()


def test_a_property_nobody_owns_yet_is_left_alone(space_1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        unowned = _property(space_1, fat)
        food = Food.objects.create(name='butter', space=space_1)
        food.properties.add(_property(space_1, fat))

        food.delete()

        assert Property.objects.filter(pk=unowned.pk).exists()


def test_a_property_type_still_in_use_stays_protected(space_1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        food = Food.objects.create(name='butter', space=space_1)
        food.properties.add(_property(space_1, fat))

        with pytest.raises(ProtectedError):
            fat.delete()


def test_a_property_taken_off_a_food_or_a_recipe_is_deleted_with_nothing_else_using_it(space_1, u1_s1):
    with scopes_disabled():
        fat = PropertyType.objects.create(name='fat', space=space_1)
        food = Food.objects.create(name='butter', space=space_1)
        recipe = Recipe.objects.create(name='soup', waiting_time=0, working_time=0, space=space_1, created_by=auth.get_user(u1_s1))
        on_food = _property(space_1, fat)
        on_recipe = _property(space_1, fat)
        cleared_1 = _property(space_1, fat)
        cleared_2 = _property(space_1, fat)
        food.properties.add(on_food)
        recipe.properties.add(on_recipe, cleared_1, cleared_2)

        food.properties.remove(on_food)
        recipe.properties.remove(on_recipe)
        assert not Property.objects.filter(pk__in=[on_food.pk, on_recipe.pk]).exists()

        recipe.properties.clear()
        assert not Property.objects.filter(pk__in=[cleared_1.pk, cleared_2.pk]).exists()


@pytest.mark.django_db
def test_get_or_create_of_a_food_does_not_return_the_food_of_another_space(space_1, space_2):
    with scopes_disabled():
        other = Food.objects.create(name='Carrot', space=space_2)

        mine, created = Food.objects.get_or_create(name='Carrot', space=space_1)

        assert created is True
        assert mine.pk != other.pk and mine.space_id == space_1.id
        assert Food.objects.get_or_create(name='carrot ', space=space_1) == (mine, False)


@pytest.mark.django_db
def test_get_or_create_of_a_food_by_space_id_does_not_return_the_food_of_another_space(space_1, space_2):
    with scopes_disabled():
        other = Food.objects.create(name='Leek', space=space_2)

        mine, created = Food.objects.get_or_create(name='Leek', space_id=space_1.id)

        assert created is True
        assert mine.pk != other.pk and mine.space_id == space_1.id
