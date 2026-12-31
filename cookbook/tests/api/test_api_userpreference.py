import json

import pytest
from django.contrib import auth
from django.urls import reverse
from django_scopes import scope, scopes_disabled

from cookbook.models import Food, UserPreference

LIST_URL = 'api:userpreference-list'
DETAIL_URL = 'api:userpreference-detail'


def test_add(u1_s1, u2_s1):
    r = u1_s1.post(reverse(LIST_URL))
    assert r.status_code == 405

    with scopes_disabled():
        UserPreference.objects.filter(user=auth.get_user(u1_s1)).delete()

    r = u2_s1.post(reverse(LIST_URL), {'user': auth.get_user(u1_s1).id}, content_type='application/json')
    assert r.status_code == 405

    r = u1_s1.post(reverse(LIST_URL), {'user': auth.get_user(u1_s1).id}, content_type='application/json')
    assert r.status_code == 405
    with scopes_disabled():
        assert not UserPreference.objects.filter(user=auth.get_user(u1_s1)).exists()


def test_preference_list(u1_s1, u2_s1, u1_s2):
    # users can only see own preference in list
    r = u1_s1.get(reverse(LIST_URL))
    assert r.status_code == 200
    response = json.loads(r.content)
    assert len(response) == 1
    assert response[0]['user']['id'] == auth.get_user(u1_s1).id


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 404],
    ['u1_s1', 200],
    ['a1_s1', 404],
])
def test_preference_retrieve(arg, request, u1_s1):
    c = request.getfixturevalue(arg[0])

    r = c.get(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
    )
    assert r.status_code == arg[1]
    if arg[1] == 200:
        assert json.loads(r.content)['user']['id'] == auth.get_user(u1_s1).id


def test_preference_update(u1_s1, u2_s1):
    # can update users preference
    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u1_s1).id}
        ),
        {'user': auth.get_user(u1_s1).id, 'theme': UserPreference.DARKLY},
        content_type='application/json'
    )
    response = json.loads(r.content)
    assert r.status_code == 200
    assert response['theme'] == UserPreference.DARKLY

    # can't set another users non-existent pref
    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u2_s1).id}
        ),
        {'user': auth.get_user(u1_s1).id, 'theme': UserPreference.DARKLY},
        content_type='application/json'
    )
    assert r.status_code == 404

    # can't set another users existent pref
    with scopes_disabled():
        UserPreference.objects.filter(user=auth.get_user(u2_s1)).delete()

    r = u1_s1.patch(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u2_s1).id}
        ),
        {'user': auth.get_user(u1_s1).id, 'theme': UserPreference.FLATLY},
        content_type='application/json'
    )
    assert r.status_code == 404
    with scopes_disabled():
        assert not UserPreference.objects.filter(user=auth.get_user(u2_s1)).exists()


@pytest.mark.parametrize("theme", [
    UserPreference.CERULEAN,
    UserPreference.SLATE,
    UserPreference.FLATLY,
    UserPreference.DARKLY,
    UserPreference.TANDOOR,
    UserPreference.TANDOOR_DARK,
])
def test_preference_update_theme_choices(theme, u1_s1):
    # the Bootswatch-derived themes (and the Tandoor defaults) are valid choices;
    # FLATLY/DARKLY are the enum values reused for the "Flat"/"Midnight" display themes
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'user': auth.get_user(u1_s1).id, 'theme': theme},
        content_type='application/json'
    )
    assert r.status_code == 200
    assert json.loads(r.content)['theme'] == theme


def test_preference_update_theme_invalid_rejected(u1_s1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'user': auth.get_user(u1_s1).id, 'theme': 'NOT_A_THEME'},
        content_type='application/json'
    )
    assert r.status_code == 400
    assert list(json.loads(r.content)) == ['theme']
    with scopes_disabled():
        assert UserPreference.objects.get(user=auth.get_user(u1_s1)).theme != 'NOT_A_THEME'


