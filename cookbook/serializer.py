import math
import traceback
import uuid
from datetime import timedelta
from decimal import Decimal
from gettext import gettext as _
from html import escape
from smtplib import SMTPException
import regex
from drf_spectacular.utils import extend_schema_field

from django.db import transaction
from django.forms.models import model_to_dict
from django.contrib.auth.models import AnonymousUser, Group, User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.base import ContentFile
from django.core.mail import send_mail
from django.db.models import Prefetch, Q, QuerySet, Sum, prefetch_related_objects
from django.http import BadHeaderError
from django.urls import reverse
from django.utils import timezone
from django_scopes import scopes_disabled
from oauth2_provider.models import AccessToken
from PIL import Image
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.fields import IntegerField

from cookbook.helper.ai_helper import get_monthly_token_usage
from cookbook.helper.batch_edit_helper import users_in_space
from cookbook.helper import automation_helper
from cookbook.helper.drf_writable_nested import UniqueFieldsMixin
from cookbook.helper.drf_writable_nested import WritableNestedModelSerializer as WNMS
from cookbook.helper.HelperFunctions import id_or_nothing, is_web_address_or_empty
from cookbook.helper.image_processing import get_filetype, get_primary_recipe_image, handle_image, is_file_type_allowed
from cookbook.helper.permission_helper import above_space_limit, can_view_meal_plan, can_view_recipe, create_space_for_user, get_household_user_ids, visible_recipes_q
from cookbook.helper.property_helper import FoodPropertyHelper
from cookbook.helper.serializer_batch import BatchPreparedMixin
from cookbook.helper.shopping_helper import RecipeShoppingEditor
from cookbook.helper.unit_conversion_helper import UnitConversionHelper
from cookbook.models import (Automation, BookmarkletImport, Comment, CookLog, CustomFilter,
                             ExportLog, Food, FoodInheritField, ImportLog, Ingredient, InviteLink,
                             Keyword, MealPlan, MealType, NutritionInformation, Property,
                             PropertyType, Recipe, RecipeBook, RecipeBookEntry, RecipeImage, RecipeImport,
                             ShoppingListEntry, ShoppingListRecipe, Space,
                             Step, Storage, Supermarket, SupermarketCategory,
                             SupermarketCategoryRelation, Sync, SyncLog, Unit, UnitConversion,
                             UserFile, UserPreference, UserSpace, ViewLog, ConnectorConfig, SearchPreference, SearchFields, AiLog, AiProvider, ShoppingList,
                             InventoryLocation, InventoryEntry, InventoryLog, Household)
from cookbook.templatetags.custom_tags import markdown
from recipes import settings
from recipes.settings import EMAIL_HOST


class WritableNestedModelSerializer(WNMS):

    def _objects_the_requester_may_point_at(self, model_class):
        """Every nested object is looked up here, so a request can only reach objects of its own space.
        Models that belong to a space are narrowed to it whatever their manager does; models without one are shared."""
        queryset = model_class._default_manager.all()
        request = self.context.get('request')
        if request is not None and any(field.name == 'space' for field in model_class._meta.concrete_fields):
            queryset = queryset.filter(space_id__in=self._spaces_the_requester_may_point_at(request))
        if request is not None and model_class is Recipe:
            # a private recipe can be pointed at only by those who may see it
            user = getattr(request, 'user', None)
            if user is not None and user.is_authenticated:
                queryset = queryset.filter(visible_recipes_q(user)).distinct()
            else:
                queryset = queryset.filter(private=False)
        return queryset

    @staticmethod
    def _spaces_the_requester_may_point_at(request):
        """The space of the request; the user's preferences are written outside any one space, so there it is every space the user belongs to."""
        space = getattr(request, 'space', None)
        if space is not None:
            return [space.pk]
        user = getattr(request, 'user', None)
        if user is not None and user.is_authenticated:
            return list(UserSpace.objects.filter(user=user).values_list('space_id', flat=True))
        return []

    # every nested object that arrives with an id, as a dict or inside a list, comes through here before it is read or updated
    def _get_related_pk(self, data, model_class):
        pk = super()._get_related_pk(data, model_class)
        # an id the lookup cannot see is read as a new object, as before (scoped models hide other spaces' rows);
        # an id it can see that belongs to another space (models without a scoped manager) is refused
        if pk and not self._already_points_at(model_class, pk) and self._belongs_to_another_space(model_class, pk):
            raise ValidationError({model_class.__name__.lower(): _('This object does not exist in your space.')})
        return pk

    def _already_points_at(self, model_class, pk):
        """Saving an object again with what it already points at is not a new reach, even if that has since become private."""
        return self.instance is not None and any(
            field.is_relation and field.related_model is model_class and str(getattr(self.instance, field.attname, None)) == str(pk)
            for field in self.instance._meta.concrete_fields)

    def _belongs_to_another_space(self, model_class, pk):
        return (model_class._default_manager.filter(pk=pk).exists()
                and not self._objects_the_requester_may_point_at(model_class).filter(pk=pk).exists())

    @staticmethod
    def _is_bare_id(value):
        return isinstance(value, int) and not isinstance(value, bool)

    # overload to_internal_value to allow using PK only on nested object
    def to_internal_value(self, data):
        replaced = {}
        # iterate through every field on the posted object
        for f in list(data):
            if f not in self.fields:
                continue
            elif issubclass(self.fields[f].__class__, serializers.Serializer):
                # if the field is a serializer and an integer, assume its an ID of an existing object
                if self._is_bare_id(data[f]):
                    # only retrieve serializer required fields
                    required_fields = ['id'] + [field_name for field_name, field in self.fields[f].__class__().fields.items() if field.required]
                    related = self._objects_the_requester_may_point_at(self.fields[f].Meta.model).filter(id=data[f]).first()
                    if related is None:
                        raise ValidationError({f: _('This object does not exist in your space.')})
                    replaced[f] = model_to_dict(related, fields=required_fields)
            elif issubclass(self.fields[f].__class__, serializers.ListSerializer):
                # if the field is a ListSerializer get dict values of PKs provided
                if data[f] is None:
                    raise ValidationError({f: 'This field may not be null.'})
                if any(self._is_bare_id(x) for x in data[f]):
                    # only retrieve serializer required fields
                    required_fields = ['id'] + [field_name for field_name, field in self.fields[f].child.__class__().fields.items() if field.required]
                    # filter values to integer values
                    pk_data = [x for x in data[f] if self._is_bare_id(x)]
                    related = list(self._objects_the_requester_may_point_at(self.fields[f].child.Meta.model).filter(id__in=pk_data).values(*required_fields))
                    if {row['id'] for row in related} != set(pk_data):
                        raise ValidationError({f: _('This object does not exist in your space.')})
                    # merge non-pk values with retrieved values
                    replaced[f] = [x for x in data[f] if not self._is_bare_id(x)] + related
        if replaced:
            # the nested writer reads the converted objects from initial_data: this serializer gets its own copy, what the caller sent stays as sent
            data = data.copy()
            for f, value in replaced.items():
                data[f] = value
            if getattr(self, 'initial_data', None) is not None:
                self.initial_data = data
        return super().to_internal_value(data)


class CropDataSerializer(serializers.Serializer):
    """Schema-only shape for the ``crop_data``/``image_crop_data`` JSONField
    on UserFile and RecipeImage. Never used for actual (de)serialization -
    both fields stay plain JSONField with their own imperative validation.
    UserFileSerializer.check_crop_data clamps x/y/width/height to [0,100];
    RecipeImageSerializer.check_crop_data deliberately allows negative/>100
    values (soft-clamped to [-1000,1000]/<=2000) to support non-square crops
    of non-square images. No min/max is declared here since the two models'
    rules genuinely differ - a single shared schema can't assert either
    model's range without misrepresenting the other. This exists purely so
    drf-spectacular emits a real object schema instead of `any`, so the
    generated OpenAPI client can serialize it (see anyToJSON regression)."""
    x = serializers.FloatField(required=False)
    y = serializers.FloatField(required=False)
    width = serializers.FloatField(required=False)
    height = serializers.FloatField(required=False)
    rotate = serializers.ChoiceField(choices=[0, 90, 180, 270], required=False)
    fit = serializers.BooleanField(required=False)


@extend_schema_field(CropDataSerializer(allow_null=True, required=False))
class CropDataField(serializers.JSONField):
    """Identical at runtime to JSONField - this subclass exists only so the
    `extend_schema_field` annotation lives on the class (surviving DRF's
    Field.__deepcopy__, which rebuilds fields from constructor args and
    drops attributes set on an instance) rather than a stock JSONField
    instance, which every other free-form JSONField in the app still uses
    unmodified. Same pattern already used by CustomDecimalField/
    CustomOnHandField below.

    Note: the emitted schema's nullable/readOnly flags come from this
    class-level override's own kwargs (allow_null=True, required=False
    above), not from a given instance's own kwargs - e.g. a hypothetical
    CropDataField(allow_null=False) would still emit nullable: true in the
    schema, since the override is fixed at the class level."""
    pass


class PrimaryRecipeImageMixin(serializers.Serializer):
    """Expose the derived ``image`` URL + ``image_crop_data`` of a recipe's
    primary RecipeImage (pattern-014: the legacy ``Recipe.image`` column is no
    longer read)."""
    image = serializers.SerializerMethodField('get_primary_image')
    image_crop_data = serializers.SerializerMethodField('get_primary_image_crop_data')

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_primary_image(self, obj):
        primary = get_primary_recipe_image(obj)
        if not primary or not primary.file:
            return None
        request = self.context.get('request')
        if request is not None:
            return request.build_absolute_uri(primary.file.url)
        return primary.file.url

    @extend_schema_field(CropDataSerializer(allow_null=True))
    def get_primary_image_crop_data(self, obj):
        primary = get_primary_recipe_image(obj)
        if not primary:
            return None
        return primary.crop_data


class RecipeCountMixin(serializers.ModelSerializer):
    # annotates queryset with recipe_count via RecipeCountAnnotator.annotate_recipe()
    # ORM path to this object from Recipe
    recipe_filter = None

    numrecipe = serializers.IntegerField(source='recipe_count', read_only=True)


class OpenDataModelMixin(serializers.ModelSerializer):

    def create(self, validated_data):
        if 'open_data_slug' in validated_data and validated_data['open_data_slug'] is not None and validated_data['open_data_slug'].strip() == '':
            validated_data['open_data_slug'] = None
        return super().create(validated_data)

    def update(self, instance, validated_data):
        if 'open_data_slug' in validated_data and validated_data['open_data_slug'] is not None and validated_data['open_data_slug'].strip() == '':
            validated_data['open_data_slug'] = None
        return super().update(instance, validated_data)


@extend_schema_field(float)
class CustomDecimalField(serializers.Field):
    """
    Custom decimal field to normalize useless decimal places
    and allow commas as decimal separators
    """

    def to_representation(self, value):
        if not isinstance(value, Decimal):
            value = Decimal(value)
        return round(value, 4).normalize()

    def to_internal_value(self, data):
        # a number, or text that reads as one (a comma may be the decimal separator); nothing else, and nothing that is not finite
        if isinstance(data, bool) or not isinstance(data, (int, float, str)):
            raise ValidationError('A valid number is required')
        if isinstance(data, str):
            if data == '':
                return 0
            try:
                data = float(data.replace(',', '.'))
            except ValueError:
                raise ValidationError('A valid number is required')
        try:
            finite = math.isfinite(data)
        except OverflowError:  # an integer too large for a float
            finite = False
        if not finite:
            raise ValidationError('A valid number is required')
        return data


@extend_schema_field(bool)
class CustomOnHandField(serializers.Field):
    def get_attribute(self, instance):
        return instance

    def to_representation(self, obj):
        try:
            if not self.context["request"].user.is_authenticated:
                return False
            # the list annotates every food with the same household-scoped test: no query per row
            if hasattr(obj, 'has_inventory_status'):
                return bool(obj.has_inventory_status)
            # a list of other objects that carry a food (the pantry) works the page's foods out in one query
            on_hand = self.context.get('_food_onhand')
            if on_hand is not None and obj.pk in on_hand:
                return on_hand[obj.pk]
            try:
                user_space = self.context["request"].user_space
                household = user_space.household if hasattr(user_space, 'household') else None
            except AttributeError:  # Anonymous users (using share links) don't have a household
                household = None
            from cookbook.helper.food_availability_helper import _is_available
            return Food.objects.filter(pk=obj.pk).filter(_is_available(household)).exists()
        except AttributeError:
            return False

    def to_internal_value(self, data):
        return data


class SpaceFilterSerializer(serializers.ListSerializer):
    def to_representation(self, data):
        if self.context.get('request', None) is None:
            return

        if (isinstance(data, QuerySet) and data.query.is_sliced):
            # if query is sliced it came from api request not nested serializer
            return super().to_representation(data)

        if self.child.Meta.model == User:
            # Don't return User details to anonymous users
            if isinstance(self.context['request'].user, AnonymousUser):
                data = []
            else:
                iterable = data.all() if hasattr(data, 'all') else data
                if isinstance(iterable, list) or (isinstance(iterable, QuerySet) and getattr(iterable, '_result_cache', None) is not None):
                    try:
                        new_data = []
                        for u in iterable:
                            for us in u.userspace_set.all():
                                if us.space.id == self.context['request'].space.id:
                                    new_data.append(u)
                        data = new_data
                    except Exception:
                        traceback.print_exc()
                        data = data.filter(userspace__space=self.context['request'].user.get_active_space()).all()
                else:
                    if hasattr(self.context['request'], 'space'):
                        data = data.filter(userspace__space=self.context['request'].space).all()
                    else:
                        # not sure why but this branch can be hit (just normal page load, need to see why)
                        data = data.filter(userspace__space=self.context['request'].user.get_active_space()).all()
        elif isinstance(data, list):
            data = [d for d in data if getattr(d, self.child.Meta.model.get_space_key()[0]) == self.context['request'].space]
        else:
            iterable = data.all() if hasattr(data, 'all') else data
            if isinstance(iterable, list) or (isinstance(iterable, QuerySet) and getattr(iterable, '_result_cache', None) is not None):
                keys = self.child.Meta.model.get_space_key()
                if keys == ('space',):
                    data = [d for d in iterable if getattr(d, 'space_id') == self.context['request'].space.id]
                else:
                    # use cached results here too, just dont have time to test this now, probably obj.get_space()
                    data = data.filter(**{'__'.join(self.child.Meta.model.get_space_key()): self.context['request'].space})
            else:
                data = data.filter(**{'__'.join(self.child.Meta.model.get_space_key()): self.context['request'].space})
        return super().to_representation(data)


def web_address_or_empty(value, message):
    """A stored address is shown as a link, so only web addresses are kept."""
    if not is_web_address_or_empty(value):
        raise serializers.ValidationError(message)
    return value


class UserSerializer(WritableNestedModelSerializer):
    display_name = serializers.SerializerMethodField('get_user_label')

    @extend_schema_field(str)
    def get_user_label(self, obj):
        return obj.get_user_display_name()

    class Meta:
        list_serializer_class = SpaceFilterSerializer
        model = User
        fields = ('id', 'username', 'first_name', 'last_name', 'display_name', 'is_staff', 'is_superuser', 'is_active')
        read_only_fields = ('id', 'username', 'display_name', 'is_staff', 'is_superuser', 'is_active')


# `shared` names the users something is shared with. What is written keeps only members of the request's space:
# a user of another space is dropped, as the batch update and the auto meal plan already do. The nested writer reads
# the related ids from the initial data, so that is where they are filtered. (A comment, not a docstring: the serializers
# that use this have no docstring of their own and would pass it on into the API schema.)
class SharedWithSpaceMembersMixin:
    def get_initial(self):
        initial = super().get_initial()
        shared = initial.get('shared')
        space = getattr(self.context.get('request'), 'space', None)
        if isinstance(shared, list) and space is not None:
            named = [item.get('id') for item in shared if isinstance(item, dict)]
            members = set(users_in_space(space, [int(i) for i in named if isinstance(i, (int, str)) and str(i).isdigit()]))
            initial['shared'] = [item for item in shared if isinstance(item, dict) and str(item.get('id')).isdigit() and int(item['id']) in members]
        return initial


