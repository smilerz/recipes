import io
import os
from django.conf import settings
from os import listdir
from os.path import isfile, join

from cookbook.provider.provider import Provider


class Local(Provider):

    @staticmethod
    def import_all(monitor):
        if not Local.is_path_allowed(monitor.path):
            return False

        files = [f for f in listdir(monitor.path) if isfile(join(monitor.path, f))]

        return Local.import_new(monitor, ((monitor.path + '/' + file, os.path.splitext(file)[0], {}) for file in files if file.endswith(('.pdf', '.png', '.jpg', '.jpeg', '.gif'))))

    @staticmethod
    def get_file(recipe):
        if not Local.is_path_allowed(recipe.file_path):
            raise Exception('Path not allowed')

        file = io.BytesIO(open(recipe.file_path, 'rb').read())

        return file

    @staticmethod
    def is_path_allowed(path):
        normalized_path = os.path.normpath(os.path.abspath(path))
        for allowed_path in settings.LOCAL_STORAGE_PATHS:
            normalized_allowed_path = os.path.normpath(os.path.abspath(allowed_path))
            if normalized_path.startswith(normalized_allowed_path + os.sep) or normalized_path == normalized_allowed_path:
                return True
        return False

    @staticmethod
    def delete_file(recipe):
        if not Local.is_path_allowed(recipe.file_path):
            raise Exception('Path not allowed')
        os.remove(recipe.file_path)
        return True
