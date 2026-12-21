from functools import wraps

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.postgres.search import SearchVector
from django.core.cache import caches
from django.db.models.signals import m2m_changed, post_delete, post_save, pre_delete, pre_save
from django.dispatch import receiver
from django.utils import translation
from django_scopes import scopes_disabled

from cookbook.helper.cache_helper import CacheHelper
from cookbook.helper.unit_conversion_helper import UnitConversionHelper
from cookbook.managers import DICTIONARY
from cookbook.models import Food, FoodProperty, Ingredient, ShoppingListEntry, Property, PropertyType, Recipe, SearchFields, SearchPreference, Step, Unit, UserPreference, UserSpace

SQLITE = True
if settings.DATABASES['default']['ENGINE'] == 'django.db.backends.postgresql':
    SQLITE = False


# wraps a signal with the ability to set 'skip_signal' to avoid creating recursive signals
def skip_signal(signal_func):
    @wraps(signal_func)
    def _decorator(sender, instance, **kwargs):
        if not instance:
            return None
        if hasattr(instance, 'skip_signal'):
            return None
        return signal_func(sender, instance, **kwargs)

    return _decorator


@receiver(post_save, sender=User)
def create_user_preference(sender, instance=None, created=False, **kwargs):
    if created:
        with scopes_disabled():
            UserPreference.objects.get_or_create(user=instance)


@receiver(post_save, sender=SearchPreference)
def create_search_preference(sender, instance=None, created=False, **kwargs):
    if created:
        with scopes_disabled():
            instance.unaccent.add(SearchFields.objects.get(name='Name'))
            instance.icontains.add(SearchFields.objects.get(name='Name'))
            instance.trigram.add(SearchFields.objects.get(name='Name'))


@receiver(post_save, sender=Recipe)
@skip_signal
def update_recipe_search_vector(sender, instance=None, created=False, **kwargs):
    if SQLITE:
        return
    language = DICTIONARY.get(translation.get_language(), 'simple')
    # these indexed fields are space wide, reading user preferences would lead to inconsistent behavior
    instance.name_search_vector = SearchVector('name__unaccent', weight='A', config=language)
    instance.desc_search_vector = SearchVector('description__unaccent', weight='C', config=language)
    try:
        instance.skip_signal = True
        instance.save()
    finally:
        del instance.skip_signal


@receiver(post_save, sender=Step)
@skip_signal
def update_step_search_vector(sender, instance=None, created=False, **kwargs):
    if SQLITE:
        return
    language = DICTIONARY.get(translation.get_language(), 'simple')
    instance.search_vector = SearchVector('instruction__unaccent', weight='B', config=language)
    try:
        instance.skip_signal = True
        instance.save()
    finally:
        del instance.skip_signal


@receiver(post_save, sender=Food)
@skip_signal
def update_food_inheritance(sender, instance=None, created=False, **kwargs):
    if not instance:
        return

    inherit = instance.inherit_fields.all()
    # nothing to apply from parent and nothing to apply to children
    if (not instance.parent or inherit.count() == 0) and instance.numchild == 0:
        return

    inherit = inherit.values_list('field', flat=True)
    # apply changes from parent to instance for each inherited field
    if instance.parent and inherit.count() > 0:
        parent = instance.get_parent()
        for field in ['ignore_shopping', 'substitute_children', 'substitute_siblings']:
            if field in inherit:
                setattr(instance, field, getattr(parent, field, None))
        # if supermarket_category is not set, do not cascade - if this becomes non-intuitive can change
        if 'supermarket_category' in inherit and parent.supermarket_category:
            instance.supermarket_category = parent.supermarket_category
        try:
            instance.skip_signal = True
            instance.save()
        finally:
            del instance.skip_signal

    # apply changes to direct children - depend on save signals for those objects to cascade inheritance down
    for child in instance.get_children().filter(inherit_fields__in=Food.inheritable_fields):
        # set inherited field values
        for field in (inherit_fields := ['ignore_shopping', 'substitute_children', 'substitute_siblings']):
            if field in instance.inherit_fields.values_list('field', flat=True):
                setattr(child, field, getattr(instance, field, None))

        # don't cascade empty supermarket category
        if instance.supermarket_category and 'supermarket_category' in inherit_fields:
            setattr(child, 'supermarket_category', getattr(instance, 'supermarket_category', None))

        child.save()


@receiver(post_save, sender=Unit)
def clear_unit_cache(sender, instance=None, created=False, **kwargs):
    if instance:
        caches['default'].delete(CacheHelper(instance.space).BASE_UNITS_CACHE_KEY)
        # Also clear class-level cache used by UnitConversionHelper
        UnitConversionHelper._base_units_cache.pop(instance.space.id, None)


def delete_property_if_orphaned(property_id):
    """A property row belongs to the foods and recipes it is linked to; once the last link is gone nothing can reach it any more, and it
    would keep its property type from ever being deleted (the type is protected while a property row uses it)."""
    with scopes_disabled():
        if FoodProperty.objects.filter(property_id=property_id).exists():
            return
        if Recipe.properties.through.objects.filter(property_id=property_id).exists():
            return
        Property.objects.filter(pk=property_id).delete()


@receiver(post_delete, sender=FoodProperty)
def delete_orphaned_property_of_food(sender, instance=None, **kwargs):
    if instance and instance.property_id:
        delete_property_if_orphaned(instance.property_id)


# the links between a recipe and its properties are removed without a signal when the recipe is deleted, so what it owned is noted before
@receiver(pre_delete, sender=Recipe)
def note_properties_of_deleted_recipe(sender, instance=None, **kwargs):
    if instance:
        with scopes_disabled():
            instance._property_ids_to_check = list(instance.properties.values_list('pk', flat=True))


