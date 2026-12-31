"""The batch edit helpers write ids straight into a join table. They must never link rows that
aren't visible in the current space, whatever the caller passes in."""
import pytest
from django.contrib import auth
from django_scopes import ScopeError, scope, scopes_disabled

from cookbook.helper.batch_edit_helper import add_to_relation, invalid_id_response, remove_all_from_relation, remove_from_relation, set_relation, users_in_space
from cookbook.models import Food
from cookbook.tests.factories import FoodFactory

THROUGH = Food.substitute.through


def _links(food):
    with scopes_disabled():
        return set(THROUGH.objects.filter(from_food_id=food.id).values_list('to_food_id', flat=True))


@pytest.fixture
def foods(space_1, space_2):
    with scopes_disabled():
        return {'base': FoodFactory(space=space_1), 'own': FoodFactory(space=space_1), 'foreign': FoodFactory(space=space_2)}


@pytest.mark.django_db
def test_add_to_relation_skips_related_ids_from_another_space(space_1, foods):
    with scope(space=space_1):
        add_to_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id, foods['foreign'].id])

    assert _links(foods['base']) == {foods['own'].id}


@pytest.mark.django_db
def test_add_to_relation_skips_base_ids_from_another_space(space_1, foods):
    with scope(space=space_1):
        add_to_relation(THROUGH, 'from_food_id', [foods['base'].id, foods['foreign'].id], 'to_food_id', [foods['own'].id])

    assert _links(foods['base']) == {foods['own'].id}
    assert _links(foods['foreign']) == set()


@pytest.mark.django_db
def test_set_relation_skips_related_ids_from_another_space(space_1, foods):
    with scope(space=space_1):
        set_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id, foods['foreign'].id])

    assert _links(foods['base']) == {foods['own'].id}


@pytest.mark.django_db
def test_add_to_relation_without_an_active_scope_fails_loudly(foods):
    with pytest.raises(ScopeError):
        add_to_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id])


@pytest.mark.django_db
def test_set_relation_with_only_foreign_ids_keeps_existing_links(space_1, foods):
    with scope(space=space_1):
        add_to_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id])

        set_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['foreign'].id])

    assert _links(foods['base']) == {foods['own'].id}


def _link(from_food, to_food):
    with scopes_disabled():
        THROUGH.objects.create(from_food_id=from_food.id, to_food_id=to_food.id)


@pytest.fixture
def spare(space_1):
    with scopes_disabled():
        return FoodFactory(space=space_1)


@pytest.mark.django_db
def test_remove_from_relation_removes_only_the_named_links(space_1, foods, spare):
    _link(foods['base'], foods['own'])
    _link(foods['base'], spare)

    with scope(space=space_1):
        remove_from_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id])

    assert _links(foods['base']) == {spare.id}


@pytest.mark.django_db
def test_remove_from_relation_leaves_the_links_of_a_base_from_another_space(space_1, foods):
    _link(foods['foreign'], foods['own'])

    with scope(space=space_1):
        remove_from_relation(THROUGH, 'from_food_id', [foods['foreign'].id], 'to_food_id', [foods['own'].id])

    assert _links(foods['foreign']) == {foods['own'].id}


@pytest.mark.django_db
def test_remove_all_from_relation_removes_every_link_of_the_given_bases_only(space_1, foods, spare):
    _link(foods['base'], foods['own'])
    _link(foods['base'], spare)
    _link(spare, foods['own'])

    with scope(space=space_1):
        remove_all_from_relation(THROUGH, 'from_food_id', [foods['base'].id])

    assert _links(foods['base']) == set()
    assert _links(spare) == {foods['own'].id}


@pytest.mark.django_db
def test_remove_all_from_relation_leaves_the_links_of_a_base_from_another_space(space_1, foods):
    _link(foods['foreign'], foods['own'])

    with scope(space=space_1):
        remove_all_from_relation(THROUGH, 'from_food_id', [foods['foreign'].id])

    assert _links(foods['foreign']) == {foods['own'].id}


@pytest.mark.django_db
def test_set_relation_replaces_the_existing_links(space_1, foods, spare):
    _link(foods['base'], foods['own'])

    with scope(space=space_1):
        set_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [spare.id])

    assert _links(foods['base']) == {spare.id}


@pytest.mark.django_db
def test_set_relation_replaces_the_links_of_every_given_base_and_no_other(space_1, foods, spare):
    with scopes_disabled():
        other = FoodFactory(space=space_1)
    _link(foods['base'], foods['own'])
    _link(spare, foods['own'])
    _link(other, foods['own'])

    with scope(space=space_1):
        set_relation(THROUGH, 'from_food_id', [foods['base'].id, spare.id], 'to_food_id', [other.id])

    assert _links(foods['base']) == {other.id}
    assert _links(spare) == {other.id}
    assert _links(other) == {foods['own'].id}


@pytest.mark.django_db
def test_set_relation_with_no_related_ids_keeps_the_existing_links(space_1, foods):
    _link(foods['base'], foods['own'])

    with scope(space=space_1):
        set_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [])

    assert _links(foods['base']) == {foods['own'].id}


@pytest.mark.django_db
def test_users_in_space_returns_only_the_members_of_that_space(space_1, space_2, u1_s1, u2_s1, u1_s2):
    first, second, outsider = (auth.get_user(c).id for c in (u1_s1, u2_s1, u1_s2))
    asked = [first, second, outsider, 0]

    assert sorted(users_in_space(space_1, asked)) == sorted([first, second])
    assert users_in_space(space_2, asked) == [outsider]


@pytest.mark.django_db
def test_users_in_space_with_no_ids_returns_nothing(space_1):
    assert users_in_space(space_1, []) == []


def test_invalid_id_response_is_a_400_naming_the_field_and_the_id():
    response = invalid_id_response('category', 42)

    assert response.status_code == 400
    assert list(response.data) == ['category']
    assert '42' in response.data['category'][0]


@pytest.mark.django_db
def test_set_relation_that_fails_while_linking_keeps_the_links_it_had(space_1, foods):
    from unittest.mock import patch
    with scope(space=space_1):
        add_to_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id])

        with patch('cookbook.helper.batch_edit_helper._link', side_effect=RuntimeError('went wrong')):
            with pytest.raises(RuntimeError):
                set_relation(THROUGH, 'from_food_id', [foods['base'].id], 'to_food_id', [foods['own'].id])

    assert _links(foods['base']) == {foods['own'].id}
