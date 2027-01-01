"""A workflow step that runs somebody else's code with the repository's secrets is pinned to a commit.

A tag such as `@v4` can be moved by whoever owns the action, and the step then runs the new code with the secrets the job hands it
(registry login, upload token, permission to delete runs). A 40 character commit in `uses:` cannot move; Dependabot keeps it current
and reads the `# v4` comment after it. Actions from GitHub itself (`actions/`, `github/`) and the Docker set-up actions that get no
secret stay on tags and are listed with the reason; any other action must be pinned, or reviewed and listed.
"""
import pathlib
import re

WORKFLOWS = pathlib.Path(__file__).resolve().parents[3] / '.github' / 'workflows'
USES = re.compile(r'^\s*(?:-\s+)?uses:\s*(\S+?)@(\S+)', re.MULTILINE)
SHA = re.compile(r'^[0-9a-f]{40}$')

FIRST_PARTY = 'an action from GitHub itself'
NO_SECRET = 'takes no secret of its own: it prepares the runner or reads public data'
ALLOWED_UNPINNED = {
    'actions/': FIRST_PARTY,
    'github/codeql-action/': FIRST_PARTY,
    'docker/setup-qemu-action': NO_SECRET,
    'docker/setup-buildx-action': NO_SECRET,
    'docker/metadata-action': NO_SECRET,
    'docker/build-push-action': 'runs after the pinned registry login and pushes with the login that step left on the runner; accepted as a risk, a moved tag would run with it',
}


def unpinned_actions(text: str) -> list:
    """the actions a workflow text uses by a tag or branch instead of a commit, as 'owner/name@ref'"""
    return [f'{name}@{ref}' for name, ref in USES.findall(text) if not SHA.match(ref) and not name.startswith('./')]


def is_listed(action: str) -> bool:
    return any(action.startswith(prefix) for prefix in ALLOWED_UNPINNED)


def test_detector_finds_actions_used_by_tag_and_ignores_pinned_and_local_ones():
    text = (
        '      - uses: docker/login-action@v4\n'
        '        uses: codecov/codecov-action@ecadd37999b0bfdf4cf02ee8092a65e331797dca  # v7\n'
        '      - uses: ./.github/actions/local\n'
        '        uses: actions/checkout@v7\n'
    )
    assert unpinned_actions(text) == ['docker/login-action@v4', 'actions/checkout@v7']


def test_every_action_is_pinned_to_a_commit_or_listed_with_a_reason():
    found = {f'{path.name}: {action}' for path in sorted(WORKFLOWS.glob('*.yml')) for action in unpinned_actions(path.read_text(encoding='utf-8'))
             if not is_listed(action)}
    assert not found, ('These actions run with the secrets of a job and are used by a tag that can move. Pin them to a commit '
                       '(`uses: owner/name@<40 character sha>  # v4`), or review them and list them in ALLOWED_UNPINNED with the reason:\n  ' + '\n  '.join(sorted(found)))


def test_every_listed_prefix_is_still_used():
    used = [action for path in WORKFLOWS.glob('*.yml') for action in unpinned_actions(path.read_text(encoding='utf-8'))]
    gone = [prefix for prefix in ALLOWED_UNPINNED if not any(action.startswith(prefix) for action in used)]
    assert not gone, 'Listed but no longer used by a tag, remove them from ALLOWED_UNPINNED:\n  ' + '\n  '.join(gone)
