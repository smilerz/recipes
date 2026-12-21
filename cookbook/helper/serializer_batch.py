"""
Batch preparation for serializers.

A serializer that shows something computed per object (a food's place in the tree, whether it is on hand) must not
ask the database once per object. ``BatchPreparedMixin`` gives it a ``prepare(instances)`` step that is called once with
every object about to be serialized: a whole page for a list, a page of one for a single object. The step follows the
nested serializers on its own, so an ingredient hands its foods to the food serializer, and a recipe hands down its steps,
their ingredients and theirs foods, with no code in the view.

A serializer opts in by putting ``BatchPreparedMixin`` first in its bases and overriding ``prepare``; nothing else changes.
What ``prepare`` computes is stored in ``self.context`` (shared by the whole serializer tree) for the fields to read.
"""
from rest_framework import serializers

_PREPARED = '_batch_prepared'


def _related(instances, field):
    """the objects a nested serializer field will show for these instances (a list, a related manager or one object are all read the same way)"""
    values = list(instances)
    for attr in field.source_attrs:
        reached = []
        for value in values:
            value = getattr(value, attr, None)
            if value is None:
                continue
            if hasattr(value, 'all') and callable(value.all):
                reached.extend(value.all())
            elif isinstance(value, (list, tuple, set)):
                reached.extend(value)
            else:
                reached.append(value)
        values = reached
    return values


# prepares the whole page once, before the first item is serialized (no docstring: see BatchPreparedMixin)
class BatchPreparedListSerializer(serializers.ListSerializer):

    def to_representation(self, data):
        items = list(data.all() if hasattr(data, 'all') and callable(data.all) else data)
        if isinstance(self.child, BatchPreparedMixin):
            self.child.prepare_batch(items)
        return super().to_representation(items)


# No class docstring on purpose: the API schema takes a serializer's description from the first docstring in its bases, so one here would
# become the description of every serializer that uses the mixin. See the module docstring.
class BatchPreparedMixin:

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        meta = getattr(cls, 'Meta', None)
        if meta is None:
            cls.Meta = type('Meta', (), {'list_serializer_class': BatchPreparedListSerializer})
        elif not hasattr(meta, 'list_serializer_class'):
            meta.list_serializer_class = BatchPreparedListSerializer

    def prepare(self, instances):
        """the work of this serializer for all instances at once; results go in self.context. Nested serializers are prepared after it."""

    def prepare_batch(self, instances):
        done = self.context.setdefault(_PREPARED, {})
        fresh = []
        for instance in instances:
            key = (type(self), id(instance))
            if key not in done:
                done[key] = instance  # holds the instance, so its id cannot be reused by another object while the request runs
                fresh.append(instance)
        if not fresh:
            return
        self.prepare(fresh)
        for field in self.fields.values():
            child = field.child if isinstance(field, serializers.ListSerializer) else field
            if isinstance(child, BatchPreparedMixin) and field.source_attrs:
                related = _related(fresh, field)
                if related:
                    child.prepare_batch(related)

    def to_representation(self, instance):
        if self.parent is None:  # a single object: a page of one (a list, or a parent serializer, prepared its own children)
            self.prepare_batch([instance])
        return super().to_representation(instance)
