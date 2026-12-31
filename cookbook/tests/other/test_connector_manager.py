import uuid
from unittest.mock import Mock, patch

import pytest
from django.contrib import auth
from django_scopes import scope

from cookbook.connectors.connector import Connector, ShoppingListEntryDTO
from cookbook.connectors.connector_manager import ActionType, ConnectorManager, run_connectors
from cookbook.helper.shopping_helper import RecipeShoppingEditor
from cookbook.models import Food, Ingredient, Recipe, ShoppingListEntry, Step, Unit


@pytest.fixture()
def obj_1(space_1, u1_s1):
    e = ShoppingListEntry.objects.create(created_by=auth.get_user(u1_s1), food=Food.objects.get_or_create(name='test 1', space=space_1)[0], space=space_1)
    return e


@pytest.fixture()
def recipe_with_ingredients(space_1, u1_s1):
    user = auth.get_user(u1_s1)
    recipe = Recipe.objects.create(
        name='connector test recipe', servings=2, created_by=user, space=space_1, internal=True,
    )
    step = Step.objects.create(name='step 1', instruction='do stuff', space=space_1)
    recipe.steps.add(step)
    for i in range(3):
        food = Food.objects.create(name=f'food_{uuid.uuid4().hex[:8]}', space=space_1)
        unit = Unit.objects.create(name=f'unit_{uuid.uuid4().hex[:8]}', space=space_1)
        step.ingredients.add(
            Ingredient.objects.create(amount=1, food=food, unit=unit, space=space_1)
        )
    return recipe


@pytest.mark.asyncio
@pytest.mark.parametrize('action, called', [
    (ActionType.CREATED, 'on_shopping_list_entry_created'),
    (ActionType.UPDATED, 'on_shopping_list_entry_updated'),
    (ActionType.DELETED, 'on_shopping_list_entry_deleted'),
])
async def test_run_connectors(action, called, space_1, u1_s1, obj_1) -> None:
    expected_dto = ShoppingListEntryDTO.try_create_from_entry(obj_1)
    connector_mock = Mock(spec=Connector)

    await run_connectors([connector_mock], obj_1, action)

    for name in ('on_shopping_list_entry_created', 'on_shopping_list_entry_updated', 'on_shopping_list_entry_deleted'):
        if name != called:
            assert not getattr(connector_mock, name).called
    getattr(connector_mock, called).assert_called_once_with(expected_dto)


def _manager_without_a_worker(queue_size=10):
    """The manager as a signal finds it, without the singleton and without its worker thread."""
    import logging
    import queue
    manager = ConnectorManager.__new__(ConnectorManager)
    manager._queue = queue.Queue(maxsize=queue_size)
    manager._logger = Mock(spec=logging.Logger)
    return manager


def test_a_signal_call_is_turned_into_the_matching_action(space_1, u1_s1, obj_1) -> None:
    manager = _manager_without_a_worker()
    manager._add_work = Mock()

    manager(obj_1, created=True)
    manager(obj_1, created=False)
    manager(obj_1, origin=object())
    manager(obj_1)

    assert [c.args for c in manager._add_work.call_args_list] == [(ActionType.CREATED, obj_1), (ActionType.UPDATED, obj_1), (ActionType.DELETED, obj_1)]


def test_a_full_queue_drops_the_new_work_and_logs_it(space_1, u1_s1, obj_1) -> None:
    manager = _manager_without_a_worker(queue_size=1)

    manager._add_work(ActionType.CREATED, obj_1)
    manager._add_work(ActionType.UPDATED, obj_1)

    assert manager._queue.qsize() == 1
    assert manager._queue.get_nowait().actionType == ActionType.CREATED
    manager._logger.info.assert_called_once()
    assert 'queue was full' in manager._logger.info.call_args.args[0]


def test_work_for_an_object_the_manager_does_not_listen_to_is_ignored(space_1, u1_s1) -> None:
    manager = _manager_without_a_worker()
    unit = Unit.objects.create(name='not listened to', space=space_1)  # has a space, but is not one of the classes the manager listens to

    manager._add_work(ActionType.CREATED, unit)

    assert manager._queue.qsize() == 0


@patch.object(ConnectorManager, 'add_work')
def test_add_ingredients_triggers_connector(mock_add_work, space_1, u1_s1, recipe_with_ingredients):
    """RecipeShoppingEditor.create() must call ConnectorManager.add_work after bulk_create."""
    user = auth.get_user(u1_s1)
    with scope(space=space_1):
        editor = RecipeShoppingEditor(user, space_1)
        editor.create(recipe=recipe_with_ingredients, servings=2)

    mock_add_work.assert_called_once()
    call_args = mock_add_work.call_args
    assert call_args[0][0] == ActionType.CREATED
    created_entries = call_args[0][1:]
    assert len(created_entries) == 3
    assert all(isinstance(e, ShoppingListEntry) for e in created_entries)


def test_a_call_to_home_assistant_has_a_timeout():
    import asyncio
    from types import SimpleNamespace
    from unittest.mock import MagicMock, patch

    from aiohttp import ClientTimeout

    from cookbook.connectors.homeassistant import HomeAssistant

    config = SimpleNamespace(token='t', url='http://ha.example/', todo_entity='todo.x', name='ha')
    response = MagicMock()
    response.json = MagicMock(return_value=asyncio.sleep(0, result={}))
    context = MagicMock()
    context.__aenter__.return_value = response
    context.__aexit__.return_value = False

    with patch('cookbook.connectors.homeassistant.request', return_value=context) as call:
        asyncio.run(HomeAssistant(config).homeassistant_api_call('POST', 'api/x', {}))

    timeout = call.call_args.kwargs.get('timeout')
    assert isinstance(timeout, ClientTimeout) and timeout.total
