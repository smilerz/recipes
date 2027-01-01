"""The database is recognised with connection.vendor, never by comparing the ENGINE setting to a module path.

`settings.DATABASES['default']['ENGINE'] == 'django.db.backends.postgresql'` is false for an engine that wraps or extends the
postgres one (a pooled or instrumented backend), so the code takes the branch for another database. connection.vendor says
'postgresql' for all of them. A new comparison fails until it uses connection.vendor, or is reviewed and listed.
"""
import ast

from cookbook.tests.guards.framework import Allowed, assert_guard, count_by_scope, read_test_sources, scan_files

KIND = 'compares the ENGINE setting to a string'
REASON = 'reviewed, not yet moved to connection.vendor (audit row c1185); correct for the two stock engines (postgres and sqlite); an engine set in DB_ENGINE that wraps the postgres one would take the wrong branch'
ALLOWLIST = {
    'cookbook/admin.py::RecipeAdmin::' + KIND: Allowed(1, REASON),
    'cookbook/helper/recipe_search.py::_is_postgres::' + KIND: Allowed(1, REASON),
    'cookbook/management/commands/rebuildindex.py::Command.handle::' + KIND: Allowed(1, REASON),
    'cookbook/signals.py::<module>::' + KIND: Allowed(1, REASON),
    'cookbook/views/api.py::FuzzyFilterMixin.get_queryset::' + KIND: Allowed(2, REASON),
    'cookbook/views/views.py::system::' + KIND: Allowed(1, REASON),
}


def compares_engine_setting(node):
    if isinstance(node, ast.Compare):
        sides = [node.left, *node.comparators]
        if any("['ENGINE']" in ast.unparse(side) for side in sides) and any(isinstance(side, ast.Constant) and isinstance(side.value, str) for side in sides):
            return KIND


def test_detector_finds_a_comparison_of_the_engine_setting_with_a_string():
    source = (
        "A = settings.DATABASES['default']['ENGINE'] == 'django.db.backends.postgresql'\n"
        "def f():\n"
        "    if settings.DATABASES['default']['ENGINE'] != 'django.db.backends.postgresql':\n"
        "        return 1\n"
        "    return 'x' == DATABASES['default']['ENGINE']\n"
    )
    assert count_by_scope(source, compares_engine_setting) == {('<module>', KIND): 1, ('f', KIND): 2}


def test_detector_ignores_connection_vendor_and_other_comparisons():
    source = (
        "A = connection.vendor == 'postgresql'\n"
        "B = settings.DEBUG == 'x'\n"
        "C = settings.DATABASES['default']['NAME'] == 'x'\n"
        "engine = settings.DATABASES['default']['ENGINE']\n"
    )
    assert count_by_scope(source, compares_engine_setting) == {}


def test_the_database_is_recognised_with_connection_vendor():
    assert_guard('The ENGINE setting is compared to a string. Use connection.vendor (django.db):', scan_files(compares_engine_setting), ALLOWLIST, read_test_sources())
