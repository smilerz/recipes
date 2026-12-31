import json

import pytest
from django.urls import reverse
from django_scopes import scopes_disabled
from pytest_factoryboy import LazyFixture, register

from cookbook.tests.factories import FoodFactory, KeywordFactory, UnitFactory

RECIPE_URL = 'api:recipe-detail'
FOOD_URL = 'api:food-detail'

register(FoodFactory, 'food_1', space=LazyFixture('space_1'))
register(FoodFactory, 'food_2', space=LazyFixture('space_1'))
register(KeywordFactory, 'keyword_1', space=LazyFixture('space_1'))
register(KeywordFactory, 'keyword_2', space=LazyFixture('space_1'))
register(UnitFactory, 'unit_1', space=LazyFixture('space_1'))


@pytest.mark.parametrize("arg", ['dict', 'pk'])
def test_unnested_serializer__single(arg, recipe_1_s1, food_1, u1_s1):
    if arg == 'dict':
        recipe = {'id': recipe_1_s1.id, 'name': recipe_1_s1.name, }
    elif arg == 'pk':
        recipe = recipe_1_s1.id
    r = u1_s1.patch(reverse(FOOD_URL, args={food_1.id}), {'name': food_1.name, 'recipe': recipe}, content_type='application/json')
    assert r.status_code == 200
    assert json.loads(r.content)['recipe']['id'] == recipe_1_s1.id


def test_nested_serializer_many(recipe_1_s1, food_1, food_2, keyword_1, keyword_2, unit_1, u1_s1):
    with scopes_disabled():
        assert food_1 not in [i.food for i in recipe_1_s1.steps.all()[0].ingredients.all()]
        assert food_2 not in [i.food for i in recipe_1_s1.steps.all()[0].ingredients.all()]
        assert keyword_1 not in recipe_1_s1.keywords.all()
        assert keyword_2 not in recipe_1_s1.keywords.all()
    r = u1_s1.patch(reverse(RECIPE_URL, args={recipe_1_s1.id}), {
        'name':
        recipe_1_s1.name,
        'steps': [{
            'ingredients': [{
                'amount': 1,
                'unit': {
                    'id': unit_1.id,
                    'name': unit_1.name
                },
                'food': {
                    'id': food_1.id,
                    'name': food_1.name
                }
            }, {
                'amount': 1,
                'unit': unit_1.id,
                'food': food_2.id
            }]
        }],
        'keywords': [{
            'id': keyword_1.id,
            'name': keyword_1.name
        }, keyword_2.id]
    },
                    content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        # recipe_1_s1 = Recipe.objects.get(id=recipe_1_s1.id)
        assert food_1 in [i.food for i in recipe_1_s1.steps.all()[0].ingredients.all()]
        assert food_2 in [i.food for i in recipe_1_s1.steps.all()[0].ingredients.all()]
        assert keyword_1 in recipe_1_s1.keywords.all()
        assert keyword_2 in recipe_1_s1.keywords.all()


def test_food_names_to_create_trims_both_names_and_takes_the_plural_out():
    from cookbook.serializer import food_names_to_create

    data = {'name': '  kohlrabi ', 'plural_name': ' kohlrabies  ', 'description': 'x'}

    assert food_names_to_create(data) == ('kohlrabi', 'kohlrabies')
    assert data == {'name': '  kohlrabi ', 'description': 'x'}


def test_food_names_to_create_without_a_plural_gives_none():
    from cookbook.serializer import food_names_to_create

    assert food_names_to_create({'name': 'leek'}) == ('leek', None)


@pytest.mark.parametrize('nested', ['keyword', 'food'])
def test_nested_ids_of_another_space_change_nothing_in_the_other_space(nested, recipe_1_s1, u1_s1, space_2):
    with scopes_disabled():
        foreign_keyword = KeywordFactory(space=space_2)
        foreign_food = FoodFactory(space=space_2)
        foreign_name, foreign_food_name = foreign_keyword.name, foreign_food.name
    payload = {'name': recipe_1_s1.name}
    if nested == 'keyword':
        payload['keywords'] = [foreign_keyword.id]
    else:
        payload['steps'] = [{'ingredients': [{'amount': 1, 'unit': None, 'food': foreign_food.id}]}]

    r = u1_s1.patch(reverse(RECIPE_URL, args={recipe_1_s1.id}), payload, content_type='application/json')

    assert r.status_code < 500
    with scopes_disabled():
        assert not recipe_1_s1.keywords.filter(pk=foreign_keyword.pk).exists()
        assert not any(i.food_id == foreign_food.pk for step in recipe_1_s1.steps.all() for i in step.ingredients.all())
        foreign_keyword.refresh_from_db()
        foreign_food.refresh_from_db()
        assert (foreign_keyword.space_id, foreign_keyword.name) == (space_2.id, foreign_name)
        assert (foreign_food.space_id, foreign_food.name) == (space_2.id, foreign_food_name)


@pytest.mark.parametrize('value', ['nan', 'inf', '-inf', 'NaN', float('nan'), float('inf'), 10 ** 400, True, False, [], {}, [1], None])
def test_a_decimal_field_refuses_what_is_no_finite_number(value):
    from rest_framework.exceptions import ValidationError

    from cookbook.serializer import CustomDecimalField

    with pytest.raises(ValidationError):
        CustomDecimalField().run_validation(value)


@pytest.mark.parametrize('value, expected', [(2, 2), (1.5, 1.5), ('1,5', 1.5), ('3', 3.0), ('', 0)])
def test_a_decimal_field_still_takes_numbers_and_comma_decimals(value, expected):
    from cookbook.serializer import CustomDecimalField

    assert CustomDecimalField().run_validation(value) == expected
