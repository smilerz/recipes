from types import SimpleNamespace

from rest_framework import serializers

from cookbook.helper.serializer_batch import BatchPreparedMixin


class _Manager:
    """stands in for a related manager: the rows are read through .all()"""

    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return self._rows


def _recording(name, calls, **fields):
    """a serializer class that notes the instances each prepare step got"""

    def prepare(self, instances):
        calls.append((name, list(instances)))

    return type(name, (BatchPreparedMixin, serializers.Serializer), {'prepare': prepare, 'id': serializers.IntegerField(), **fields})


def test_a_page_is_prepared_once_with_all_its_items():
    calls = []
    Leaf = _recording('Leaf', calls)
    page = [SimpleNamespace(id=1), SimpleNamespace(id=2), SimpleNamespace(id=3)]

    Leaf(page, many=True).data

    assert [(name, [i.id for i in items]) for name, items in calls] == [('Leaf', [1, 2, 3])]


def test_a_single_object_is_prepared_as_a_page_of_one():
    calls = []
    Leaf = _recording('Leaf', calls)
    item = SimpleNamespace(id=7)

    Leaf(item).data

    assert calls == [('Leaf', [item])]


def test_a_nested_serializer_gets_the_related_objects_of_every_item_at_once():
    calls = []
    Child = _recording('Child', calls)
    Parent = _recording('Parent', calls, child=Child())
    kids = [SimpleNamespace(id=10), SimpleNamespace(id=11)]
    page = [SimpleNamespace(id=1, child=kids[0]), SimpleNamespace(id=2, child=kids[1])]

    Parent(page, many=True).data

    assert [(name, [i.id for i in items]) for name, items in calls if name == 'Child'] == [('Child', [10, 11])]


def test_nested_lists_and_related_managers_are_collected_flat():
    calls = []
    Child = _recording('Child', calls)
    Parent = _recording('Parent', calls, kids=Child(many=True))
    page = [
        SimpleNamespace(id=1, kids=[SimpleNamespace(id=10), SimpleNamespace(id=11)]),
        SimpleNamespace(id=2, kids=_Manager([SimpleNamespace(id=12)])),
    ]

    Parent(page, many=True).data

    assert [[i.id for i in items] for name, items in calls if name == 'Child'] == [[10, 11, 12]]


def test_preparation_follows_nesting_several_levels_deep():
    calls = []
    Leaf = _recording('Leaf', calls)
    Middle = _recording('Middle', calls, leaves=Leaf(many=True))
    Root = _recording('Root', calls, middles=Middle(many=True))
    root = SimpleNamespace(id=1, middles=[SimpleNamespace(id=2, leaves=[SimpleNamespace(id=3)]), SimpleNamespace(id=4, leaves=[SimpleNamespace(id=5)])])

    Root(root).data

    assert [(name, [i.id for i in items]) for name, items in calls] == [('Root', [1]), ('Middle', [2, 4]), ('Leaf', [3, 5])]


def test_an_empty_nested_value_is_skipped():
    calls = []
    Child = _recording('Child', calls)
    Parent = _recording('Parent', calls, child=Child(allow_null=True), kids=Child(many=True))

    Parent([SimpleNamespace(id=1, child=None, kids=[])], many=True).data

    assert [name for name, _ in calls] == ['Parent']


def test_an_object_reached_by_two_paths_is_prepared_once():
    calls = []
    Shared = _recording('Shared', calls)
    Parent = _recording('Parent', calls, first=Shared(), second=Shared())
    shared = SimpleNamespace(id=9)

    Parent(SimpleNamespace(id=1, first=shared, second=shared)).data

    assert [[i.id for i in items] for name, items in calls if name == 'Shared'] == [[9]]


def test_an_object_shown_by_two_different_serializers_is_prepared_by_each():
    calls = []
    Short = _recording('Short', calls)
    Long = _recording('Long', calls, label=serializers.CharField())
    Parent = _recording('Parent', calls, short=Short(source='thing'), long=Long(source='thing'))
    thing = SimpleNamespace(id=9, label='x')

    Parent(SimpleNamespace(id=1, thing=thing)).data

    assert sorted(name for name, _ in calls if name != 'Parent') == ['Long', 'Short']


def test_a_serializer_that_did_nothing_special_still_serializes_the_same_values():
    Leaf = _recording('Leaf', [], label=serializers.CharField())

    assert Leaf([SimpleNamespace(id=1, label='a'), SimpleNamespace(id=2, label='b')], many=True).data == [{'id': 1, 'label': 'a'}, {'id': 2, 'label': 'b'}]
