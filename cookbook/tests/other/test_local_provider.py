import pytest
from django.test import override_settings

from cookbook.models import Recipe
from cookbook.provider.local import Local


@override_settings(LOCAL_STORAGE_PATHS=['/tmp/allowed'])
def test_is_path_allowed():
    # Normal allowed path
    assert Local.is_path_allowed('/tmp/allowed/recipe.pdf')
    # Path outside
    assert not Local.is_path_allowed('/etc/passwd')
    # Attempt to traverse out
    assert not Local.is_path_allowed('/tmp/allowed/../forbidden/recipe.pdf')


@override_settings(LOCAL_STORAGE_PATHS=['/tmp/allowed'])
def test_get_file_restriction():
    recipe = Recipe(file_path='/etc/passwd')
    with pytest.raises(Exception, match='Path not allowed'):
        Local.get_file(recipe)


@override_settings(LOCAL_STORAGE_PATHS=['/tmp/allow'])
def test_path_prefix_attack():
    # Path that starts with allowed prefix but is a different directory
    assert not Local.is_path_allowed('/tmp/allowed_secret/file.txt')
    assert Local.is_path_allowed('/tmp/allow/file.txt')


def test_nextcloud_download_never_uses_the_recipe_name_as_a_path():
    import os
    import tempfile
    from types import SimpleNamespace
    from unittest import mock

    from cookbook.provider.nextcloud import Nextcloud

    seen = []

    class Client:
        def download_file(self, remote_path, local_path):
            seen.append(local_path)
            with open(local_path, 'wb') as f:
                f.write(b'pdf-bytes')

    recipe = SimpleNamespace(name='../../../tmp/evil', storage=None, file_path='/Recipes/a.pdf')
    with mock.patch.object(Nextcloud, 'get_client', return_value=Client()):
        file = Nextcloud.get_file(recipe)

    assert file.read() == b'pdf-bytes'
    assert os.path.realpath(seen[0]).startswith(os.path.realpath(tempfile.gettempdir()) + os.sep)
    assert 'evil' not in seen[0]
    assert not os.path.exists(seen[0])


def test_nextcloud_download_of_two_recipes_with_the_same_name_does_not_share_a_file():
    from types import SimpleNamespace
    from unittest import mock

    from cookbook.provider.nextcloud import Nextcloud

    seen = []

    class Client:
        def download_file(self, remote_path, local_path):
            seen.append(local_path)
            with open(local_path, 'wb') as f:
                f.write(remote_path.encode())

    with mock.patch.object(Nextcloud, 'get_client', return_value=Client()):
        first = Nextcloud.get_file(SimpleNamespace(name='Soup', storage=None, file_path='/a.pdf'))
        second = Nextcloud.get_file(SimpleNamespace(name='Soup', storage=None, file_path='/b.pdf'))

    assert first.read() == b'/a.pdf'
    assert second.read() == b'/b.pdf'
    assert seen[0] != seen[1]
