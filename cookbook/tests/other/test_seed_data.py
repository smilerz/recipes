import pytest
from django.contrib.auth.models import Group
from django.db.migrations.loader import MigrationLoader

from cookbook.models import FoodInheritField, SearchFields
from cookbook.tests import seed_data


@pytest.mark.skipif(MigrationLoader.migrations_module('cookbook')[0] is None, reason='needs a migrated database (CI, or TEST_MIGRATIONS=1)')
def test_seed_data_matches_what_the_migrations_create():
    assert sorted(Group.objects.values_list('name', flat=True)) == sorted(seed_data.GROUPS)
    assert sorted(SearchFields.objects.values_list('name', 'field')) == sorted(seed_data.SEARCH_FIELDS)
    assert sorted(FoodInheritField.objects.values_list('name', 'field')) == sorted(seed_data.FOOD_INHERIT_FIELDS)