def test_preference_update_nav_bg_color_empty_accepted(u1_s1):
    # nav_bg_color uses blank=True so the "Reset" button can clear it (empty = follow
    # theme). Without allow_blank this PATCH would 400 — guards the Reset write-path.
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'user': auth.get_user(u1_s1).id, 'nav_bg_color': ''},
        content_type='application/json'
    )
    assert r.status_code == 200
    assert json.loads(r.content)['nav_bg_color'] == ''


def test_preference_delete(u1_s1, u2_s1):
    # can't delete other preference
    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u2_s1).id}
        )
    )
    assert r.status_code == 405

    # can't delete own preference
    r = u1_s1.delete(
        reverse(
            DETAIL_URL,
            args={auth.get_user(u1_s1).id}
        )
    )
    assert r.status_code == 405
    with scopes_disabled():
        assert UserPreference.objects.filter(user__in=[auth.get_user(u1_s1), auth.get_user(u2_s1)]).count() == 2


def test_default_inherit_fields(u1_s1, u1_s2, space_1, space_2):
    food_inherit_fields = Food.inheritable_fields
    assert len([x.field for x in food_inherit_fields]) > 0

    # by default space food will not inherit any fields, so all of them will be ignored
    assert space_1.food_inherit.all().count() == 0
    r = u1_s1.get(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
    )

    # inherit all possible fields
    with scope(space=space_1):
        space_1.food_inherit.add(*Food.inheritable_fields.values_list('id', flat=True))

    assert space_1.food_inherit.all().count() == Food.inheritable_fields.count() > 0
    # now by default, food is inheriting all of the possible fields
    r = u1_s1.get(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
    )
    assert len([x['field'] for x in json.loads(r.content)['food_inherit_default']]) == space_1.food_inherit.all().count()

    # other spaces and users in those spaces not effected
    r = u1_s2.get(
        reverse(DETAIL_URL, args={auth.get_user(u1_s2).id}),
    )
    assert space_2.food_inherit.all().count() == 0 == len([x['field'] for x in json.loads(r.content)['food_inherit_default']])


def test_sections_default_populated(u1_s1):
    """Default is empty list — frontend provides its own defaults when stored value is empty."""
    r = u1_s1.get(reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}))
    assert r.status_code == 200
    sections = json.loads(r.content)['start_page_sections']
    assert isinstance(sections, list)
    assert len(sections) == 0


def test_sections_round_trip(u1_s1):
    custom = [
        {"mode": "recent", "enabled": True, "min_recipes": 5},
        {"mode": "random", "enabled": False},
        {"mode": "books", "enabled": True},
        {"mode": "saved_search", "enabled": True},
    ]
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'start_page_sections': custom},
        content_type='application/json'
    )
    assert r.status_code == 200

    r = u1_s1.get(reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}))
    sections = json.loads(r.content)['start_page_sections']
    assert len(sections) == 4
    assert sections[0]['mode'] == 'recent'
    assert sections[0]['min_recipes'] == 5
    assert sections[1]['enabled'] is False
    assert sections[2]['mode'] == 'books'
    assert sections[3]['mode'] == 'saved_search'


def test_sections_empty_list_accepted(u1_s1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'start_page_sections': []},
        content_type='application/json'
    )
    assert r.status_code == 200
    assert json.loads(r.content)['start_page_sections'] == []


# D09: sample sections carry an optional per-section `randomize` flag (default on client-side).
def test_sections_randomize_accepted(u1_s1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'start_page_sections': [{"mode": "rating", "enabled": True, "randomize": False}]},
        content_type='application/json'
    )
    assert r.status_code == 200
    assert json.loads(r.content)['start_page_sections'][0]['randomize'] is False


def test_sections_filter_id_valid(u1_s1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'start_page_sections': [{"mode": "books", "enabled": True, "filter_id": 5}]},
        content_type='application/json'
    )
    assert r.status_code == 200
    sections = json.loads(r.content)['start_page_sections']
    assert sections[0]['filter_id'] == 5


