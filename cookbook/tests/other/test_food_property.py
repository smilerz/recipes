from decimal import Decimal

from django.contrib import auth
from django.core.cache import caches
from django.db.models import ProtectedError
from django_scopes import scopes_disabled
import pytest

from cookbook.helper.cache_helper import CacheHelper
from cookbook.helper.property_helper import FoodPropertyHelper
from cookbook.models import Food, Property, PropertyType, Recipe, Step, Unit, UnitConversion


def test_food_property(space_1, space_2, u1_s1):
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

        food_1_property_fat = Property.objects.create(property_amount=50, property_type=property_fat, space=space_1)
        food_1_property_nuts = Property.objects.create(property_amount=1, property_type=property_nuts, space=space_1)
        food_1_property_price = Property.objects.create(property_amount=7.50, property_type=property_price, space=space_1)
        food_1.properties.add(food_1_property_fat, food_1_property_nuts, food_1_property_price)

        food_2_property_fat = Property.objects.create(property_amount=25, property_type=property_fat, space=space_1)
        food_2_property_nuts = Property.objects.create(property_amount=0, property_type=property_nuts, space=space_1)
        food_2_property_price = Property.objects.create(property_amount=2.50, property_type=property_price, space=space_1)
        food_2.properties.add(food_2_property_fat, food_2_property_nuts, food_2_property_price)

        print('\n----------- TEST PROPERTY - PROPERTY CALCULATION MULTI STEP IDENTICAL UNIT ---------------')
        recipe_1 = Recipe.objects.create(name='recipe_1', waiting_time=0, working_time=0, space=space_1, created_by=auth.get_user(u1_s1))

        step_1 = Step.objects.create(instruction='instruction_step_1', space=space_1)
        step_1.ingredients.create(amount=500, unit=unit_gram, food=food_1, space=space_1)
        step_1.ingredients.create(amount=1000, unit=unit_gram, food=food_2, space=space_1)
        recipe_1.steps.add(step_1)

        step_2 = Step.objects.create(instruction='instruction_step_1', space=space_1)
        step_2.ingredients.create(amount=50, unit=unit_gram, food=food_1, space=space_1)
        recipe_1.steps.add(step_2)

        property_values = FoodPropertyHelper(space_1).calculate_recipe_properties(recipe_1)

        assert property_values[property_fat.id]['name'] == property_fat.name
        assert abs(property_values[property_fat.id]['total_value'] - Decimal(525)) < 0.0001
        assert abs(property_values[property_fat.id]['food_values'][food_1.id]['value'] - Decimal(275)) < 0.0001
        assert abs(property_values[property_fat.id]['food_values'][food_2.id]['value'] - Decimal(250)) < 0.0001

        print('\n----------- TEST PROPERTY - PROPERTY CALCULATION NO POSSIBLE CONVERSION ---------------')
        recipe_2 = Recipe.objects.create(name='recipe_2', waiting_time=0, working_time=0, space=space_1, created_by=auth.get_user(u1_s1))

        step_1 = Step.objects.create(instruction='instruction_step_1', space=space_1)
        step_1.ingredients.create(amount=5, unit=unit_pcs, food=food_1, space=space_1)
        step_1.ingredients.create(amount=10, unit=unit_pcs, food=food_2, space=space_1)
        recipe_2.steps.add(step_1)

        property_values = FoodPropertyHelper(space_1).calculate_recipe_properties(recipe_2)

        assert property_values[property_fat.id]['name'] == property_fat.name
        assert abs(property_values[property_fat.id]['total_value']) < 0.0001
        assert property_values[property_fat.id]['food_values'][food_1.id]['value'] is None

        print('\n----------- TEST PROPERTY - PROPERTY CALCULATION UNIT CONVERSION ---------------')
        uc1 = UnitConversion.objects.create(
            base_amount=100,
            base_unit=unit_gram,
            converted_amount=1,
            converted_unit=unit_pcs,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )

        property_values = FoodPropertyHelper(space_1).calculate_recipe_properties(recipe_2)

        assert property_values[property_fat.id]['name'] == property_fat.name
        assert abs(property_values[property_fat.id]['total_value'] - Decimal(500)) < 0.0001
        assert abs(property_values[property_fat.id]['food_values'][food_1.id]['value'] - Decimal(250)) < 0.0001
        assert abs(property_values[property_fat.id]['food_values'][food_2.id]['value'] - Decimal(250)) < 0.0001

        print('\n----------- TEST PROPERTY - PROPERTY CALCULATION UNIT CONVERSION MULTIPLE ---------------')

        uc1.delete()
        uc1 = UnitConversion.objects.create(
            base_amount=0.1,
            base_unit=unit_kg,
            converted_amount=1,
            converted_unit=unit_pcs,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )

        property_values = FoodPropertyHelper(space_1).calculate_recipe_properties(recipe_2)

        assert property_values[property_fat.id]['name'] == property_fat.name
        assert abs(property_values[property_fat.id]['total_value'] - Decimal(500)) < 0.0001
        assert abs(property_values[property_fat.id]['food_values'][food_1.id]['value'] - Decimal(250)) < 0.0001
        assert abs(property_values[property_fat.id]['food_values'][food_2.id]['value'] - Decimal(250)) < 0.0001

        print('\n----------- TEST PROPERTY - MISSING FOOD REFERENCE AMOUNT ---------------')
        food_1.properties_food_unit = None
        food_1.save()
        food_2.properties_food_amount = 0
        food_2.save()

        property_values = FoodPropertyHelper(space_1).calculate_recipe_properties(recipe_1)

        assert property_values[property_fat.id]['name'] == property_fat.name
        assert property_values[property_fat.id]['total_value'] == 0

        print('\n----------- TEST PROPERTY - SPACE SEPARATION ---------------')

        property_fat.space = space_2
        property_fat.save()

        caches['default'].delete(CacheHelper(space_1).PROPERTY_TYPE_CACHE_KEY)  # clear cache as objects won't change space in reality

        property_values = FoodPropertyHelper(space_1).calculate_recipe_properties(recipe_2)

        assert property_fat.id not in property_values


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
