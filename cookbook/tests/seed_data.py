"""The rows that data migrations create, for test databases built without migrations (see recipes/test_settings.py)."""

GROUPS = ('guest', 'user', 'admin')

SEARCH_FIELDS = (
    ('Name', 'name'),
    ('Description', 'description'),
    ('Instructions', 'steps__instruction'),
    ('Ingredients', 'steps__ingredients__food__name'),
    ('Keywords', 'keywords__name'),
    ('Units', 'steps__ingredients__unit__name'),
)

FOOD_INHERIT_FIELDS = (
    ('Supermarket Category', 'supermarket_category'),
    ('Ignore Shopping', 'ignore_shopping'),
    ('Diet', 'diet'),
    ('Substitute', 'substitute'),
    ('Substitute Children', 'substitute_children'),
    ('Substitute Siblings', 'substitute_siblings'),
)
