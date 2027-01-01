import io
import os
import tempfile

import webdav3.client as wc
from cookbook.helper.HelperFunctions import safe_request
from cookbook.provider.provider import Provider
from requests.auth import HTTPBasicAuth

from django.conf import settings


class Nextcloud(Provider):

    @staticmethod
    def get_client(storage):
        options = {
            'webdav_hostname': storage.url,
            'webdav_login': storage.username,
            'webdav_password': storage.password,
            'webdav_root': '/remote.php/dav/files/' + storage.username
        }
        if storage.path != '':
            options['webdav_root'] = storage.path
        return wc.Client(options)

    @staticmethod
    def import_all(monitor):
        client = Nextcloud.get_client(monitor.storage)

        if settings.DEBUG:
            print(f'TANDOOR_PROVIDER_DEBUG checking path  {monitor.path} with client {client}')

        files = client.list(monitor.path)

        if settings.DEBUG:
            print(f'TANDOOR_PROVIDER_DEBUG file list  {files}')

        return Nextcloud.import_new(monitor, Nextcloud._listed(monitor, files))

    @staticmethod
    def _listed(monitor, files):
        for file in files:
            if settings.DEBUG:
                print(f'TANDOOR_PROVIDER_DEBUG importing file {file}')
            yield monitor.path + '/' + file, os.path.splitext(file)[0], {}

    @staticmethod
    def create_share_link(recipe):
        url = recipe.storage.url + '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json'  # noqa: E501

        headers = {
            "OCS-APIRequest": "true",
            "Content-Type": "application/x-www-form-urlencoded"
        }

        data = {'path': recipe.file_path, 'shareType': 3}

        r = safe_request('POST', url, headers=headers, auth=HTTPBasicAuth(recipe.storage.username, recipe.storage.password), data=data)

        response_json = r.json()

        return response_json['ocs']['data']['url']

    @staticmethod
    def get_share_link(recipe):
        url = recipe.storage.url + '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json&path=' + recipe.file_path  # noqa: E501

        headers = {
            "OCS-APIRequest": "true",
            "Content-Type": "application/json"
        }

        r = safe_request('GET',
                         url,
                         headers=headers,
                         auth=HTTPBasicAuth(
                             recipe.storage.username, recipe.storage.password
                             )
                         )

        response_json = r.json()
        for element in response_json['ocs']['data']:
            if element['share_type'] == '3':
                return element['url']

        return Nextcloud.create_share_link(recipe)

    @staticmethod
    def get_file(recipe):
        client = Nextcloud.get_client(recipe.storage)

        # the recipe name is user input: it never becomes part of a path, and every download gets a folder of its own
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_file_path = os.path.join(tmp_dir, 'recipe.pdf')

            client.download_file(
                remote_path=recipe.file_path,
                local_path=tmp_file_path
            )

            with open(tmp_file_path, 'rb') as downloaded:
                return io.BytesIO(downloaded.read())

    @staticmethod
    def delete_file(recipe):
        client = Nextcloud.get_client(recipe.storage)

        client.clean(recipe.file_path)

        return True
