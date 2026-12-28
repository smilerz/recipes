from django.contrib import auth
from django.contrib.auth.models import AnonymousUser
from django.templatetags.static import static
from django.test import RequestFactory
from django_scopes import scopes_disabled

from cookbook.models import Space, UserPreference
from cookbook.templatetags.theming_tags import get_theming_values

# TODO add file tests (a logo or theme file of the user or the space)

DEFAULTS = {
    'theme': static('themes/tandoor.min.css'),
    'nav_bg_color': '#ddbf86',
    'nav_text_class': 'navbar-light',
    'nav_logo': static('assets/brand_logo.png'),
    'sticky_nav': 'position: sticky; top: 0; left: 0; z-index: 1000;',
    'app_name': 'Tandoor Recipes',
}


def _request(client=None, space=None):
    request = RequestFactory()
    request.user = auth.get_user(client) if client is not None else AnonymousUser()
    if space is not None:
        request.space = space
    return request


def _values(request, *keys):
    values = get_theming_values(request)
    return {key: values[key] for key in keys}


def test_the_defaults_apply_without_setting_anything(space_1, u1_s1):
    # the user preference is created with these defaults
    assert _values(_request(u1_s1, space_1), *DEFAULTS) == DEFAULTS


def test_an_anonymous_visitor_without_a_space_gets_the_defaults():
    assert _values(_request(), *DEFAULTS) == DEFAULTS


def test_the_user_values_apply_if_only_those_are_present(space_1, u1_s1):
    with scopes_disabled():
        up = UserPreference.objects.filter(user=auth.get_user(u1_s1)).first()
        up.theme = UserPreference.TANDOOR_DARK
        up.nav_bg_color = '#ffffff'
        up.nav_sticky = False
        up.save()

    assert _values(_request(u1_s1, space_1), *DEFAULTS) == {
        **DEFAULTS, 'theme': static('themes/tandoor_dark.min.css'), 'nav_bg_color': '#ffffff', 'sticky_nav': '',
    }


def test_the_space_values_win_over_the_user_values(space_1, u1_s1):
    with scopes_disabled():
        up = UserPreference.objects.filter(user=auth.get_user(u1_s1)).first()
        up.theme = UserPreference.TANDOOR_DARK
        up.nav_bg_color = '#ffffff'
        up.save()
    space_1.space_theme = Space.TANDOOR
    space_1.nav_bg_color = '#000000'
    space_1.app_name = 'test_app_name'
    space_1.save()

    assert _values(_request(u1_s1, space_1), *DEFAULTS) == {
        **DEFAULTS, 'theme': static('themes/tandoor.min.css'), 'nav_bg_color': '#000000', 'app_name': 'test_app_name',
    }


def test_the_user_values_apply_when_the_user_has_no_space(space_1, u1_s1):
    with scopes_disabled():
        up = UserPreference.objects.filter(user=auth.get_user(u1_s1)).first()
        up.nav_bg_color = '#ffffff'
        up.save()
    auth.get_user(u1_s1).userspace_set.all().delete()

    values = _values(_request(u1_s1), 'nav_bg_color', 'nav_text_class', 'nav_logo')

    assert values == {'nav_bg_color': '#ffffff', 'nav_text_class': 'navbar-light', 'nav_logo': static('assets/brand_logo.png')}