class SharedUserSerializer(UserSerializer):
    """A user named in a `shared` list: it picks who something is shared with, it never edits that user."""

    class Meta(UserSerializer.Meta):
        read_only_fields = UserSerializer.Meta.read_only_fields + ('first_name', 'last_name')


class GroupSerializer(UniqueFieldsMixin, WritableNestedModelSerializer):
    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    def update(self, instance, validated_data):
        return instance  # cannot update group

    class Meta:
        model = Group
        fields = ('id', 'name')
        read_only_fields = ('id', 'name')


class FoodInheritFieldSerializer(UniqueFieldsMixin, WritableNestedModelSerializer):
    name = serializers.CharField(allow_null=True, allow_blank=True, required=False)
    field = serializers.CharField(allow_null=True, allow_blank=True, required=False)

    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    def update(self, instance, validated_data):
        return instance

    class Meta:
        model = FoodInheritField
        fields = ('id', 'name', 'field',)
        read_only_fields = ['id']


class UserFileSerializer(serializers.ModelSerializer):
    created_by = UserSerializer(read_only=True)
    file = serializers.FileField(write_only=True, required=False)
    file_download = serializers.SerializerMethodField('get_download_link')
    preview = serializers.SerializerMethodField('get_preview_link')
    crop_data = CropDataField(required=False, allow_null=True)

    @extend_schema_field(serializers.CharField(read_only=True))
    def get_download_link(self, obj):
        return self.context['request'].build_absolute_uri(reverse('api_download_file', args={obj.pk}))

    @extend_schema_field(serializers.CharField(read_only=True))
    def get_preview_link(self, obj):
        try:
            Image.open(obj.file.file.file)
            return self.context['request'].build_absolute_uri(obj.file.url)
        except Exception:
            # traceback.print_exc()
            return ""

    def check_file_limit(self, validated_data):
        if 'file' in validated_data:
            if self.context['request'].space.max_file_storage_mb == -1:
                raise ValidationError(_('File uploads are not enabled for this Space.'))

            try:
                current_file_size_mb = \
                    UserFile.objects.filter(space=self.context['request'].space).aggregate(Sum('file_size_kb'))[
                        'file_size_kb__sum'] / 1000
            except TypeError:
                current_file_size_mb = 0

            if ((validated_data['file'].size / 1000 / 1000 + current_file_size_mb - 5)
                    > self.context['request'].space.max_file_storage_mb != 0):
                raise ValidationError(_('You have reached your file upload limit.'))

    def check_file_type(self, validated_data):
        if 'file' in validated_data:
            if not is_file_type_allowed(validated_data['file'].name, image_only=False):
                raise ValidationError(_('The given file type is not allowed.'))

    def check_crop_data(self, validated_data):
        if 'crop_data' not in validated_data or validated_data['crop_data'] is None:
            return
        value = validated_data['crop_data']
        if not isinstance(value, dict):
            raise ValidationError(_('crop_data must be a JSON object.'))
        allowed = {'x', 'y', 'width', 'height', 'rotate', 'fit'}
        unknown = set(value.keys()) - allowed
        if unknown:
            raise ValidationError(_('Unknown crop_data fields: %(fields)s') % {'fields': ', '.join(sorted(unknown))})
        for field in ('x', 'y', 'width', 'height'):
            if field in value:
                v = value[field]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or v < 0 or v > 100:
                    raise ValidationError(_('crop_data %(field)s must be a number between 0 and 100.') % {'field': field})
        if 'rotate' in value and value['rotate'] not in (0, 90, 180, 270):
            raise ValidationError(_('crop_data rotate must be 0, 90, 180, or 270.'))

    def create(self, validated_data):
        self.check_file_limit(validated_data)
        self.check_file_type(validated_data)
        self.check_crop_data(validated_data)
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self.check_file_limit(validated_data)
        self.check_file_type(validated_data)
        self.check_crop_data(validated_data)
        return super().update(instance, validated_data)

    class Meta:
        model = UserFile
        fields = ('id', 'name', 'file', 'file_download', 'preview', 'file_size_kb', 'crop_data', 'created_by', 'created_at')
        read_only_fields = ('id', 'file_download', 'preview', 'file_size_kb', 'created_by', 'created_at')
        extra_kwargs = {"file": {"required": False, }}


class UserFileViewSerializer(serializers.ModelSerializer):
    created_by = UserSerializer(read_only=True)
    file_download = serializers.SerializerMethodField('get_download_link')
    preview = serializers.SerializerMethodField('get_preview_link')
    crop_data = CropDataField(read_only=True)

    @extend_schema_field(str)
    def get_download_link(self, obj):
        return self.context['request'].build_absolute_uri(reverse('api_download_file', args={obj.pk}))

    @extend_schema_field(str)
    def get_preview_link(self, obj):
        try:
            Image.open(obj.file.file.file)
            return self.context['request'].build_absolute_uri(obj.file.url)
        except Exception:
            # traceback.print_exc()
            return ""

    def create(self, validated_data):
        raise ValidationError('Cannot create File over this view')

    def update(self, instance, validated_data):
        return instance

    class Meta:
        model = UserFile
        fields = ('id', 'name', 'file_download', 'preview', 'file_size_kb', 'crop_data', 'created_by', 'created_at')
        read_only_fields = ('id', 'file', 'file_download', 'file_size_kb', 'preview', 'crop_data', 'created_by', 'created_at')


def clear_secrets_when_url_changes(instance, validated_data, secret_fields):
    """A stored credential must not follow a changed address: unless a new one is sent along, the old one is cleared."""
    if instance is not None and 'url' in validated_data and validated_data['url'] != instance.url:
        for name in secret_fields:
            if name not in validated_data:
                validated_data[name] = '' if not instance._meta.get_field(name).null else None
    return validated_data


class AiProviderSerializer(serializers.ModelSerializer):
    api_key = serializers.CharField(required=False, write_only=True)

    def create(self, validated_data):
        validated_data = self.handle_global_space_logic(validated_data)

        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data = self.handle_global_space_logic(validated_data, instance=instance)
        validated_data = clear_secrets_when_url_changes(instance, validated_data, ('api_key',))
        return super().update(instance, validated_data)

    def handle_global_space_logic(self, validated_data, instance=None):
        """
        allow superusers to create AI providers without a space but make sure everyone else only uses their own space
        """
        if self.context['request'].user.is_superuser:
            if ('space' not in validated_data or not validated_data['space']):
                validated_data['space'] = None
            else:
                validated_data['space'] = self.context['request'].space
        else:
            if instance:
                validated_data['space'] = instance.space
            else:
                validated_data['space'] = self.context['request'].space

        if 'log_credit_cost' in validated_data and not self.context['request'].user.is_superuser:
            del validated_data['log_credit_cost']

        return validated_data

    class Meta:
        model = AiProvider
        fields = ('id', 'name', 'description', 'api_key', 'model_name', 'url', 'log_credit_cost', 'space', 'created_at', 'updated_at')
        read_only_fields = ('created_at', 'updated_at',)


class AiLogSerializer(serializers.ModelSerializer):
    ai_provider = AiProviderSerializer(read_only=True)

    class Meta:
        model = AiLog
        fields = ('id', 'ai_provider', 'function', 'credit_cost', 'credits_from_balance', 'input_tokens', 'output_tokens', 'start_time', 'end_time', 'created_by', 'created_at',
                  'updated_at')
        read_only_fields = ('__all__',)


class SpaceSerializer(WritableNestedModelSerializer):
    created_by = UserSerializer(read_only=True)
    user_count = serializers.SerializerMethodField('get_user_count', read_only=True)
    recipe_count = serializers.SerializerMethodField('get_recipe_count', read_only=True)
    file_size_mb = serializers.SerializerMethodField('get_file_size_mb', read_only=True)
    ai_monthly_credits_used = serializers.SerializerMethodField('get_ai_monthly_credits_used', read_only=True)
    ai_default_provider = AiProviderSerializer(required=False, allow_null=True)
    food_inherit = FoodInheritFieldSerializer(many=True, required=False)
    image = UserFileViewSerializer(required=False, many=False, allow_null=True)
    nav_logo = UserFileViewSerializer(required=False, many=False, allow_null=True)
    custom_space_theme = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_32 = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_128 = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_144 = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_180 = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_192 = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_512 = UserFileViewSerializer(required=False, many=False, allow_null=True)
    logo_color_svg = UserFileViewSerializer(required=False, many=False, allow_null=True)

    @extend_schema_field(int)
    def get_user_count(self, obj):
        return UserSpace.objects.filter(space=obj).count()

    @extend_schema_field(int)
    def get_recipe_count(self, obj):
        return Recipe.objects.filter(space=obj).count()

    @extend_schema_field(int)
    def get_ai_monthly_credits_used(self, obj):
        return get_monthly_token_usage(obj)

    @extend_schema_field(float)
    def get_file_size_mb(self, obj):
        try:
            return UserFile.objects.filter(space=obj).aggregate(Sum('file_size_kb'))['file_size_kb__sum'] / 1000
        except TypeError:
            return 0

    def create(self, validated_data):
        if Space.objects.filter(created_by=self.context['request'].user).count() >= self.context['request'].user.userpreference.max_owned_spaces:
            raise serializers.ValidationError(
                _('You have the reached the maximum amount of spaces that can be owned by you.') + f' ({self.context['request'].user.userpreference.max_owned_spaces})')

        name = None
        if 'name' in validated_data:
            name = validated_data['name']
        user_space = create_space_for_user(self.context['request'].user, name)
        return user_space.space

    def update(self, instance, validated_data):
        validated_data = self.filter_superuser_parameters(validated_data)

        if 'name' in validated_data:
            if Space.objects.filter(Q(name=validated_data['name']), ~Q(pk=instance.pk)).exists():
                raise ValidationError(_('Space Name must be unique.'))

        return super().update(instance, validated_data)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        if request is not None and not self.sees_the_ai_balance(request.user, instance):
            data.pop('ai_credits_balance', None)  # a guest does not see what the space has left
        return data

    @staticmethod
    def sees_the_ai_balance(user, space):
        if user.is_superuser:
            return True
        with scopes_disabled():
            return UserSpace.objects.filter(user=user, space=space, groups__name__in=('user', 'admin')).exists()

    def filter_superuser_parameters(self, validated_data):
        if 'ai_enabled' in validated_data and not self.context['request'].user.is_superuser:
            del validated_data['ai_enabled']

        if 'ai_credits_monthly' in validated_data and not self.context['request'].user.is_superuser:
            del validated_data['ai_credits_monthly']

        if 'ai_credits_balance' in validated_data and not self.context['request'].user.is_superuser:
            del validated_data['ai_credits_balance']

        return validated_data

    class Meta:
        model = Space
        fields = (
            'id', 'name', 'created_by', 'created_at', 'message', 'max_recipes', 'max_file_storage_mb', 'max_users',
            'allow_sharing', 'demo', 'food_inherit', 'user_count', 'recipe_count', 'file_size_mb',
            'image', 'nav_logo', 'space_theme', 'custom_space_theme', 'nav_bg_color',
            'logo_color_32', 'logo_color_128', 'logo_color_144', 'logo_color_180', 'logo_color_192', 'logo_color_512', 'logo_color_svg', 'ai_credits_monthly',
            'ai_credits_balance', 'ai_monthly_credits_used', 'ai_enabled', 'ai_default_provider', 'space_setup_completed', 'household_setup_completed')
        read_only_fields = (
            'id', 'created_by', 'created_at', 'max_recipes', 'max_file_storage_mb', 'max_users', 'allow_sharing',
            'demo', 'ai_monthly_credits_used')


class HouseholdSerializer(WritableNestedModelSerializer):

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = Household
        fields = ('id', 'name', 'created_at', 'updated_at')
        read_only_fields = ('id', 'created_at', 'updated_at',)


class UserSpaceSerializer(WritableNestedModelSerializer):
    user = UserSerializer(read_only=True)
    groups = GroupSerializer(many=True)
    household = HouseholdSerializer(allow_null=True, required=False)

    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    def validate_active(self, value):
        # which space is active is the user's own choice, made by switching space: an owner changing it here could leave a member with two active spaces or none
        if self.instance is not None and value != self.instance.active:
            raise ValidationError(_('The active space of a user can only be changed by switching space.'))
        return value

    class Meta:
        model = UserSpace
        fields = ('id', 'user', 'space', 'groups', 'household', 'active', 'internal_note', 'invite_link', 'created_at', 'updated_at',)
        read_only_fields = ('id', 'invite_link', 'created_at', 'updated_at', 'space')


class UserSpaceCreateUserSerializer(serializers.Serializer):
    """
    Input for an admin creating a user directly, without an invite. The password has to pass the instance's
    password validators (AUTH_PASSWORD_VALIDATORS), checked against the new user's own username and email.
    """
    username = serializers.CharField(max_length=150, validators=User._meta.get_field('username').validators)
    password = serializers.CharField(write_only=True, style={'input_type': 'password'})
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    group = serializers.ChoiceField(choices=['guest', 'user', 'admin'], default='user')

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise ValidationError(_('A user with that username already exists.'))
        return value

    def validate(self, attrs):
        try:
            validate_password(attrs['password'], User(username=attrs['username'], email=attrs['email']))
        except DjangoValidationError as e:
            raise ValidationError({'password': list(e.messages)})
        return attrs

    def create(self, validated_data):
        raise NotImplementedError

    def update(self, instance, validated_data):
        raise NotImplementedError


class SpacedModelSerializer(serializers.ModelSerializer):
    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)


class ShoppingListSerializer(SpacedModelSerializer, WritableNestedModelSerializer):

    def create(self, validated_data):
        validated_data['name'] = validated_data.get('name', '').strip()
        space = validated_data.pop('space', self.context['request'].space)
        obj, created = ShoppingList.objects.get_or_create(name__iexact=validated_data['name'], space=space, defaults=validated_data)
        return obj

    def validate_name(self, value):
        # a rename to a name the space already has would make two lists of one name (a create with a taken name returns that list instead)
        if self.instance is not None:
            taken = ShoppingList.objects.filter(name__iexact=value.strip(), space=self.context['request'].space).exclude(pk=self.instance.pk)
            if taken.exists():
                raise serializers.ValidationError(f'{value} already exists')
        return value

    class Meta:
        model = ShoppingList
        fields = ('id', 'name', 'description', 'color',)
        read_only_fields = ('id',)


class MealTypeSerializer(SpacedModelSerializer, WritableNestedModelSerializer):

    def create(self, validated_data):
        validated_data['name'] = validated_data['name'].strip()
        space = validated_data.pop('space', self.context['request'].space)
        validated_data['created_by'] = self.context['request'].user
        # the name is unique in the space (not per member), so the lookup does not include who made it
        obj, created = MealType.objects.get_or_create(name__iexact=validated_data['name'], space=space, defaults=validated_data)
        return obj

    def validate_name(self, value):
        # a rename to a name the space already has would break the unique constraint (a create with a taken name returns that meal type instead)
        if self.instance is not None:
            taken = MealType.objects.filter(name__iexact=value.strip(), space=self.context['request'].space).exclude(pk=self.instance.pk)
            if taken.exists():
                raise serializers.ValidationError(f'{value} already exists')
        return value

    class Meta:
        list_serializer_class = SpaceFilterSerializer
        model = MealType
        fields = ('id', 'name', 'order', 'time', 'color', 'created_by')
        read_only_fields = ('created_by',)


