import re
from io import StringIO

import pytest
from django.contrib.auth.models import User
from django.core.management import call_command
from django_scopes import scopes_disabled


def seed():
    out = StringIO()
    call_command('seed_basic_data', stdout=out)
    return out.getvalue()


@pytest.mark.django_db
def test_the_password_comes_from_the_environment(monkeypatch):
    monkeypatch.setenv('SEED_PASSWORD', 'from-the-environment-1')
    output = seed()
    with scopes_disabled():
        assert User.objects.get(username='test').check_password('from-the-environment-1')
    assert 'from-the-environment-1' not in output


@pytest.mark.django_db
def test_without_one_a_random_password_is_made_and_shown(monkeypatch):
    monkeypatch.delenv('SEED_PASSWORD', raising=False)
    first = seed()
    shown = re.search(r'password: (\S+)', first)
    assert shown and len(shown.group(1)) >= 16
    with scopes_disabled():
        assert User.objects.get(username='test').check_password(shown.group(1))
    assert re.search(r'password: (\S+)', seed()).group(1) != shown.group(1)


@pytest.mark.django_db
def test_the_old_fixed_password_no_longer_works(monkeypatch):
    monkeypatch.delenv('SEED_PASSWORD', raising=False)
    seed()
    with scopes_disabled():
        assert not User.objects.get(username='test').check_password('test')