VALID_SECTIONS = [{"mode": "recent", "enabled": True}]
REFUSED_SECTIONS = {
    'unknown mode': ([{"mode": "nonsense", "enabled": True}], 'Invalid mode: nonsense'),
    'more than 20 entries': ([{"mode": "random", "enabled": True}] * 21, 'Max 20 sections'),
    'no enabled': ([{"mode": "recent"}], 'mode and enabled are required'),
    'no mode': ([{"enabled": True}], 'mode and enabled are required'),
    'enabled is not a boolean': ([{"mode": "recent", "enabled": "yes"}], 'enabled must be boolean'),
    'randomize is not a boolean': ([{"mode": "rating", "enabled": True, "randomize": "yes"}], 'randomize must be boolean'),
    'negative min_recipes': ([{"mode": "recent", "enabled": True, "min_recipes": -1}], 'min_recipes must be a non-negative integer'),
    'min_recipes is text': ([{"mode": "recent", "enabled": True, "min_recipes": "ten"}], 'min_recipes must be a non-negative integer'),
    'unknown key': ([{"mode": "recent", "enabled": True, "color": "blue"}], 'Unknown keys'),
    'filter_id zero': ([{"mode": "books", "enabled": True, "filter_id": 0}], 'filter_id must be a positive integer'),
    'negative filter_id': ([{"mode": "books", "enabled": True, "filter_id": -1}], 'filter_id must be a positive integer'),
    'filter_id is text': ([{"mode": "books", "enabled": True, "filter_id": "abc"}], 'filter_id must be a positive integer'),
}


@pytest.mark.parametrize('sections, message', REFUSED_SECTIONS.values(), ids=list(REFUSED_SECTIONS))
def test_sections_that_do_not_follow_the_rules_are_refused_and_the_stored_ones_stay(u1_s1, sections, message):
    url = reverse(DETAIL_URL, args=[auth.get_user(u1_s1).id])
    assert u1_s1.patch(url, {'start_page_sections': VALID_SECTIONS}, content_type='application/json').status_code == 200

    r = u1_s1.patch(url, {'start_page_sections': sections}, content_type='application/json')

    assert r.status_code == 400
    errors = json.loads(r.content)
    assert list(errors) == ['start_page_sections']
    assert message in errors['start_page_sections'][0]
    assert json.loads(u1_s1.get(url).content)['start_page_sections'] == VALID_SECTIONS


def test_a_search_preference_is_created_when_the_default_search_fields_are_missing(u1_s1):
    from cookbook.models import SearchFields, SearchPreference
    with scopes_disabled():
        user = auth.get_user(u1_s1)
        SearchPreference.objects.filter(user=user).delete()
        SearchFields.objects.filter(name='Name').delete()

        created = SearchPreference.objects.create(user=user)

        assert SearchPreference.objects.filter(pk=created.pk).exists()


@pytest.mark.parametrize('extra', [{'min_recipes': True}, {'min_recipes': False}, {'filter_id': True}])
def test_a_start_page_section_number_that_is_a_boolean_is_refused(extra, u1_s1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args={auth.get_user(u1_s1).id}),
        {'start_page_sections': [{'mode': 'recent', 'enabled': True, **extra}]},
        content_type='application/json'
    )

    assert r.status_code == 400


def test_server_settings_do_not_tell_an_anonymous_visitor_the_debug_flag_or_the_version(a_u, u1_s1, monkeypatch):
    monkeypatch.setattr('cookbook.views.api.settings.DEBUG', True)  # the view reads the recipes.settings module, not django.conf
    monkeypatch.setattr('cookbook.views.api.TANDOOR_VERSION', '9.9.9')

    anonymous = json.loads(a_u.get(reverse('api:server-settings-current')).content)
    signed_in = json.loads(u1_s1.get(reverse('api:server-settings-current')).content)

    assert anonymous['debug'] is False and not anonymous['version']
    assert signed_in['debug'] is True and signed_in['version'] == '9.9.9'
