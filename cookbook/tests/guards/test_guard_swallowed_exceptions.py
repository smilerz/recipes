"""A broad `except` (bare, Exception or BaseException) whose whole body is `pass` hides every failure of the code it wraps.

A write that fails halfway, a parse that gives up, a request that times out: all look like success. Catch the specific exception, or
log it, or let it surface. Every such handler in the code is listed here by function with the count; a new one fails.
"""
import ast

from cookbook.tests.guards.framework import Allowed, assert_guard, count_by_scope, scan_files

KIND = 'pass-only broad except'  # also continue-only and ...-only
LISTED_AS_FOUND = 'listed as found when this guard was added (2026-12-26), not reviewed one by one; narrow it, log it or let it surface when the function is next changed'


def is_broad(handler_type):
    if handler_type is None:
        return True
    names = handler_type.elts if isinstance(handler_type, ast.Tuple) else [handler_type]
    return any(isinstance(n, ast.Name) and n.id in ('Exception', 'BaseException') for n in names)


def does_nothing(statement):
    """pass, continue, `...` or a bare string: a statement that neither handles nor reports the failure"""
    return isinstance(statement, (ast.Pass, ast.Continue)) or (isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Constant))


def swallows_everything(node):
    if isinstance(node, ast.ExceptHandler) and is_broad(node.type) and all(does_nothing(statement) for statement in node.body):
        return KIND


ALLOWLIST = {
    'cookbook/helper/recipe_url_import.py::get_from_scraper::' + KIND: Allowed(5, LISTED_AS_FOUND),
    'cookbook/helper/recipe_url_import.py::parse_servings_text::' + KIND: Allowed(1, LISTED_AS_FOUND),
    'cookbook/helper/unit_conversion_helper.py::UnitConversionHelper.base_conversions::' + KIND: Allowed(1, LISTED_AS_FOUND),
    'cookbook/integration/cookbookapp.py::CookBookApp.get_recipe_from_file::' + KIND: Allowed(1, LISTED_AS_FOUND),
    'cookbook/integration/mealie.py::Mealie.get_recipe_from_file::' + KIND: Allowed(2, LISTED_AS_FOUND),
    'cookbook/integration/mealie1.py::Mealie1.get_recipe_from_file::' + KIND: Allowed(2, LISTED_AS_FOUND),
    'cookbook/integration/melarecipes.py::MelaRecipes.get_recipe_from_file::' + KIND: Allowed(2, LISTED_AS_FOUND),
    'cookbook/integration/nextcloud_cookbook.py::NextcloudCookbook.get_recipe_from_file::' + KIND: Allowed(4, LISTED_AS_FOUND),
    'cookbook/integration/paprika.py::Paprika.get_recipe_from_file::' + KIND: Allowed(2, LISTED_AS_FOUND),
    'cookbook/integration/rezeptsuitede.py::Rezeptsuitede.get_recipe_from_file::' + KIND: Allowed(3, LISTED_AS_FOUND),
    'cookbook/views/api.py::LoggingMixin.initial::' + KIND: Allowed(
        1, 'request counters written to Redis, where a failure must not fail the request; the roadmap removes LoggingMixin in the backend cleanup (P6a)'),
}


def test_detector_finds_a_broad_handler_that_only_passes():
    source = (
        'def a():\n'
        '    try:\n'
        '        x()\n'
        '    except:\n'
        '        pass\n'
        '    try:\n'
        '        x()\n'
        '    except Exception:\n'
        '        pass\n'
        '    try:\n'
        '        x()\n'
        '    except (ValueError, BaseException):\n'
        '        pass\n'
    )
    assert count_by_scope(source, swallows_everything) == {('a', KIND): 3}


def test_detector_finds_a_handler_that_only_continues_or_has_an_ellipsis():
    source = (
        'def a():\n'
        '    for i in x:\n'
        '        try:\n'
        '            go(i)\n'
        '        except Exception:\n'
        '            continue\n'
        '    try:\n'
        '        go()\n'
        '    except Exception:\n'
        '        ...\n'
    )
    assert count_by_scope(source, swallows_everything) == {('a', KIND): 2}


def test_detector_ignores_specific_handlers_and_handlers_that_do_something():
    source = (
        'def a():\n'
        '    try:\n'
        '        x()\n'
        '    except ValueError:\n'
        '        pass\n'
        '    try:\n'
        '        x()\n'
        '    except Exception as e:\n'
        '        print(e)\n'
        '    try:\n'
        '        x()\n'
        '    except Exception:\n'
        '        pass\n'
        '        raise\n'
    )
    assert count_by_scope(source, swallows_everything) == {}


def test_no_new_broad_except_that_only_passes():
    assert_guard(
        'A broad except that only passes was added. Catch the specific exception, log the failure, or let it surface; '
        'or review it and list it in ALLOWLIST with the reason:',
        scan_files(swallows_everything), ALLOWLIST)
