"""The guard framework: scan the code for a kind of violation, compare with an allowlist of reviewed ones.

A guard is a test that counts violations per 'file::function::kind' and fails on a new one, on a changed count, and on a
listed one that is gone, so the list of known violations can only shrink. These tests use small made up code, not the repository.
"""
import ast

import pytest

from cookbook.tests.guards.framework import Allowed, assert_guard, count_by_scope, problems, read_test_sources, scan_files


def calls_named(name):
    def detect(node):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == name:
            return name
    return detect


class TestCountByScope:
    def test_counts_each_site_per_function(self):
        source = 'class V:\n    def a(self):\n        x.go()\n        y.go()\n    def b(self):\n        x.stop()\n'
        assert count_by_scope(source, calls_named('go')) == {('V.a', 'go'): 2}

    def test_module_level_code_is_in_module_scope(self):
        assert count_by_scope('x.go()\n', calls_named('go')) == {('<module>', 'go'): 1}

    def test_a_detector_can_flag_a_function_itself_and_is_counted_under_its_own_name(self):
        def long_functions(node):
            if isinstance(node, ast.FunctionDef) and node.name.startswith('long_'):
                return 'long'

        source = 'class V:\n    def long_one(self):\n        pass\n    def short(self):\n        pass\n'
        assert count_by_scope(source, long_functions) == {('V.long_one', 'long'): 1}

    def test_nested_functions_are_their_own_scope(self):
        source = 'def outer():\n    def inner():\n        x.go()\n'
        assert count_by_scope(source, calls_named('go')) == {('outer.inner', 'go'): 1}


class TestScanFiles:
    def test_keys_are_file_function_kind_and_tests_and_migrations_are_skipped(self, tmp_path):
        (tmp_path / 'helper').mkdir()
        (tmp_path / 'helper' / 'a.py').write_text('def f():\n    x.go()\n')
        (tmp_path / 'tests').mkdir()
        (tmp_path / 'tests' / 'test_a.py').write_text('def f():\n    x.go()\n')
        (tmp_path / 'migrations').mkdir()
        (tmp_path / 'migrations' / '0001.py').write_text('def f():\n    x.go()\n')

        assert scan_files(calls_named('go'), root=tmp_path, prefix='app') == {'app/helper/a.py::f::go': 1}


class TestProblems:
    def test_nothing_to_report_when_found_equals_the_allowlist(self):
        assert problems({'a.py::f::go': 1}, {'a.py::f::go': Allowed(1, 'reviewed', ['test_x'])}, test_sources='def test_x(): pass') == []

    def test_a_violation_that_is_not_listed_is_reported(self):
        assert any('a.py::f::go' in p and 'not listed' in p for p in problems({'a.py::f::go': 1}, {}))

    def test_a_changed_count_is_reported(self):
        assert problems({'a.py::f::go': 3}, {'a.py::f::go': Allowed(1, 'reviewed', ['test_x'])}, test_sources='def test_x(): pass') == ['a.py::f::go: reviewed 1, found 3']

    def test_a_listed_violation_that_is_gone_is_reported(self):
        assert any('a.py::f::go' in p and 'no longer' in p for p in problems({}, {'a.py::f::go': Allowed(1, 'reviewed', [])}))

    def test_an_entry_without_a_reason_is_reported(self):
        assert any('needs a reason' in p for p in problems({'a.py::f::go': 1}, {'a.py::f::go': Allowed(1, '  ', ['test_x'])}, test_sources='def test_x(): pass'))

    def test_a_proving_test_that_does_not_exist_is_reported(self):
        found = problems({'a.py::f::go': 1}, {'a.py::f::go': Allowed(1, 'reviewed', ['test_missing'])}, test_sources='def test_other(): pass')
        assert any('test_missing does not exist' in p for p in found)

    def test_an_entry_needs_a_proving_test_unless_its_reason_says_why_none_applies(self):
        listed = {'a.py::f::go': Allowed(1, 'reviewed', [])}
        assert any('needs a test' in p for p in problems({'a.py::f::go': 1}, listed, internal='internal ids: '))
        assert problems({'a.py::f::go': 1}, {'a.py::f::go': Allowed(1, 'internal ids: only ours', [])}, internal='internal ids: ') == []

    def test_a_guard_without_the_proving_test_rule_accepts_an_entry_with_only_a_reason(self):
        assert problems({'a.py::f::go': 1}, {'a.py::f::go': Allowed(1, 'tracked in the roadmap', [])}) == []


class TestAssertGuard:
    def test_passes_when_clean(self):
        assert_guard('go()', {'a.py::f::go': 1}, {'a.py::f::go': Allowed(1, 'reviewed', [])})

    def test_fails_with_the_advice_and_every_problem(self):
        with pytest.raises(AssertionError) as error:
            assert_guard('Do not call go().', {'a.py::f::go': 1, 'b.py::g::go': 1}, {})
        message = str(error.value)
        assert 'Do not call go().' in message and 'a.py::f::go' in message and 'b.py::g::go' in message

    def test_a_syntax_error_names_the_file(self, tmp_path):
        (tmp_path / 'broken.py').write_text('def (:\n')
        with pytest.raises(SyntaxError, match='broken.py'):
            scan_files(calls_named('go'), root=tmp_path, prefix='app')


def test_the_test_sources_leave_out_the_framework_s_own_made_up_tests():
    assert 'def test_a_syntax_error_names_the_file(' not in read_test_sources() and 'def test_every_raw_write_is_classified(' in read_test_sources()
