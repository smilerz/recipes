"""Part 2 (sub-phase 2b) of the pantry-expiration-and-data-portability plan: import/merge
for the portable Food/Keyword/RecipeBook export built by cookbook.helper.portable_data.

Two entry points:
- analyze_portable_import(export, space): dry-run diff preview, zero DB writes.
- apply_portable_import(export, space, merge_policy=...): commit, returns a result report.

Merge policy applies to MATCHED (already-existing, same-name) foods/keywords only — a food
that doesn't yet exist is always created outright regardless of policy.
"""
import pytest
from django.contrib import auth
from django_scopes import scopes_disabled

from cookbook.helper.portable_data import build_portable_export
from cookbook.helper.portable_import import analyze_portable_import, apply_portable_import
from cookbook.models import (Food, FoodInheritField, FoodProperty, Keyword, Property, PropertyType, RecipeBook, RecipeBookEntry,
                             SupermarketCategory)
from cookbook.tests.factories import FoodFactory, KeywordFactory, RecipeFactory


def _food_export(name, parent_natural_key=None, **overrides):
    entry = {
        'natural_key': f'{parent_natural_key} > {name}' if parent_natural_key else name,
        'name': name,
        'parent_natural_key': parent_natural_key,
        'description': '',
        'url': '',
        'ignore_shopping': False,
        'substitute_siblings': False,
        'substitute_children': False,
        'shelf_life_days': None,
        'shelf_life_days_frozen': None,
        'shelf_life_days_opened': None,
        'shopping_amount': None,
        'fdc_id': None,
        'open_data_slug': None,
        'supermarket_category': None,
        'substitute': [],
        'properties': [],
        'inherit_fields': [],
        'child_inherit_fields': [],
    }
    entry.update(overrides)
    return entry


def _keyword_export(name, parent_natural_key=None, **overrides):
    entry = {
        'natural_key': f'{parent_natural_key} > {name}' if parent_natural_key else name,
        'name': name,
        'parent_natural_key': parent_natural_key,
        'description': '',
    }
    entry.update(overrides)
    return entry


def _envelope(*, foods=None, keywords=None, books=None, warnings=None):
    return {
        'tandoor_export_format': 'portable-data-v1',
        'exported_at': '2026-01-01T00:00:00',
        'content': {
            'foods': foods or [],
            'keywords': keywords or [],
            'books': books or [],
            'warnings': warnings or [],
        },
    }


# ==================== analyze (dry-run, zero writes) ====================

@pytest.mark.django_db
def test_analyze_classifies_everything_new_into_empty_space(space_1):
    export = _envelope(foods=[_food_export('Carrot')], keywords=[_keyword_export('Vegetable')])
    with scopes_disabled():
        food_count_before = Food.objects.filter(space=space_1).count()
        report = analyze_portable_import(export, space_1)
        food_count_after = Food.objects.filter(space=space_1).count()

    assert food_count_before == food_count_after == 0  # dry-run performs zero writes
    assert report['foods']['new'] == ['Carrot']
    assert report['foods']['matching'] == []
    assert report['keywords']['new'] == ['Vegetable']


