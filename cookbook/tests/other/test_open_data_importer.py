"""
Reproduction tests for open data importer bugs.

#4231 - French food names stay English after FR import
#3030 - UNIQUE constraint failure on existing space
#2972 - Inconsistent update behavior (fields not updated)
#939  - MP Tree performance (not tested here - requires benchmarking)
"""
import json

import pytest
from unittest.mock import MagicMock

from django_scopes import scopes_disabled

from cookbook.helper.open_data_importer import OpenDataImporter
from cookbook.models import Food, PropertyType, Supermarket, SupermarketCategory, SupermarketCategoryRelation, Unit


def _make_request(space, user=None):
    """Create a mock request with the given space."""
    request = MagicMock()
    request.space = space
    if user:
        request.user = user
    return request


def _make_open_data(foods=None, categories=None, units=None, properties=None):
    """Build a minimal open data dict."""
    data = {}
    if properties is not None:
        data['property'] = properties
    if foods is not None:
        data['food'] = foods
    if categories is not None:
        data['category'] = categories
    if units is not None:
        data['unit'] = units
    return data


def _food_entry(name, plural_name='', store_category='', fdc_id='', properties=None):
    return {
        'name': name,
        'plural_name': plural_name,
        'store_category': store_category,
        'fdc_id': fdc_id,
        'properties': properties or {'food_amount': 100, 'food_unit': '', 'type_values': []},
    }


def _import_with_scopes_disabled(importer, method_name):
    """Run an importer method with scopes disabled (test runs outside request context)."""
    with scopes_disabled():
        return getattr(importer, method_name)()


@pytest.mark.django_db
class TestIssue4231_FrenchFoodNamesStayEnglish:
    """
    #4231: After importing EN then FR open data, food names remain English.

    Root cause: When importing FR over existing EN foods, the slug matches
    but update_existing=False (default), so updates are skipped.
    """

    def test_import_en_then_fr_without_update_keeps_english_names(self, space_1):
        """Import EN data, then FR data without update_existing. Food names should stay English."""
        en_data = _make_open_data(
            foods={
                'food-syrup-agave': _food_entry('Agave syrup', 'Agave syrups'),
                'food-butter-unsalted': _food_entry('Unsalted Butter'),
            },
            categories={
                'category-sweeteners': {'name': 'Sweeteners'},
                'category-dairy': {'name': 'Dairy'},
            },
        )
        fr_data = _make_open_data(
            foods={
                'food-syrup-agave': _food_entry("Sirop d'agave", "Sirops d'agave"),
                'food-butter-unsalted': _food_entry('Beurre doux'),
            },
            categories={
                'category-sweeteners': {'name': 'Édulcorants'},
                'category-dairy': {'name': 'Produits laitiers'},
            },
        )

        request = _make_request(space_1)

        # Import English first
        en_importer = OpenDataImporter(request, en_data, update_existing=False)
        _import_with_scopes_disabled(en_importer, 'import_category')
        _import_with_scopes_disabled(en_importer, 'import_food')

        with scopes_disabled():
            agave = Food.objects.get(space=space_1, open_data_slug='food-syrup-agave')
            assert agave.name == 'Agave syrup'

        # Import French WITHOUT update_existing (default user behavior)
        fr_importer = OpenDataImporter(request, fr_data, update_existing=False)
        _import_with_scopes_disabled(fr_importer, 'import_category')
        _import_with_scopes_disabled(fr_importer, 'import_food')

        with scopes_disabled():
            agave = Food.objects.get(space=space_1, open_data_slug='food-syrup-agave')
            # BUG: name stays English because update_existing=False skips the update
            assert agave.name == 'Agave syrup', (
                f"Expected English name to persist (bug #4231), got '{agave.name}'"
            )

    def test_import_en_then_fr_with_update_changes_to_french(self, space_1):
        """Import EN data, then FR data WITH update_existing. Food names should become French."""
        en_data = _make_open_data(
            foods={
                'food-syrup-agave': _food_entry('Agave syrup'),
            },
        )
        fr_data = _make_open_data(
            foods={
                'food-syrup-agave': _food_entry("Sirop d'agave"),
            },
        )

        request = _make_request(space_1)

        en_importer = OpenDataImporter(request, en_data, update_existing=False)
        _import_with_scopes_disabled(en_importer, 'import_food')

        fr_importer = OpenDataImporter(request, fr_data, update_existing=True)
        _import_with_scopes_disabled(fr_importer, 'import_food')

        with scopes_disabled():
            agave = Food.objects.get(space=space_1, open_data_slug='food-syrup-agave')
            # This SHOULD work — update_existing=True should update the name
            assert agave.name == "Sirop d'agave", (
                f"Expected French name after update, got '{agave.name}'"
            )