class UserPreferenceSerializer(WritableNestedModelSerializer):
    user = UserSerializer(read_only=True)
    food_inherit_default = serializers.SerializerMethodField('get_food_inherit_defaults')
    default_meal_type = MealTypeSerializer(required=False, allow_null=True)
    food_children_exist = serializers.SerializerMethodField('get_food_children_exist')
    image = UserFileViewSerializer(required=False, allow_null=True, many=False)

    @extend_schema_field(FoodInheritFieldSerializer)
    def get_food_inherit_defaults(self, obj):
        return FoodInheritFieldSerializer(obj.user.get_active_space().food_inherit.all(), many=True).data

    @extend_schema_field(bool)
    def get_food_children_exist(self, obj):
        space = getattr(self.context.get('request', None), 'space', None)
        return Food.objects.filter(depth__gt=0, space=space).exists()

    def validate_start_page_sections(self, value):
        ALLOWED_KEYS = {"mode", "enabled", "min_recipes", "filter_id", "randomize"}

        if not isinstance(value, list):
            raise ValidationError("Must be a list")
        if len(value) > 20:
            raise ValidationError("Max 20 sections")
        for entry in value:
            if not isinstance(entry, dict):
                raise ValidationError("Each entry must be an object")
            if set(entry.keys()) - ALLOWED_KEYS:
                raise ValidationError(f"Unknown keys: {set(entry.keys()) - ALLOWED_KEYS}")
            if "mode" not in entry or "enabled" not in entry:
                raise ValidationError("mode and enabled are required")
            if entry["mode"] not in UserPreference.SECTION_MODES:
                raise ValidationError(f"Invalid mode: {entry['mode']}")
            if not isinstance(entry["enabled"], bool):
                raise ValidationError("enabled must be boolean")
            if "min_recipes" in entry:
                if not isinstance(entry["min_recipes"], int) or isinstance(entry["min_recipes"], bool) or entry["min_recipes"] < 0:
                    raise ValidationError("min_recipes must be a non-negative integer")
            if "filter_id" in entry:
                if not isinstance(entry["filter_id"], int) or isinstance(entry["filter_id"], bool) or entry["filter_id"] < 1:
                    raise ValidationError("filter_id must be a positive integer")
            if "randomize" in entry and not isinstance(entry["randomize"], bool):
                raise ValidationError("randomize must be boolean")
        return value

    def update(self, instance, validated_data):
        with scopes_disabled():
            return super().update(instance, validated_data)

    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    class Meta:
        model = UserPreference
        fields = (
            'user', 'image', 'theme', 'nav_bg_color', 'nav_show_logo', 'default_unit', 'default_page',
            'use_fractions',
            'nav_sticky',
            'ingredient_decimals', 'comments', 'shopping_auto_sync', 'mealplan_autoadd_shopping',
            'food_inherit_default', 'default_delay',
            'mealplan_autoinclude_related', 'shopping_recent_days',
            'csv_delim', 'csv_prefix', 'shopping_update_food_lists', 'default_meal_type',
            'filter_to_supermarket', 'shopping_add_onhand', 'left_handed', 'show_step_ingredients',
            'food_children_exist', 'start_page_sections'
        )
        read_only_fields = ('user',)


class SearchFieldsSerializer(UniqueFieldsMixin, WritableNestedModelSerializer):
    name = serializers.CharField(allow_null=True, allow_blank=True, required=False)
    field = serializers.CharField(allow_null=True, allow_blank=True, required=False)

    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    def update(self, instance, validated_data):
        return instance

    class Meta:
        model = SearchFields
        fields = ('id', 'name', 'field',)
        read_only_fields = ('id',)


class SearchPreferenceSerializer(WritableNestedModelSerializer):
    user = UserSerializer(read_only=True)

    unaccent = SearchFieldsSerializer(many=True, allow_null=True, required=False)
    icontains = SearchFieldsSerializer(many=True, allow_null=True, required=False)
    istartswith = SearchFieldsSerializer(many=True, allow_null=True, required=False)
    trigram = SearchFieldsSerializer(many=True, allow_null=True, required=False)
    fulltext = SearchFieldsSerializer(many=True, allow_null=True, required=False)

    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    class Meta:
        model = SearchPreference
        fields = ('user', 'search', 'lookup', 'unaccent', 'icontains', 'istartswith', 'trigram', 'fulltext', 'trigram_threshold', 'lookup_threshold')
        read_only_fields = ('user',)


class ConnectorConfigSerializer(SpacedModelSerializer):

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        return super().create(validated_data)

    def update(self, instance, validated_data):
        return super().update(instance, clear_secrets_when_url_changes(instance, validated_data, ('token',)))

    class Meta:
        model = ConnectorConfig
        fields = (
            'id', 'name', 'type', 'url', 'token', 'todo_entity', 'enabled',
            'on_shopping_list_entry_created_enabled', 'on_shopping_list_entry_updated_enabled',
            'on_shopping_list_entry_deleted_enabled', 'supports_description_field', 'created_by'
        )

        read_only_fields = ('created_by',)

        extra_kwargs = {
            'token': {'write_only': True},
        }


class StorageSerializer(WritableNestedModelSerializer, SpacedModelSerializer):

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        return super().create(validated_data)

    def update(self, instance, validated_data):
        return super().update(instance, clear_secrets_when_url_changes(instance, validated_data, ('password', 'token')))

    class Meta:
        model = Storage
        fields = (
            'id', 'name', 'method', 'username', 'password',
            'token', 'url', 'path', 'created_by'
        )

        read_only_fields = ('id', 'created_by',)

        extra_kwargs = {
            'password': {'write_only': True},
            'token': {'write_only': True},
        }


class RecipeImportSerializer(WritableNestedModelSerializer, SpacedModelSerializer):
    storage = StorageSerializer()

    class Meta:
        model = RecipeImport
        fields = ('id', 'storage', 'name', 'file_uid', 'file_path', 'created_at')


class SyncSerializer(WritableNestedModelSerializer, SpacedModelSerializer):
    storage = StorageSerializer()

    class Meta:
        model = Sync
        fields = (
            'id', 'storage', 'path', 'active', 'last_checked',
            'created_at', 'updated_at'
        )


class SyncLogSerializer(SpacedModelSerializer):
    sync = SyncSerializer(read_only=True)

    class Meta:
        model = SyncLog
        fields = ('id', 'sync', 'status', 'msg', 'created_at')


class KeywordLabelSerializer(serializers.ModelSerializer):
    label = serializers.SerializerMethodField('get_label')

    @extend_schema_field(str)
    def get_label(self, obj):
        return obj.name

    class Meta:
        list_serializer_class = SpaceFilterSerializer
        model = Keyword
        fields = ('id', 'label')
        read_only_fields = ('id', 'label')


class KeywordSerializer(BatchPreparedMixin, UniqueFieldsMixin, RecipeCountMixin):
    label = serializers.SerializerMethodField('get_label', allow_null=False)
    parent = IntegerField(read_only=True)

    def prepare(self, keywords):
        Keyword.prime_ancestors(keywords)  # every keyword names its parent and full name: one query for the page instead of two per keyword

    recipe_filter = 'keywords'

    @extend_schema_field(str)
    def get_label(self, obj):
        return obj.name

    def create(self, validated_data):
        # since multi select tags dont have id's
        # duplicate names might be routed to create
        name = validated_data.pop('name').strip()
        space = validated_data.pop('space', self.context['request'].space)
        obj, created = Keyword.objects.get_or_create(name=name, space=space, defaults=validated_data)
        return obj

    class Meta:
        model = Keyword
        fields = (
            'id', 'name', 'label', 'description', 'parent', 'numchild', 'numrecipe', 'created_at',
            'updated_at', 'full_name')
        read_only_fields = ('id', 'label', 'numchild', 'numrecipe', 'parent')


class UnitSerializer(UniqueFieldsMixin, RecipeCountMixin, OpenDataModelMixin):
    recipe_filter = 'steps__ingredients__unit'

    def create(self, validated_data):
        #  get_or_create drops any field that contains '__' when creating so values must be included in validated data
        space = validated_data.pop('space', self.context['request'].space)
        if x := validated_data.get('name', None):
            validated_data['name'] = x.strip()
        if x := validated_data.get('plural_name', None):
            validated_data['plural_name'] = x.strip()

        if unit := Unit.objects.filter(
                Q(name__iexact=validated_data['name']) | Q(plural_name__iexact=validated_data['name']),
                space=space).first():
            return unit

        obj, created = Unit.objects.get_or_create(name__iexact=validated_data['name'], space=space,
                                                  defaults=validated_data)
        return obj

    def update(self, instance, validated_data):
        if name := validated_data.get('name', None):
            validated_data['name'] = name.strip()
        if plural_name := validated_data.get('plural_name', None):
            validated_data['plural_name'] = plural_name.strip()
        return super(UnitSerializer, self).update(instance, validated_data)

    class Meta:
        model = Unit
        fields = ('id', 'name', 'plural_name', 'description', 'base_unit', 'numrecipe', 'open_data_slug')
        read_only_fields = ('id', 'numrecipe')


class SupermarketCategorySerializer(UniqueFieldsMixin, WritableNestedModelSerializer, OpenDataModelMixin):

    def create(self, validated_data):
        validated_data['name'] = validated_data['name'].strip()
        space = validated_data.pop('space', self.context['request'].space)
        obj, created = SupermarketCategory.objects.get_or_create(name__iexact=validated_data['name'], space=space,
                                                                 defaults=validated_data)
        return obj

    def update(self, instance, validated_data):
        return super(SupermarketCategorySerializer, self).update(instance, validated_data)

    class Meta:
        model = SupermarketCategory
        fields = ('id', 'name', 'description', 'open_data_slug')


class SupermarketCategoryRelationSerializer(WritableNestedModelSerializer):
    category = SupermarketCategorySerializer()

    def update(self, instance, validated_data):
        # a reorder sends the category along: it is looked up by id, its fields are not written from this request
        sent = validated_data.pop('category', None)
        category_id = (self.initial_data.get('category') or {}).get('id') if sent is not None else None
        if category_id is not None and category_id != instance.category_id:
            category = SupermarketCategory.objects.filter(id=category_id, space=self.context['request'].space).first()
            if category is None:
                raise serializers.ValidationError({'category': [_('Invalid pk "{pk}" - object does not exist.').format(pk=category_id)]})
            validated_data['category'] = category
        return super().update(instance, validated_data)

    class Meta:
        model = SupermarketCategoryRelation
        fields = ('id', 'category', 'supermarket', 'order')


class SupermarketSerializer(UniqueFieldsMixin, SpacedModelSerializer, WritableNestedModelSerializer, OpenDataModelMixin):
    category_to_supermarket = SupermarketCategoryRelationSerializer(many=True, read_only=True)
    shopping_lists = ShoppingListSerializer(many=True, required=False)

    def create(self, validated_data):
        validated_data['name'] = validated_data['name'].strip()
        space = validated_data.pop('space', self.context['request'].space)
        obj, created = Supermarket.objects.get_or_create(name__iexact=validated_data['name'], space=space,
                                                         defaults=validated_data)
        return obj

    class Meta:
        model = Supermarket
        fields = ('id', 'name', 'description', 'shopping_lists', 'category_to_supermarket', 'open_data_slug')


class PropertyTypeSerializer(OpenDataModelMixin, WritableNestedModelSerializer, UniqueFieldsMixin):
    id = serializers.IntegerField(required=False)
    order = IntegerField(default=0, required=False)

    def create(self, validated_data):
        validated_data['name'] = validated_data['name'].strip()
        validated_data.pop('id', None)  # a type is found by its name in the space; an id from the client may be one of another space
        space = validated_data.pop('space', self.context['request'].space)
        obj, created = PropertyType.objects.get_or_create(name__iexact=validated_data['name'], space=space,
                                                          defaults=validated_data)
        return obj

    class Meta:
        model = PropertyType
        fields = ('id', 'name', 'unit', 'description', 'order', 'open_data_slug', 'fdc_id',)


class PropertySerializer(UniqueFieldsMixin, WritableNestedModelSerializer):
    property_type = PropertyTypeSerializer()
    property_amount = CustomDecimalField(allow_null=True)

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = Property
        fields = ('id', 'property_amount', 'property_type')


class RecipeSimpleSerializer(WritableNestedModelSerializer):
    url = serializers.SerializerMethodField('get_url')

    @extend_schema_field(str)
    def get_url(self, obj):
        return f'recipe/{obj.pk}'

    def create(self, validated_data):
        # don't allow writing to Recipe via this API
        return Recipe.objects.get(**validated_data)

    def update(self, instance, validated_data):
        # don't allow writing to Recipe via this API
        return instance

    class Meta:
        model = Recipe
        fields = ('id', 'name', 'url')


class RecipeFlatSerializer(PrimaryRecipeImageMixin, WritableNestedModelSerializer):

    def create(self, validated_data):
        # don't allow writing to Recipe via this API
        return Recipe.objects.get(**validated_data)

    def update(self, instance, validated_data):
        # don't allow writing to Recipe via this API
        return Recipe.objects.get(**validated_data)

    class Meta:
        model = Recipe
        fields = ('id', 'name', 'image', 'image_crop_data')
        read_only_fields = ('id', 'name', 'image', 'image_crop_data')


def food_names_to_create(validated_data):
    """the trimmed name and plural name of a food about to be created; takes the plural name out of validated_data"""
    name = validated_data['name'].strip()
    plural_name = validated_data.pop('plural_name', None)
    return name, plural_name.strip() if plural_name else plural_name


def food_with_name(name):
    """a food that already has this name, or this plural name, in any case (of the space the request is scoped to)"""
    return Food.objects.filter(Q(name__iexact=name) | Q(plural_name__iexact=name)).first()


class FoodSimpleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Food
        fields = ('id', 'name', 'plural_name')