@pytest.mark.django_db
def test_analyze_classifies_existing_name_as_matching(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot')
    export = _envelope(foods=[_food_export('Carrot')])

    with scopes_disabled():
        report = analyze_portable_import(export, space_1)

    assert report['foods']['matching'] == ['Carrot']
    assert report['foods']['new'] == []


@pytest.mark.django_db
def test_analyze_flags_case_insensitive_near_match_separately(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='carrot')
    export = _envelope(foods=[_food_export('Carrot')])

    with scopes_disabled():
        report = analyze_portable_import(export, space_1)

    assert report['foods']['new'] == []
    assert report['foods']['matching'] == []
    assert report['foods']['possible_match'] == ['Carrot']


# ==================== apply (commit) ====================

@pytest.mark.django_db
def test_apply_creates_hierarchy_into_empty_space(space_1):
    export = _envelope(foods=[
        _food_export('Vegetable'),
        _food_export('Carrot', parent_natural_key='Vegetable'),
    ])

    with scopes_disabled():
        apply_portable_import(export, space_1)
        carrot = Food.objects.get(space=space_1, name='Carrot')
        veg = Food.objects.get(space=space_1, name='Vegetable')
        assert carrot.get_parent().id == veg.id


@pytest.mark.django_db
def test_apply_is_idempotent_under_default_fill_gaps_policy(space_1):
    export = _envelope(foods=[_food_export('Carrot', description='root vegetable')])

    with scopes_disabled():
        apply_portable_import(export, space_1)
        apply_portable_import(export, space_1)  # re-run the same import
        count = Food.objects.filter(space=space_1, name='Carrot').count()

    assert count == 1  # no duplicate created on re-import


@pytest.mark.django_db
def test_apply_fill_gaps_only_fills_blank_fields(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', description='my own notes', shelf_life_days=None)
    export = _envelope(foods=[_food_export('Carrot', description='imported description', shelf_life_days=7)])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='fill_gaps')
        carrot = Food.objects.get(space=space_1, name='Carrot')

    assert carrot.description == 'my own notes'  # existing non-blank field untouched
    assert carrot.shelf_life_days == 7  # blank field filled from import


@pytest.mark.django_db
def test_apply_overwrite_replaces_existing_values(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', description='my own notes')
    export = _envelope(foods=[_food_export('Carrot', description='imported description')])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='overwrite')
        carrot = Food.objects.get(space=space_1, name='Carrot')

    assert carrot.description == 'imported description'


@pytest.mark.django_db
def test_apply_skip_leaves_existing_food_untouched(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', description='my own notes')
    export = _envelope(foods=[_food_export('Carrot', description='imported description')])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='skip')
        carrot = Food.objects.get(space=space_1, name='Carrot')

    assert carrot.description == 'my own notes'


@pytest.mark.django_db
def test_apply_skip_does_not_create_orphan_supermarket_category(space_1):
    """_food_extra_fields resolved (and get_or_create'd) the supermarket_category BEFORE
    _apply_field's merge_policy check — so under 'skip' a brand-new SupermarketCategory row
    got persisted even though _apply_field then refused to attach it to anything, violating
    this module's documented 'skip never touches an existing node' contract with orphan
    storage."""
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot')
    export = _envelope(foods=[_food_export('Carrot', supermarket_category='Produce')])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='skip')

        assert not SupermarketCategory.objects.filter(space=space_1, name='Produce').exists()
        assert Food.objects.get(space=space_1, name='Carrot').supermarket_category is None


@pytest.mark.django_db
def test_apply_resolves_substitutes_within_the_batch(space_1):
    export = _envelope(foods=[
        _food_export('Chicken Breast', substitute=['Turkey Breast']),
        _food_export('Turkey Breast'),
    ])

    with scopes_disabled():
        apply_portable_import(export, space_1)
        chicken = Food.objects.get(space=space_1, name='Chicken Breast')
        turkey = Food.objects.get(space=space_1, name='Turkey Breast')
        assert turkey in chicken.substitute.all()


@pytest.mark.django_db
def test_apply_unresolvable_substitute_is_dropped_with_warning_not_hard_failure(space_1):
    export = _envelope(foods=[_food_export('Chicken Breast', substitute=['Nonexistent Food'])])

    with scopes_disabled():
        report = apply_portable_import(export, space_1)
        chicken = Food.objects.get(space=space_1, name='Chicken Breast')
        assert chicken.substitute.count() == 0
    assert any('Nonexistent Food' in w for w in report['warnings'])


