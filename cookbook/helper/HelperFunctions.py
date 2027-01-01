from urllib.parse import urlparse

from django.db.models import Func
from rapidfuzz import fuzz, process as fuzz_process, utils as fuzz_utils
from requests_hardened import Config, Manager

# Characters 128-255 are deleted before comparing, as the thefuzz library this replaced did.
_NON_ASCII_LATIN1 = {i: None for i in range(128, 256)}


class Round(Func):
    function = 'ROUND'
    template = '%(function)s(%(expressions)s, 0)'


def is_web_address_or_empty(value):
    """An address that is shown as a link has to be http or https (no javascript:, data: or file:), or empty."""
    return not value or urlparse(value).scheme.lower() in ('http', 'https')


def str2bool(v):
    if isinstance(v, bool) or v is None:
        return v
    else:
        return v.lower() in ("yes", "true", "1")


def filter_by_int(queryset, raw, narrow, when_invalid='ignore'):
    """Narrow a queryset by a whole-number query parameter. ``narrow`` gets the number and returns the narrowed queryset.
    A value that is not a number leaves the queryset as it is (when_invalid='ignore') or empties it (when_invalid='none')."""
    try:
        number = int(raw)
    except ValueError:
        return queryset if when_invalid == 'ignore' else queryset.none()
    return narrow(number)


def id_or_nothing(raw):
    """An id taken from a query parameter. A value that is not a whole number gives -1, which no row has (and which is not falsy, so a
    "was an id given" test still sees it), so the filter finds nothing instead of raising."""
    raw = str(raw)
    return int(raw) if raw.isascii() and raw.isdigit() else -1


def ids_or_nothing(values):
    """The ids of a query parameter that may be repeated, each made safe with id_or_nothing."""
    return [id_or_nothing(v) for v in values]


def safe_request(method, url, **kwargs):
    """
    use requests-hardened to make external requests SSRF safe
    """
    http_manager = Manager(
        Config(
            default_timeout=(2, 10),
            never_redirect=False,
            # Enable SSRF IP filter
            ip_filter_enable=True,
            ip_filter_allow_loopback_ips=False,
        )
    )
    return http_manager.send_request(method, url, **kwargs)


def match_or_fuzzymatch(check_string: str, key_dict: dict) -> tuple[str, int]:
    """
    takes a string and sees if it matches exactly any of the Dictionary keys
    or any of the alternative strings listed in the value of each key.
    If there are no matches return the key of the string that returns the best fuzzy match against your check_string.

    :param check_string: A string that you want to attempt to match
    :param key_dict: key: exact terms you are searching for, value:a list of strings that are alternative terms to check.
    :return:
    """
    score = (None, 0)
    terms = {key: [*key_dict[key], key] for key in key_dict}  # the dictionary of the caller is left as it was
    for key in terms:
        if check_string.lower() in [match.lower() for match in terms[key]]:
            return (key, 100)
    for key in terms:
        best_score = round(fuzz_process.extractOne(check_string, terms[key], scorer=fuzz.partial_token_sort_ratio, processor=_normalize_for_fuzzy_match)[1])
        if best_score > score[1]:
            score = (key, best_score)
    return score


def _normalize_for_fuzzy_match(text: str) -> str:
    return fuzz_utils.default_process(str(text).translate(_NON_ASCII_LATIN1))
