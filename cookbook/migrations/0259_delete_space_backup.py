from django.db import migrations


def delete_the_backup_files(apps, schema_editor):
    """The files of the removed space backup feature hold the stored secrets of a space and are served from the media folder.
    Only the files a backup row points at are deleted; anything else in the folder is left alone."""
    SpaceBackup = apps.get_model('cookbook', 'SpaceBackup')
    deleted = 0
    for backup in SpaceBackup.objects.exclude(file='').exclude(file__isnull=True):
        try:
            backup.file.storage.delete(backup.file.name)
            deleted += 1
        except Exception as e:  # a name that cannot be deleted must not stop the table from being dropped
            print(f'could not delete the space backup file {backup.file.name}: {e}')
    if deleted:
        print(f'deleted {deleted} space backup file(s)')


class Migration(migrations.Migration):

    dependencies = [
        ('cookbook', '0258_delete_orphaned_steps_and_ingredients'),
    ]

    operations = [
        migrations.RunPython(delete_the_backup_files, migrations.RunPython.noop),
        migrations.DeleteModel(
            name='SpaceBackup',
        ),
    ]