@pytest.mark.django_db
class TestIssue3030_UniqueConstraintOnExistingSpace:
    """
    #3030: Open data food import fails with UNIQUE constraint on existing space.

    Root cause: When importing a new locale over existing data, bulk_update
    tries to rename a food to a name that already exists in the space
    (from a user-created food or a recipe import).
    """

    def test_import_fails_when_translated_name_collides_with_existing_food(self, space_1):
        """
        Space has EN open data food 'Cherry' (slug food-cherry) AND a user-created
        food 'Kers' (Dutch for cherry, no slug). Importing NL tries to rename
        food-cherry to 'Kers' → UNIQUE constraint violation.
        """
        with scopes_disabled():
            Food.add_root(
                name='Cherry',
                open_data_slug='food-cherry',
                space=space_1,
            )
            Food.add_root(
                name='Kers',
                space=space_1,
            )

        nl_data = _make_open_data(
            foods={
                'food-cherry': _food_entry('Kers'),
            },
        )

        request = _make_request(space_1)
        importer = OpenDataImporter(request, nl_data, update_existing=True)

        # BUG: This should handle the name collision gracefully, but raises IntegrityError
        try:
            _import_with_scopes_disabled(importer, 'import_food')
            with scopes_disabled():
                foods = Food.objects.filter(space=space_1, name='Kers')
                assert foods.count() == 1, f"Expected 1 food named 'Kers', got {foods.count()}"
        except Exception as e:
            pytest.fail(f"Bug #3030 reproduced: {type(e).__name__}: {e}")