class FoodSerializer(BatchPreparedMixin, UniqueFieldsMixin, WritableNestedModelSerializer, RecipeCountMixin, OpenDataModelMixin):
    def prepare(self, foods):
        """What every food of the page says about itself, worked out once for the page: the relations it shows, its place in the tree, whether it and its substitutes are on hand."""
        # what is already loaded (by a list's own prefetch) is skipped; the rest is one query per relation for the page
        prefetch_related_objects(foods, 'substitute', 'shopping_lists', 'inherit_fields', 'child_inherit_fields', Prefetch('properties', queryset=Property.objects.select_related('property_type')),
                                 'supermarket_category', 'recipe', 'properties_food_unit', 'preferred_unit', 'preferred_shopping_unit')
        Food.prime_ancestors(foods)
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return
        from cookbook.helper.food_availability_helper import compute_available_substitutes, compute_substitute_flags
        user_space = getattr(request, 'user_space', None)
        household = getattr(user_space, 'household', None)
        by_id = {food.id: food for food in foods}
        sub_onhand, sub_inventory = compute_substitute_flags(list(by_id.values()), household)
        self.context.setdefault('_substitute_onhand', {}).update(sub_onhand)
        self.context.setdefault('_substitute_inventory', {}).update(sub_inventory)
        # a list shows no available substitutes (get_available_substitutes), so only a detail or a nested food needs them
        if getattr(self.context.get('view'), 'action', None) != 'list' and user_space is not None and (household is not None or get_household_user_ids(user_space)):
            self.context.setdefault('_available_substitutes', {}).update(compute_available_substitutes(list(by_id.values()), household))
        # a list that annotated its foods (has_inventory_status) already knows; the others are asked once
        unknown = [food_id for food_id, food in by_id.items() if not hasattr(food, 'has_inventory_status')]
        if unknown:
            on_hand = self.context.setdefault('_food_onhand', {})
            on_hand.update(dict.fromkeys(unknown, False))
            if household is not None:
                stocked = InventoryEntry.objects.filter(food_id__in=unknown, amount__gt=0, inventory_location__household=household).values_list('food_id', flat=True)
                on_hand.update(dict.fromkeys(stocked, True))

    supermarket_category = SupermarketCategorySerializer(allow_null=True, required=False)
    recipe = RecipeSimpleSerializer(allow_null=True, required=False)
    shopping = serializers.CharField(source='shopping_status', read_only=True)
    inherit_fields = FoodInheritFieldSerializer(many=True, allow_null=True, required=False)
    child_inherit_fields = FoodInheritFieldSerializer(many=True, allow_null=True, required=False)
    food_onhand = CustomOnHandField(required=False, allow_null=True)
    substitute_onhand = serializers.SerializerMethodField('get_substitute_onhand')
    available_substitutes = serializers.SerializerMethodField('get_available_substitutes')
    in_inventory = serializers.CharField(source='has_inventory_status', read_only=True)
    earliest_expiry = serializers.SerializerMethodField('get_earliest_expiry')
    substitute_inventory = serializers.SerializerMethodField('get_substitute_inventory')
    substitute = FoodSimpleSerializer(many=True, allow_null=True, required=False)
    # Only set when tree_search=true + filters expand the food list with the
    # ancestors of the matches (E-8). True = matched the filter; False = ancestor
    # context; None = not in a filter-expanded response.
    matched_filter = serializers.SerializerMethodField('get_matched_filter')
    parent = IntegerField(read_only=True)
    shopping_lists = ShoppingListSerializer(many=True, required=False)
    properties = PropertySerializer(many=True, allow_null=True, required=False)
    properties_food_unit = UnitSerializer(allow_null=True, required=False)
    preferred_unit = UnitSerializer(allow_null=True, required=False)
    preferred_shopping_unit = UnitSerializer(allow_null=True, required=False)
    properties_food_amount = CustomDecimalField(required=False)
    food_image = UserFileViewSerializer(required=False, allow_null=True)

    recipe_filter = 'steps__ingredients__food'

    def validate_substitute(self, value):
        """A substitute is a food that already exists in the space; nothing here creates one (it would have no space)."""
        request = self.context.get('request')
        sent = (self.initial_data.get('substitute') or []) if request is not None and hasattr(self, 'initial_data') else []  # a nested food has no initial_data
        ids = {item.get('id') if isinstance(item, dict) else item for item in sent} - {None}
        if ids and Food.objects.filter(id__in=ids, space=request.space).count() != len(ids):
            raise ValidationError(_('A substitute has to be an existing food of your space.'))
        return value

    def _substitute_candidates_filter(self, obj):
        """Build the Q filter matching this food's substitute candidates:
        direct substitutes plus (when flagged) siblings and descendants.
        Shared by get_substitute_onhand and get_available_substitutes so the
        two fields can't drift out of agreement on which foods are eligible.
        """
        filter = Q(id__in=obj.substitute.all())
        if obj.substitute_siblings:
            sibling_path = Food.sibling_path_prefix(obj.path, obj.depth)
            if sibling_path is not None:
                filter |= Q(path__startswith=sibling_path, depth=obj.depth)
        if obj.substitute_children:
            filter |= Q(path__startswith=obj.path, depth__gt=obj.depth)
        return filter

    @extend_schema_field(bool)
    def get_substitute_onhand(self, obj):
        # Use batch-computed cache from FoodViewSet.list() when available
        cached = self.context.get('_substitute_onhand')
        if cached is not None and obj.id in cached:
            return cached[obj.id]
        # Fallback for single-object serialization (retrieve, create, etc.)
        try:
            if not self.context["request"].user.is_authenticated:
                return False
            try:
                user_space = self.context["request"].user_space
                household = user_space.household if hasattr(user_space, 'household') else None
            except AttributeError:
                household = None
            from cookbook.helper.food_availability_helper import _is_available
            return Food.objects.filter(self._substitute_candidates_filter(obj)).filter(_is_available(household)).exists()
        except AttributeError:
            return False

    @extend_schema_field(FoodSimpleSerializer(many=True))
    def get_available_substitutes(self, obj):
        """Return the subset of this food's substitutes (direct + siblings/
        children when flagged) that are currently on-hand for the caller's
        household.
        Returns a list of FoodSimpleSerializer-shaped dicts. Empty list for
        anonymous callers, no shared users, or no on-hand substitutes.
        """
        view = self.context.get("view")
        if view is not None and getattr(view, "action", None) == "list":
            return []
        try:
            if not self.context["request"].user.is_authenticated:
                return []
            try:
                user_space = self.context["request"].user_space
                shared_users = get_household_user_ids(user_space)
                household = user_space.household if hasattr(user_space, 'household') else None
            except AttributeError:
                return []
            if not shared_users and household is None:
                return []
            prepared = self.context.get('_available_substitutes')  # worked out for the whole page by prepare()
            if prepared is not None and obj.id in prepared:
                return FoodSimpleSerializer(prepared[obj.id], many=True, context=self.context).data
            from cookbook.helper.food_availability_helper import _is_available
            available = Food.objects.filter(self._substitute_candidates_filter(obj)).filter(_is_available(household)).distinct()
            return FoodSimpleSerializer(available, many=True, context=self.context).data
        except AttributeError:
            return []

    @extend_schema_field(bool)
    def get_substitute_inventory(self, obj):
        # Use batch-computed cache from FoodViewSet.list() when available
        cached = self.context.get('_substitute_inventory')
        if cached is not None and obj.id in cached:
            return cached[obj.id]
        # Fallback for single-object serialization (retrieve, create, etc.).
        # Must scope inventory to the caller's household to match the batch/list
        # path (FoodViewSet._compute_substitute_flags), otherwise retrieve would
        # report another household's inventory as available.
        try:
            try:
                household = self.context["request"].user_space.household
            except AttributeError:
                household = None
            # Strictly household-scoped (FR-B4): household=None → IS NULL → no inventory.
            inventory_q = Q(inventoryentry__amount__gt=0, inventoryentry__inventory_location__household=household)
            return Food.objects.filter(self._substitute_candidates_filter(obj)).filter(inventory_q).exists()
        except AttributeError:
            return False

    @extend_schema_field(bool)
    def get_matched_filter(self, obj):
        """None for non-expanded responses, bool when tree_search=true (E-8)."""
        return getattr(obj, 'matched_filter', None)

    @extend_schema_field(serializers.DateField(allow_null=True))
    def get_earliest_expiry(self, obj):
        """MIN(expires) over the household's dated on-hand lots (FR-I2), tolerant of querysets
        that don't annotate it — e.g. the flat food list (FR-I6) — where it is None."""
        return getattr(obj, 'earliest_expiry', None)

    def _onhand_household_or_raise(self):
        """Resolve the request's household for a food_onhand write, or 400 if it has none.

        The pantry is household-scoped, so a food_onhand toggle requires one — fail loudly here
        rather than silently no-op (P1.3-B decision).
        """
        user_space = getattr(self.context['request'], 'user_space', None)
        household = getattr(user_space, 'household', None)
        if household is None:
            raise ValidationError({'food_onhand': _('Marking a food on-hand requires a household. Set up a household first.')})
        return user_space, household

    def _apply_food_onhand(self, food, onhand):
        """Route the food_onhand toggle (FR-I1) through household inventory instead of onhand_users (FR-L1).

        ``onhand=True`` creates one on-hand lot at the household default location (idempotent —
        skipped if one already exists); ``onhand=False`` zeroes the household's lots. Either way the
        caller's shared users are removed from the legacy ``onhand_users`` (data cleanup — availability
        is inventory-only now). Delegates to the shared ``set_food_onhand`` helper.
        """
        from cookbook.helper.inventory_helper import set_food_onhand
        request = self.context['request']
        user_space, household = self._onhand_household_or_raise()
        shared_users = User.objects.filter(id__in=get_household_user_ids(user_space))
        set_food_onhand(food, onhand, user=request.user, space=request.space, household=household, shared_users=shared_users)

    def validate_url(self, value):
        return web_address_or_empty(value, _('The website has to be a web address (http or https).'))

    def validate_properties(self, value):
        # the nested write loads a property by the id in the body: only the properties of this food may be named, not those of another food
        if not hasattr(self, 'initial_data'):
            return value  # a food nested in an ingredient: its properties are not written from there
        own_ids = set(self.instance.properties.values_list('id', flat=True)) if self.instance else set()
        for sent in self.initial_data.get('properties') or []:
            if isinstance(sent, dict) and sent.get('id') and sent['id'] not in own_ids:
                raise serializers.ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=sent['id']))
        return value

    def validate_recipe(self, value):
        # a food is linked to a recipe the same way it is looked up on save, and only to one the user may see
        if value:
            matches = list(Recipe.objects.filter(**value)[:2])
            if len(matches) != 1:  # none, or a name that more than one recipe has
                raise serializers.ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=value.get('id')))
            recipe = matches[0]
            if not can_view_recipe(self.context['request'].user, recipe):
                raise serializers.ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=recipe.pk))
        return value

    def create(self, validated_data):
        name, plural_name = food_names_to_create(validated_data)

        if food := food_with_name(name):
            return food

        space = validated_data.pop('space', self.context['request'].space)
        # supermarket category needs to be handled manually as food.get or create does not create nested serializers unlike a super.create of serializer
        if 'supermarket_category' in validated_data and validated_data['supermarket_category']:
            sm_category = validated_data['supermarket_category']
            sc_name = sm_category.pop('name', None)
            validated_data['supermarket_category'], sc_created = SupermarketCategory.objects.get_or_create(
                name__iexact=sc_name,
                space=space, defaults={**sm_category, 'name': sc_name})
        onhand = validated_data.pop('food_onhand', None)
        if onhand is not None:
            self._onhand_household_or_raise()  # fail before creating the food if no household
        if recipe := validated_data.get('recipe', None):
            validated_data['recipe'] = Recipe.objects.get(**recipe)

        def unit_named(name):
            # a unit that is named and does not exist yet is made, like the units of an ingredient, so the field is not left empty
            return Unit.objects.filter(name=name, space=space).first() or Unit.objects.create(name=name, space=space)

        if properties_food_unit := validated_data.pop('properties_food_unit', None):
            properties_food_unit = unit_named(properties_food_unit['name'])

        # resolve the pantry unit FKs by name so they land in get_or_create's defaults as instances
        for unit_field in ('preferred_unit', 'preferred_shopping_unit'):
            if nested := validated_data.get(unit_field, None):
                validated_data[unit_field] = unit_named(nested['name'])

        properties = validated_data.pop('properties', None)
        # a property type of another space is refused before the food is created
        property_types = {p['property_type']['id']: PropertyType.objects.filter(id=p['property_type']['id'], space=space).first() for p in properties or []}
        if any(property_type is None for property_type in property_types.values()):
            raise ValidationError({'properties': [_('Invalid pk "{pk}" - object does not exist.').format(pk=pk) for pk, pt in property_types.items() if pt is None]})

        obj, created = Food.objects.get_or_create(name=name, plural_name=plural_name, space=space,
                                                  properties_food_unit=properties_food_unit,
                                                  defaults=validated_data)

        if properties and len(properties) > 0:
            for p in properties:
                obj.properties.add(Property.objects.create(property_type=property_types[p['property_type']['id']],
                                                           property_amount=p['property_amount'], space=space))

        if onhand is not None:
            self._apply_food_onhand(obj, onhand)

        return obj

    def update(self, instance, validated_data):
        if name := validated_data.get('name', None):
            validated_data['name'] = name.strip()
        if plural_name := validated_data.get('plural_name', None):
            validated_data['plural_name'] = plural_name.strip()
        # food_onhand routes to household inventory (FR-L1) — apply before saving so a missing
        # household fails the whole request instead of persisting a partial update
        onhand = validated_data.pop('food_onhand', None)
        reset_inherit = self.initial_data.get('reset_inherit', False)
        if onhand is not None:
            self._apply_food_onhand(instance, onhand)

        # update before resetting inheritance
        saved_instance = super(FoodSerializer, self).update(instance, validated_data)
        if reset_inherit and (r := self.context.get('request', None)):
            Food.reset_inheritance(food=saved_instance, space=r.space)
        return saved_instance

    class Meta:
        model = Food
        fields = (
            'id', 'name', 'plural_name', 'description', 'shopping', 'recipe', 'url', 'properties', 'properties_food_amount', 'properties_food_unit', 'fdc_id',
            'food_onhand', 'supermarket_category', 'food_image', 'parent', 'numchild', 'numrecipe', 'inherit_fields', 'full_name', 'ignore_shopping',
            'substitute', 'substitute_siblings', 'substitute_children', 'substitute_onhand', 'available_substitutes', 'child_inherit_fields', 'open_data_slug', 'shopping_lists',
            'in_inventory', 'earliest_expiry', 'substitute_inventory', 'matched_filter',
            'preferred_unit', 'preferred_shopping_unit', 'shelf_life_days', 'shelf_life_days_frozen', 'shelf_life_days_opened', 'shopping_amount',
        )
        read_only_fields = ('id', 'numchild', 'parent', 'numrecipe')


class IngredientSimpleSerializer(WritableNestedModelSerializer):
    food = FoodSimpleSerializer(allow_null=True)
    unit = UnitSerializer(allow_null=True)
    amount = CustomDecimalField()
    checked = serializers.BooleanField(read_only=True, default=False, help_text='Just laziness to have a checked field on the frontend API client')

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop('original_text', None)
        return super().update(instance, validated_data)

    class Meta:
        model = Ingredient
        fields = (
            'id', 'food', 'unit', 'amount', 'note', 'order',
            'is_header', 'no_amount', 'original_text', 'checked',
        )


class IngredientSerializer(BatchPreparedMixin, IngredientSimpleSerializer):
    food = FoodSerializer(allow_null=True)
    used_in_recipes = serializers.SerializerMethodField('get_used_in_recipes')
    conversions = serializers.SerializerMethodField('get_conversions')

    @extend_schema_field(list)
    def get_used_in_recipes(self, obj):
        used_in = []
        for s in obj.step_set.all():
            for r in s.recipe_set.all():
                used_in.append({'id': r.id, 'name': r.name})
        return used_in

    @extend_schema_field(list)
    def get_conversions(self, obj):
        if obj.unit and obj.food:
            uch = UnitConversionHelper(self.context['request'].space)
            conversions = []
            for c in uch.get_conversions(obj):
                conversions.append(
                    {'food': c.food.name, 'unit': c.unit.name, 'amount': c.amount})  # TODO do formatting in helper
            return conversions
        else:
            return []

    class Meta:
        model = Ingredient
        fields = (
            'id', 'food', 'unit', 'amount', 'conversions', 'note', 'order',
            'is_header', 'no_amount', 'original_text', 'used_in_recipes', 'checked',
        )
        read_only_fields = ['conversions', ]


class StepSerializer(WritableNestedModelSerializer):
    ingredients = IngredientSerializer(many=True)
    instructions_markdown = serializers.SerializerMethodField('get_instructions_markdown')
    file = UserFileViewSerializer(allow_null=True, required=False)
    step_recipe_data = serializers.SerializerMethodField('get_step_recipe_data')

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    @extend_schema_field(str)
    def get_instructions_markdown(self, obj):
        return obj.get_instruction_render()

    # couldn't set proper serializer StepRecipeSerializer because of circular reference
    @extend_schema_field(serializers.JSONField)
    def get_step_recipe_data(self, obj):
        # check if root type is recipe to prevent infinite recursion
        # can be improved later to allow multi level embedding
        if obj.step_recipe and isinstance(self.parent.root, RecipeSerializer) and self._may_see_step_recipe(obj.step_recipe):
            return StepRecipeSerializer(obj.step_recipe, context={'request': self.context['request']}).data

    def _may_see_step_recipe(self, recipe):
        # a share link or an anonymous reader sees a sub-recipe only when it is public, like any other recipe they open
        user = self.context['request'].user
        return can_view_recipe(user, recipe) if user.is_authenticated else not recipe.private

    def validate_step_recipe(self, recipe):
        if recipe is not None and not can_view_recipe(self.context['request'].user, recipe):
            raise serializers.ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=recipe.pk))
        return recipe

    class Meta:
        model = Step
        fields = (
            'id', 'name', 'instruction', 'ingredients', 'instructions_markdown', 'time', 'order', 'show_as_header', 'file', 'step_recipe',
            'step_recipe_data', 'step_recipe_scale', 'show_ingredients_table'
        )


