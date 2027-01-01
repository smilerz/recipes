import hmac
import json
import secrets
import traceback

from django.http import Http404, JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from cookbook.helper.ingredient_parser import IngredientParser
from cookbook.helper.HelperFunctions import safe_request
from cookbook.helper.permission_helper import group_required, has_group_permission
from cookbook.models import ShoppingListEntry, TelegramBot


def _own_bot(request, pk):
    """A bot holds a token and a webhook secret: only the user who created it, or an admin of the space, may set it up or remove it."""
    bot = get_object_or_404(TelegramBot, pk=pk, space=request.space)
    if bot.created_by_id != request.user.id and not has_group_permission(request.user, ['admin']):
        raise Http404()
    return bot


@require_POST
@group_required('user')
def setup_bot(request, pk):
    bot = _own_bot(request, pk)

    hook_url = f'{request.build_absolute_uri("/")}telegram/hook/{bot.webhook_token}/'

    answer = {'hook_url': hook_url}
    bot.setup_code = '' if bot.chat_id else secrets.token_urlsafe(8)
    bot.save(update_fields=['setup_code'])
    if bot.setup_code:
        answer['setup_code'] = bot.setup_code

    create_response = safe_request('GET', f'https://api.telegram.org/bot{bot.token}/setWebhook?url={hook_url}')
    info_response = safe_request('GET', f'https://api.telegram.org/bot{bot.token}/getWebhookInfo')

    return JsonResponse({**answer, 'create_response': json.loads(create_response.content.decode()),
                        'info_response': json.loads(info_response.content.decode())}, json_dumps_params={'indent': 4})


@require_POST
@group_required('user')
def remove_bot(request, pk):
    bot = _own_bot(request, pk)
    bot.setup_code = ''
    bot.save(update_fields=['setup_code'])

    remove_response = safe_request('GET', f'https://api.telegram.org/bot{bot.token}/deleteWebhook')
    info_response = safe_request('GET', f'https://api.telegram.org/bot{bot.token}/getWebhookInfo')

    return JsonResponse({'remove_response': json.loads(remove_response.content.decode()),
                        'info_response': json.loads(info_response.content.decode())}, json_dumps_params={'indent': 4})


def _is_the_setup_code(bot, text):
    """The first chat to send the code that setup gave claims the bot; the code is the whole message or the argument of /start."""
    if not bot.setup_code:
        return False
    sent = text.strip().removeprefix('/start').strip()
    return hmac.compare_digest(sent.encode(), bot.setup_code.encode())


@csrf_exempt
def hook(request, token):
    try:
        tb = get_object_or_404(TelegramBot, webhook_token=token)

        data = json.loads(request.body.decode())

        if tb.chat_id == '':
            if _is_the_setup_code(tb, data['message']['text']):
                tb.chat_id = str(data['message']['chat']['id'])
                tb.setup_code = ''
                tb.save(update_fields=['chat_id', 'setup_code'])
            return JsonResponse({})

        if tb.chat_id == str(data['message']['chat']['id']):
            request.space = tb.space  # TODO this is likely a bad idea. Verify and test
            request.user = tb.created_by
            ingredient_parser = IngredientParser(request, False)
            amount, unit, food, note = ingredient_parser.parse(data['message']['text'])
            f = ingredient_parser.get_food(food)
            u = ingredient_parser.get_unit(unit)

            ShoppingListEntry.objects.create(food=f, unit=u, amount=amount or 1, created_by=request.user, space=request.space)

            return JsonResponse({'data': data['message']['text']})
    except Exception:
        traceback.print_exc()

    return JsonResponse({})
