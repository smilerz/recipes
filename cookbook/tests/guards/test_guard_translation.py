"""Translated text is marked in a way that is translated when it is shown, in the user's language.

Three things break that, and each fails here until it is fixed or reviewed and listed with a reason:

* importing `gettext` from the standard library (`from gettext import gettext as _`): it knows nothing of Django's language, so the
  text always stays English; use django.utils.translation,
* calling the eager `_()` (or gettext) in the body of a module or class, or as a default value: it runs once at import, in the language of
  that moment, and the result is kept for every user; use gettext_lazy there (decorators, which hold API schema texts, are not counted),
* giving `_()` a text that is put together first (an f-string, `%` or `.format`): the finished sentence is never in the
  translation files; give `_()` the fixed sentence and fill it in afterwards.
"""
import ast
import collections
import pathlib

from cookbook.tests.guards.framework import CODE_ROOT, SKIPPED_DIRS, Allowed, assert_guard, count_by_scope, read_test_sources, scan_files

STDLIB = 'imports gettext from the standard library'
AT_IMPORT = 'translates at import'
BUILT = 'translates a text built before the call'
TRANSLATORS = {'_', 'gettext'}

STDLIB_REASON = 'reviewed: the text stays English for every user; moving to django.utils.translation makes strings that were always English translated, a visible change the owner decides (audit rows c1005, c1290)'
AT_IMPORT_REASON = 'reviewed: the text is translated once at import, in the language active then, and kept; the fix is gettext_lazy (audit row c1052)'
SCHEMA_REASON = 'reviewed: these four texts are the descriptions of the meal plan query parameters in the API schema (views/api.py, MealPlanViewQueryParameters); they only reach the OpenAPI file, built in one language'
BUILT_REASON = 'reviewed: the sentence is put together before it is translated, so the finished sentence is in no translation file (audit row c1267)'

ALLOWLIST = {
    'cookbook/helper/AllAuthCustomAdapter.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/helper/permission_helper.py::CustomAiProviderPermission::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsAdmin::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsGuest::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsHousehold::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsOwner::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsShared::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsSpaceOwner::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomIsUser::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomRecipePermission::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/permission_helper.py::CustomUserPermission::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/helper/template_helper.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/integration/mealie1.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/integration/melarecipes.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/integration/paprika.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/models.py::Automation::translates at import': Allowed(10, AT_IMPORT_REASON),
    'cookbook/models.py::CustomFilter::translates at import': Allowed(3, AT_IMPORT_REASON),
    'cookbook/models.py::InventoryLog::translates at import': Allowed(4, AT_IMPORT_REASON),
    'cookbook/models.py::PropertyType::translates at import': Allowed(5, AT_IMPORT_REASON),
    'cookbook/models.py::SearchPreference::translates at import': Allowed(4, AT_IMPORT_REASON),
    'cookbook/models.py::Space::translates at import': Allowed(1, AT_IMPORT_REASON),
    'cookbook/models.py::UserPreference::translates at import': Allowed(5, AT_IMPORT_REASON),
    'cookbook/serializer.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/serializer.py::RecipeShoppingUpdateSerializer::translates at import': Allowed(3, AT_IMPORT_REASON),
    'cookbook/templatetags/custom_tags.py::<module>::imports gettext from the standard library': Allowed(1, STDLIB_REASON),
    'cookbook/views/api.py::<module>::translates at import': Allowed(4, SCHEMA_REASON),
    'cookbook/views/api.py::FoodViewSet.shopping::translates a text built before the call': Allowed(2, BUILT_REASON),
    'cookbook/views/api.py::MergeMixin.merge::translates a text built before the call': Allowed(5, BUILT_REASON),
    'cookbook/views/api.py::RecipeViewSet.shopping::translates a text built before the call': Allowed(1, BUILT_REASON),
    'cookbook/views/api.py::TreeMixin.move::translates a text built before the call': Allowed(3, BUILT_REASON),
}


def imports_stdlib_gettext(node):
    if isinstance(node, ast.ImportFrom) and node.module == 'gettext' and node.level == 0:
        return STDLIB
    if isinstance(node, ast.Import) and any(alias.name == 'gettext' for alias in node.names):
        return STDLIB


def is_translation_call(node):
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in TRANSLATORS


def translates_a_built_text(node):
    if is_translation_call(node) and node.args:
        text = node.args[0]
        if isinstance(text, ast.JoinedStr):
            return BUILT
        if isinstance(text, ast.BinOp) and isinstance(text.op, ast.Mod) and isinstance(text.left, (ast.Constant, ast.JoinedStr)):
            return BUILT
        if isinstance(text, ast.Call) and isinstance(text.func, ast.Attribute) and text.func.attr == 'format' and isinstance(text.func.value, ast.Constant):
            return BUILT