@receiver(post_delete, sender=Recipe)
def delete_orphaned_properties_of_recipe(sender, instance=None, **kwargs):
    for property_id in getattr(instance, '_property_ids_to_check', []):
        delete_property_if_orphaned(property_id)


# a recipe's steps and their ingredients are linked through many-to-many tables, so deleting the recipe leaves them behind: an orphaned step that
# points at a nested recipe keeps that recipe from ever being deleted, and orphaned ingredients make their foods look in use
@receiver(pre_delete, sender=Recipe)
def note_steps_of_deleted_recipe(sender, instance=None, **kwargs):
    if instance:
        with scopes_disabled():
            instance._step_ids_to_check = list(instance.steps.values_list('pk', flat=True))


@receiver(post_delete, sender=Recipe)
def delete_orphaned_steps_of_recipe(sender, instance=None, **kwargs):
    step_ids = getattr(instance, '_step_ids_to_check', [])
    if not step_ids:
        return
    with scopes_disabled():
        used = set(Recipe.steps.through.objects.filter(step_id__in=step_ids).values_list('step_id', flat=True))
        orphaned = [pk for pk in step_ids if pk not in used]
        ingredient_ids = list(Step.ingredients.through.objects.filter(step_id__in=orphaned).values_list('ingredient_id', flat=True).distinct())
        Step.objects.filter(pk__in=orphaned).delete()
        still_used = set(Step.ingredients.through.objects.filter(ingredient_id__in=ingredient_ids).values_list('ingredient_id', flat=True))
        gone = [pk for pk in ingredient_ids if pk not in still_used]
        # a shopping entry made from an ingredient outlives it (it carries its own food and amount)
        ShoppingListEntry.objects.filter(ingredient_id__in=gone).update(ingredient=None)
        Ingredient.objects.filter(pk__in=gone).delete()


@receiver(m2m_changed, sender=Recipe.properties.through)
def delete_orphaned_properties_removed_from_recipe(sender, instance=None, action=None, pk_set=None, reverse=False, **kwargs):
    if reverse or not instance:
        return
    if action == 'pre_clear':
        with scopes_disabled():
            instance._property_ids_to_check = list(instance.properties.values_list('pk', flat=True))
    elif action == 'post_clear':
        for property_id in getattr(instance, '_property_ids_to_check', []):
            delete_property_if_orphaned(property_id)
    elif action == 'post_remove':
        for property_id in pk_set or []:
            delete_property_if_orphaned(property_id)


@receiver(post_save, sender=PropertyType)
def clear_property_type_cache(sender, instance=None, created=False, **kwargs):
    if instance:
        caches['default'].delete(CacheHelper(instance.space).PROPERTY_TYPE_CACHE_KEY)


@receiver(pre_save, sender=UserSpace)
def capture_old_household(sender, instance=None, **kwargs):
    """Stash the previous household_id so post_save can invalidate the old cache."""
    if instance and instance.pk:
        try:
            instance._old_household_id = UserSpace.objects.filter(pk=instance.pk).values_list('household_id', flat=True).first()
        except Exception:
            instance._old_household_id = None
    else:
        instance._old_household_id = None


def _fan_out_household_cache_delete(space_id, household_id):
    """Delete per-user cache keys for every current member of a household."""
    for member_user_id in UserSpace.objects.filter(
        space_id=space_id, household_id=household_id
    ).values_list('user_id', flat=True):
        caches['default'].delete(f'household_user_ids_{space_id}_{household_id}_user_{member_user_id}')


@receiver(post_save, sender=UserSpace)
def invalidate_household_cache_on_save(sender, instance=None, **kwargs):
    if not instance:
        return
    # Invalidate the new household's cache (fan out — cache is per-user)
    if instance.household_id:
        _fan_out_household_cache_delete(instance.space_id, instance.household_id)
    # Invalidate the old household's cache if it changed. The fan-out skips
    # this user (they're no longer a member), so delete their key explicitly.
    old_household_id = getattr(instance, '_old_household_id', None)
    if old_household_id and old_household_id != instance.household_id:
        _fan_out_household_cache_delete(instance.space_id, old_household_id)
        caches['default'].delete(f'household_user_ids_{instance.space_id}_{old_household_id}_user_{instance.user_id}')
    # Always invalidate the per-user fallback cache for this user
    caches['default'].delete(f'household_user_ids_{instance.space_id}_user_{instance.user_id}')


@receiver(post_delete, sender=UserSpace)
def invalidate_household_cache_on_delete(sender, instance=None, **kwargs):
    if not instance:
        return
    if instance.household_id:
        _fan_out_household_cache_delete(instance.space_id, instance.household_id)
        # The deleted UserSpace is gone from the DB, so the fan-out missed it.
        caches['default'].delete(f'household_user_ids_{instance.space_id}_{instance.household_id}_user_{instance.user_id}')
    caches['default'].delete(f'household_user_ids_{instance.space_id}_user_{instance.user_id}')


@receiver(m2m_changed, sender=UserPreference.shopping_share.through)
def invalidate_household_cache_on_shopping_share(sender, instance=None, action=None, **kwargs):
    """A user's shopping_share is mixed into their cached household_user_ids
    (get_household_user_ids), but it was only invalidated on UserSpace changes — a
    plain shopping_share add/remove left the cache stale for up to the TTL. Clear the
    owner's per-user cache entries (across all their spaces) on any share change."""
    if action not in ('post_add', 'post_remove', 'post_clear') or not isinstance(instance, UserPreference):
        return
    user_id = instance.user_id
    for us in UserSpace.objects.filter(user_id=user_id):
        if us.household_id:
            caches['default'].delete(f'household_user_ids_{us.space_id}_{us.household_id}_user_{user_id}')
        caches['default'].delete(f'household_user_ids_{us.space_id}_user_{user_id}')