@pytest.mark.django_db
class TestIssue2972_InconsistentUpdateBehavior:
    """
    #2972: Open data 'Update Existing Data' has inconsistent behavior.

    Root cause: import_food() field_list is ['name', 'open_data_slug'].
    Only these fields are compared and updated. plural_name,
    supermarket_category_id, fdc_id, etc. are never updated.
    """

    def test_changed_food_name_and_plural_name_are_both_restored(self, space_1):
        """
        Change both name and plural_name on an imported food, then re-import.
        Both should be restored because all obj_dict fields are in field_list.
        """
        original_data = _make_open_data(
            foods={
                'food-butter': _food_entry('Butter', plural_name='Butters'),
            },
        )

        request = _make_request(space_1)

        importer = OpenDataImporter(request, original_data, update_existing=False)
        _import_with_scopes_disabled(importer, 'import_food')

        with scopes_disabled():
            butter = Food.objects.get(space=space_1, open_data_slug='food-butter')
            butter.name = 'My Special Butter'
            butter.plural_name = 'My Special Butters'
            butter.save()

        importer2 = OpenDataImporter(request, original_data, update_existing=True)
        _import_with_scopes_disabled(importer2, 'import_food')

        with scopes_disabled():
            butter = Food.objects.get(space=space_1, open_data_slug='food-butter')
            assert butter.name == 'Butter', f"Expected name restored, got '{butter.name}'"
            assert butter.plural_name == 'Butters', (
                f"Expected plural_name restored, got '{butter.plural_name}'"
            )

    def test_changed_supermarket_category_is_restored(self, space_1):
        """
        Change the supermarket category on an imported food, then re-import.
        Category should be restored because supermarket_category_id is in field_list.
        """
        cat_data = {
            'category-dairy': {'name': 'Dairy'},
            'category-other': {'name': 'Other'},
        }
        food_data = {
            'food-butter': _food_entry('Butter', store_category='category-dairy'),
        }

        request = _make_request(space_1)

        data = _make_open_data(categories=cat_data, foods=food_data)
        importer = OpenDataImporter(request, data, update_existing=False)
        _import_with_scopes_disabled(importer, 'import_category')
        _import_with_scopes_disabled(importer, 'import_food')

        with scopes_disabled():
            butter = Food.objects.get(space=space_1, open_data_slug='food-butter')
            dairy_cat = SupermarketCategory.objects.get(space=space_1, name='Dairy')
            other_cat = SupermarketCategory.objects.get(space=space_1, name='Other')
            assert butter.supermarket_category_id == dairy_cat.id
            butter.supermarket_category = other_cat
            butter.save()

        importer2 = OpenDataImporter(request, data, update_existing=True)
        _import_with_scopes_disabled(importer2, 'import_category')
        _import_with_scopes_disabled(importer2, 'import_food')

        with scopes_disabled():
            butter = Food.objects.get(space=space_1, open_data_slug='food-butter')
            assert butter.supermarket_category_id == dairy_cat.id, (
                f"Expected supermarket_category restored to Dairy, "
                f"got category_id={butter.supermarket_category_id}"
            )

    def test_update_writes_every_imported_field(self, space_1):
        """
        Re-importing over an existing food with update_existing=True rewrites all
        six imported fields, so a field left out of the compared/updated list would show here.
        """
        with scopes_disabled():
            unit_g = Unit.objects.create(name='gram', base_unit='g', space=space_1)
            other_unit = Unit.objects.create(name='pinch', space=space_1)
            dairy = SupermarketCategory.objects.create(name='Dairy', open_data_slug='category-dairy', space=space_1)
            other = SupermarketCategory.objects.create(name='Other', space=space_1)
            Food.add_root(name='Old name', plural_name='Old names', supermarket_category=other, fdc_id=1,
                          open_data_slug='food-butter', properties_food_unit=other_unit, space=space_1)

        data = _make_open_data(foods={
            'food-butter': _food_entry('Butter', plural_name='Butters', store_category='category-dairy', fdc_id='999'),
        })
        importer = OpenDataImporter(_make_request(space_1), data, update_existing=True)
        _import_with_scopes_disabled(importer, 'import_food')

        with scopes_disabled():
            butter = Food.objects.get(space=space_1, open_data_slug='food-butter')
            assert (butter.name, butter.plural_name, butter.supermarket_category_id, butter.fdc_id,
                    butter.properties_food_unit_id) == ('Butter', 'Butters', dairy.id, 999, unit_g.id)


