"""Outbound HTTP goes through safe_request (cookbook/helper/HelperFunctions.py), which refuses requests to internal addresses.

Importing a raw HTTP client (requests, httpx, aiohttp, urllib.request, urllib3, http.client), the WebDAV client (webdav3) or an AI client that makes its own
requests (litellm) anywhere else means a request that is not SSRF-filtered. Every such import in the code is listed here with the
reason; a new one fails until it goes through safe_request or is reviewed and listed.
"""
import ast

from cookbook.tests.guards.framework import Allowed, assert_guard, count_by_scope, read_test_sources, scan_files

CLIENTS = {'requests', 'httpx', 'aiohttp', 'urllib3', 'litellm', 'http.client', 'urllib.request', 'webdav3'}


def client_of(module):
    """the raw client a module name belongs to, or None"""
    if module == 'urllib.request' or module.startswith('urllib.request.'):
        return 'urllib.request'
    top = module.split('.')[0]
    if module in CLIENTS:
        return module
    return top if top in CLIENTS else None


def imports_http_client(node):
    if isinstance(node, ast.Import):
        for alias in node.names:
            if client_of(alias.name):
                return 'import ' + client_of(alias.name)
    if isinstance(node, ast.ImportFrom) and node.module:
        for alias in node.names:  # from urllib import request, from http import client
            if client_of(f'{node.module}.{alias.name}'):
                return 'import ' + client_of(f'{node.module}.{alias.name}')
        if client_of(node.module):
            return 'import ' + client_of(node.module)


ALLOWLIST = {
    'cookbook/connectors/homeassistant.py::<module>::import aiohttp': Allowed(
        1, 'the Home Assistant connector calls the address the user configured, usually on the local network, which safe_request would refuse'),
    'cookbook/helper/ai_helper.py::<module>::import litellm': Allowed(
        1, 'imports the callback base class (CustomLogger) only, the file makes no request; the AI features are being reworked'),
    'cookbook/helper/hcaptcha/fields.py::<module>::import urllib.request': Allowed(
        1, 'verifies the captcha answer against the hCaptcha service at a fixed address (through the configured proxy)'),
    'cookbook/provider/nextcloud.py::<module>::import webdav3': Allowed(
        1, 'the Nextcloud storage talks WebDAV to the address the user configured for the storage; the client makes its own requests, so they are not SSRF-filtered (audit row c995 tracks moving it behind safe_request)'),
    'cookbook/provider/nextcloud.py::<module>::import requests': Allowed(
        1, 'imports HTTPBasicAuth only; the calls the provider makes itself go through safe_request (the WebDAV client is listed separately)'),
    'cookbook/views/api.py::<module>::import litellm': Allowed(
        3, 'the AI endpoints call the provider the space configured; the AI features are being reworked'),
    'cookbook/views/api.py::<module>::import requests': Allowed(
        1, 'only requests.exceptions is used, to catch the errors safe_request raises'),
}


def test_detector_finds_each_way_of_importing_a_client():
    source = (
        'import requests\n'
        'import requests.exceptions\n'
        'from requests.auth import HTTPBasicAuth\n'
        'import urllib.request\n'
        'from urllib.request import urlopen\n'
        'from urllib import request\n'
        'from aiohttp import request as r\n'
        'import httpx\n'
        'from litellm import completion\n'
        'def f():\n'
        '    import http.client\n'
        '    from http import client\n'
    )
    assert count_by_scope(source, imports_http_client) == {
        ('<module>', 'import requests'): 3,
        ('<module>', 'import urllib.request'): 3,
        ('<module>', 'import aiohttp'): 1,
        ('<module>', 'import httpx'): 1,
        ('<module>', 'import litellm'): 1,
        ('f', 'import http.client'): 2,
    }


def test_detector_finds_the_webdav_client_which_makes_its_own_requests():
    source = 'import webdav3.client as wc\nfrom webdav3.client import Client\nimport webdav3\n'
    assert count_by_scope(source, imports_http_client) == {('<module>', 'import webdav3'): 3}


def test_detector_ignores_the_safe_client_and_other_imports():
    source = 'from requests_hardened import Config, Manager\nimport urllib.parse\nfrom urllib.parse import urlparse\nimport json\n'
    assert count_by_scope(source, imports_http_client) == {}


def test_outbound_http_goes_through_safe_request():
    assert_guard(
        'A raw HTTP client is imported. Requests must go through safe_request (cookbook/helper/HelperFunctions.py), which refuses '
        'internal addresses. Use it, or review the import and list it in ALLOWLIST with the reason:',
        scan_files(imports_http_client), ALLOWLIST, read_test_sources())
