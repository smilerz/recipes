def household_cache_key(space_id, household_id, user_id):
    """The cache key of one user's household_user_ids. It is per user because the result mixes in that user's own shopping_share; a user with no household has none in the key."""
    if household_id:
        return f'household_user_ids_{space_id}_{household_id}_user_{user_id}'
    return f'household_user_ids_{space_id}_user_{user_id}'


class CacheHelper:
    space = None

    BASE_UNITS_CACHE_KEY = None
    PROPERTY_TYPE_CACHE_KEY = None

    def __init__(self, space):
        self.space = space

        self.BASE_UNITS_CACHE_KEY = f'SPACE_{space.id}_BASE_UNITS'
        self.PROPERTY_TYPE_CACHE_KEY = f'SPACE_{space.id}_PROPERTY_TYPES'
