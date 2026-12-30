from _decimal import Decimal
from types import SimpleNamespace

import pytest

from django.contrib import auth
from django_scopes import scopes_disabled

from cookbook.helper.unit_conversion_helper import UnitConversionHelper, ConversionException
from cookbook.models import Unit, Food, Ingredient, UnitConversion


def test_base_converter(space_1):
    uch = UnitConversionHelper(space_1)
    assert abs(uch.convert_from_to('g', 'kg', 1234) - Decimal(1.234)) < 0.0001
    assert abs(uch.convert_from_to('kg', 'pound', 2) - Decimal(4.40924)) < 0.00001
    assert abs(uch.convert_from_to('kg', 'g', 1) - Decimal(1000)) < 0.00001
    assert abs(uch.convert_from_to('imperial_gallon', 'gallon', 1000) - Decimal(1200.95104)) < 0.00001
    assert abs(uch.convert_from_to('tbsp', 'ml', 20) - Decimal(295.73549)) < 0.00001


@pytest.mark.parametrize('from_unit, to_unit', [('kg', 'tbsp'), ('kg', 'g2')], ids=['weight to volume', 'unknown unit'])
def test_base_converter_refuses_units_it_cannot_convert(space_1, from_unit, to_unit):
    with pytest.raises(ConversionException):
        UnitConversionHelper(space_1).convert_from_to(from_unit, to_unit, 2)


@pytest.fixture
def conversion(space_1, u1_s1):
    """The units of a space, two foods and the ingredients the conversion scenarios ask about."""
    with scopes_disabled():
        units = SimpleNamespace(
            gram=Unit.objects.create(name='gram', base_unit='g', space=space_1),
            kg=Unit.objects.create(name='kg', base_unit='kg', space=space_1),
            pcs=Unit.objects.create(name='pcs', base_unit='', space=space_1),
            floz1=Unit.objects.create(name='fl. oz 1', base_unit='imperial_fluid_ounce', space=space_1),  # US and UK use different volume systems (US vs imperial)
            floz2=Unit.objects.create(name='fl. oz 2', base_unit='fluid_ounce', space=space_1),
            fantasy=Unit.objects.create(name='Fantasy Unit', base_unit='', space=space_1),
        )
        food_1 = Food.objects.create(name='Test Food 1', space=space_1)
        food_2 = Food.objects.create(name='Test Food 2', space=space_1)
        return SimpleNamespace(
            unit=units, food_1=food_1, food_2=food_2, user=auth.get_user(u1_s1),
            food_1_gram=Ingredient.objects.create(food=food_1, unit=units.gram, amount=100, space=space_1),
            food_1_floz1=Ingredient.objects.create(food=food_1, unit=units.floz1, amount=100, space=space_1),
            food_1_pcs=Ingredient.objects.create(food=food_1, unit=units.pcs, amount=5, space=space_1),
            food_2_pcs=Ingredient.objects.create(food=food_2, unit=units.pcs, amount=5, space=space_1),
        )


def _custom_conversion(space, conversion, base_amount, base_unit, converted_amount, converted_unit, food=None):
    return UnitConversion.objects.create(base_amount=base_amount, base_unit=base_unit, converted_amount=converted_amount, converted_unit=converted_unit,
                                         food=food, space=space, created_by=conversion.user)


def _amount(conversions, unit):
    return next(x for x in conversions if x.unit == unit).amount


def test_a_weight_converts_to_the_other_weights_of_the_space(space_1, conversion):
    with scopes_disabled():
        conversions = UnitConversionHelper(space_1).get_conversions(conversion.food_1_gram)

        assert len(conversions) == 2
        assert abs(_amount(conversions, conversion.unit.kg) - Decimal(0.1)) < 0.0001


def test_a_volume_converts_only_within_its_own_system_and_to_units_the_space_has(space_1, conversion):
    with scopes_disabled():
        uch = UnitConversionHelper(space_1)

        conversions = uch.get_conversions(conversion.food_1_floz1)
        assert len(conversions) == 2
        assert abs(_amount(conversions, conversion.unit.floz2) - Decimal(96.07599404038842)) < 0.001  # TODO validate value

        pint = Unit.objects.create(name='pint', base_unit='pint', space=space_1)
        conversions = uch.get_conversions(conversion.food_1_floz1)
        assert len(conversions) == 3
        assert abs(_amount(conversions, pint) - Decimal(6.004749627524276)) < 0.001  # TODO validate value


def test_a_custom_conversion_reaches_a_unit_that_has_no_base_unit(space_1, conversion):
    with scopes_disabled():
        _custom_conversion(space_1, conversion, 1000, conversion.unit.gram, 1337, conversion.unit.fantasy)

        conversions = UnitConversionHelper(space_1).get_conversions(conversion.food_1_gram)

        assert len(conversions) == 3
        assert abs(_amount(conversions, conversion.unit.fantasy) - Decimal('133.700')) < 0.001  # TODO validate value