@pytest.mark.django_db
class TestErrorHandlingGranularity:
    """
    Tests that update and create errors are handled per-item, not per-batch.
    A single collision should not kill the entire batch.
    """

    def test_batch_update_name_collision_falls_back_to_per_item(self, space_1):
        """
        Two import entries both try to rename to the same target name.
        The merge logic only checks existing_data_names (populated at import start),
        so when two import entries target the same new name, one succeeds and the
        second hits a UNIQUE constraint at bulk_update time.
        Per-item fallback should let the first succeed and count the second as error.
        """
        with scopes_disabled():
            Food.add_root(name='Cherry', open_data_slug='food-cherry', space=space_1)
            Food.add_root(name='Kers', open_data_slug='food-kers', space=space_1)

        # Both entries rename to 'Kirsche' — second one will collide at DB level
        update_data = _make_open_data(
            foods={
                'food-cherry': _food_entry('Kirsche'),
                'food-kers': _food_entry('Kirsche'),
            },
        )

        request = _make_request(space_1)
        importer = OpenDataImporter(request, update_data, update_existing=True)
        result = _import_with_scopes_disabled(importer, 'import_food')

        assert result.total_updated >= 1, "At least one update should succeed"
        assert result.total_errored >= 1, "The collision should be counted as an error"

        with scopes_disabled():
            # Exactly one food should have the new name
            assert Food.objects.filter(space=space_1, name='Kirsche').count() == 1

    def test_create_name_collision_counts_errors(self, space_1):
        """
        Two import entries with the same name but different slugs create a
        collision at insert time. Per-item creation should let the first
        succeed and count the second as an error.
        """
        create_data = _make_open_data(
            foods={
                'food-tomato-red': _food_entry('Tomato'),
                'food-tomato-roma': _food_entry('Tomato'),  # same name, different slug
                'food-onion': _food_entry('Onion'),
            },
        )

        request = _make_request(space_1)
        importer = OpenDataImporter(request, create_data, update_existing=False)
        result = _import_with_scopes_disabled(importer, 'import_food')

        assert result.total_created >= 2, "Non-colliding foods should be created"
        assert result.total_errored >= 1, "Colliding food should be counted as error"

        with scopes_disabled():
            assert Food.objects.filter(space=space_1, name='Onion').exists()
            assert Food.objects.filter(space=space_1, name='Tomato').count() == 1


# --- the units, categories and properties import share one flow: create, leave identical rows, update only when asked ---

_FLOWS = {
    'unit': dict(method='import_units', key='units', model=Unit, field='plural_name',
                 data=lambda value: {'unit-gram': {'name': 'gram', 'plural_name': value, 'base_unit': 'G'}},
                 fields={'name': 'gram', 'plural_name': 'first', 'base_unit': 'g', 'open_data_slug': 'unit-gram'}),
    'category': dict(method='import_category', key='categories', model=SupermarketCategory, field='name',
                     data=lambda value: {'category-dairy': {'name': value}},
                     fields={'name': 'first', 'open_data_slug': 'category-dairy'}),
    'property': dict(method='import_property', key='properties', model=PropertyType, field='unit',
                     data=lambda value: {'property-protein': {'name': 'Protein', 'unit': value, 'fdc_id': 1003}},
                     fields={'name': 'Protein', 'unit': 'first', 'fdc_id': 1003, 'open_data_slug': 'property-protein'}),
}


def _run_flow(space, flow, value, update_existing=False):
    importer = OpenDataImporter(_make_request(space), _make_open_data(**{flow['key']: flow['data'](value)}), update_existing=update_existing)
    return _import_with_scopes_disabled(importer, flow['method'])


def _stored(space, flow):
    with scopes_disabled():
        return getattr(flow['model'].objects.get(space=space), flow['field'])


@pytest.mark.django_db
@pytest.mark.parametrize('flow_name', list(_FLOWS))
class TestSharedImportFlow:
    def test_a_new_row_is_created(self, space_1, flow_name):
        flow = _FLOWS[flow_name]

        response = _run_flow(space_1, flow, 'first')

        assert (response.total_created, response.total_updated, response.total_untouched, response.total_errored) == (1, 0, 0, 0)
        assert _stored(space_1, flow) == 'first'

    def test_a_new_row_gets_every_imported_field_and_the_space(self, space_1, flow_name):
        flow = _FLOWS[flow_name]

        _run_flow(space_1, flow, 'first')

        with scopes_disabled():
            row = flow['model'].objects.get(space=space_1)
            assert {name: getattr(row, name) for name in flow['fields']} == flow['fields']

    def test_an_identical_row_is_left_untouched(self, space_1, flow_name):
        flow = _FLOWS[flow_name]
        _run_flow(space_1, flow, 'first')

        response = _run_flow(space_1, flow, 'first', update_existing=True)

        assert (response.total_created, response.total_updated, response.total_untouched) == (0, 0, 1)

    def test_a_changed_row_is_updated_only_when_asked(self, space_1, flow_name):
        flow = _FLOWS[flow_name]
        _run_flow(space_1, flow, 'first')

        kept = _run_flow(space_1, flow, 'second')
        assert (kept.total_updated, kept.total_untouched) == (0, 0)
        assert _stored(space_1, flow) == 'first'

        updated = _run_flow(space_1, flow, 'second', update_existing=True)
        assert updated.total_updated == 1
        assert _stored(space_1, flow) == 'second'

    def test_rows_of_another_space_are_not_touched(self, space_1, space_2, flow_name):
        flow = _FLOWS[flow_name]
        _run_flow(space_2, flow, 'theirs')

        _run_flow(space_1, flow, 'mine', update_existing=True)

        assert _stored(space_2, flow) == 'theirs'
        assert _stored(space_1, flow) == 'mine'


