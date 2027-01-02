import json

import pytest
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Food, Unit

URL = 'api:ingredient-parser-post'


def _parse(client, text):
    return client.post(reverse(URL), {'ingredient': text}, content_type='application/json')


@pytest.mark.parametrize('arg', [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_parse_permission(arg, request, space_1):
    c = request.getfixturevalue(arg[0])

    assert _parse(c, '2 cups zzparsedfood').status_code == arg[1]


def test_a_guest_does_not_create_a_food_by_parsing(g1_s1, space_1):
    _parse(g1_s1, '2 cups zzguestfood')

    with scopes_disabled():
        assert not Food.objects.filter(name='zzguestfood').exists()


def test_a_user_parse_returns_the_parts_of_the_line(u1_s1, space_1):
    r = _parse(u1_s1, '2 cups zzuserfood')

    assert r.status_code == 200
    ingredient = json.loads(r.content)['ingredient']
    assert (ingredient['amount'], ingredient['unit']['name'], ingredient['food']['name']) == (2, 'cups', 'zzuserfood')


@pytest.mark.parametrize('text', ['...', 'x' * 513, '/'])
def test_a_line_that_cannot_be_parsed_answers_400_not_500(text, u1_s1):
    r = _parse(u1_s1, text)

    assert r.status_code == 400


def test_a_very_long_unit_is_cut_to_the_length_of_a_unit_name(u1_s1, space_1):
    r = _parse(u1_s1, '2 ' + 'u' * 300 + ' zzlongunitfood')

    assert r.status_code == 200
    with scopes_disabled():
        assert Unit.objects.filter(space=space_1, name__startswith='uuuu').exists()


def test_the_same_very_long_unit_can_be_parsed_twice(u1_s1, space_1):
    assert _parse(u1_s1, '2 ' + 'u' * 300 + ' zzlongunitfood').status_code == 200
    assert _parse(u1_s1, '3 ' + 'u' * 300 + ' zzlongunitfood').status_code == 200


def _line(length):
    return ('1 cup flour, ' + 'and more flour ' * 100)[:length]


def _post_lines(client, lines):
    return client.post(reverse(URL), {'ingredients': lines}, content_type='application/json')


def test_a_list_of_the_most_lines_is_parsed(u1_s1, space_1):
    r = _post_lines(u1_s1, ['1 cup flour'] * 100)

    assert r.status_code == 200, r.content
    assert len(r.json()['ingredients']) == 100


def test_a_list_of_more_than_the_most_lines_is_refused_and_nothing_is_created(u1_s1, space_1):
    with scopes_disabled():
        before = Food.objects.count()

    r = _post_lines(u1_s1, [f'1 cup zzfood{i}' for i in range(101)])

    assert r.status_code == 400, r.content
    assert 'ingredients' in json.dumps(r.json()['msg'])
    with scopes_disabled():
        assert Food.objects.count() == before


def test_a_line_of_the_most_characters_is_accepted(u1_s1, space_1):
    r = _parse(u1_s1, _line(512))

    assert r.status_code == 200, r.content


@pytest.mark.parametrize('length', [513, 1500])
def test_a_line_longer_than_the_most_characters_is_refused(length, u1_s1, space_1):
    r = _parse(u1_s1, _line(length))

    assert r.status_code == 400, r.content
    assert '512' in json.dumps(r.json()['msg'])


def test_a_line_in_the_list_longer_than_the_most_characters_is_refused(u1_s1, space_1):
    r = _post_lines(u1_s1, ['1 cup flour', _line(513)])

    assert r.status_code == 400, r.content
