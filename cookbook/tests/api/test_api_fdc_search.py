import json
from types import SimpleNamespace
from unittest import mock

import pytest
from django.urls import reverse

URL = 'api_fdc_search'


def _answer(status=200):
    body = {'totalHits': 2, 'currentPage': 1, 'totalPages': 1, 'extra': 'ignored',
            'foods': [{'fdcId': 11, 'description': 'Tomato, raw', 'dataType': 'Foundation', 'other': 1},
                      {'fdcId': 12, 'description': 'Tomato, canned', 'dataType': 'SR Legacy'}]}
    return SimpleNamespace(status_code=status, content=json.dumps(body))


def _search(client, params, answer=None):
    with mock.patch('cookbook.views.api.safe_request', return_value=answer or _answer()) as request:
        return client.get(reverse(URL), params), request


def test_search_returns_the_hits_of_the_service(u1_s1):
    r, request = _search(u1_s1, {'query': 'tomato'})

    assert r.status_code == 200
    body = json.loads(r.content)
    assert body['totalHits'] == 2
    assert [(f['fdcId'], f['description'], f['dataType']) for f in body['foods']] == [(11, 'Tomato, raw', 'Foundation'), (12, 'Tomato, canned', 'SR Legacy')]
    assert 'extra' not in body and 'other' not in body['foods'][0]
    assert request.call_args.args[0] == 'GET'


def test_search_asks_for_foundation_foods_unless_told_otherwise(u1_s1):
    _, request = _search(u1_s1, {'query': 'tomato'})

    assert 'dataType=Foundation' in request.call_args.args[1]


def test_search_passes_every_chosen_data_type_and_quotes_the_query(u1_s1):
    _, request = _search(u1_s1, {'query': 'red & green', 'dataType': ['Branded', 'SR Legacy']})

    url = request.call_args.args[1]
    assert 'query=red%20%26%20green' in url
    assert 'dataType=Branded%2CSR%20Legacy' in url


def test_search_passes_on_the_rate_limit_of_the_service(u1_s1):
    r, _ = _search(u1_s1, {'query': 'tomato'}, _answer(status=429))

    assert r.status_code == 429
    assert 'Rate Limit' in r.content.decode()


def test_search_reports_another_service_error_without_the_api_key(u1_s1):
    r, _ = _search(u1_s1, {'query': 'tomato'}, _answer(status=500))

    assert r.status_code == 200
    assert 'Error while requesting FDC data' in r.content.decode()
    assert 'api_key=*****' in r.content.decode()


def test_search_without_a_query_is_refused_and_asks_nothing(u1_s1):
    r, request = _search(u1_s1, {})

    assert r.status_code == 400
    assert request.call_count == 0


@pytest.mark.parametrize('arg', [['a_u', 403], ['g1_s1', 403], ['u1_s1', 200]])
def test_search_needs_a_user(arg, request):
    c = request.getfixturevalue(arg[0])

    r, _ = _search(c, {'query': 'tomato'})

    assert r.status_code == arg[1]
