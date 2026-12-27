"""How settings.py reads yes/no environment variables.

Before this, `bool(int(value))` crashed the start on `true` or `false`, and `LDAP_AUTH` was read with `bool(value)`, so
`LDAP_AUTH=false` and `LDAP_AUTH=0` switched LDAP on. Numbers keep their meaning (0 is off, any other number is on), so no setting
that worked changes; words work now.
"""
import pytest

from recipes.settings import extract_bool, legacy_truthy_warnings


def read(monkeypatch, value, default=False):
    if value is None:
        monkeypatch.delenv('SOME_FLAG', raising=False)
    else:
        monkeypatch.setenv('SOME_FLAG', value)
    return extract_bool('SOME_FLAG', default)


@pytest.mark.parametrize('default', [True, False])
def test_unset_uses_the_default(monkeypatch, default):
    assert read(monkeypatch, None, default) is default


@pytest.mark.parametrize('default', [True, False])
def test_set_but_empty_uses_the_default(monkeypatch, default):
    assert read(monkeypatch, '', default) is default
    assert read(monkeypatch, '   ', default) is default


@pytest.mark.parametrize('value, expected', [('1', True), ('0', False), ('2', True), ('-1', True), ('00', False)])
def test_numbers_keep_their_meaning(monkeypatch, value, expected):
    assert read(monkeypatch, value) is expected


@pytest.mark.parametrize('value', ['true', 'True', 'TRUE', ' yes ', 'on', 'y', 't'])
def test_words_for_yes_are_on(monkeypatch, value):
    assert read(monkeypatch, value) is True


@pytest.mark.parametrize('value', ['false', 'False', 'FALSE', ' no ', 'off', 'n', 'f'])
def test_words_for_no_are_off_even_when_the_default_is_on(monkeypatch, value):
    assert read(monkeypatch, value, default=True) is False


@pytest.mark.parametrize('default, expected', [('0', False), ('1', True), ('false', False), ('true', True)])
def test_a_default_given_as_text_is_read_like_a_value(monkeypatch, default, expected):
    assert read(monkeypatch, None, default) is expected


def test_anything_else_fails_and_names_the_variable(monkeypatch):
    with pytest.raises(ValueError, match='SOME_FLAG'):
        read(monkeypatch, 'maybe')


def test_ldap_set_to_a_no_is_reported_because_it_used_to_switch_ldap_on():
    messages = legacy_truthy_warnings({'LDAP_AUTH': 'false'})
    assert len(messages) == 1 and 'LDAP_AUTH' in messages[0] and 'false' in messages[0]
    assert legacy_truthy_warnings({'LDAP_AUTH': '0'}) != []


@pytest.mark.parametrize('environment', [{}, {'LDAP_AUTH': ''}, {'LDAP_AUTH': '1'}, {'LDAP_AUTH': 'true'}, {'OTHER': 'false'}])
def test_nothing_is_reported_when_the_reading_did_not_change(environment):
    assert legacy_truthy_warnings(environment) == []


def test_ldap_set_to_only_spaces_is_reported_because_it_used_to_switch_ldap_on():
    assert legacy_truthy_warnings({'LDAP_AUTH': ' '}) != []


def test_ldap_set_to_a_word_that_is_neither_yes_nor_no_fails_and_says_it_used_to_switch_it_on():
    with pytest.raises(ValueError, match='LDAP_AUTH.*switched this on'):
        legacy_truthy_warnings({'LDAP_AUTH': 'enabled'})
