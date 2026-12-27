"""A yes/no environment variable is read with extract_bool (recipes/settings.py), never with bool(os.getenv(...)).

bool() of the text is true for "0" and "false", so `LDAP_AUTH=false` switched LDAP on; bool(int(...)) crashes the start on "false".
extract_bool takes numbers and true/false, yes/no, on/off. A new raw read fails until it uses it.
"""
import ast

from cookbook.tests.guards.framework import CODE_ROOT, assert_guard, count_by_scope, scan_files

KIND = 'bool of an environment variable'
ALLOWLIST = {}


def reads_the_environment(node):
    if isinstance(node, ast.Call):
        function = node.func
        return isinstance(function, ast.Attribute) and (function.attr == 'getenv' or (function.attr == 'get' and ast.unparse(function.value) == 'os.environ'))
    return False


def bool_of_environment(node):
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'bool':
        if any(reads_the_environment(inner) for argument in node.args for inner in ast.walk(argument)):
            return KIND


def test_detector_finds_bool_of_getenv_with_or_without_int():
    source = (
        'import os\n'
        'A = bool(os.getenv("A", False))\n'
        'B = bool(int(os.getenv("B", "0")))\n'
        'C = bool(os.environ.get("C"))\n'
        'def f():\n'
        '    return bool(int(os.getenv("D")))\n'
    )
    assert count_by_scope(source, bool_of_environment) == {('<module>', KIND): 3, ('f', KIND): 1}


def test_detector_ignores_other_uses_of_the_environment_and_of_bool():
    source = (
        'import os\n'
        'A = os.getenv("A", "x")\n'
        'B = bool(value)\n'
        'C = bool(int(value))\n'
        'D = extract_bool("D", False)\n'
        'E = os.getenv("E") is not None\n'
    )
    assert count_by_scope(source, bool_of_environment) == {}


def test_the_detector_finds_the_seven_raw_readings_settings_had_before_extract_bool_took_them_over():
    old = (
        "DEBUG = bool(int(os.getenv('DEBUG', '0')))\n"
        "DEBUG_TOOLBAR = bool(int(os.getenv('DEBUG_TOOLBAR', '0')))\n"
        "SOCIAL_DEFAULT_ACCESS = bool(int(os.getenv('SOCIAL_DEFAULT_ACCESS', False)))\n"
        "HIDE_LOGIN_FORM = bool(int(os.getenv('HIDE_LOGIN_FORM', False)))\n"
        "if bool(int(os.getenv('SQL_DEBUG', False))):\n    pass\n"
        "LDAP_AUTH = bool(os.getenv('LDAP_AUTH', False))\n"
        "def extract_bool(env_key, default):\n    return bool(int(os.getenv(env_key, default)))\n"
    )
    assert sum(count_by_scope(old, bool_of_environment).values()) == 7


def test_yes_no_environment_variables_are_read_with_extract_bool():
    found = {**scan_files(bool_of_environment), **scan_files(bool_of_environment, root=CODE_ROOT.parent / 'recipes', prefix='recipes')}
    assert_guard('A yes/no environment variable is read with bool(). Use extract_bool (recipes/settings.py):', found, ALLOWLIST)