def eager_names(tree) -> set:
    """the names this module binds to a translation function that answers at once (gettext from Django or the standard library);
    `gettext_lazy as _` is not among them, a call of it at import is right"""
    names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module in ('django.utils.translation', 'gettext') and node.level == 0:
            names.update(alias.asname or alias.name for alias in node.names if alias.name == 'gettext')
    return names


def calls_at_import(source: str, filename: str = '<unknown>') -> dict:
    """{(module or class name, kind): number of calls} for translation calls run when the module is imported: in the body of the
    module or of a class, or in a default value of a function (not inside a function body, a lambda or a decorator or class base: about 90 API schema descriptions sit in the decorators of
    views/api.py, they end in the OpenAPI file, built in one language, and would make the count change with every endpoint text)
    and only for names bound to the eager gettext, not gettext_lazy"""
    found = collections.Counter()

    def visit(node, scope):
        if isinstance(node, ast.Lambda):
            return  # runs when called
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for part in [*node.args.defaults, *[d for d in node.args.kw_defaults if d is not None]]:
                visit(part, scope)
            return  # the body runs when called
        if isinstance(node, ast.ClassDef):
            for statement in node.body:
                visit(statement, scope + [node.name])
            return
        if is_translation_call(node) and node.func.id in eager:
            found[('.'.join(scope) or '<module>', AT_IMPORT)] += 1
        for child in ast.iter_child_nodes(node):
            visit(child, scope)

    tree = ast.parse(source, filename=filename)
    eager = eager_names(tree)
    visit(tree, [])
    return dict(found)


def scan_calls_at_import(root: pathlib.Path = CODE_ROOT, prefix: str = 'cookbook') -> dict:
    counts = {}
    for path in sorted(root.rglob('*.py')):
        relative = path.relative_to(root)
        if SKIPPED_DIRS & set(relative.parts):
            continue
        for (where, kind), n in calls_at_import(path.read_text(encoding='utf-8'), filename=str(path)).items():
            counts[f'{prefix}/{relative.as_posix()}::{where}::{kind}'] = n
    return counts


def test_detector_finds_the_standard_library_gettext():
    source = 'from gettext import gettext as _\nimport gettext\ndef f():\n    from gettext import gettext\n'
    assert count_by_scope(source, imports_stdlib_gettext) == {('<module>', STDLIB): 2, ('f', STDLIB): 1}


def test_detector_ignores_the_django_translation_functions():
    source = 'from django.utils.translation import gettext as _\nfrom django.utils.translation import gettext_lazy\nimport gettext_tools\n'
    assert count_by_scope(source, imports_stdlib_gettext) == {}


def test_detector_finds_translation_calls_that_run_at_import():
    source = (
        'from django.utils.translation import gettext as _\n'
        'A = _("module level")\n'
        'class C:\n'
        '    label = _("class level")\n'
        '    def method(self, default=_("a default")):\n'
        '        return _("inside, fine")\n'
        '    @decorate(_("a decorator, left out: API schema texts are written in English on purpose"))\n'
        '    def other(self):\n'
        '        pass\n'
        'def f():\n'
        '    return _("inside, fine")\n'
        'g = lambda: _("inside a lambda, fine")\n'
        'B = gettext("not imported here, so not this module\'s translation")\n'
    )
    assert calls_at_import(source) == {('<module>', AT_IMPORT): 1, ('C', AT_IMPORT): 2}


def test_detector_ignores_calls_at_import_of_the_lazy_function():
    source = 'from django.utils.translation import gettext_lazy as _\nclass C:\n    label = _("lazy, right")\n'
    assert calls_at_import(source) == {}


def test_detector_finds_a_text_built_before_it_is_translated():
    source = (
        'def f(x):\n'
        '    _(f"hello {x}")\n'
        '    _("hello %s" % x)\n'
        '    _("hello {}".format(x))\n'
        '    _("hello") % x\n'
        '    _("hello")\n'
    )
    assert count_by_scope(source, translates_a_built_text) == {('f', BUILT): 3}


def test_translation_is_marked_so_that_it_follows_the_language_of_the_user():
    found = {**scan_files(imports_stdlib_gettext), **scan_files(translates_a_built_text), **scan_calls_at_import()}
    assert_guard('Translation is marked in a way that does not follow the language of the user. Use django.utils.translation, gettext_lazy at import time, '
                 'and a fixed sentence in _():', found, ALLOWLIST, read_test_sources())