@pytest.mark.django_db
def test_property_import_updates_a_changed_fdc_id(space_1):
    first = {'property-protein': {'name': 'Protein', 'unit': 'g', 'fdc_id': 1003}}
    later = {'property-protein': {'name': 'Protein', 'unit': 'g', 'fdc_id': 9999}}
    _import_with_scopes_disabled(OpenDataImporter(_make_request(space_1), _make_open_data(properties=first)), 'import_property')

    response = _import_with_scopes_disabled(OpenDataImporter(_make_request(space_1), _make_open_data(properties=later), update_existing=True), 'import_property')

    assert response.total_updated == 1
    with scopes_disabled():
        assert PropertyType.objects.get(space=space_1).fdc_id == 9999


# ---------------------------------------------------------------------------------------------------------------------
# What an importer remembers, and food properties
# ---------------------------------------------------------------------------------------------------------------------

def _food_with_property(amount, type_slug='property-protein'):
    return {'food-apple': _food_entry('Apple', properties={'food_amount': 100, 'food_unit': '', 'type_values': [{'property_type': type_slug, 'property_value': amount}]})}


def _import_properties_and_foods(space, foods, update_existing=False):
    importer = OpenDataImporter(_make_request(space), _make_open_data(
        properties={'property-protein': {'name': 'Protein', 'unit': 'g', 'fdc_id': 1003}}, foods=foods, categories={}, units={}), update_existing=update_existing)
    with scopes_disabled():
        importer.import_property()
        return importer, importer.import_food()


def test_reimporting_a_food_property_with_a_new_amount_updates_it_only_when_asked(space_1):
    from cookbook.models import Property
    _import_properties_and_foods(space_1, _food_with_property(10))

    _import_properties_and_foods(space_1, _food_with_property(25))
    with scopes_disabled():
        assert list(Property.objects.filter(space=space_1, open_data_food_slug='food-apple').values_list('property_amount', flat=True)) == [10]

    _import_properties_and_foods(space_1, _food_with_property(25), update_existing=True)
    with scopes_disabled():
        assert list(Property.objects.filter(space=space_1, open_data_food_slug='food-apple').values_list('property_amount', flat=True)) == [25]


@pytest.mark.django_db
def test_importing_into_one_space_leaves_the_foods_of_another_space_alone(space_1, space_2):
    with scopes_disabled():
        other = Food.objects.create(name='Agave syrup', open_data_slug='food-syrup-agave', space=space_2)
    data = _make_open_data(foods={'food-syrup-agave': _food_entry('Agave nectar')})

    importer = OpenDataImporter(_make_request(space_1), data, update_existing=True)
    _import_with_scopes_disabled(importer, 'import_food')

    with scopes_disabled():
        other.refresh_from_db()
        assert (other.name, other.space_id) == ('Agave syrup', space_2.id)
        mine = Food.objects.get(space=space_1, open_data_slug='food-syrup-agave')
        assert mine.name == 'Agave nectar'
        assert Food.objects.filter(open_data_slug='food-syrup-agave').count() == 2


