from decimal import Decimal

from django.contrib import auth
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Food

LIST_URL = 'api:food-list'


def _setup(client, space, threshold):
    user = auth.get_user(client)
    with scopes_disabled():
        user.searchpreference.lookup = True
        user.searchpreference.trigram_threshold = Decimal(threshold)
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


def test_fuzzy_search_threshold_is_the_user_trigram_threshold(u1_s1, space_1):
    _setup(u1_s1, space_1, '0.9')

    assert _names(u1_s1, 'chedar chese') == []