@pytest.mark.django_db
def test_apply_book_entries_resolved_by_recipe_name_unresolvable_dropped_with_warning(space_1, u1_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe = RecipeFactory(space=space_1, name='Sourdough Bread')
    export = _envelope(books=[{
        'name': 'Baking', 'description': '', 'order': 0,
        'entries': ['Sourdough Bread', 'Nonexistent Recipe'],
    }])

    with scopes_disabled():
        report = apply_portable_import(export, space_1, user=user)
        book = RecipeBook.objects.get(space=space_1, name='Baking')
        entries = RecipeBookEntry.objects.filter(book=book)

    assert entries.count() == 1
    assert entries.first().recipe_id == recipe.id
    assert any('Nonexistent Recipe' in w for w in report['warnings'])


@pytest.mark.django_db
def test_apply_returns_created_and_merged_counts(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot')
    export = _envelope(foods=[_food_export('Carrot'), _food_export('Turnip')])

    with scopes_disabled():
        report = apply_portable_import(export, space_1)

    assert report['foods']['created'] == 1
    assert report['foods']['merged'] == 1


@pytest.mark.django_db
def test_apply_rolls_back_on_mid_import_failure(space_1, monkeypatch):
    """apply_portable_import runs several sequential DB-writing phases (foods, substitutes,
    inherit_fields, properties, keywords, books). Without a transaction wrapper, an
    exception in a later phase leaves earlier phases' writes (e.g. the Food created below)
    committed — a silently half-imported space."""
    export = _envelope(foods=[_food_export('Carrot')])

    def boom(*args, **kwargs):
        raise RuntimeError('simulated mid-import failure')

    monkeypatch.setattr('cookbook.helper.portable_import._import_books', boom)

    with scopes_disabled():
        with pytest.raises(RuntimeError):
            apply_portable_import(export, space_1)

        assert not Food.objects.filter(space=space_1, name='Carrot').exists()


@pytest.mark.django_db
def test_apply_keyword_hierarchy(space_1):
    export = _envelope(keywords=[
        _keyword_export('Cuisine'),
        _keyword_export('Asian', parent_natural_key='Cuisine'),
    ])

    with scopes_disabled():
        apply_portable_import(export, space_1)
        asian = Keyword.objects.get(space=space_1, name='Asian')
        cuisine = Keyword.objects.get(space=space_1, name='Cuisine')
        assert asian.get_parent().id == cuisine.id


@pytest.mark.django_db
def test_round_trip_food_property_with_null_amount_does_not_crash(space_1, space_2):
    """Property.property_amount is nullable (e.g. the AI-import path explicitly produces
    null amounts). Before the fix, the export wrote str(None) as a literal 'None' string,
    and import's Decimal('None') conversion raised decimal.InvalidOperation, 500ing the
    whole apply."""
    with scopes_disabled():
        food = FoodFactory(space=space_1, name='Carrot')
        ptype = PropertyType.objects.create(space=space_1, name='Calories', unit='kcal')
        prop = Property.objects.create(space=space_1, property_type=ptype, property_amount=None)
        FoodProperty.objects.create(food=food, property=prop)

        export = build_portable_export(space_1)
        apply_portable_import(export, space_2)

        imported_food = Food.objects.get(space=space_2, name='Carrot')
        imported_prop = Property.objects.get(space=space_2, foodproperty__food=imported_food)
        assert imported_prop.property_amount is None


# ==================== round-trip: export a space, import into a fresh one ====================

@pytest.mark.django_db
def test_round_trip_export_then_import_preserves_hierarchy_and_substitutes(space_1, space_2, u1_s1):
    """Export a space with a 3-level food tree, substitutes, and a keyword tree; import into
    an empty space; assert structural equivalence (per the plan's stated verification)."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        veg = FoodFactory(space=space_1, name='Vegetable')
        root_veg = FoodFactory(space=space_1, name='Root Vegetable')
        carrot = FoodFactory(space=space_1, name='Carrot')
        root_veg.move(veg, 'first-child')
        carrot = Food.objects.get(id=carrot.id)
        carrot.move(Food.objects.get(id=root_veg.id), 'first-child')
        parsnip = FoodFactory(space=space_1, name='Parsnip')
        Food.objects.get(id=carrot.id).substitute.add(parsnip)

        cuisine = KeywordFactory(space=space_1, name='Cuisine')
        asian = KeywordFactory(space=space_1, name='Asian')
        asian.move(cuisine, 'first-child')

        export = build_portable_export(space_1)
        apply_portable_import(export, space_2, user=user)

        assert Food.objects.filter(space=space_2, name='Carrot').exists()
        imported_carrot = Food.objects.get(space=space_2, name='Carrot')
        imported_root_veg = Food.objects.get(space=space_2, name='Root Vegetable')
        imported_veg = Food.objects.get(space=space_2, name='Vegetable')
        assert imported_carrot.get_parent().id == imported_root_veg.id
        assert imported_root_veg.get_parent().id == imported_veg.id
        assert imported_veg.get_parent() is None
        assert Food.objects.get(space=space_2, name='Parsnip') in imported_carrot.substitute.all()

        imported_asian = Keyword.objects.get(space=space_2, name='Asian')
        imported_cuisine = Keyword.objects.get(space=space_2, name='Cuisine')
        assert imported_asian.get_parent().id == imported_cuisine.id

        # original space is untouched by the import into space_2
        assert Food.objects.filter(space=space_1).count() == 4
        assert Keyword.objects.filter(space=space_1).count() == 2


@pytest.mark.django_db
def test_reimporting_the_same_export_is_idempotent_fill_gaps(space_1, space_2, u1_s1):
    """Re-running the same import a second time under the default fill_gaps policy must not
    produce duplicate foods/keywords."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', description='root vegetable')
        KeywordFactory(space=space_1, name='Vegetable')
        export = build_portable_export(space_1)

        apply_portable_import(export, space_2, user=user)
        apply_portable_import(export, space_2, user=user)

        assert Food.objects.filter(space=space_2, name='Carrot').count() == 1
        assert Keyword.objects.filter(space=space_2, name='Vegetable').count() == 1


@pytest.mark.django_db
def test_apply_does_not_store_a_food_website_that_is_not_a_web_address(space_1):
    export = _envelope(foods=[_food_export('Carrot', url='javascript:alert(1)'), _food_export('Parsnip', url='https://example.com/parsnip')])

    with scopes_disabled():
        apply_portable_import(export, space_1)

        assert not Food.objects.get(space=space_1, name='Carrot').url
        assert Food.objects.get(space=space_1, name='Parsnip').url == 'https://example.com/parsnip'


@pytest.mark.django_db
def test_apply_overwrite_does_not_replace_a_food_website_with_one_that_is_not_a_web_address(space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', url='https://example.com/carrot')

        apply_portable_import(_envelope(foods=[_food_export('Carrot', url='javascript:alert(1)')]), space_1, merge_policy='overwrite')

        assert Food.objects.get(space=space_1, name='Carrot').url == 'https://example.com/carrot'


# ==================== books, keyword and category policies, validation ====================

@pytest.mark.django_db
def test_apply_without_a_user_creates_no_book_and_says_so(space_1):
    export = _envelope(books=[{'name': 'Baking', 'description': '', 'order': 0, 'entries': []}])

    with scopes_disabled():
        report = apply_portable_import(export, space_1)

        assert not RecipeBook.objects.filter(space=space_1, name='Baking').exists()
    assert report['books'] == {'created': 0, 'merged': 0}
    assert any("Book 'Baking'" in w and 'no importing user' in w for w in report['warnings'])


@pytest.mark.django_db
@pytest.mark.parametrize('merge_policy, own, blank_after, set_after', [
    ('skip', 'mine', '', 'mine'),
    ('fill_gaps', 'mine', 'imported', 'mine'),
    ('overwrite', 'mine', 'imported', 'imported'),
])
def test_apply_merges_the_description_of_an_existing_book_by_policy(merge_policy, own, blank_after, set_after, space_1, u1_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        RecipeBook.objects.create(space=space_1, name='Blank book', description='', created_by=user)
        RecipeBook.objects.create(space=space_1, name='Set book', description=own, created_by=user)
    export = _envelope(books=[
        {'name': 'Blank book', 'description': 'imported', 'order': 0, 'entries': []},
        {'name': 'Set book', 'description': 'imported', 'order': 0, 'entries': []},
    ])

    with scopes_disabled():
        report = apply_portable_import(export, space_1, merge_policy=merge_policy, user=user)

        assert RecipeBook.objects.get(space=space_1, name='Blank book').description == blank_after
        assert RecipeBook.objects.get(space=space_1, name='Set book').description == set_after
    assert report['books'] == {'created': 0, 'merged': 2}


@pytest.mark.django_db
def test_apply_creates_a_book_for_the_importing_user_with_its_order_and_description(space_1, u1_s1):
    user = auth.get_user(u1_s1)
    export = _envelope(books=[{'name': 'Fresh', 'description': 'about it', 'order': 7, 'entries': []}])

    with scopes_disabled():
        report = apply_portable_import(export, space_1, user=user)
        book = RecipeBook.objects.get(space=space_1, name='Fresh')

    assert (book.created_by_id, book.description, book.order) == (user.id, 'about it', 7)
    assert report['books'] == {'created': 1, 'merged': 0}


@pytest.mark.django_db
@pytest.mark.parametrize('merge_policy, blank_after, set_after', [
    ('skip', '', 'mine'),
    ('fill_gaps', 'imported', 'mine'),
    ('overwrite', 'imported', 'imported'),
])
def test_apply_merges_the_description_of_an_existing_keyword_by_policy(merge_policy, blank_after, set_after, space_1):
    with scopes_disabled():
        KeywordFactory(space=space_1, name='Blank kw', description='')
        KeywordFactory(space=space_1, name='Set kw', description='mine')
    export = _envelope(keywords=[_keyword_export('Blank kw', description='imported'), _keyword_export('Set kw', description='imported')])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy=merge_policy)

        assert Keyword.objects.get(space=space_1, name='Blank kw').description == blank_after
        assert Keyword.objects.get(space=space_1, name='Set kw').description == set_after


@pytest.mark.django_db
@pytest.mark.parametrize('merge_policy, expected', [('skip', None), ('fill_gaps', 'Produce'), ('overwrite', 'Produce')])
def test_apply_fills_the_supermarket_category_of_a_food_that_has_none_by_policy(merge_policy, expected, space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', supermarket_category=None)
    export = _envelope(foods=[_food_export('Carrot', supermarket_category='Produce')])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy=merge_policy)
        category = Food.objects.get(space=space_1, name='Carrot').supermarket_category

    assert (category.name if category else None) == expected


@pytest.mark.django_db
@pytest.mark.parametrize('merge_policy, expected', [('skip', 'Dairy'), ('fill_gaps', 'Dairy'), ('overwrite', 'Produce')])
def test_apply_keeps_or_replaces_the_supermarket_category_a_food_has_by_policy(merge_policy, expected, space_1):
    with scopes_disabled():
        FoodFactory(space=space_1, name='Carrot', supermarket_category=SupermarketCategory.objects.create(space=space_1, name='Dairy'))
    export = _envelope(foods=[_food_export('Carrot', supermarket_category='Produce')])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy=merge_policy)

        assert Food.objects.get(space=space_1, name='Carrot').supermarket_category.name == expected


@pytest.mark.django_db
def test_apply_gives_two_foods_with_the_same_property_one_shared_property_and_does_not_repeat_it_on_reimport(space_1):
    prop = {'property_type': 'kcal', 'amount': 52}
    export = _envelope(foods=[_food_export('Apple', properties=[prop]), _food_export('Pear', properties=[prop])])

    with scopes_disabled():
        apply_portable_import(export, space_1)
        apply_portable_import(export, space_1)

        assert PropertyType.objects.filter(space=space_1, name='kcal').count() == 1
        assert Property.objects.filter(space=space_1, property_type__name='kcal').count() == 1
        assert FoodProperty.objects.filter(food__space=space_1).count() == 2
        assert Food.objects.get(space=space_1, name='Apple').properties.get().property_amount == 52


# ==================== the API refuses what it cannot read ====================

IMPORT_URL = 'api_import_portable_data'


@pytest.mark.parametrize('export', [None, 'text', [], {}, {'tandoor_export_format': 'portable-data-v0', 'content': {}}])
def test_import_refuses_an_export_that_is_not_the_current_envelope(export, u1_s1):
    from django.urls import reverse

    r = u1_s1.post(reverse(IMPORT_URL), {'mode': 'analyze', 'export': export}, content_type='application/json')

    assert r.status_code == 400


def test_import_refuses_a_guest(g1_s1):
    from django.urls import reverse

    r = g1_s1.post(reverse(IMPORT_URL), {'mode': 'analyze', 'export': _envelope()}, content_type='application/json')

    assert r.status_code == 403


def test_import_apply_writes_into_the_space_of_the_caller_only(u1_s1, space_1, space_2):
    from django.urls import reverse

    r = u1_s1.post(reverse(IMPORT_URL), {'mode': 'apply', 'export': _envelope(foods=[_food_export('Carrot')])}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert Food.objects.filter(space=space_1, name='Carrot').exists()
        assert not Food.objects.filter(space=space_2, name='Carrot').exists()


@pytest.mark.django_db
@pytest.mark.parametrize('merge_policy', ['skip', 'fill_gaps', 'overwrite'])
def test_apply_leaves_a_book_of_another_user_with_the_same_name_alone(merge_policy, space_1, u1_s1, u2_s1):
    owner = auth.get_user(u1_s1)
    importer = auth.get_user(u2_s1)
    with scopes_disabled():
        theirs = RecipeBook.objects.create(space=space_1, name='Baking', description='', created_by=owner)
        recipe = RecipeFactory(space=space_1, name='Sourdough Bread')
    export = _envelope(books=[{'name': 'Baking', 'description': 'imported', 'order': 0, 'entries': ['Sourdough Bread']}])

    with scopes_disabled():
        report = apply_portable_import(export, space_1, merge_policy=merge_policy, user=importer)
        theirs.refresh_from_db()
        own = RecipeBook.objects.get(space=space_1, name='Baking', created_by=importer)

        assert theirs.description == ''
        assert not RecipeBookEntry.objects.filter(book=theirs).exists()
        assert own.id != theirs.id
        assert list(RecipeBookEntry.objects.filter(book=own).values_list('recipe_id', flat=True)) == [recipe.id]
    assert report['books'] == {'created': 1, 'merged': 0}


@pytest.mark.django_db
def test_apply_skip_does_not_attach_properties_substitutes_or_inherit_fields_to_an_existing_food(space_1):
    with scopes_disabled():
        carrot = FoodFactory(space=space_1, name='Carrot')
        FoodFactory(space=space_1, name='Celery')
        FoodInheritField.objects.get_or_create(field='ignore_shopping', defaults={'name': 'Ignore Shopping'})
    export = _envelope(foods=[_food_export(
        'Carrot', substitute=['Celery'], properties=[{'property_type': 'Fat', 'amount': 3}], inherit_fields=['ignore_shopping'])])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='skip')
        carrot.refresh_from_db()

        assert carrot.substitute.count() == 0
        assert FoodProperty.objects.filter(food=carrot).count() == 0
        assert carrot.inherit_fields.count() == 0
        assert not PropertyType.objects.filter(space=space_1, name='Fat').exists()


@pytest.mark.parametrize('policy', ['bogus', '', None, 5])
def test_import_apply_refuses_an_unknown_merge_policy(policy, u1_s1):
    from django.urls import reverse

    r = u1_s1.post(reverse(IMPORT_URL), {'mode': 'apply', 'export': _envelope(foods=[_food_export('Carrot')]), 'merge_policy': policy},
                   content_type='application/json')

    assert r.status_code == 400
    with scopes_disabled():
        assert not Food.objects.filter(name='Carrot').exists()


@pytest.mark.parametrize('field', ['ignore_shopping', 'substitute_siblings', 'substitute_children', 'description', 'url'])
def test_import_apply_of_a_food_with_a_null_in_a_required_field_is_not_a_500(field, u1_s1, space_1):
    from django.urls import reverse
    u1_s1.raise_request_exception = False

    r = u1_s1.post(reverse(IMPORT_URL), {'mode': 'apply', 'export': _envelope(foods=[_food_export('Carrot', **{field: None})])},
                   content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        assert getattr(Food.objects.get(space=space_1, name='Carrot'), field) is not None  # the model default took the place of the null


@pytest.mark.django_db
def test_apply_skip_adds_no_recipe_to_an_existing_book_of_the_user(space_1, u1_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        book = RecipeBook.objects.create(space=space_1, name='Weeknights', created_by=user)
        RecipeFactory(space=space_1, name='Soup')
    export = _envelope(books=[{'name': 'Weeknights', 'description': '', 'order': 0, 'entries': ['Soup']}])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='skip', user=user)

        assert not RecipeBookEntry.objects.filter(book=book).exists()


@pytest.mark.django_db
def test_apply_skip_still_fills_a_new_book_with_its_recipes(space_1, u1_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        RecipeFactory(space=space_1, name='Soup')
    export = _envelope(books=[{'name': 'Weeknights', 'description': '', 'order': 0, 'entries': ['Soup']}])

    with scopes_disabled():
        apply_portable_import(export, space_1, merge_policy='skip', user=user)

        assert RecipeBookEntry.objects.filter(book__name='Weeknights', recipe__name='Soup').count() == 1


@pytest.mark.parametrize('merge_policy', ['fill_gaps', 'overwrite', 'skip'])
def test_import_never_touches_another_space_when_the_names_collide(merge_policy, u1_s1, space_1, space_2):
    from django.urls import reverse
    with scopes_disabled():
        theirs = Food.objects.create(name='Carrot', description='theirs', space=space_2)
        their_keyword = Keyword.objects.create(name='Quick', description='theirs', space=space_2)
        their_book = RecipeBook.objects.create(space=space_2, name='Weeknights', description='theirs', created_by=auth.get_user(u1_s1))
        their_soup = RecipeFactory(space=space_2, name='Soup')
    export = _envelope(
        foods=[_food_export('Carrot', description='mine')],
        keywords=[_keyword_export('Quick', description='mine')],
        books=[{'name': 'Weeknights', 'description': 'mine', 'order': 0, 'entries': ['Soup']}],
    )

    r = u1_s1.post(reverse(IMPORT_URL), {'mode': 'apply', 'export': export, 'merge_policy': merge_policy}, content_type='application/json')

    assert r.status_code == 200
    with scopes_disabled():
        for obj in (theirs, their_keyword, their_book):
            obj.refresh_from_db()
        assert (theirs.description, their_keyword.description, their_book.description) == ('theirs', 'theirs', 'theirs')
        assert not RecipeBookEntry.objects.filter(book=their_book, recipe=their_soup).exists()
        assert Food.objects.filter(name='Carrot').count() == 2 and Food.objects.filter(space=space_1, name='Carrot').exists()
