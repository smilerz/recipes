"""A view that writes must not do it for a plain GET: a link preview, a prefetch or a crawler follows links and would make the change.

Detected: a function view (first argument `request`) that calls a write (save, create, update, delete, ...) and neither checks
`request.method` nor is limited by a decorator (require_POST, require_http_methods, action, or api_view with a method other than GET, HEAD, OPTIONS), and a class based view's
`get` method that calls a write. API viewsets are not covered here: their writes live in create/update/destroy or in actions
with an explicit method. Every view found is listed by function with the reason; a new one fails.
"""
import ast

from cookbook.tests.guards.framework import Allowed, assert_guard, count_by_scope, read_test_sources, scan_files

KIND = 'writes on GET'
WRITES = {'save', 'delete', 'create', 'bulk_create', 'bulk_update', 'update', 'get_or_create', 'update_or_create'}
# add, set, remove and clear change a many-to-many relation when called on a related manager (recipe.keywords.add(...))
RELATION_WRITES = {'add', 'set', 'remove', 'clear'}
METHOD_DECORATORS = {'require_POST', 'require_http_methods', 'require_GET', 'api_view', 'action'}


def is_relation_write(call):
    return call.func.attr in RELATION_WRITES and isinstance(call.func.value, ast.Attribute) and call.func.value.attr not in ('session', 'cache')


def calls_a_write(function):
    calls = [n for n in ast.walk(function) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)]
    return any(c.func.attr in WRITES or is_relation_write(c) for c in calls)


def checks_the_method(function):
    return any(isinstance(n, ast.Attribute) and n.attr == 'method' for n in ast.walk(function))


SAFE_METHODS = {'GET', 'HEAD', 'OPTIONS'}


def api_view_is_not_limited_to_a_write_method(decorator):
    """True when an api_view limits the view to a method that writes (a list with POST, PUT, PATCH or DELETE). False for @api_view without a list or with
    only GET/HEAD/OPTIONS: the view still answers plain GETs. Not covered: a list with GET and POST counts as limited even if the view writes before
    checking the method, and a list that is not written out in the decorator counts as limited"""
    if not isinstance(decorator, ast.Call) or not decorator.args:
        return False
    methods = decorator.args[0]
    if not isinstance(methods, (ast.List, ast.Tuple)):
        return True
    return any(isinstance(m, ast.Constant) and str(m.value).upper() not in SAFE_METHODS for m in methods.elts)


def decorated_with_a_method_limit(function):
    for decorator in function.decorator_list:
        target = decorator.func if isinstance(decorator, ast.Call) else decorator
        name = target.attr if isinstance(target, ast.Attribute) else getattr(target, 'id', '')
        if name == 'api_view':
            if api_view_is_not_limited_to_a_write_method(decorator):
                return True
        elif name in METHOD_DECORATORS:
            return True
    return False


def writes_on_get(node):
    if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or not calls_a_write(node):
        return None
    arguments = [a.arg for a in node.args.args]
    if node.name == 'get' and arguments[:1] == ['self']:
        return KIND
    if arguments[:1] == ['request'] and not checks_the_method(node) and not decorated_with_a_method_limit(node):
        return KIND


ALLOWLIST = {
    'cookbook/templatetags/custom_tags.py::bookmarklet::' + KIND: Allowed(
        1, 'a template tag, not a view: it creates the user\'s API token the first time a page shows the bookmarklet, so rendering that page on GET writes'),
    'cookbook/views/api.py::get_external_file_link::' + KIND: Allowed(
        1, 'an API view the recipe page calls with GET; the first call stores the storage provider\'s share link on the recipe, later calls only read it (the same result when repeated)'),
    'cookbook/views/api.py::share_link::' + KIND: Allowed(
        1, 'an API view the share dialog calls with GET; every call creates a new share link for the recipe, so a prefetch makes one (audit row: moving it to POST changes the API and the web client)'),
    'cookbook/views/import_export.py::export_file::' + KIND: Allowed(
        1, 'when the exported file is gone from the cache it marks the export log as expired (a flag, the same result when repeated)'),
    'cookbook/views/telegram.py::hook::' + KIND: Allowed(
        1, 'the webhook Telegram calls with POST; the method is not checked, so a GET with a body from anyone holding the token is accepted too'),
    'cookbook/views/views.py::invite_link::' + KIND: Allowed(
        1, 'following an invite link joins the space by design, and does not switch the active space (owner answer D47 Q044); a link preview that fetches it would use up a single-use invite'),
    'cookbook/views/views.py::report_share_abuse::' + KIND: Allowed(
        1, 'the abuse report link in a shared recipe disables the share link by design; a link preview that fetches it would disable it'),
}


def test_detector_finds_a_function_view_that_writes_without_checking_the_method():
    source = 'def view(request):\n    Thing.objects.create(a=1)\n    return ok\n'
    assert count_by_scope(source, writes_on_get) == {('view', KIND): 1}


def test_detector_finds_a_class_based_get_that_writes():
    source = 'class V:\n    def get(self, request):\n        obj.save()\n    def post(self, request):\n        obj.save()\n'
    assert count_by_scope(source, writes_on_get) == {('V.get', KIND): 1}


def test_detector_finds_an_async_view_and_a_many_to_many_write():
    source = 'async def view(request):\n    await thing.asave()\n    obj.save()\n\ndef relate(request):\n    recipe.keywords.add(keyword)\n'
    assert count_by_scope(source, writes_on_get) == {('view', KIND): 1, ('relate', KIND): 1}


def test_detector_ignores_views_that_check_or_limit_the_method_and_views_that_do_not_write():
    source = (
        'def checks(request):\n'
        '    if request.method == "POST":\n'
        '        obj.save()\n'
        '@require_POST\n'
        'def limited(request):\n'
        '    obj.save()\n'
        '@api_view(["POST"])\n'
        'def api(request):\n'
        '    obj.save()\n'
        'def reads(request):\n'
        '    return Thing.objects.filter(a=1)\n'
        'def helper(a, b):\n'
        '    obj.save()\n'
    )
    assert count_by_scope(source, writes_on_get) == {}


def test_detector_finds_an_api_view_that_only_answers_get_and_writes():
    source = (
        '@api_view(["GET"])\n'
        'def reads_only_get(request):\n'
        '    obj.save()\n'
        '@api_view(["GET", "HEAD"])\n'
        'def reads_get_and_head(request):\n'
        '    obj.save()\n'
        '@api_view()\n'
        'def no_list(request):\n'
        '    obj.save()\n'
        '@api_view(["GET", "POST"])\n'
        'def takes_post_too(request):\n'
        '    obj.save()\n'
    )
    assert count_by_scope(source, writes_on_get) == {('reads_only_get', KIND): 1, ('reads_get_and_head', KIND): 1, ('no_list', KIND): 1}


def test_no_new_view_writes_on_get():
    assert_guard(
        'A view changes data without being limited to POST. Check request.method (or use require_POST / an API method), '
        'or review it and list it in ALLOWLIST with the reason:',
        scan_files(writes_on_get), ALLOWLIST, read_test_sources())