def test_two_importers_do_not_share_one_slug_cache(space_1):
    first = OpenDataImporter(_make_request(space_1), {})
    second = OpenDataImporter(_make_request(space_1), {})

    first.slug_id_cache['unit'] = {'unit-gram': 1}

    assert second.slug_id_cache == {}
    assert not hasattr(OpenDataImporter, 'slug_id_cache')  # no class level dict left to share


@pytest.mark.django_db
def test_a_food_with_a_property_type_that_was_not_imported_does_not_stop_the_other_foods(space_1):
    foods = {
        'food-a': _food_entry('Apple', properties={'food_amount': 100, 'food_unit': '', 'type_values': [{'property_type': 'property-unknown', 'property_value': 3}]}),
        'food-b': _food_entry('Banana'),
    }
    importer = OpenDataImporter(_make_request(space_1), _make_open_data(foods=foods), update_existing=False)

    _import_with_scopes_disabled(importer, 'import_food')

    with scopes_disabled():
        assert set(Food.objects.filter(space=space_1).values_list('name', flat=True)) == {'Apple', 'Banana'}


@pytest.mark.django_db
@pytest.mark.parametrize('fdc_id', ['n/a', 'abc', ' '])
def test_a_food_with_a_non_numeric_fdc_id_is_imported_without_one(fdc_id, space_1):
    importer = OpenDataImporter(_make_request(space_1), _make_open_data(foods={'food-a': _food_entry('Apple', fdc_id=fdc_id)}), update_existing=False)

    _import_with_scopes_disabled(importer, 'import_food')

    with scopes_disabled():
        assert Food.objects.get(space=space_1, name='Apple').fdc_id is None


@pytest.mark.django_db
def test_a_store_with_an_unknown_category_is_imported_with_the_categories_it_has(space_1):
    data = {
        'category': {'cat-fruit': {'name': 'Fruit'}},
        'store': {'store-x': {'name': 'Store X', 'categories': ['cat-fruit', 'cat-unknown']}},
    }
    importer = OpenDataImporter(_make_request(space_1), data, update_existing=False)
    _import_with_scopes_disabled(importer, 'import_category')

    _import_with_scopes_disabled(importer, 'import_supermarket')

    with scopes_disabled():
        store = Supermarket.objects.get(space=space_1, name='Store X')
        assert list(SupermarketCategoryRelation.objects.filter(supermarket=store).values_list('category__name', flat=True)) == ['Fruit']


def test_the_open_data_import_is_all_or_nothing(a1_s1, space_1):
    from unittest.mock import patch
    from django.urls import reverse
    a1_s1.raise_request_exception = False
    data = _make_open_data(units={'unit-gram': {'name': 'gram', 'plural_name': 'grams', 'base_unit': 'g'}}, foods={})
    response = MagicMock()
    response.content = json.dumps(data)

    with patch('cookbook.views.api.safe_request', return_value=response), \
            patch.object(OpenDataImporter, 'import_food', side_effect=RuntimeError('went wrong')):
        r = a1_s1.post(reverse('api_import_open_data'), {'selected_version': 'en', 'selected_datatypes': ['unit', 'food'], 'update_existing': True, 'use_metric': True}, content_type='application/json')

    assert r.status_code == 500
    with scopes_disabled():
        assert not Unit.objects.filter(space=space_1, open_data_slug='unit-gram').exists()


def test_the_open_data_import_without_the_optional_flags_uses_their_defaults(a1_s1, space_1):
    from unittest.mock import patch
    from django.urls import reverse
    a1_s1.raise_request_exception = False
    data = _make_open_data(units={'unit-gram': {'name': 'gram', 'plural_name': 'grams', 'base_unit': 'g'}})
    response = MagicMock()
    response.content = json.dumps(data)

    with patch('cookbook.views.api.safe_request', return_value=response):
        r = a1_s1.post(reverse('api_import_open_data'), {'selected_version': 'en', 'selected_datatypes': ['unit']}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert Unit.objects.filter(space=space_1, open_data_slug='unit-gram').exists()