def test_a_custom_conversion_wins_over_the_base_one_for_the_same_unit(space_1, conversion):
    with scopes_disabled():
        _custom_conversion(space_1, conversion, 1000, conversion.unit.gram, 3, conversion.unit.kg)  # not the real ratio, so the two can be told apart

        conversions = UnitConversionHelper(space_1).get_conversions(conversion.food_1_gram)

        assert len(conversions) == 2  # the gram and one kg, not a second kg from the base units
        assert abs(_amount(conversions, conversion.unit.kg) - Decimal('0.3')) < 0.0001


def test_pieces_convert_to_nothing_without_a_custom_conversion(space_1, conversion):
    with scopes_disabled():
        uch = UnitConversionHelper(space_1)

        assert len(uch.get_conversions(conversion.food_1_pcs)) == 1
        assert len(uch.get_conversions(conversion.food_2_pcs)) == 1


def test_a_custom_conversion_of_pieces_applies_to_its_food_and_everything_reachable_from_it(space_1, conversion):
    with scopes_disabled():
        _custom_conversion(space_1, conversion, 1000, conversion.unit.gram, 1337, conversion.unit.fantasy)
        _custom_conversion(space_1, conversion, 1, conversion.unit.pcs, 200, conversion.unit.gram, food=conversion.food_1)
        uch = UnitConversionHelper(space_1)

        conversions = uch.get_conversions(conversion.food_1_pcs)

        # pcs + gram (direct) + kg (base) + fantasy (multi-step via gram→fantasy)
        assert len(conversions) == 4
        assert abs(_amount(conversions, conversion.unit.gram) - Decimal(1000)) < 0.0001
        assert abs(_amount(conversions, conversion.unit.kg) - Decimal(1)) < 0.0001
        assert _amount(conversions, conversion.unit.fantasy) is not None
        assert len(uch.get_conversions(conversion.food_2_pcs)) == 1  # another food is left alone


def test_a_custom_conversion_works_in_the_reverse_direction(space_1, conversion):
    with scopes_disabled():
        _custom_conversion(space_1, conversion, 1000, conversion.unit.gram, 1337, conversion.unit.fantasy)
        _custom_conversion(space_1, conversion, 1, conversion.unit.pcs, 200, conversion.unit.gram, food=conversion.food_1)
        _custom_conversion(space_1, conversion, 200, conversion.unit.gram, 1, conversion.unit.pcs, food=conversion.food_2)
        uch = UnitConversionHelper(space_1)

        for pieces in (conversion.food_1_pcs, conversion.food_2_pcs):
            conversions = uch.get_conversions(pieces)
            # pcs + gram (direct) + kg (base) + fantasy (multi-step via gram→fantasy)
            assert len(conversions) == 4
            assert abs(_amount(conversions, conversion.unit.gram) - Decimal(1000)) < 0.0001
            assert abs(_amount(conversions, conversion.unit.kg) - Decimal(1)) < 0.0001


def test_the_conversions_of_another_space_are_not_used(space_1, space_2, conversion):
    with scopes_disabled():
        uc = _custom_conversion(space_1, conversion, 200, conversion.unit.gram, 1, conversion.unit.pcs, food=conversion.food_2)
        assert len(UnitConversionHelper(space_1).get_conversions(conversion.food_2_pcs)) == 3  # pcs, gram and kg
        uc.space = space_2
        uc.save()
        uch_space_2 = UnitConversionHelper(space_2)

        assert len(UnitConversionHelper(space_1).get_conversions(conversion.food_2_pcs)) == 1

        conversions = uch_space_2.get_conversions(conversion.food_1_gram)
        assert len(conversions) == 1
        assert not any(x for x in conversions if x.unit == conversion.unit.kg)

        kg_space_2 = Unit.objects.create(name='kg', base_unit='kg', space=space_2)
        conversions = uch_space_2.get_conversions(conversion.food_1_gram)
        assert len(conversions) == 2
        assert not any(x for x in conversions if x.unit == conversion.unit.kg)
        assert abs(_amount(conversions, kg_space_2) - Decimal(0.1)) < 0.0001


def test_multi_step_conversion(space_1, u1_s1):
    """
    Multi-step conversion: pinch → teaspoon → gram should yield pinch → gram.
    Verifies that the conversion system traverses intermediate units.
    See: https://github.com/TandoorRecipes/recipes/issues/4163
    """
    with scopes_disabled():
        uch = UnitConversionHelper(space_1)

        unit_pinch = Unit.objects.create(name='pinch', base_unit='', space=space_1)
        unit_tsp = Unit.objects.create(name='teaspoon', base_unit='tsp', space=space_1)
        unit_gram = Unit.objects.create(name='gram', base_unit='g', space=space_1)

        food = Food.objects.create(name='Chili Powder', space=space_1)

        # pinch → teaspoon: 16 pinches = 1 teaspoon
        UnitConversion.objects.create(
            base_amount=16,
            base_unit=unit_pinch,
            converted_amount=1,
            converted_unit=unit_tsp,
            food=food,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )

        # teaspoon → gram: 1 teaspoon = 2.3 grams (for chili powder)
        UnitConversion.objects.create(
            base_amount=1,
            base_unit=unit_tsp,
            converted_amount=Decimal('2.3'),
            converted_unit=unit_gram,
            food=food,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )

        ingredient_pinch = Ingredient.objects.create(
            food=food,
            unit=unit_pinch,
            amount=16,
            space=space_1,
        )

        conversions = uch.get_conversions(ingredient_pinch)

        # Should find: original (pinch) + teaspoon (direct) + gram (multi-step) = 3 conversions minimum
        unit_names = [c.unit.name for c in conversions]
        assert 'gram' in unit_names, f"Expected 'gram' in conversions via multi-step, got: {unit_names}"

        gram_conversion = next(x for x in conversions if x.unit == unit_gram)
        # 16 pinches = 1 tsp, 1 tsp = 2.3g → 16 pinches = 2.3g
        assert abs(gram_conversion.amount - Decimal('2.3')) < Decimal('0.001'), \
            f"Expected ~2.3g, got {gram_conversion.amount}"


