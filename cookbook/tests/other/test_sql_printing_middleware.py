"""recipes.middleware.SqlPrintingMiddleware: with DEBUG on it prints the number of queries a request ran and their total time, and nothing otherwise."""
import pytest
from django.contrib.auth.models import User
from django.db import connection
from django.test import RequestFactory
from django.test.utils import CaptureQueriesContext, override_settings

from recipes.middleware import SqlPrintingMiddleware


def _run(path, queries, capsys, debug=True):
    def get_response(request):
        for _ in range(queries):
            list(User.objects.values_list('id', flat=True)[:1])
        return 'response'

    with override_settings(DEBUG=debug), CaptureQueriesContext(connection):
        response = SqlPrintingMiddleware(get_response)(RequestFactory().get(path))
    return response, capsys.readouterr().out


@pytest.mark.django_db
def test_it_prints_the_query_count_and_total_time(capsys):
    response, out = _run('/api/recipe/', 3, capsys)

    assert response == 'response'
    assert '[SQL Queries for]' in out and '/api/recipe/' in out
    assert '[TOTAL QUERIES: 3]' in out
    assert '[TOTAL TIME: ' in out


@pytest.mark.django_db
def test_it_prints_nothing_when_debug_is_off(capsys):
    response, out = _run('/api/recipe/', 2, capsys, debug=False)

    assert response == 'response'
    assert out == ''


@pytest.mark.django_db
def test_it_prints_nothing_for_a_request_without_queries(capsys):
    _, out = _run('/api/recipe/', 0, capsys)

    assert out == ''


@pytest.mark.django_db
@pytest.mark.parametrize('path', ['/mediafiles/photo.jpg', '/admin/jsi18n/'])
def test_it_skips_media_and_the_admin_translation_request(path, capsys):
    with override_settings(MEDIA_URL='/mediafiles/'):
        _, out = _run(path, 2, capsys)

    assert out == ''


def test_the_total_time_is_the_sum_of_the_query_times(capsys):
    from types import SimpleNamespace
    from unittest.mock import patch

    fake = SimpleNamespace(queries=[{'sql': 'SELECT 1', 'time': '0.5'}, {'sql': 'SELECT 2', 'time': '0.25'}])
    with override_settings(DEBUG=True), patch('recipes.middleware.connection', fake):
        SqlPrintingMiddleware(lambda request: 'response')(RequestFactory().get('/api/recipe/'))

    out = capsys.readouterr().out
    assert '[TOTAL TIME: 0.75 seconds]' in out
    assert '[TOTAL QUERIES: 2]' in out
