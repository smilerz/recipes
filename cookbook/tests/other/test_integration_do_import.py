"""The flow of Integration.do_import, driven through a stub integration: which file kinds are read how, how failures and duplicates are logged."""
import io
import zipfile

import pytest
from django.contrib import auth
from django_scopes import scope, scopes_disabled

from cookbook.integration.integration import Integration
from cookbook.models import ImportLog, Recipe


class _Stub(Integration):
    """one recipe per line of a file; the line 'boom' fails"""

    def split_recipe_file(self, file):
        content = file if isinstance(file, str) else file.read()
        return [line for line in (content.decode() if isinstance(content, bytes) else content).splitlines() if line]

    def get_recipe_from_file(self, file):
        name = file if isinstance(file, str) else file.read().decode().strip()
        if name == 'boom':
            raise ValueError('cannot read this one')
        if name == 'half':  # fails after the recipe was already created, like an importer that stops at its steps
            Recipe.objects.create(name=name, created_by=self.request.user, space=self.request.space)
            raise ValueError('cannot read the steps of this one')
        return Recipe.objects.create(name=name, created_by=self.request.user, space=self.request.space)


@pytest.fixture
def run(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    request = type('R', (), {})()
    request.space, request.user = space_1, user

    def _run(files, import_duplicates=False):
        with scopes_disabled():
            log = ImportLog.objects.create(type='stub', space=space_1, created_by=user)
        with scope(space=space_1):
            integration = _Stub(request, 'stub')
            integration.do_import(files, log, import_duplicates)
        log.refresh_from_db()
        return log, integration

    return _run


def _zip(**members):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as z:
        for name, content in members.items():
            z.writestr(name, content)
    buffer.seek(0)
    return buffer


def _recipe_names(integration):
    with scopes_disabled():
        return sorted(Recipe.objects.filter(keywords=integration.keyword).values_list('name', flat=True))


@pytest.mark.django_db
def test_a_text_file_imports_one_recipe_per_entry_and_closes_the_log(run):
    log, integration = run([{'name': 'recipes.txt', 'file': io.BytesIO(b'soup\nstew\nbread')}])

    assert (log.total_recipes, log.imported_recipes, log.running) == (3, 3, False)
    assert _recipe_names(integration) == ['bread', 'soup', 'stew']
    assert log.keyword_id == integration.keyword.id
    assert 'Imported 3 recipes.' in log.msg
    with scopes_disabled():
        assert all(f'{r.pk} - {r.name}' in log.msg for r in Recipe.objects.filter(keywords=integration.keyword))


@pytest.mark.django_db
def test_a_recipe_that_fails_is_logged_and_the_others_still_import(run):
    log, integration = run([{'name': 'recipes.json', 'file': io.BytesIO(b'soup\nboom\nbread')}])

    assert (log.total_recipes, log.imported_recipes) == (3, 2)
    assert _recipe_names(integration) == ['bread', 'soup']
    assert 'cannot read this one' in log.msg


@pytest.mark.django_db
def test_a_zip_imports_one_recipe_per_member_and_logs_the_one_that_fails(run):
    log, integration = run([{'name': 'export.zip', 'file': _zip(a='soup', b='boom', c='bread')}])

    assert (log.total_recipes, log.imported_recipes) == (3, 2)
    assert _recipe_names(integration) == ['bread', 'soup']
    assert 'ERROR IMPORTING b' in log.msg


@pytest.mark.django_db
def test_an_rtk_zip_imports_every_entry_of_every_member(run):
    log, integration = run([{'name': 'export.rtk', 'file': _zip(a='soup\nstew', b='bread')}])

    assert (log.total_recipes, log.imported_recipes) == (3, 3)
    assert _recipe_names(integration) == ['bread', 'soup', 'stew']


@pytest.mark.django_db
def test_a_recipe_keeper_zip_imports_every_entry_and_does_not_hide_a_failure(run):
    log, integration = run([{'name': 'RecipeKeeper.zip', 'file': _zip(a='soup\nstew')}])

    # the total counts the zip members (one), not the recipes inside them
    assert (log.total_recipes, log.imported_recipes) == (1, 2)
    assert _recipe_names(integration) == ['soup', 'stew']

    failed, _ = run([{'name': 'RecipeKeeper2.zip', 'file': _zip(a='boom')}])
    assert failed.imported_recipes == 0
    assert 'cannot read this one' in failed.msg
    assert failed.running is False


@pytest.mark.django_db
def test_any_other_file_is_one_recipe_and_is_not_counted_in_the_log(run):
    log, integration = run([{'name': 'recipe.pdf', 'file': io.BytesIO(b'soup')}])

    assert _recipe_names(integration) == ['soup']
    assert (log.total_recipes, log.imported_recipes) == (0, 0)


@pytest.mark.django_db
def test_a_recipe_that_already_exists_is_dropped_unless_duplicates_are_asked_for(run, space_1, u1_s1):
    with scopes_disabled():
        Recipe.objects.create(name='soup', created_by=auth.get_user(u1_s1), space=space_1)

    log, integration = run([{'name': 'recipes.txt', 'file': io.BytesIO(b'soup\nbread')}])
    assert _recipe_names(integration) == ['bread']
    assert 'already existed' in log.msg and 'soup' in log.msg

    log2, integration2 = run([{'name': 'recipes.txt', 'file': io.BytesIO(b'soup')}], import_duplicates=True)
    assert _recipe_names(integration2) == ['soup']


@pytest.mark.django_db
def test_a_zip_extension_on_a_file_that_is_no_zip_is_explained(run):
    log, _ = run([{'name': 'export.zip', 'file': io.BytesIO(b'not a zip')}])

    assert 'expected a .zip file' in log.msg
    assert log.running is False


@pytest.mark.django_db
@pytest.mark.parametrize('files', [
    lambda: [{'name': 'recipes.json', 'file': io.BytesIO(b'soup\nhalf\nbread')}],
    lambda: [{'name': 'export.zip', 'file': _zip(a='soup', b='half', c='bread')}],
], ids=['text file', 'zip'])
def test_a_recipe_that_fails_after_it_was_created_leaves_nothing_behind(run, files):
    log, integration = run(files())

    assert (log.total_recipes, log.imported_recipes) == (3, 2)
    assert _recipe_names(integration) == ['bread', 'soup']
    with scopes_disabled():
        assert not Recipe.objects.filter(name='half').exists()


def _importer_request(u1_s1, space_1):
    request = type('R', (), {})()
    request.space, request.user = space_1, auth.get_user(u1_s1)
    return request


@pytest.mark.django_db
def test_a_cookmate_recipe_with_ingredients_and_no_steps_keeps_its_ingredients(u1_s1, space_1):
    from lxml import etree
    from cookbook.integration.cookmate import Cookmate
    xml = etree.fromstring('<recipe><title>Plain rice</title><ingredient><li>200 g rice</li><li>1 pinch salt</li></ingredient></recipe>')

    with scope(space=space_1):
        recipe = Cookmate(_importer_request(u1_s1, space_1), 'cookmate').get_recipe_from_file(xml)

        assert recipe.steps.count() == 1
        assert recipe.steps.first().ingredients.count() == 2


@pytest.mark.django_db
def test_a_rezeptsuite_recipe_with_ingredients_and_no_steps_keeps_its_ingredients(u1_s1, space_1):
    from lxml import etree
    from cookbook.integration.rezeptsuitede import Rezeptsuitede
    xml = etree.fromstring('<recipe><head title="Plain rice"/><part><ingredient item="rice" unit="g" qty="200"/><ingredient item="salt" unit="pinch" qty="1"/></part></recipe>')

    with scope(space=space_1):
        recipe = Rezeptsuitede(_importer_request(u1_s1, space_1), 'rezeptsuite').get_recipe_from_file(xml)

        assert recipe.steps.count() == 1
        assert recipe.steps.first().ingredients.count() == 2
