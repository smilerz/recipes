import json
from unittest.mock import MagicMock, patch

import pytest
from django.urls import reverse

URL = 'api_import_open_data'


@pytest.fixture
def fetch():
    """The open data view reads its metadata from GitHub: serve it locally so no test goes online."""
    with patch('cookbook.views.api.safe_request') as safe_request:
        safe_request.return_value = MagicMock(content=json.dumps({'versions': ['v1']}))
        yield safe_request


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
    ['a1_s1', 200],
])
def test_get_is_for_admins_only(arg, request, fetch):
    c = request.getfixturevalue(arg[0])

    r = c.get(reverse(URL))

    assert r.status_code == arg[1]
    assert fetch.called == (arg[1] == 200)


def test_get_returns_the_metadata_of_the_open_data(a1_s1, fetch):
    r = a1_s1.get(reverse(URL))

    assert json.loads(r.content) == {'versions': ['v1']}


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 403],
])
def test_post_is_refused_to_everyone_but_admins_before_anything_is_fetched(arg, request, fetch):
    c = request.getfixturevalue(arg[0])

    r = c.post(reverse(URL), {'selected_version': 'v1', 'selected_datatypes': ['unit'], 'update_existing': False, 'use_metric': True}, content_type='application/json')

    assert r.status_code == arg[1]
    assert not fetch.called


@pytest.mark.parametrize('payload', [{}, {'selected_version': 'en'}, {'selected_datatypes': ['unit']}, {'selected_version': 'en', 'selected_datatypes': 'unit'}])
def test_post_with_missing_or_wrong_fields_answers_400_and_fetches_nothing(payload, a1_s1, fetch):
    a1_s1.raise_request_exception = False

    r = a1_s1.post(reverse(URL), payload, content_type='application/json')

    assert r.status_code == 400
    assert not fetch.called
