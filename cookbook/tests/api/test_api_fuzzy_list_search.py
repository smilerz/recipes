from decimal import Decimal

from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Food, Keyword, SearchFields

LIST_URL = 'api:food-list'


def _setup(client, space, threshold):
    user = auth.get_user(client)
    with scopes_disabled():
        user.searchpreference.lookup = True
        user.searchpreference.lookup_threshold = Decimal(threshold)
        user.searchpreference.save()
        for name in ['Vodka', 'Bar Hill Vodka', 'Cheddar cheese', 'Watermelon']:
            Food.objects.create(name=name, space=space)


def _names(client, query):
    response = client.get(reverse(LIST_URL), {'query': query})
    return [r['name'] for r in response.json()['results']]


def test_fuzzy_search_drops_what_is_not_close(u1_s1, space_1):
    _setup(u1_s1, space_1, '0.2')

    assert _names(u1_s1, 'vodka') == ['Vodka', 'Bar Hill Vodka']
    assert _names(u1_s1, 'zzzz') == []


def test_fuzzy_search_keeps_names_holding_the_text_and_close_spellings(u1_s1, space_1):
    _setup(u1_s1, space_1, '0.2')

    assert 'Cheddar cheese' in _names(u1_s1, 'ch')
    assert 'Cheddar cheese' in _names(u1_s1, 'chedar chese')


def test_fuzzy_search_has_its_own_threshold(u1_s1, space_1):
    _setup(u1_s1, space_1, '0.9')

    assert _names(u1_s1, 'chedar chese') == []


def test_recipe_search_threshold_does_not_change_list_search(u1_s1, space_1):
    _setup(u1_s1, space_1, '0.2')
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        user.searchpreference.trigram_threshold = Decimal('0.9')
        user.searchpreference.save()

    assert 'Cheddar cheese' in _names(u1_s1, 'chedar chese')


def test_recipe_search_fields_do_not_make_a_list_search_fuzzy(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        user.searchpreference.lookup = False
        user.searchpreference.save()
        user.searchpreference.trigram.set([SearchFields.objects.get(field='keywords__name')])
        Keyword.objects.create(name='Vegetarian', space=space_1)

    response = u1_s1.get(reverse('api:keyword-list'), {'query': 'vegetarain'})

    assert response.json()['results'] == []
