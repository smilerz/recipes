from django.utils import timezone

from cookbook.models import Recipe, RecipeImport, SyncLog


class Provider:
    @staticmethod
    def import_new(monitor, files):
        """Store a RecipeImport for every (path, name, extra fields) in ``files`` that is not yet a recipe or an import,
        log the result and note when the monitor was last checked. Returns the log entry."""
        import_count = 0
        for path, name, fields in files:
            if not Recipe.objects.filter(file_path__iexact=path, space=monitor.space).exists() and not RecipeImport.objects.filter(file_path=path, space=monitor.space).exists():
                RecipeImport(name=name, file_path=path, storage=monitor.storage, space=monitor.space, **fields).save()
                import_count += 1

        log_entry = SyncLog(
            status='SUCCESS',
            msg='Imported ' + str(import_count) + ' recipes',
            sync=monitor,
        )
        log_entry.save()

        monitor.last_checked = timezone.now()
        monitor.save()

        return log_entry

    @staticmethod
    def import_all(monitor):
        raise Exception('Method not implemented in storage provider')

    @staticmethod
    def create_share_link(recipe):
        raise Exception('Method not implemented in storage provider')

    @staticmethod
    def get_share_link(recipe):
        raise Exception('Method not implemented in storage provider')

    @staticmethod
    def get_file(recipe):
        raise Exception('Method not implemented in storage provider')

    @staticmethod
    def delete_file(recipe):
        raise Exception('Method not implemented in storage provider')