class StepRecipeSerializer(WritableNestedModelSerializer):
    steps = StepSerializer(many=True)

    class Meta:
        model = Recipe
        fields = ('id', 'name', 'steps')


class UnitConversionSerializer(WritableNestedModelSerializer, OpenDataModelMixin):
    name = serializers.SerializerMethodField('get_conversion_name')
    base_unit = UnitSerializer()
    converted_unit = UnitSerializer()
    food = FoodSerializer(allow_null=True, required=False)
    base_amount = CustomDecimalField()
    converted_amount = CustomDecimalField()

    @extend_schema_field(str)
    def get_conversion_name(self, obj):
        text = f'{round(obj.base_amount)} {obj.base_unit} '
        if obj.food:
            text += f' {obj.food}'
        return text + f' = {round(obj.converted_amount)} {obj.converted_unit}'

    def create(self, validated_data):
        validated_data['space'] = validated_data.pop('space', self.context['request'].space)
        existing = UnitConversion.objects.filter(
            food__name__iexact=(validated_data.get('food') or {}).get('name', None),
            base_unit__name__iexact=validated_data.get('base_unit', {}).get('name', None),
            converted_unit__name__iexact=validated_data.get('converted_unit', {}).get('name', None),
            space=validated_data['space']
        ).first()
        if existing:
            return existing
        validated_data['created_by'] = self.context['request'].user
        return super().create(validated_data)

    class Meta:
        model = UnitConversion
        fields = ('id', 'name', 'base_amount', 'base_unit', 'converted_amount', 'converted_unit', 'food', 'open_data_slug')


class NutritionInformationSerializer(serializers.ModelSerializer):
    carbohydrates = CustomDecimalField()
    fats = CustomDecimalField()
    proteins = CustomDecimalField()
    calories = CustomDecimalField()

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = NutritionInformation
        fields = ('id', 'carbohydrates', 'fats', 'proteins', 'calories', 'source')


class RecipeBaseSerializer(WritableNestedModelSerializer):
    # TODO make days of new recipe a setting
    @extend_schema_field(bool)
    def is_recipe_new(self, obj):
        if getattr(obj, 'new_recipe', None) or obj.created_at > (timezone.now() - timedelta(days=7)):
            return True
        else:
            return False


class CommentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Comment
        fields = '__all__'
        read_only_fields = ['id', 'created_at', 'created_by', 'updated_at', ]


class RecipeOverviewSerializer(PrimaryRecipeImageMixin, RecipeBaseSerializer):
    keywords = KeywordLabelSerializer(many=True, read_only=True)
    new = serializers.SerializerMethodField('is_recipe_new', read_only=True)
    makenow = serializers.SerializerMethodField('is_makenow', read_only=True)
    rating = CustomDecimalField(required=False, allow_null=True, read_only=True)
    last_cooked = serializers.DateTimeField(source='lastcooked', required=False, allow_null=True, read_only=True)
    created_by = UserSerializer(read_only=True)

    @extend_schema_field({'type': 'boolean', 'nullable': True})
    def is_makenow(self, obj):
        """Whether the household can make the recipe now; null unless the list was asked for it (makenow_badge)."""
        makenow_ids = self.context.get('makenow_ids')
        return None if makenow_ids is None else obj.id in makenow_ids

    def create(self, validated_data):
        pass

    def update(self, instance, validated_data):
        return instance

    class Meta:
        model = Recipe
        fields = (
            'id', 'name', 'description', 'image', 'image_crop_data', 'keywords', 'working_time',
            'waiting_time', 'created_by', 'created_at', 'updated_at',
            'internal', 'private', 'servings', 'servings_text', 'rating', 'last_cooked', 'new', 'makenow'
        )
        # TODO having these readonly fields makes "RecipeOverview.ts" (API Client) not generate the RecipeOverviewToJSON second else block which leads to errors when using the api
        # TODO find a solution (custom schema?) to have these fields readonly (to save performance) and generate a proper client (two serializers would probably do the trick)
        # read_only_fields = ['id', 'name', 'description', 'image', 'keywords', 'working_time',
        #                     'waiting_time', 'created_by', 'created_at', 'updated_at',
        #                     'internal', 'servings', 'servings_text', 'rating', 'last_cooked', 'new', 'recent']
        read_only_fields = ['image', 'keywords', 'working_time',
                            'waiting_time', 'created_by', 'created_at', 'updated_at',
                            'internal', 'servings', 'servings_text', 'diameter', 'diameter_text', 'rating', 'last_cooked', 'new', 'makenow', 'recent']


class RecipeImageSerializer(serializers.ModelSerializer):
    """Serializer for the RecipeImage model (multi-image gallery)."""
    crop_data = CropDataField(required=False, allow_null=True)

    def check_crop_data(self, validated_data):
        if 'crop_data' not in validated_data or validated_data['crop_data'] is None:
            return
        value = validated_data['crop_data']
        if not isinstance(value, dict):
            raise ValidationError(_('crop_data must be a JSON object.'))
        allowed = {'x', 'y', 'width', 'height', 'rotate', 'fit'}
        unknown = set(value.keys()) - allowed
        if unknown:
            raise ValidationError(_('Unknown crop_data fields: %(fields)s') % {'fields': ', '.join(sorted(unknown))})
        # A square crop of a non-square image legitimately extends past the edges: negative offsets
        # and sizes > 100% are valid (a square covering a wide image's full width is taller than the
        # image). So x/y/width/height are NOT clamped to [0,100]. Reject only genuinely-invalid
        # numbers (non-number, NaN, inf, non-positive size); clamp extreme magnitudes as an
        # abuse guard rather than erroring on them.
        for field in ('x', 'y', 'width', 'height'):
            if field in value:
                v = value[field]
                if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v in (float('inf'), float('-inf')):
                    raise ValidationError(_('crop_data %(field)s must be a number.') % {'field': field})
        for field in ('width', 'height'):
            if field in value and value[field] <= 0:
                raise ValidationError(_('crop_data %(field)s must be greater than 0.') % {'field': field})
        for field in ('x', 'y'):
            if field in value:
                value[field] = max(-1000, min(1000, value[field]))
        for field in ('width', 'height'):
            if field in value:
                value[field] = min(2000, value[field])
        if 'rotate' in value and value['rotate'] not in (0, 90, 180, 270):
            raise ValidationError(_('crop_data rotate must be 0, 90, 180, or 270.'))

    def validate_file(self, upload):
        """A direct upload is cleaned and rescaled like an image that comes from a web address."""
        try:
            processed = handle_image(self.context.get('request'), upload, get_filetype(upload.name))
        except Exception:  # a cut-off file passes the checks and fails while it is decoded
            processed = None
        if processed is None:
            raise ValidationError(_('Unable to decode the image.'))
        if processed is upload:
            return upload
        return ContentFile(processed.getvalue() if hasattr(processed, 'getvalue') else processed.read(), name=upload.name)

    def validate_recipe(self, recipe):
        # an image goes only onto a recipe the user may see: a housemate's private recipe is not theirs to add to
        request = self.context.get('request')
        if request is not None and not can_view_recipe(request.user, recipe):
            raise NotFound(_('Recipe not found'))
        return recipe

    def create(self, validated_data):
        self.check_crop_data(validated_data)
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self.check_crop_data(validated_data)
        return super().update(instance, validated_data)

    class Meta:
        model = RecipeImage
        fields = ('id', 'recipe', 'file', 'crop_data', 'order', 'is_primary', 'created_by', 'created_at')
        read_only_fields = ('id', 'created_by', 'created_at')
        validators = []


class RecipeSerializer(SharedWithSpaceMembersMixin, PrimaryRecipeImageMixin, RecipeBaseSerializer):
    nutrition = NutritionInformationSerializer(allow_null=True, required=False)
    properties = PropertySerializer(many=True, required=False)
    images = RecipeImageSerializer(many=True, read_only=True)
    steps = StepSerializer(many=True)
    keywords = KeywordSerializer(many=True, required=False)
    shared = SharedUserSerializer(many=True, required=False)
    rating = CustomDecimalField(required=False, allow_null=True, read_only=True)
    last_cooked = serializers.DateTimeField(source='lastcooked', required=False, allow_null=True, read_only=True)
    food_properties = serializers.SerializerMethodField('get_food_properties')
    created_by = UserSerializer(read_only=True)

    @extend_schema_field(serializers.JSONField)
    def get_food_properties(self, obj):
        # Skip expensive computation on CREATE - UI doesn't display it after create
        # User navigates to view page which triggers GET with full data
        # Fixes issue #4356 - N+1 queries causing gunicorn worker timeout
        view = self.context.get('view')
        if view and getattr(view, 'action', None) == 'create':
            return {}

        fph = FoodPropertyHelper(obj.space)  # initialize with object space since recipes might be viewed anonymously
        return fph.calculate_recipe_properties(obj)

    class Meta:
        model = Recipe
        fields = (
            'id', 'name', 'description', 'image', 'image_crop_data', 'images', 'keywords', 'steps', 'working_time', 'waiting_time', 'created_by', 'created_at', 'updated_at', 'source_url',
            'internal', 'show_ingredient_overview', 'nutrition', 'properties', 'food_properties', 'servings', 'file_path', 'servings_text', 'diameter', 'diameter_text', 'rating',
            'last_cooked', 'private', 'shared'
        )
        read_only_fields = ['image', 'images', 'created_by', 'created_at', 'food_properties', 'file_path']
        extra_kwargs = {'servings': {'min_value': 1}}

    def validate_source_url(self, value):
        return web_address_or_empty(value, _('The source URL has to be a web address (http or https).'))

    def validate(self, data):
        # the limit keeps a space from getting more recipes, it must not stop it from working on the ones it has
        if self.instance is None:
            above_limit, msg = above_space_limit(self.context['request'].space)
            if above_limit:
                raise serializers.ValidationError(msg)
        self._refuse_steps_and_ingredients_of_other_recipes()
        return super().validate(data)

    def _refuse_steps_and_ingredients_of_other_recipes(self):
        """A step or ingredient that is sent with an id and already exists has to belong to the recipe being saved
        (a new recipe may only take from recipes its author may see); it can't be taken over from someone else's recipe."""
        sent = self.initial_data.get('steps') if hasattr(self, 'initial_data') and isinstance(self.initial_data, dict) else None
        steps = [step for step in (sent or []) if isinstance(step, dict)]
        step_ids = {step['id'] for step in steps if step.get('id')}
        ingredient_ids = {i['id'] for step in steps for i in (step.get('ingredients') or []) if isinstance(i, dict) and i.get('id')}
        if not (step_ids or ingredient_ids):
            return
        existing_steps, existing_ingredients = Step.objects.filter(id__in=step_ids), Ingredient.objects.filter(id__in=ingredient_ids)
        if self.instance is not None:
            foreign_steps = existing_steps.exclude(recipe=self.instance)
            foreign_ingredients = existing_ingredients.exclude(step__recipe=self.instance)
        else:
            visible = Recipe.objects.filter(visible_recipes_q(self.context['request'].user)).values('id')
            foreign_steps = existing_steps.filter(recipe__isnull=False).exclude(recipe__in=visible)
            foreign_ingredients = existing_ingredients.filter(step__recipe__isnull=False).exclude(step__recipe__in=visible)
        if foreign_steps.exists() or foreign_ingredients.exists():
            raise serializers.ValidationError({'steps': _('A step or ingredient of another recipe cannot be used here.')})

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    def update(self, instance, validated_data):
        if instance.private and instance.created_by_id != self.context['request'].user.id:
            # someone a private recipe is shared with can edit it, but whether it is private and who shares it stay with its owner
            validated_data.pop('private', None)
            validated_data.pop('shared', None)
        return super().update(instance, validated_data)


class RecipeBatchUpdateSerializer(serializers.Serializer):
    recipes = serializers.ListField(child=serializers.IntegerField())
    keywords_add = serializers.ListField(child=serializers.IntegerField())
    keywords_remove = serializers.ListField(child=serializers.IntegerField())
    keywords_set = serializers.ListField(child=serializers.IntegerField())
    keywords_remove_all = serializers.BooleanField(default=False)

    book_add = serializers.IntegerField(required=False, allow_null=True)

    working_time = serializers.IntegerField(required=False, allow_null=True)
    waiting_time = serializers.IntegerField(required=False, allow_null=True)
    servings = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    servings_text = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    private = serializers.BooleanField(required=False, allow_null=True)
    shared_add = serializers.ListField(child=serializers.IntegerField())
    shared_remove = serializers.ListField(child=serializers.IntegerField())
    shared_set = serializers.ListField(child=serializers.IntegerField())
    shared_remove_all = serializers.BooleanField(default=False)

    show_ingredient_overview = serializers.BooleanField(required=False, allow_null=True)
    clear_description = serializers.BooleanField(required=False, allow_null=True)


class FoodStatsSerializer(serializers.Serializer):
    onhand = serializers.IntegerField()
    shopping = serializers.IntegerField()
    ignored = serializers.IntegerField()
    inventory = serializers.IntegerField()
    expired = serializers.IntegerField()
    total = serializers.IntegerField()


class UnitStatsSerializer(serializers.Serializer):
    with_recipe = serializers.IntegerField()
    total = serializers.IntegerField()


class KeywordStatsSerializer(serializers.Serializer):
    with_recipe = serializers.IntegerField()
    with_children = serializers.IntegerField()
    total = serializers.IntegerField()


class AutomationStatsSerializer(serializers.Serializer):
    enabled = serializers.IntegerField()
    disabled = serializers.IntegerField()
    total = serializers.IntegerField()


class RecipeStatsSerializer(serializers.Serializer):
    """Actionable-state counts for the recipe search / list view.

    Scope: space + user-visible (non-private OR owned/shared). All counts
    reflect the full list the caller can see, not the active filter set.
    """
    makenow_ready = serializers.IntegerField()
    new = serializers.IntegerField()
    unrated = serializers.IntegerField()
    never_cooked = serializers.IntegerField()
    private = serializers.IntegerField()
    total = serializers.IntegerField()


class FoodBatchUpdateSerializer(serializers.Serializer):
    foods = serializers.ListField(child=serializers.IntegerField())

    category = serializers.IntegerField(required=False, allow_null=True)

    substitute_add = serializers.ListField(child=serializers.IntegerField())
    substitute_remove = serializers.ListField(child=serializers.IntegerField())
    substitute_set = serializers.ListField(child=serializers.IntegerField())
    substitute_remove_all = serializers.BooleanField(default=False)

    inherit_fields_add = serializers.ListField(child=serializers.IntegerField())
    inherit_fields_remove = serializers.ListField(child=serializers.IntegerField())
    inherit_fields_set = serializers.ListField(child=serializers.IntegerField())
    inherit_fields_remove_all = serializers.BooleanField(default=False)

    child_inherit_fields_add = serializers.ListField(child=serializers.IntegerField())
    child_inherit_fields_remove = serializers.ListField(child=serializers.IntegerField())
    child_inherit_fields_set = serializers.ListField(child=serializers.IntegerField())
    child_inherit_fields_remove_all = serializers.BooleanField(default=False)

    shopping_lists_add = serializers.ListField(child=serializers.IntegerField(), required=False)
    shopping_lists_remove = serializers.ListField(child=serializers.IntegerField(), required=False)
    shopping_lists_set = serializers.ListField(child=serializers.IntegerField(), required=False)
    shopping_lists_remove_all = serializers.BooleanField(default=False)

    substitute_children = serializers.BooleanField(required=False, allow_null=True)
    substitute_siblings = serializers.BooleanField(required=False, allow_null=True)
    ignore_shopping = serializers.BooleanField(required=False, allow_null=True)
    on_hand = serializers.BooleanField(required=False, allow_null=True)

    parent_remove = serializers.BooleanField(required=False, allow_null=True)
    parent_set = serializers.IntegerField(required=False, allow_null=True)


