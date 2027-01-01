"""DEBUG is read from django.conf.settings, never imported from recipes.settings.

`from recipes.settings import DEBUG` copies the value when the module is first imported, so a change of the setting afterwards
(a test that turns it on or off, override_settings) is ignored by that code. `from django.conf import settings` reads it when used.
A new import of DEBUG from recipes.settings fails until it reads the setting through django.conf. Only this direct import is checked: views/api.py and
custom_tags.py read `settings.DEBUG` from the recipes.settings module itself (`from recipes import settings`), which is not caught here.
"""
import ast

from cookbook.tests.guards.framework import assert_guard, count_by_scope, read_test_sources, scan_files

KIND = 'import DEBUG from recipes.settings'
ALLOWLIST = {}


def imports_debug_from_settings(node):
    if isinstance(node, ast.ImportFrom) and node.module == 'recipes.settings':
        if any(alias.name == 'DEBUG' for alias in node.names):
            return KIND


def test_detector_finds_debug_imported_from_the_settings_module():
    source = (
        'from recipes.settings import DEBUG\n'
        'from recipes.settings import PLUGINS, DEBUG as D\n'
        'def f():\n'
        '    from recipes.settings import DEBUG\n'
    )
    assert count_by_scope(source, imports_debug_from_settings) == {('<module>', KIND): 2, ('f', KIND): 1}


def test_detector_ignores_other_settings_imports_and_django_conf():
    source = (
        'from recipes.settings import PLUGINS, BASE_DIR\n'
        'from recipes import settings\n'
        'from django.conf import settings\n'
        'from other.settings import DEBUG\n'
    )
    assert count_by_scope(source, imports_debug_from_settings) == {}


def test_debug_is_read_through_django_conf_settings():
    assert_guard('DEBUG is imported from recipes.settings, which freezes its value at import. Use `from django.conf import settings` and settings.DEBUG:',
                 scan_files(imports_debug_from_settings), ALLOWLIST, read_test_sources())
