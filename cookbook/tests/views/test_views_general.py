import json

import pytest
from django.urls import reverse


@pytest.mark.parametrize("fixture", ['a_u', 'g1_s1', 'u1_s1', 'a1_s1'])
def test_the_system_page_sends_everybody_but_a_superuser_to_the_index(fixture, request, ext_recipe_1_s1):
    response = request.getfixturevalue(fixture).get(reverse('view_system'))
    assert response.status_code == 302
    assert response['Location'] == reverse('index')


def test_the_system_page_opens_for_a_superuser(s1_s1, ext_recipe_1_s1):
    assert s1_s1.get(reverse('view_system')).status_code == 200


@pytest.mark.parametrize("fixture", ['a_u', 'g1_s1', 'u1_s1', 'a1_s1'])
def test_the_setup_page_is_only_for_the_first_user_and_sends_everybody_else_to_the_login_page(fixture, request, ext_recipe_1_s1):
    response = request.getfixturevalue(fixture).get(reverse('view_setup'))
    assert response.status_code == 302
    assert response['Location'] == reverse('account_login')


@pytest.mark.parametrize("fixture", ['a_u', 'g1_s1', 'u1_s1', 'a1_s1'])
def test_markdown_doc(fixture, request, ext_recipe_1_s1):
    assert request.getfixturevalue(fixture).get(reverse('docs_markdown')).status_code == 200


@pytest.mark.parametrize("fixture", ['g1_s1', 'u1_s1', 'a1_s1'])
@pytest.mark.parametrize("url_name", ['docs_api', 'docs_swagger'])
def test_the_api_docs_open_for_every_user_that_is_logged_in(url_name, fixture, request, ext_recipe_1_s1):
    assert request.getfixturevalue(fixture).get(reverse(url_name)).status_code == 200


@pytest.mark.parametrize("url_name", ['docs_api', 'docs_swagger'])
def test_docs_send_a_visitor_to_the_login_page_and_back(url_name, a_u):
    url = reverse(url_name)
    response = a_u.get(url)
    assert response.status_code == 302
    assert response['Location'] == reverse('account_login') + '?next=' + url


# The views that are for users only (export file, telegram bot, sync) send everybody else to the no permission page.
def test_the_no_permission_page_sends_a_visitor_to_the_login_page(a_u):
    response = a_u.get(reverse('view_no_perm'))
    assert response.status_code == 302
    assert response['Location'] == reverse('account_login') + '?next=/search/'


def test_the_no_permission_page_tells_a_logged_in_user_that_they_may_not_see_the_page(g1_s1):
    assert g1_s1.get(reverse('view_no_perm')).status_code == 200


@pytest.mark.parametrize("fixture", ['a_u', 'g1_s1'])
def test_a_view_for_users_only_sends_others_to_the_no_permission_page(fixture, request):
    response = request.getfixturevalue(fixture).get(reverse('view_export_file', args=[1]))
    assert response.status_code == 302
    assert response['Location'].startswith(reverse('view_no_perm'))


def _telegram_bot(space, owner_client, chat_id=''):
    from django.contrib import auth
    from django_scopes import scopes_disabled

    from cookbook.models import TelegramBot
    with scopes_disabled():
        return TelegramBot.objects.create(token='secret-bot-token', created_by=auth.get_user(owner_client), space=space, chat_id=chat_id)


def _telegram_answer():
    from unittest import mock
    answer = mock.Mock()
    answer.content = b'{"ok": true}'
    return mock.patch('cookbook.views.telegram.safe_request', return_value=answer)