class UserSpaceBatchUpdateSerializer(serializers.Serializer):
    user_spaces = serializers.ListField(child=serializers.IntegerField())

    household = serializers.IntegerField(required=False, allow_null=True)
    group_set = serializers.ListField(child=serializers.IntegerField())


class CustomFilterSerializer(SharedWithSpaceMembersMixin, SpacedModelSerializer, WritableNestedModelSerializer):
    shared = SharedUserSerializer(many=True, required=False)
    created_by = UserSerializer(read_only=True)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        return super().create(validated_data)

    class Meta:
        model = CustomFilter
        fields = ('id', 'name', 'type', 'search', 'shared', 'created_by')
        read_only_fields = ('created_by',)


class RecipeBookSerializer(SharedWithSpaceMembersMixin, SpacedModelSerializer, WritableNestedModelSerializer):
    created_by = UserSerializer(read_only=True)
    shared = SharedUserSerializer(many=True)
    filter = CustomFilterSerializer(allow_null=True, required=False)
    image = UserFileViewSerializer(required=False, allow_null=True)

    def validate_filter(self, value):
        # the nested serializer finds a saved filter by its id and rewrites it: a book may pick a filter it can see, but only change its own
        sent = self.initial_data.get('filter') if isinstance(self.initial_data, dict) else None
        sent_id = sent.get('id') if isinstance(sent, dict) else None
        if not sent_id:
            return value
        user = self.context['request'].user
        found = CustomFilter.objects.filter(pk=id_or_nothing(sent_id), space=self.context['request'].space).filter(Q(created_by=user) | Q(shared=user)).distinct().first()
        if found is None:
            raise ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=sent_id))
        if found.created_by != user:  # a filter of someone else is picked as it is, whatever the book sent for its name and search
            # the nested writer reads the sent data again, so that is what is put back to the filter's own values
            self.initial_data['filter'] = {'id': found.id, 'name': found.name, 'type': found.type, 'search': found.search}
            return {field: getattr(found, field) for field in ('name', 'type', 'search')}
        return value

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        return super().create(validated_data)

    class Meta:
        model = RecipeBook
        fields = ('id', 'name', 'description', 'image', 'shared', 'created_by', 'filter', 'order')
        read_only_fields = ('created_by',)


class RecipeBookEntrySerializer(serializers.ModelSerializer):
    book_content = serializers.SerializerMethodField(method_name='get_book_content', read_only=True)
    recipe_content = serializers.SerializerMethodField(method_name='get_recipe_content', read_only=True)

    @extend_schema_field(RecipeBookSerializer)
    def get_book_content(self, obj):
        return RecipeBookSerializer(context={'request': self.context['request']}).to_representation(obj.book)

    @extend_schema_field(RecipeOverviewSerializer)
    def get_recipe_content(self, obj):
        return RecipeOverviewSerializer(context={'request': self.context['request'], 'makenow_ids': self.context.get('makenow_ids')}).to_representation(obj.recipe)

    def _check_access(self, book, recipe, check_recipe=True):
        user = self.context['request'].user
        if not book.get_owner() == user and user not in book.get_shared():
            raise NotFound(detail=None, code=None)
        if check_recipe and not can_view_recipe(user, recipe):
            raise NotFound(detail=None, code=None)

    def create(self, validated_data):
        book = validated_data['book']
        recipe = validated_data['recipe']
        self._check_access(book, recipe)
        obj, created = RecipeBookEntry.objects.get_or_create(book=book, recipe=recipe)
        return obj

    def update(self, instance, validated_data):
        recipe = validated_data.get('recipe', instance.recipe)
        # a recipe that stays as it is was accepted when it was added
        self._check_access(validated_data.get('book', instance.book), recipe, check_recipe=recipe.pk != instance.recipe_id)
        return super().update(instance, validated_data)

    class Meta:
        model = RecipeBookEntry
        fields = ('id', 'book', 'book_content', 'recipe', 'recipe_content',)


class MealPlanReadinessRelatedSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class MealPlanReadinessEntrySerializer(serializers.Serializer):
    id = serializers.IntegerField()
    related_recipes = MealPlanReadinessRelatedSerializer(many=True)
    missing_foods = serializers.ListField(child=serializers.CharField())
    missing_food_ids = serializers.ListField(child=serializers.IntegerField())


class MealPlanReadinessSerializer(serializers.Serializer):
    plans = MealPlanReadinessEntrySerializer(many=True)
    prepared_recipe_ids = serializers.ListField(child=serializers.IntegerField())


class MealPlanSerializer(SpacedModelSerializer, WritableNestedModelSerializer):
    recipe = RecipeOverviewSerializer(required=False, allow_null=True)
    recipe_name = serializers.CharField(source='recipe.name', read_only=True)
    meal_type = MealTypeSerializer()
    meal_type_name = serializers.CharField(source='meal_type.name', read_only=True)  # TODO deprecate once old meal plan was removed
    note_markdown = serializers.SerializerMethodField('get_note_markdown')
    servings = CustomDecimalField()
    shopping = serializers.SerializerMethodField('in_shopping')

    to_date = serializers.DateTimeField(required=False)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # a household shares its meal plan, not the private recipes behind it: the plan stays, the recipe (and what shows of it) does not
        request = self.context.get('request')
        if request is not None and instance.recipe_id is not None and not can_view_recipe(request.user, instance.recipe):
            data.update({'recipe': None, 'recipe_name': ''})
        return data

    @extend_schema_field(str)
    def get_note_markdown(self, obj):
        return markdown(obj.note)

    @extend_schema_field(bool)
    def in_shopping(self, obj):
        return len(obj.shoppinglistrecipe_set.all()) > 0  # all() so a prefetch on the list is used; count() asks the database for every row

    @staticmethod
    def _apply_default_time(dt, meal_type_obj):
        """Apply default time to a datetime that has no explicit time (midnight local).

        Priority: explicit time > meal_type.time > noon fallback.
        Returns the datetime unchanged if it already has a non-midnight local time.
        """
        local_dt = timezone.localtime(dt)
        if local_dt.hour != 0 or local_dt.minute != 0 or local_dt.second != 0:
            return local_dt

        if meal_type_obj and meal_type_obj.time:
            return local_dt.replace(hour=meal_type_obj.time.hour, minute=meal_type_obj.time.minute, second=0)
        return local_dt.replace(hour=12, minute=0, second=0)

    def update_or_create_direct_relations(self, attrs, relations):
        if 'recipe' in relations:
            # looked up the way the nested writer finds the recipe, so a pk sent next to an id cannot get past the check
            pk = self._get_related_pk(self.get_initial()['recipe'], Recipe)
            # unchanged on an update is fine, it was accepted when it was set
            if pk and not (self.instance and str(self.instance.recipe_id) == pk):
                recipe = Recipe.objects.filter(pk=pk).first()
                if recipe and not can_view_recipe(self.context['request'].user, recipe):
                    raise ValidationError({'recipe': [_('Invalid pk "{pk}" - object does not exist.').format(pk=pk)]})
        if 'meal_type' in relations:
            # a meal plan picks a meal type by its id; the other fields sent with it are never written to the meal type
            pk = self._get_related_pk(self.get_initial()['meal_type'], MealType)
            meal_type = MealType.objects.filter(pk=pk).first() if pk else None
            if meal_type is None:
                message = _('Invalid pk "{pk}" - object does not exist.').format(pk=pk) if pk else self.fields['meal_type'].error_messages['required']
                raise ValidationError({'meal_type': [message]})
            attrs[relations['meal_type'][1]] = meal_type
            relations = {name: relation for name, relation in relations.items() if name != 'meal_type'}
        super().update_or_create_direct_relations(attrs, relations)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user

        meal_type_obj = None
        meal_type_data = self.context['request'].data.get('meal_type')
        if isinstance(meal_type_data, dict):
            meal_type_id = meal_type_data.get('id')
        else:
            meal_type_id = meal_type_data
        if meal_type_id:
            meal_type_obj = MealType.objects.filter(pk=meal_type_id, space=self.context['request'].space).first()

        validated_data['from_date'] = self._apply_default_time(validated_data['from_date'], meal_type_obj)

        if 'to_date' not in validated_data or validated_data['to_date'] is None:
            validated_data['to_date'] = validated_data['from_date']
        else:
            validated_data['to_date'] = self._apply_default_time(validated_data['to_date'], meal_type_obj)

        return super().create(validated_data)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        start = attrs.get('from_date', getattr(self.instance, 'from_date', None))
        end = attrs.get('to_date', getattr(self.instance, 'to_date', None))
        if start is not None and end is not None and end < start:
            raise serializers.ValidationError({'to_date': 'to_date cannot be before from_date'})
        return attrs

    def update(self, obj, validated_data):
        # a date without a time gets the default time on a change as it does on create
        meal_type_obj = obj.meal_type
        meal_type_data = self.context['request'].data.get('meal_type')
        meal_type_id = meal_type_data.get('id') if isinstance(meal_type_data, dict) else meal_type_data
        if meal_type_id:
            meal_type_obj = MealType.objects.filter(pk=meal_type_id, space=self.context['request'].space).first() or meal_type_obj
        for field in ('from_date', 'to_date'):
            if validated_data.get(field) is not None:
                validated_data[field] = self._apply_default_time(validated_data[field], meal_type_obj)

        if 'servings' in validated_data and (sr := ShoppingListRecipe.objects.filter(mealplan=obj.id).first()):
            SLR = RecipeShoppingEditor(user=obj.created_by, space=obj.space, id=sr.id)
            SLR.edit(mealplan=obj, servings=validated_data['servings'])

        return super().update(obj, validated_data)

    class Meta:
        model = MealPlan
        fields = (
            'id', 'title', 'recipe', 'servings', 'note', 'note_markdown',
            'from_date', 'to_date', 'meal_type', 'created_by', 'recipe_name',
            'meal_type_name', 'shopping'
        )
        read_only_fields = ('created_by',)


class AutoMealPlanSerializer(serializers.Serializer):
    start_date = serializers.DateTimeField()
    end_date = serializers.DateTimeField()
    meal_type_id = serializers.IntegerField()
    keywords = serializers.ListField(child=serializers.IntegerField(), required=False, default=[])
    keyword_mode = serializers.ChoiceField(choices=['or', 'and'], default='and')
    servings = CustomDecimalField()
    shared = UserSerializer(many=True, required=False, allow_null=True)


class ShoppingListRecipeSerializer(serializers.ModelSerializer):
    recipe_data = RecipeOverviewSerializer(source='recipe', read_only=True, required=False)
    meal_plan_data = MealPlanSerializer(source='mealplan', read_only=True, required=False)
    servings = CustomDecimalField()
    created_by = UserSerializer(read_only=True)

    def validate_recipe(self, recipe):
        # unchanged on an update is fine, it was accepted when it was set. An invisible recipe looks the same as a missing one.
        if recipe is not None and not (self.instance and self.instance.recipe_id == recipe.pk) and not can_view_recipe(self.context['request'].user, recipe):
            raise ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=recipe.pk))
        return recipe

    def validate_mealplan(self, mealplan):
        if mealplan is not None and not (self.instance and self.instance.mealplan_id == mealplan.pk) and not can_view_meal_plan(self.context['request'], mealplan):
            raise ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=mealplan.pk))
        return mealplan

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # a household shares its shopping list, not the private recipes behind it: the items stay, the recipe (and the meal plan that names it) does not
        request = self.context.get('request')
        if request is not None and instance.recipe_id is not None and not can_view_recipe(request.user, instance.recipe):
            data.update({'name': '', 'recipe': None, 'recipe_data': None, 'mealplan': None, 'meal_plan_data': None})
        return data

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        validated_data['created_by'] = self.context['request'].user
        return super().create(validated_data)

    def update(self, instance, validated_data):
        if 'servings' in validated_data and self.context.get('view', None).__class__.__name__ != 'ShoppingListViewSet':
            SLR = RecipeShoppingEditor(user=self.context['request'].user, space=self.context['request'].space)
            SLR.edit_servings(servings=validated_data['servings'], id=instance.id)
        return super().update(instance, validated_data)

    class Meta:
        model = ShoppingListRecipe
        fields = ('id', 'name', 'recipe', 'recipe_data', 'meal_plan_data', 'mealplan', 'servings', 'created_by',)
        read_only_fields = ('id', 'created_by',)


class FoodShoppingSerializer(serializers.ModelSerializer):
    supermarket_category = SupermarketCategorySerializer(read_only=True)
    shopping_lists = ShoppingListSerializer(read_only=True, many=True)
    # pack + shelf life so the stock-up dialog can seed rows straight from the list response,
    # without an N+1 per-food refetch (FR-F3, DEC-1).
    preferred_shopping_unit = UnitSerializer(allow_null=True, required=False)
    # Household-scoped inventory annotations for the shopping-row pantry jar (FR-H2), mirroring
    # FoodSerializer but via SerializerMethodField so the write/create response — where the food
    # is unannotated — degrades to 'False'/null instead of raising.
    in_inventory = serializers.SerializerMethodField('get_in_inventory')
    earliest_expiry = serializers.SerializerMethodField('get_earliest_expiry')
    food_image = UserFileViewSerializer(read_only=True, allow_null=True)
    # has_substitute_available (Stock Up, FR-G): a direct/tree substitute already has stock, so the
    # row shouldn't default to "needs restocking". Same degrade-gracefully reasoning as in_inventory.
    substitute_onhand = serializers.SerializerMethodField('get_substitute_onhand')

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_in_inventory(self, obj):
        return str(getattr(obj, 'has_inventory_status', False))

    @extend_schema_field(serializers.DateField(allow_null=True))
    def get_earliest_expiry(self, obj):
        return getattr(obj, 'earliest_expiry', None)

    @extend_schema_field(bool)
    def get_substitute_onhand(self, obj):
        return getattr(obj, 'has_substitute_available', False)

    def create(self, validated_data):
        name, plural_name = food_names_to_create(validated_data)

        if food := food_with_name(name):
            return food

        space = validated_data.pop('space', self.context['request'].space)
        obj, created = Food.objects.get_or_create(name=name, plural_name=plural_name, space=space, defaults=validated_data)

        return obj

    class Meta:
        model = Food
        fields = ('id', 'name', 'plural_name', 'supermarket_category', 'shopping_lists', 'in_inventory', 'earliest_expiry',
                  'shopping_amount', 'shelf_life_days', 'preferred_shopping_unit', 'food_image', 'substitute_onhand')