def test_multi_step_conversion_no_food(space_1, u1_s1):
    """
    Multi-step conversion without food-specific conversions (generic).
    """
    with scopes_disabled():
        uch = UnitConversionHelper(space_1)

        unit_a = Unit.objects.create(name='unit_a', base_unit='', space=space_1)
        unit_b = Unit.objects.create(name='unit_b', base_unit='', space=space_1)
        unit_c = Unit.objects.create(name='unit_c', base_unit='', space=space_1)

        food = Food.objects.create(name='Test Food', space=space_1)

        # A → B: 2 A = 1 B (generic, no food)
        UnitConversion.objects.create(
            base_amount=2,
            base_unit=unit_a,
            converted_amount=1,
            converted_unit=unit_b,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )

        # B → C: 1 B = 5 C (generic, no food)
        UnitConversion.objects.create(
            base_amount=1,
            base_unit=unit_b,
            converted_amount=5,
            converted_unit=unit_c,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )

        ingredient = Ingredient.objects.create(
            food=food,
            unit=unit_a,
            amount=4,
            space=space_1,
        )

        conversions = uch.get_conversions(ingredient)

        unit_names = [c.unit.name for c in conversions]
        assert 'unit_c' in unit_names, f"Expected 'unit_c' in conversions via multi-step, got: {unit_names}"

        c_conversion = next(x for x in conversions if x.unit == unit_c)
        # 4 A → 2 B → 10 C
        assert abs(c_conversion.amount - Decimal('10')) < Decimal('0.001'), \
            f"Expected 10, got {c_conversion.amount}"


def test_multi_step_no_cycle(space_1, u1_s1):
    """
    Ensure multi-step conversion doesn't loop infinitely with circular conversions.
    """
    with scopes_disabled():
        uch = UnitConversionHelper(space_1)

        unit_a = Unit.objects.create(name='unit_a', base_unit='', space=space_1)
        unit_b = Unit.objects.create(name='unit_b', base_unit='', space=space_1)
        unit_c = Unit.objects.create(name='unit_c', base_unit='', space=space_1)

        food = Food.objects.create(name='Test Food', space=space_1)

        # A → B
        UnitConversion.objects.create(
            base_amount=1, base_unit=unit_a,
            converted_amount=2, converted_unit=unit_b,
            space=space_1, created_by=auth.get_user(u1_s1),
        )
        # B → C
        UnitConversion.objects.create(
            base_amount=1, base_unit=unit_b,
            converted_amount=3, converted_unit=unit_c,
            space=space_1, created_by=auth.get_user(u1_s1),
        )
        # C → A (cycle!)
        UnitConversion.objects.create(
            base_amount=6, base_unit=unit_c,
            converted_amount=1, converted_unit=unit_a,
            space=space_1, created_by=auth.get_user(u1_s1),
        )

        ingredient = Ingredient.objects.create(
            food=food, unit=unit_a, amount=1, space=space_1,
        )

        # Should complete without infinite loop
        conversions = uch.get_conversions(ingredient)
        unit_names = [c.unit.name for c in conversions]
        assert 'unit_b' in unit_names
        assert 'unit_c' in unit_names


def test_conversion_with_zero(space_1, space_2, u1_s1):
    with scopes_disabled():
        uch = UnitConversionHelper(space_1)

        unit_gram = Unit.objects.create(name='gram', base_unit='g', space=space_1)
        unit_fantasy = Unit.objects.create(name='Fantasy Unit', base_unit=None, space=space_1)

        food_1 = Food.objects.create(name='Test Food 1', space=space_1)

        ingredient_food_1_gram = Ingredient.objects.create(
            food=food_1,
            unit=unit_gram,
            amount=100,
            space=space_1,
        )

        UnitConversion.objects.create(
            base_amount=0,
            base_unit=unit_gram,
            converted_amount=0,
            converted_unit=unit_fantasy,
            space=space_1,
            created_by=auth.get_user(u1_s1),
        )
        conversions = uch.get_conversions(ingredient_food_1_gram)

        assert len(conversions) == 1  # conversion always includes the ingredient, if count is 1 no other conversion was found
