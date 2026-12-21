from django.db import migrations


def delete_orphans(apps, schema_editor):
    """Deleting a recipe used to leave its steps and their ingredients behind. An orphaned step that points at a nested recipe kept that
    recipe undeletable, and orphaned ingredients made their foods look in use. Remove what no recipe (or step) reaches any more."""
    Recipe = apps.get_model('cookbook', 'Recipe')
    Step = apps.get_model('cookbook', 'Step')
    Ingredient = apps.get_model('cookbook', 'Ingredient')
    ShoppingListEntry = apps.get_model('cookbook', 'ShoppingListEntry')

    Step.objects.exclude(pk__in=Recipe.steps.through.objects.values('step_id')).delete()

    orphaned = Ingredient.objects.exclude(pk__in=Step.ingredients.through.objects.values('ingredient_id'))
    # a shopping entry made from an ingredient outlives it (it carries its own food and amount)
    ShoppingListEntry.objects.filter(ingredient__in=orphaned).update(ingredient=None)
    orphaned.delete()


class Migration(migrations.Migration):

    dependencies = [
        ('cookbook', '0257_searchpreference_lookup_threshold'),
    ]

    operations = [
        migrations.RunPython(delete_orphans, migrations.RunPython.noop),
    ]
