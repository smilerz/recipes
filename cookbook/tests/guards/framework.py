"""Shared parts of the guards: tests that count a kind of violation in the code and fail when the count grows.

A guard defines a detector (a function that takes an AST node and names the kind of violation it is, or returns None), scans
the code with scan_files() and compares what it found with an ALLOWLIST of reviewed violations through assert_guard().
Every listed violation has a count, a reason, and the tests that prove it safe. The guard fails on:

* a violation that is not listed (new code),
* a listed function whose number of violations changed (a violation added or removed without a review),
* a listed violation that is gone (the list can only shrink),
* an entry without a reason, or naming a test that does not exist, or without a test when the guard demands one.

test_raw_write_audit.py in cookbook/tests/other is the guard this was taken from; it keeps its own copy of the same logic.
"""
import ast
import collections
import pathlib
from typing import Callable, NamedTuple, Optional

CODE_ROOT = pathlib.Path(__file__).resolve().parents[2]
TESTS_ROOT = CODE_ROOT / 'tests'
SKIPPED_DIRS = {'tests', 'migrations', 'locale'}


class Allowed(NamedTuple):
    count: int
    reason: str
    tests: tuple = ()


def count_by_scope(source: str, detect: Callable[[ast.AST], Optional[str]], filename: str = '<unknown>') -> dict:
    """{(qualified function name, kind): number of sites}; detect(node) returns the kind of violation the node is, or None"""
    found = collections.Counter()

    def visit(node, scope):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                kind = detect(child)
                if kind:  # a definition flagged by the detector is counted under its own name
                    found[('.'.join(scope + [child.name]), kind)] += 1
                visit(child, scope + [child.name])
                continue
            kind = detect(child)
            if kind:
                found[('.'.join(scope) or '<module>', kind)] += 1
            visit(child, scope)

    visit(ast.parse(source, filename=filename), [])
    return dict(found)


def scan_files(detect: Callable[[ast.AST], Optional[str]], root: pathlib.Path = CODE_ROOT, prefix: str = 'cookbook', skipped=SKIPPED_DIRS) -> dict:
    """{'file::function::kind': number of sites} over the python files under root, not those in the skipped directories"""
    counts = {}
    for path in sorted(root.rglob('*.py')):
        relative = path.relative_to(root)
        if skipped & set(relative.parts):
            continue
        for (where, kind), n in count_by_scope(path.read_text(encoding='utf-8'), detect, filename=str(path)).items():
            counts[f'{prefix}/{relative.as_posix()}::{where}::{kind}'] = n
    return counts


def read_test_sources() -> str:
    """the text of every test file, for checking that the tests an entry names exist (this framework's own tests are left out:
    they contain made up test definitions that must not satisfy a real entry)"""
    return '\n'.join(p.read_text(encoding='utf-8') for p in TESTS_ROOT.rglob('test_*.py') if p.name != 'test_framework.py')


def problems(found: dict, allowlist: dict, test_sources: str = '', internal: Optional[str] = None) -> list:
    """what is wrong between the violations found and the allowlist, as readable lines (empty when the guard is satisfied).
    internal: when given, an entry without proving tests must have a reason that starts with it."""
    result = [f'{key}: {found[key]} found, not listed' for key in sorted(set(found) - set(allowlist))]
    result += [f'{key}: reviewed {entry.count}, found {found[key]}' for key, entry in allowlist.items() if key in found and found[key] != entry.count]
    result += [f'{key}: no longer found, remove it from the list' for key in sorted(set(allowlist) - set(found))]
    for key, entry in allowlist.items():
        if not entry.reason.strip():
            result.append(f'{key}: needs a reason')
        if internal is not None and not entry.tests and not entry.reason.startswith(internal):
            result.append(f'{key}: needs a test, or a reason that starts with "{internal}"')
        result += [f'{key}: test {name} does not exist' for name in entry.tests if f'def {name}(' not in test_sources]
    return result


def assert_guard(advice: str, found: dict, allowlist: dict, test_sources: str = '', internal: Optional[str] = None) -> None:
    """fail with the advice and every problem; the guard's one assertion"""
    found_problems = problems(found, allowlist, test_sources, internal)
    assert not found_problems, advice + '\n  ' + '\n  '.join(found_problems)