@pytest.mark.parametrize("name", ['telegram_setup', 'telegram_remove'])
def test_telegram_bot_is_not_set_up_or_removed_by_another_user(name, u1_s1, u2_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer() as safe_request:
        r = u2_s1.post(reverse(name, args=[bot.pk]))

    assert r.status_code == 404
    assert 'hook' not in r.content.decode()
    safe_request.assert_not_called()


def _assert_the_bot_was_set_up_or_removed(name, bot, safe_request, response):
    """setup registers the hook address of this bot with Telegram and reads the webhook back; remove deletes it and reads it back."""
    calls = [c.args for c in safe_request.call_args_list]
    answer = json.loads(response.content)
    if name == 'telegram_setup':
        assert [c[0] for c in calls] == ['GET', 'GET']
        assert calls[0][1].startswith(f'https://api.telegram.org/bot{bot.token}/setWebhook?url=')
        assert calls[0][1].endswith(f'/telegram/hook/{bot.webhook_token}/')
        assert calls[1][1] == f'https://api.telegram.org/bot{bot.token}/getWebhookInfo'
        assert answer['hook_url'].endswith(f'/telegram/hook/{bot.webhook_token}/')
        assert answer['create_response'] == {'ok': True}
    else:
        assert [c[1] for c in calls] == [f'https://api.telegram.org/bot{bot.token}/deleteWebhook', f'https://api.telegram.org/bot{bot.token}/getWebhookInfo']
        assert answer['remove_response'] == {'ok': True}
    assert answer['info_response'] == {'ok': True}


@pytest.mark.parametrize("name", ['telegram_setup', 'telegram_remove'])
def test_telegram_bot_is_set_up_and_removed_by_its_creator(name, u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer() as safe_request:
        r = u1_s1.post(reverse(name, args=[bot.pk]))

    assert r.status_code == 200
    _assert_the_bot_was_set_up_or_removed(name, bot, safe_request, r)


@pytest.mark.parametrize("name", ['telegram_setup', 'telegram_remove'])
def test_telegram_bot_is_set_up_and_removed_by_a_space_admin(name, u1_s1, a1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer() as safe_request:
        r = a1_s1.post(reverse(name, args=[bot.pk]))

    assert r.status_code == 200
    _assert_the_bot_was_set_up_or_removed(name, bot, safe_request, r)


@pytest.mark.parametrize("name", ['telegram_setup', 'telegram_remove'])
def test_telegram_bot_of_another_space_is_not_set_up_or_removed(name, u1_s1, a1_s2, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer() as safe_request:
        r = a1_s2.post(reverse(name, args=[bot.pk]))

    assert r.status_code == 404
    safe_request.assert_not_called()


def _telegram_post(client, bot, text):
    return client.post(reverse('telegram_hook', args=[bot.webhook_token]), json.dumps({'message': {'chat': {'id': 123}, 'text': text}}), content_type='application/json')


def _telegram_bot_entries(space):
    from django_scopes import scopes_disabled

    from cookbook.models import ShoppingListEntry
    with scopes_disabled():
        return ShoppingListEntry.objects.filter(space=space).count()


def _telegram_bot_now(bot):
    from django_scopes import scopes_disabled

    from cookbook.models import TelegramBot
    with scopes_disabled():
        return TelegramBot.objects.get(pk=bot.pk)


def test_a_message_from_a_claimed_chat_is_added_to_the_shopping_list(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1, chat_id='123')

    _telegram_post(u1_s1, bot, '2 apples')

    from django_scopes import scopes_disabled

    from cookbook.models import ShoppingListEntry
    with scopes_disabled():
        assert ShoppingListEntry.objects.filter(space=space_1, created_by=bot.created_by).count() == 1


def test_setup_gives_the_one_time_code_of_a_bot_that_has_no_chat_yet(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer():
        r = u1_s1.post(reverse('telegram_setup', args=[bot.pk]))

    code = json.loads(r.content)['setup_code']
    assert len(code) >= 8
    assert _telegram_bot_now(bot).setup_code == code


def test_setup_gives_a_new_code_each_time(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer():
        first = json.loads(u1_s1.post(reverse('telegram_setup', args=[bot.pk])).content)['setup_code']
        second = json.loads(u1_s1.post(reverse('telegram_setup', args=[bot.pk])).content)['setup_code']

    assert first != second
    assert _telegram_bot_now(bot).setup_code == second


def test_setup_gives_no_code_to_a_bot_that_already_has_a_chat(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1, chat_id='123')

    with _telegram_answer():
        r = u1_s1.post(reverse('telegram_setup', args=[bot.pk]))

    assert 'setup_code' not in json.loads(r.content)
    assert _telegram_bot_now(bot).setup_code == ''


@pytest.mark.parametrize("form", ['{code}', '/start {code}'])
def test_the_message_with_the_code_claims_the_bot_and_adds_nothing(form, u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)
    with _telegram_answer():
        code = json.loads(u1_s1.post(reverse('telegram_setup', args=[bot.pk])).content)['setup_code']

    _telegram_post(u1_s1, bot, form.format(code=code))

    bot = _telegram_bot_now(bot)
    assert (bot.chat_id, bot.setup_code) == ('123', '')
    assert _telegram_bot_entries(space_1) == 0


@pytest.mark.parametrize("text", ['2 apples', 'wrong-code', ''])
def test_a_message_without_the_code_does_not_claim_the_bot_and_adds_nothing(text, u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)
    with _telegram_answer():
        u1_s1.post(reverse('telegram_setup', args=[bot.pk]))

    _telegram_post(u1_s1, bot, text)

    assert _telegram_bot_now(bot).chat_id == ''
    assert _telegram_bot_entries(space_1) == 0


def test_a_message_to_a_bot_that_was_never_set_up_does_not_claim_it(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    _telegram_post(u1_s1, bot, '2 apples')
    _telegram_post(u1_s1, bot, '')

    assert _telegram_bot_now(bot).chat_id == ''
    assert _telegram_bot_entries(space_1) == 0


def test_the_code_cannot_be_used_again_after_it_claimed_the_bot(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)
    with _telegram_answer():
        code = json.loads(u1_s1.post(reverse('telegram_setup', args=[bot.pk])).content)['setup_code']
    _telegram_post(u1_s1, bot, code)
    from django_scopes import scopes_disabled

    from cookbook.models import TelegramBot
    with scopes_disabled():
        TelegramBot.objects.filter(pk=bot.pk).update(chat_id='')

    u1_s1.post(reverse('telegram_hook', args=[bot.webhook_token]), json.dumps({'message': {'chat': {'id': 999}, 'text': code}}), content_type='application/json')

    assert _telegram_bot_now(bot).chat_id == ''


def test_setup_drops_a_code_that_is_left_on_a_bot_that_has_a_chat(u1_s1, space_1):
    from django_scopes import scopes_disabled

    from cookbook.models import TelegramBot
    bot = _telegram_bot(space_1, u1_s1, chat_id='123')
    with scopes_disabled():
        TelegramBot.objects.filter(pk=bot.pk).update(setup_code='left-over')

    with _telegram_answer():
        u1_s1.post(reverse('telegram_setup', args=[bot.pk]))

    assert _telegram_bot_now(bot).setup_code == ''


@pytest.mark.parametrize("message", [{'chat': {'id': 123}}, {'chat': {'id': 123}, 'text': 5}])
def test_a_message_without_text_does_not_claim_the_bot(message, u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)
    with _telegram_answer():
        u1_s1.post(reverse('telegram_setup', args=[bot.pk]))

    u1_s1.post(reverse('telegram_hook', args=[bot.webhook_token]), json.dumps({'message': message}), content_type='application/json')

    assert _telegram_bot_now(bot).chat_id == ''


def test_remove_drops_an_unused_code(u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)
    with _telegram_answer():
        u1_s1.post(reverse('telegram_setup', args=[bot.pk]))
        u1_s1.post(reverse('telegram_remove', args=[bot.pk]))

    assert _telegram_bot_now(bot).setup_code == ''


def test_a_telegram_message_keeps_a_fractional_amount_and_defaults_to_one(u1_s1, space_1):
    from django_scopes import scopes_disabled

    from cookbook.models import ShoppingListEntry
    bot = _telegram_bot(space_1, u1_s1, chat_id='123')
    _telegram_post(u1_s1, bot, '0.5 kg flour')
    _telegram_post(u1_s1, bot, 'rice')
    with scopes_disabled():
        amounts = sorted(float(a) for a in ShoppingListEntry.objects.filter(space=space_1).values_list('amount', flat=True))
    assert amounts == [0.5, 1.0]


@pytest.mark.parametrize("name", ['telegram_setup', 'telegram_remove'])
def test_telegram_bot_setup_and_remove_answer_405_to_a_get_and_call_nothing(name, u1_s1, space_1):
    bot = _telegram_bot(space_1, u1_s1)

    with _telegram_answer() as safe_request:
        r = u1_s1.get(reverse(name, args=[bot.pk]))

    assert r.status_code == 405
    safe_request.assert_not_called()


def test_a_plugin_update_answers_405_to_a_get_and_pulls_nothing(s1_s1):
    from unittest import mock
    plugin = {'module': 'demo', 'name': 'Demo', 'github': 'https://example.org', 'base_path': '/nonexistent'}

    with mock.patch('cookbook.views.views.PLUGINS', [plugin]), mock.patch('cookbook.views.views.subprocess.check_output') as pull:
        r = s1_s1.get(reverse('view_plugin_update') + '?module=demo')

    assert r.status_code == 405
    pull.assert_not_called()


def test_a_plugin_update_by_post_pulls_the_plugin_and_goes_back_to_the_system_page(s1_s1):
    from unittest import mock
    plugin = {'module': 'demo', 'name': 'Demo', 'github': 'https://example.org', 'base_path': '/nonexistent'}

    with mock.patch('cookbook.views.views.PLUGINS', [plugin]), mock.patch('cookbook.views.views.subprocess.check_output') as pull:
        r = s1_s1.post(reverse('view_plugin_update') + '?module=demo')

    assert r.status_code == 302
    assert r['Location'] == reverse('view_system')
    pull.assert_called_once()


def test_the_system_page_updates_a_plugin_with_a_post_form_and_not_a_link(s1_s1):
    from unittest import mock
    plugin = {'module': 'demo', 'name': 'Demo', 'github': 'https://example.org', 'base_path': '/nonexistent', 'nav_dropdown': None}

    with mock.patch('cookbook.views.views.PLUGINS', [plugin]):
        page = s1_s1.get(reverse('view_system')).content.decode()

    assert '<form method="post" action="' + reverse('view_plugin_update') + '?module=demo"' in page
    assert 'csrfmiddlewaretoken' in page


def test_the_system_page_sets_up_and_removes_a_telegram_bot_with_post_forms(s1_s1, space_1):
    bot = _telegram_bot(space_1, s1_s1)

    page = s1_s1.get(reverse('view_system')).content.decode()

    assert '<form method="post" action="' + reverse('telegram_setup', args=[bot.pk]) + '"' in page
    assert '<form method="post" action="' + reverse('telegram_remove', args=[bot.pk]) + '"' in page
    assert 'secret-bot-token' not in page


def test_the_app_page_asks_the_browser_to_draw_under_the_notch_so_the_safe_area_insets_are_set(u1_s1):
    r = u1_s1.get(reverse('tandoor_frontend', args=['books']))

    assert r.status_code == 200
    viewport = next(line for line in r.content.decode().splitlines() if 'name="viewport"' in line)
    assert 'viewport-fit=cover' in viewport