class ShoppingListEntrySerializer(WritableNestedModelSerializer):
    # food is a required (non-nullable) FK on the model - allow_null=True here let a
    # cleared food pass serializer validation and hit an uncaught IntegrityError (#22).
    food = FoodShoppingSerializer()
    unit = UnitSerializer(allow_null=True, required=False)
    shopping_lists = ShoppingListSerializer(many=True, required=False)
    list_recipe_data = ShoppingListRecipeSerializer(source='list_recipe', read_only=True)
    amount = CustomDecimalField()
    created_by = UserSerializer(read_only=True)
    completed_at = serializers.DateTimeField(allow_null=True, required=False)
    mealplan_id = serializers.IntegerField(required=False, write_only=True,
                                           help_text='If a mealplan id is given try to find existing or create new ShoppingListRecipe with that meal plan and link entry to it')

    def validate_mealplan_id(self, mealplan_id):
        # a meal plan that is not in the space looks the same as before (nothing is linked), only plans of other users are refused
        meal_plan = MealPlan.objects.filter(pk=mealplan_id).first()
        unchanged = self.instance is not None and getattr(self.instance.list_recipe, 'mealplan_id', None) == mealplan_id
        if meal_plan is not None and not unchanged and not can_view_meal_plan(self.context['request'], meal_plan):
            raise ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=mealplan_id))
        return mealplan_id

    def update_or_create_direct_relations(self, attrs, relations):
        if 'food' in relations:
            # an entry names its food by id; the other fields sent with it (the shopping list sends back the food it was given) are never written to the food
            pk = self._get_related_pk(self.get_initial()['food'], Food)
            if pk:
                food = Food.objects.filter(pk=pk).first()
                if food is None:
                    raise ValidationError({'food': [_('Invalid pk "{pk}" - object does not exist.').format(pk=pk)]})
                attrs[relations['food'][1]] = food
                relations = {name: relation for name, relation in relations.items() if name != 'food'}
        super().update_or_create_direct_relations(attrs, relations)

    def get_fields(self, *args, **kwargs):
        fields = super().get_fields(*args, **kwargs)

        # autosync values are only needed for frequent 'checked' value updating
        if self.context['request'] and self.context['request'].query_params.get('autosync', '').isdigit() and bool(int(self.context['request'].query_params.get('autosync'))):
            for f in list(set(fields) - set(['id', 'checked', 'updated_at', ])):
                del fields[f]
        return fields

    def run_validation(self, data):
        if self.root.instance.__class__.__name__ == 'ShoppingListEntry':
            if (
                    data.get('checked', False)
                    and self.root.instance
                    and not self.root.instance.checked
            ):
                # if checked flips from false to true set completed datetime
                data['completed_at'] = timezone.now()

            elif 'checked' in data and not data['checked']:
                # if explicitly unchecked set completed to None
                data['completed_at'] = None
            else:
                # otherwise don't write anything
                if 'completed_at' in data:
                    del data['completed_at']

        return super().run_validation(data)

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        validated_data['created_by'] = self.context['request'].user

        if 'mealplan_id' in validated_data:
            mealplan_id = validated_data.pop('mealplan_id')
            # only a meal plan of this space is linked; any other id leaves the entry unlinked, as one that does not exist
            if MealPlan.objects.filter(pk=mealplan_id, space=self.context['request'].space).exists():
                if existing_slr := ShoppingListRecipe.objects.filter(mealplan_id=mealplan_id, space=self.context['request'].space).first():
                    validated_data['list_recipe'] = existing_slr
                else:
                    validated_data['list_recipe'] = ShoppingListRecipe.objects.create(mealplan_id=mealplan_id, space=self.context['request'].space,
                                                                                      created_by=self.context['request'].user)

        obj = super().create(validated_data)

        if self.context['request'].user.userpreference.shopping_update_food_lists and obj.shopping_lists.count() == 0:
            obj.shopping_lists.clear()
            obj.shopping_lists.set(obj.food.shopping_lists.all())

        return obj

    def update(self, instance, validated_data):
        if 'mealplan_id' in validated_data:
            del validated_data['mealplan_id']

        # onhand-on-checkoff retired (FR-L1/L3): adding to the pantry is now an explicit action
        # (the ＋pantry chip → add_food_to_pantry). completed_at is still set in run_validation().
        return super().update(instance, validated_data)

    class Meta:
        model = ShoppingListEntry
        fields = (
            'id', 'list_recipe', 'shopping_lists', 'food', 'unit', 'amount', 'order', 'checked', 'ingredient',
            'list_recipe_data', 'created_by', 'created_at', 'updated_at', 'completed_at', 'delay_until', 'mealplan_id'
        )
        read_only_fields = ('id', 'created_by', 'created_at')


class ShoppingListEntrySimpleCreateSerializer(serializers.Serializer):
    amount = CustomDecimalField()
    unit_id = serializers.IntegerField(allow_null=True)
    food_id = serializers.IntegerField()  # an entry always has a food
    ingredient_id = serializers.IntegerField(allow_null=True)


class ShoppingListEntryBulkCreateSerializer(serializers.Serializer):
    entries = serializers.ListField(child=ShoppingListEntrySimpleCreateSerializer())
    shopping_lists_ids = serializers.ListField(child=serializers.IntegerField(), required=False)


class ShoppingListEntryBulkSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField())
    checked = serializers.BooleanField(required=False, allow_null=True)
    timestamp = serializers.DateTimeField(read_only=True, required=False)

    shopping_lists_add = serializers.ListField(child=serializers.IntegerField(), required=False)
    shopping_lists_remove = serializers.ListField(child=serializers.IntegerField(), required=False)
    shopping_lists_set = serializers.ListField(child=serializers.IntegerField(), required=False)
    shopping_lists_remove_all = serializers.BooleanField(default=False)


def validate_recipe_is_visible(serializer, recipe):
    """A log entry can name only a recipe its author may see; the refusal does not say whether the recipe exists."""
    user = serializer.context['request'].user
    if recipe is not None and not can_view_recipe(user, recipe):
        raise serializers.ValidationError(_('Invalid pk "{pk}" - object does not exist.').format(pk=recipe.pk))
    return recipe


class CookLogSerializer(serializers.ModelSerializer):
    created_by = UserSerializer(read_only=True)
    recipe_name = serializers.CharField(source='recipe.name', read_only=True)
    servings = CustomDecimalField(required=False, allow_null=True)

    def validate_rating(self, value):
        # Vuetify's clearable v-rating emits 0 on clear; normalize to NULL so the DB
        # invariant is "rating is NULL (unrated) or 1-5". The search layer already
        # treats ?rating=0 as "unrated" for backwards compatibility.
        if value == 0:
            return None
        if value is not None and not (1 <= value <= 5):
            raise serializers.ValidationError('Rating must be between 1 and 5.')
        return value

    def validate_recipe(self, recipe):
        return validate_recipe_is_visible(self, recipe)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = CookLog
        fields = ('id', 'recipe', 'recipe_name', 'servings', 'rating', 'comment', 'created_by', 'created_at', 'updated_at')
        read_only_fields = ('id', 'created_by')


class ViewLogSerializer(serializers.ModelSerializer):
    recipe_name = serializers.CharField(source='recipe.name', read_only=True)

    def validate_recipe(self, recipe):
        return validate_recipe_is_visible(self, recipe)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space

        view_log = ViewLog.objects.filter(
            recipe=validated_data['recipe'],
            created_by=self.context['request'].user,
            created_at__gt=(timezone.now() - timezone.timedelta(minutes=5)),
            space=self.context['request'].space
        ).first()
        if not view_log:
            view_log = ViewLog.objects.create(recipe=validated_data['recipe'], created_by=self.context['request'].user, space=self.context['request'].space)

        return view_log

    class Meta:
        model = ViewLog
        fields = ('id', 'recipe', 'recipe_name', 'created_by', 'created_at')
        read_only_fields = ('created_by',)


class ImportLogSerializer(serializers.ModelSerializer):
    keyword = KeywordSerializer(read_only=True)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = ImportLog
        fields = (
            'id', 'type', 'msg', 'running', 'keyword', 'total_recipes', 'imported_recipes', 'created_by', 'created_at')
        read_only_fields = ('created_by',)


class ExportLogSerializer(serializers.ModelSerializer):

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = ExportLog
        fields = (
            'id', 'type', 'msg', 'running', 'total_recipes', 'exported_recipes', 'cache_duration',
            'possibly_not_expired',
            'created_by', 'created_at')
        read_only_fields = ('created_by',)


class AutomationSerializer(serializers.ModelSerializer):

    def validate(self, attrs):
        # a regex rule that does not compile would only be skipped when it is applied: refuse it when it is saved
        automation_type = attrs.get('type', getattr(self.instance, 'type', None))
        if automation_type in Automation.REGEX_TYPES:
            for field in ('param_1', 'param_2'):
                pattern = attrs.get(field, getattr(self.instance, field, None))
                if pattern:
                    try:
                        regex.compile(pattern)
                    except regex.error as e:
                        raise serializers.ValidationError({field: f'Invalid regular expression: {e}'})
        self._refuse_a_rule_above_the_cap(attrs, automation_type)
        return attrs

    def _refuse_a_rule_above_the_cap(self, attrs, automation_type):
        """Only the first rules of a capped type are applied, so a rule that would be enabled beyond that is refused, saved new or changed."""
        disabled = attrs.get('disabled', getattr(self.instance, 'disabled', False))
        if automation_type not in automation_helper.CAPPED_TYPES or disabled:
            return
        if self.instance is not None and not self.instance.disabled and self.instance.type == automation_type:
            return  # it is one of the counted rules already: this save adds nothing
        others = Automation.objects.filter(space=self.context['request'].space, type=automation_type, disabled=False)
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.count() >= automation_helper.MAX_RULES_PER_TYPE:
            raise serializers.ValidationError({'type': _('A space can have at most %(limit)d enabled rules of this type. Disable or delete a rule first.') % {
                'limit': automation_helper.MAX_RULES_PER_TYPE}})

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = Automation
        fields = (
            'id', 'type', 'name', 'description', 'param_1', 'param_2', 'param_3', 'order', 'disabled', 'created_by',)
        read_only_fields = ('created_by',)


class InventoryLocationSerializer(UniqueFieldsMixin, SpacedModelSerializer, WritableNestedModelSerializer):
    household = HouseholdSerializer()

    def validate(self, attrs):
        """A household's locations belong to that household: a location is only created in, or moved to, the household of the user making the request
        (a household given without an id would be created on the spot, and is no more the user's own)."""
        data = self.initial_data.get('household') if hasattr(self, 'initial_data') else None
        if data is not None:
            own = getattr(self.context['request'].user_space, 'household_id', None)
            if own is None or str(data.get('id')) != str(own):
                raise serializers.ValidationError({'household': _('A location can only belong to your own household.')})
        return super().validate(attrs)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = InventoryLocation
        fields = ('id', 'name', 'is_freezer', 'household')


class StockUpItemSerializer(serializers.Serializer):
    """One row of a bulk stock-up request (FR-F5)."""
    food = serializers.IntegerField()
    amount = serializers.DecimalField(max_digits=16, decimal_places=4, required=False, default=1, min_value=Decimal('0.0001'))
    unit = serializers.IntegerField(required=False, allow_null=True, default=None)
    inventory_location = serializers.IntegerField(required=False, allow_null=True, default=None)
    expires = serializers.DateField(required=False, allow_null=True, default=None)


class StockUpSerializer(serializers.Serializer):
    items = StockUpItemSerializer(many=True)


class DrawDownItemSerializer(serializers.Serializer):
    """One row of a Use-up draw-down request (FR-G): the food and its new total amount.

    ``unit`` scopes the reduction to lots in that unit (DEC-2) — deliberately no default, so an
    OMITTED key (legacy all-lots behavior) stays distinguishable from an explicit ``null`` (scope
    to unit-less lots). ``new_unit`` re-declares the remainder in a different unit (DEC-3:
    "started with 1 gallon, now have 1 cup")."""
    food = serializers.IntegerField()
    amount = serializers.DecimalField(max_digits=16, decimal_places=4, min_value=0)
    unit = serializers.IntegerField(required=False, allow_null=True)
    new_unit = serializers.IntegerField(required=False, allow_null=True, default=None)

    def validate(self, data):
        # Without a unit scope, new_unit would re-declare across ALL units (earliest lot of any
        # unit survives, everything else zeroed) — the endpoint's most destructive write, reachable
        # by a client merely dropping a key. Require the scope explicitly.
        if data.get('new_unit') is not None and 'unit' not in data:
            raise serializers.ValidationError(_('new_unit requires a unit scope on the same item.'))
        return data


class DrawDownSerializer(serializers.Serializer):
    items = DrawDownItemSerializer(many=True)


class UnitSimpleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Unit
        fields = ('id', 'name', 'plural_name')


class InventoryEntryGroupSerializer(serializers.Serializer):
    """A household's lots of one food in one unit (no unit is a group of its own), as the one row Use up works on."""
    food = FoodSimpleSerializer()
    unit = UnitSimpleSerializer(allow_null=True)
    amount = CustomDecimalField()
    lot_count = serializers.IntegerField()
    earliest_expires = serializers.DateField(allow_null=True)


class InventoryEntrySerializer(BatchPreparedMixin, SpacedModelSerializer, WritableNestedModelSerializer):
    inventory_location = InventoryLocationSerializer()
    food = FoodSerializer()
    unit = UnitSerializer(allow_null=True)
    label = serializers.SerializerMethodField('get_label')

    def validate_inventory_location(self, value):
        """A pantry is the household's: stock goes into, and moves between, the locations of the user's own household."""
        # the nested serializer's id is read-only, so what the client sent is read from the raw data
        sent = self.initial_data.get('inventory_location')
        location_id = sent.get('id') if isinstance(sent, dict) else sent
        if location_id is not None:
            household = getattr(self.context['request'].user_space, 'household', None)
            if household is None or not InventoryLocation.objects.filter(pk=location_id, household=household).exists():
                raise ValidationError(_('This location does not belong to your household.'))
        return value

    def get_label(self, obj):
        text = f'#{obj.code} - ' if obj.code else ''
        text += f'{round(obj.amount, 2)}'
        if obj.unit:
            text += f' ({obj.unit})'
        if obj.food:
            text += f' {obj.food.name}'
        return text

    @transaction.atomic  # the lot, its expiry, its code and its first log are one change
    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space

        instance = super().create(validated_data)

        # FR-D1: auto-fill the expiry from the food's shelf life when none was given (editable suggestion).
        from cookbook.helper.inventory_helper import apply_shelf_life_expiry, finalize_new_inventory_entry
        auto_expiry = apply_shelf_life_expiry(instance.food, instance.expires, instance.inventory_location)
        if auto_expiry != instance.expires:
            instance.expires = auto_expiry
            instance.save(update_fields=['expires'])

        # code + B_ADD log via the shared finalizer (single source of truth with add_food_to_pantry)
        return finalize_new_inventory_entry(instance)

    def update(self, instance, validated_data):
        old_amount = instance.amount
        old_inventory_location = instance.inventory_location
        caller_set_expires = 'expires' in validated_data

        instance = super().update(instance, validated_data)

        if old_amount != instance.amount or old_inventory_location != instance.inventory_location:
            if old_inventory_location != instance.inventory_location:
                booking_type = InventoryLog.B_MOVE
            else:
                booking_type = InventoryLog.B_ADD if instance.amount > old_amount else InventoryLog.B_REMOVE
            InventoryLog.objects.create(
                space=instance.space,
                entry=instance,
                booking_type=booking_type,
                old_amount=old_amount,
                new_amount=instance.amount,
                old_inventory_location=old_inventory_location,
                new_inventory_location=instance.inventory_location,
            )

        # A freeze/thaw transition pauses or resumes the shelf-life clock (see recompute_lot_expiry) —
        # scoped to an actual freezer-status FLIP, never a lateral move (pantry shelf A -> B) or a
        # freezer-to-freezer move, either of which would otherwise clobber a custom or already-running
        # date with a freshly-computed one. Respects an explicit expires in the same request.
        old_is_freezer = bool(old_inventory_location and old_inventory_location.is_freezer)
        new_is_freezer = bool(instance.inventory_location and instance.inventory_location.is_freezer)
        if old_inventory_location != instance.inventory_location and old_is_freezer != new_is_freezer and not caller_set_expires:
            from cookbook.helper.inventory_helper import recompute_lot_expiry
            recompute_lot_expiry(instance, just_thawed=old_is_freezer and not new_is_freezer)

        return instance

    class Meta:
        model = InventoryEntry
        fields = (
            'id', 'inventory_location', 'sub_location', 'code',
            'food', 'unit', 'amount', 'expires', 'opened_at', 'note', 'label', 'created_at', 'created_by'
        )
        read_only_fields = ('id', 'created_at', 'created_by', 'opened_at')


class InventoryLogSerializer(SpacedModelSerializer):
    old_inventory_location = InventoryLocationSerializer()
    new_inventory_location = InventoryLocationSerializer()
    entry = InventoryEntrySerializer()

    def create(self, validated_data):
        raise ValidationError('Cannot create using this endpoint')

    def update(self, instance, validated_data):
        raise ValidationError('Cannot update using this endpoint')

    class Meta:
        model = InventoryLog
        fields = ('id', 'entry', 'booking_type', 'old_amount', 'new_amount', 'old_inventory_location', 'new_inventory_location', 'note', 'created_at')


class InviteLinkSerializer(WritableNestedModelSerializer):
    group = GroupSerializer()
    household = HouseholdSerializer(required=False, allow_null=True)
    email_sent = serializers.SerializerMethodField()

    @extend_schema_field(bool)
    def get_email_sent(self, obj):
        """Return whether the invite email was successfully sent."""
        return getattr(obj, '_email_sent', False)

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        obj = super().create(validated_data)

        # Track email status - default to False
        obj._email_sent = False

        if obj.email and EMAIL_HOST != '':
            try:
                if InviteLink.objects.filter(space=self.context['request'].space,
                                             created_at__gte=timezone.now() - timedelta(hours=4)).count() < 20:
                    message = _('Hello') + '!\n\n' + _('You have been invited by ') + escape(
                        self.context['request'].user.get_user_display_name())
                    message += _(' to join their Tandoor Recipes space ') + escape(
                        self.context['request'].space.name) + '.\n\n'
                    message += _('Click the following link to activate your account: ') + self.context[
                        'request'].build_absolute_uri(reverse('view_invite', args=[str(obj.uuid)])) + '\n\n'
                    message += _('If the link does not work use the following code to manually join the space: ') + str(
                        obj.uuid) + '\n\n'
                    message += _('The invitation is valid until ') + str(obj.valid_until) + '\n\n'
                    message += _(
                        'Tandoor Recipes is an Open Source recipe manager. Check it out on GitHub ') + 'https://github.com/vabene1111/recipes/'

                    send_mail(
                        _('Tandoor Recipes Invite'),
                        message,
                        None,
                        [obj.email],
                        fail_silently=False,
                    )
                    obj._email_sent = True
            except (SMTPException, BadHeaderError, TimeoutError, OSError) as e:
                print(f"Failed to send invite email to {obj.email}: {type(e).__name__}: {e}")
                obj._email_sent = False

        return obj

    class Meta:
        model = InviteLink
        fields = (
            'id', 'uuid', 'email', 'group', 'household', 'valid_until', 'used_by', 'reusable', 'internal_note', 'created_by',
            'created_at', 'email_sent',)
        read_only_fields = ('id', 'uuid', 'used_by', 'created_by', 'created_at', 'email_sent',)


# CORS, REST and Scopes aren't currently working
# Scopes are evaluating before REST has authenticated the user assigning a None space
# I've made the change below to fix the bookmarklet, other serializers likely need a similar/better fix
class BookmarkletImportListSerializer(serializers.ModelSerializer):
    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = BookmarkletImport
        fields = ('id', 'url', 'created_by', 'created_at')
        read_only_fields = ('created_by', 'space')


class BookmarkletImportSerializer(BookmarkletImportListSerializer):
    class Meta:
        model = BookmarkletImport
        fields = ('id', 'url', 'html', 'created_by', 'created_at')
        read_only_fields = ('created_by', 'space')


# OAuth / Auth Token related Serializers

class AccessTokenSerializer(serializers.ModelSerializer):
    token = serializers.SerializerMethodField('get_token')

    MAX_TOKEN_LIFETIME = timedelta(days=3650)

    def validate_scope(self, value):
        # a token holds one or more of the scopes the server defines, separated by spaces; a token that holds another one keeps it until it is changed
        if self.instance is not None and value == self.instance.scope:
            return value
        known = settings.OAUTH2_PROVIDER['SCOPES']
        scopes = value.split()
        if not scopes or any(scope not in known for scope in scopes):
            raise serializers.ValidationError(_('The scope has to be one or more of: %(scopes)s.') % {'scopes': ', '.join(known)})
        return value

    def validate_expires(self, value):
        # a token is created to be used: not already expired, and not valid for longer than ten years
        if self.instance is not None and value == self.instance.expires:
            return value
        now = timezone.now()
        if value <= now or value > now + self.MAX_TOKEN_LIFETIME:
            raise serializers.ValidationError(_('The expiry has to be in the future, and at most 10 years ahead.'))
        return value

    def create(self, validated_data):
        validated_data['token'] = f'tda_{str(uuid.uuid4()).replace("-", "_")}'
        validated_data['user'] = self.context['request'].user
        return super().create(validated_data)

    @extend_schema_field(str)
    def get_token(self, obj):
        if (timezone.now() - obj.created).total_seconds() < 15:
            return obj.token
        if obj.scope == 'bookmarklet' or obj.scope == 'mealplan':
            # bookmarklet and mealplan only tokens are always returned because they have very limited access and are needed for the bookmarklet function to work
            return obj.token
        return f'tda_************_******_***********{obj.token[len(obj.token) - 4:]}'

    class Meta:
        model = AccessToken
        fields = ('id', 'token', 'expires', 'scope', 'created', 'updated')
        read_only_fields = ('id', 'token',)


class AccessTokenRotateSerializer(serializers.Serializer):
    grace_days = serializers.IntegerField(min_value=0, max_value=30, default=0,
                                          help_text='days the replaced token keeps working, 0 stops it at once')


class LocalizationSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=8, read_only=True)
    language = serializers.CharField(read_only=True)


class ServerSettingsSerializer(serializers.Serializer):
    # TODO add all other relevant settings including path/url related ones?
    shopping_min_autosync_interval = serializers.CharField()
    # enable_pdf_export = serializers.BooleanField()  # Removed: pyppeteer dependency removed
    disable_external_connectors = serializers.BooleanField()
    terms_url = serializers.CharField()
    privacy_url = serializers.CharField()
    imprint_url = serializers.CharField()
    hosted = serializers.BooleanField()
    debug = serializers.BooleanField()
    version = serializers.CharField()

    unauthenticated_theme_from_space = serializers.IntegerField()
    force_theme_from_space = serializers.IntegerField()

    logo_color_32 = serializers.ImageField(default=None)
    logo_color_128 = serializers.CharField(default=None)
    logo_color_144 = serializers.CharField(default=None)
    logo_color_180 = serializers.CharField(default=None)
    logo_color_192 = serializers.CharField(default=None)
    logo_color_512 = serializers.CharField(default=None)
    logo_color_svg = serializers.CharField(default=None)
    custom_space_theme = serializers.CharField(default=None)
    nav_logo = serializers.CharField(default=None)
    nav_bg_color = serializers.CharField(default=None)


class FdcQueryFoodsSerializer(serializers.Serializer):
    fdcId = serializers.IntegerField()
    description = serializers.CharField()
    dataType = serializers.CharField()


class FdcQuerySerializer(serializers.Serializer):
    totalHits = serializers.IntegerField()
    currentPage = serializers.IntegerField()
    totalPages = serializers.IntegerField()
    foods = FdcQueryFoodsSerializer(many=True)


class GenericModelReferenceSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    model = serializers.CharField()
    name = serializers.CharField()


class DeleteSummarySerializer(serializers.Serializer):
    id = serializers.IntegerField()
    protecting = serializers.IntegerField()
    cascading = serializers.IntegerField()
    nulling = serializers.IntegerField()
    shopping = serializers.IntegerField()


# Export/Import Serializers

class KeywordExportSerializer(KeywordSerializer):
    class Meta:
        model = Keyword
        fields = ('name', 'description', 'created_at', 'updated_at')


class NutritionInformationExportSerializer(NutritionInformationSerializer):
    class Meta:
        model = NutritionInformation
        fields = ('carbohydrates', 'fats', 'proteins', 'calories', 'source')


class SupermarketCategoryExportSerializer(SupermarketCategorySerializer):
    class Meta:
        model = SupermarketCategory
        fields = ('name',)


class UnitExportSerializer(UnitSerializer):
    class Meta:
        model = Unit
        fields = ('name', 'plural_name', 'description')


class FoodExportSerializer(FoodSerializer):
    supermarket_category = SupermarketCategoryExportSerializer(allow_null=True, required=False)

    class Meta:
        model = Food
        fields = ('name', 'plural_name', 'ignore_shopping', 'supermarket_category',)


class IngredientExportSerializer(WritableNestedModelSerializer):
    food = FoodExportSerializer(allow_null=True)
    unit = UnitExportSerializer(allow_null=True)
    amount = CustomDecimalField()

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = Ingredient
        fields = ('food', 'unit', 'amount', 'note', 'order', 'is_header', 'no_amount')


class StepExportSerializer(WritableNestedModelSerializer):
    ingredients = IngredientExportSerializer(many=True)

    def create(self, validated_data):
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)

    class Meta:
        model = Step
        fields = ('name', 'instruction', 'ingredients', 'time', 'order', 'show_as_header', 'show_ingredients_table')


class RecipeExportSerializer(WritableNestedModelSerializer):
    nutrition = NutritionInformationSerializer(allow_null=True, required=False)
    steps = StepExportSerializer(many=True)
    keywords = KeywordExportSerializer(many=True)

    class Meta:
        model = Recipe
        fields = (
            'name', 'description', 'keywords', 'steps', 'working_time',
            'waiting_time', 'internal', 'nutrition', 'servings', 'servings_text', 'source_url',
        )

    def create(self, validated_data):
        validated_data['created_by'] = self.context['request'].user
        validated_data['space'] = self.context['request'].space
        return super().create(validated_data)


class RecipeShoppingUpdateSerializer(serializers.ModelSerializer):
    list_recipe = serializers.IntegerField(write_only=True, allow_null=True, required=False,
                                           help_text=_("Existing shopping list to update"))
    ingredients = serializers.ListField(child=serializers.IntegerField(write_only=True, allow_null=True, required=False, help_text=_(
        "List of ingredient IDs from the recipe to add, if not provided all ingredients will be added.")))
    servings = serializers.IntegerField(default=1, write_only=True, allow_null=True, required=False, help_text=_(
        "Providing a list_recipe ID and servings of 0 will delete that shopping list."))

    class Meta:
        model = Recipe
        fields = ['id', 'list_recipe', 'ingredients', 'servings', ]


# non model serializers

class RecipeFromSourceSerializer(serializers.Serializer):
    url = serializers.CharField(max_length=4096, required=False, allow_null=True, allow_blank=True)
    data = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    bookmarklet = serializers.IntegerField(required=False, allow_null=True, )


class SourceImportFoodSerializer(serializers.Serializer):
    name = serializers.CharField()


class SourceImportUnitSerializer(serializers.Serializer):
    name = serializers.CharField()


class SourceImportIngredientSerializer(serializers.Serializer):
    amount = serializers.FloatField()
    food = SourceImportFoodSerializer()
    unit = SourceImportUnitSerializer()
    note = serializers.CharField(required=False)
    order = serializers.IntegerField(required=False, allow_null=True)
    original_text = serializers.CharField()


class SourceImportStepSerializer(serializers.Serializer):
    name = serializers.CharField(default='')
    instruction = serializers.CharField()
    ingredients = SourceImportIngredientSerializer(many=True)
    show_ingredients_table = serializers.BooleanField(default=True)


class SourceImportKeywordSerializer(serializers.Serializer):
    id = serializers.IntegerField(allow_null=True)
    label = serializers.CharField()
    name = serializers.CharField()
    import_keyword = serializers.BooleanField(default=True)


class SourceImportPropertyTypeSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class SourceImportPropertySerializer(serializers.Serializer):
    property_type = SourceImportPropertyTypeSerializer(many=False)
    property_amount = serializers.FloatField()


class SourceImportRecipeSerializer(serializers.Serializer):
    steps = SourceImportStepSerializer(many=True)
    internal = serializers.BooleanField(default=True)
    source_url = serializers.URLField()
    name = serializers.CharField()
    description = serializers.CharField(default=None)
    servings = serializers.IntegerField(default=1)
    servings_text = serializers.CharField(default='')
    working_time = serializers.IntegerField(default=0)
    waiting_time = serializers.IntegerField(default=0)
    image_url = serializers.URLField(default=None)
    keywords = SourceImportKeywordSerializer(many=True, default=[])

    properties = serializers.ListField(child=SourceImportPropertySerializer(), default=[])


class SourceImportDuplicateSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class RecipeFromSourceResponseSerializer(serializers.Serializer):
    recipe = SourceImportRecipeSerializer(default=None)
    recipe_id = serializers.IntegerField(default=None)
    images = serializers.ListField(child=serializers.CharField(), default=[], allow_null=False)
    error = serializers.BooleanField(default=False)
    msg = serializers.CharField(max_length=1024, default='')
    duplicates = serializers.ListField(child=SourceImportDuplicateSerializer(), default=[], allow_null=False)


class AiImportSerializer(serializers.Serializer):
    ai_provider_id = serializers.IntegerField()
    file = serializers.FileField(allow_null=True)
    text = serializers.CharField(allow_null=True, allow_blank=True)
    recipe_id = serializers.CharField(allow_null=True, allow_blank=True)


class ExportRequestSerializer(serializers.Serializer):
    type = serializers.CharField()
    all = serializers.BooleanField(default=False)
    recipes = RecipeSimpleSerializer(many=True, default=[])
    custom_filter = CustomFilterSerializer(many=False, default=None, allow_null=True)


class ImportOpenDataSerializer(serializers.Serializer):
    selected_version = serializers.CharField()
    selected_datatypes = serializers.ListField(child=serializers.CharField())
    update_existing = serializers.BooleanField(default=True)
    use_metric = serializers.BooleanField(default=True)


class ImportOpenDataResponseDetailSerializer(serializers.Serializer):
    total_created = serializers.IntegerField(default=0)
    total_updated = serializers.IntegerField(default=0)
    total_untouched = serializers.IntegerField(default=0)
    total_errored = serializers.IntegerField(default=0)


class ImportOpenDataResponseSerializer(serializers.Serializer):
    food = ImportOpenDataResponseDetailSerializer(required=False)
    unit = ImportOpenDataResponseDetailSerializer(required=False)
    category = ImportOpenDataResponseDetailSerializer(required=False)
    property = ImportOpenDataResponseDetailSerializer(required=False)
    store = ImportOpenDataResponseDetailSerializer(required=False)
    conversion = ImportOpenDataResponseDetailSerializer(required=False)


class ImportOpenDataVersionMetaDataSerializer(serializers.Serializer):
    food = serializers.IntegerField()
    unit = serializers.IntegerField()
    category = serializers.IntegerField()
    property = serializers.IntegerField()
    store = serializers.IntegerField()
    conversion = serializers.IntegerField()


class ImportOpenDataMetaDataSerializer(serializers.Serializer):
    versions = serializers.ListField(child=serializers.CharField())
    datatypes = serializers.ListField(child=serializers.CharField())

    base = ImportOpenDataVersionMetaDataSerializer()
    cs = ImportOpenDataVersionMetaDataSerializer()
    da = ImportOpenDataVersionMetaDataSerializer()
    de = ImportOpenDataVersionMetaDataSerializer()
    el = ImportOpenDataVersionMetaDataSerializer()
    en = ImportOpenDataVersionMetaDataSerializer()
    es = ImportOpenDataVersionMetaDataSerializer()
    fr = ImportOpenDataVersionMetaDataSerializer()
    hu = ImportOpenDataVersionMetaDataSerializer()
    it = ImportOpenDataVersionMetaDataSerializer()
    nb_NO = ImportOpenDataVersionMetaDataSerializer()
    nl = ImportOpenDataVersionMetaDataSerializer()
    pl = ImportOpenDataVersionMetaDataSerializer()
    pt = ImportOpenDataVersionMetaDataSerializer()
    pt_BR = ImportOpenDataVersionMetaDataSerializer()
    sk = ImportOpenDataVersionMetaDataSerializer()
    sl = ImportOpenDataVersionMetaDataSerializer()
    zh_Hans = ImportOpenDataVersionMetaDataSerializer()


class IngredientParserRequestSerializer(serializers.Serializer):
    ingredient = serializers.CharField(required=False)
    ingredients = serializers.ListField(child=serializers.CharField(allow_blank=True), required=False, max_length=100)


class IngredientParserResponseSerializer(serializers.Serializer):
    ingredient = IngredientSimpleSerializer(many=False, allow_null=True)
    ingredients = IngredientSimpleSerializer(many=True)
