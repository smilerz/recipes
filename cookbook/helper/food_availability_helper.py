from django.db.models import BooleanField, Case, Exists, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Substr

from cookbook.models import Food, InventoryEntry


def request_household(request):
    """The requesting user's household (or None) — the single scope for all pantry/inventory reads.

    None for anonymous share-link requests and users who skipped household setup; callers treat
    that as 'no inventory' (see :func:`annotate_food_inventory` / :func:`_is_available`). Shared by
    every viewset that scopes inventory so the resolution can never drift between them.
    """
    return getattr(getattr(request, 'user_space', None), 'household', None)


def _household_lots(household, *, expired_before=None, food_field='id'):
    """Correlated on-hand-lot subquery (``amount>0``) for a food, scoped to ``household``.

    ``InventoryLocation.household`` is a required FK, so ``household=None`` compiles to an
    ``IS NULL`` match — i.e. no lots — which is the correct empty inventory read for a user
    without a household (and, unlike an empty ``__in``, never raises ``EmptyResultSet``).
    ``expired_before`` narrows to lots already past that date.
    """
    qs = InventoryEntry.objects.filter(food=OuterRef(food_field), amount__gt=0, inventory_location__household=household)
    if expired_before is not None:
        qs = qs.filter(expires__lt=expired_before)
    return qs


def annotate_food_inventory(qs, household, today, *, with_expiry=False):
    """Annotate a Food queryset with household-scoped inventory state (FR-B4).

    Adds ``has_inventory_status`` and ``has_expired_status`` (booleans). With ``with_expiry`` also
    adds ``earliest_expiry`` — ``MIN(expires)`` over dated on-hand lots — which tints the pantry
    jar amber/red on recipe and shopping rows. It is deliberately left off the flat food list for
    performance (FR-I6: food-DB list shows the plain in-stock jar, no expiry tint).
    """
    qs = qs.annotate(
        has_inventory_status=Exists(_household_lots(household)),
        has_expired_status=Exists(_household_lots(household, expired_before=today)),
    )
    if with_expiry:
        earliest = _household_lots(household).filter(expires__isnull=False).order_by('expires').values('expires')[:1]
        qs = qs.annotate(earliest_expiry=Subquery(earliest))
    return qs


def has_stock(household, food_field='id'):
    """Condition for exclude() and filter(): the food has a lot with stock in the household, asked for in one subquery so that the
    amount and the household are matched on the same lot (exclude() over the lots relation matches them on different lots).
    food_field is the field of the queried model that holds the food's id."""
    return Exists(_household_lots(household, food_field=food_field))


def _is_available(household, prefix=''):
    """Availability Q: the food has a household inventory lot (``amount>0``).

    ``prefix`` relocates the lookups for querysets not rooted on Food (e.g. ``'food__'`` for an
    Ingredient queryset). Legacy ``onhand_users`` is retired (P1.7) — nothing is available without a
    household.
    """
    if household is None:
        # always-false, but NOT an empty __in — that raises EmptyResultSet and zeroes the
        # whole conditional aggregate it sits in (the food stats Count filters)
        return Q(**{f'{prefix}pk__lt': 0})
    return Q(**{
        f'{prefix}inventoryentry__amount__gt': 0,
        f'{prefix}inventoryentry__inventory_location__household': household,
    })


def _substitute_available(household):
    if household is None:
        return Q(substitute__pk__lt=0)
    return Q(
        substitute__inventoryentry__amount__gt=0,
        substitute__inventoryentry__inventory_location__household=household,
    )


def _tree_substitute_filter(household, *, tree_field, tree_q):
    available = _is_available(household)
    ignorable = Q(ignore_shopping=True, recipe__isnull=True)
    related_available = Food.objects.filter(tree_q).filter(available)
    # exclude() over a multi-valued relation matches the amount and the household on different lots, so the lots are asked for in a subquery
    unavailable = Food.objects.all()
    if household is not None:
        direct_stock = Exists(_household_lots(household))
        substitute_stock = Exists(Food.substitute.through.objects.filter(
            from_food_id=OuterRef('pk'),
            to_food__inventoryentry__amount__gt=0,
            to_food__inventoryentry__inventory_location__household=household,
        ))
        unavailable = unavailable.exclude(direct_stock).exclude(substitute_stock)
    return (
        unavailable.exclude(ignorable)
        .exclude(depth=1, numchild=0)
        .filter(**{tree_field: True})
        .annotate(has_available_relative=Exists(related_available))
        .filter(has_available_relative=True)
    )


def children_substitute_filter(household):
    return _tree_substitute_filter(
        household,
        tree_field='substitute_children',
        tree_q=Q(path__startswith=OuterRef('path'), depth__gt=OuterRef('depth')),
    )


def sibling_substitute_filter(household):
    return _tree_substitute_filter(
        household,
        tree_field='substitute_siblings',
        tree_q=Q(
            path__startswith=Substr(OuterRef('path'), 1, Food.steplen * (OuterRef('depth') - 1)),
            depth=OuterRef('depth'),
        ),
    ).exclude(depth__lte=1)


def _substitute_ids_by_food(foods):
    """Each food's full set of substitute ids (direct, plus siblings and children when the food is flagged for them), in a few batch queries."""
    # Build each food's full substitute ID set (direct + siblings + children)
    food_sub_ids = {f.id: set(s.id for s in f.substitute.all()) for f in foods}

    # Batch-fetch sibling IDs (1 query for all foods with substitute_siblings). Root-depth
    # foods (no real parent category) have no true siblings — sibling_path_prefix returns
    # None for them, so they're excluded here rather than matching every root-level Food.
    sibling_foods = [f for f in foods if f.substitute_siblings and Food.sibling_path_prefix(f.path, f.depth) is not None]
    if sibling_foods:
        sibling_q = Q()
        for f in sibling_foods:
            parent_path = Food.sibling_path_prefix(f.path, f.depth)
            sibling_q |= Q(path__startswith=parent_path, depth=f.depth)
        candidates = list(Food.objects.filter(sibling_q).values_list('id', 'path', 'depth'))
        for f in sibling_foods:
            parent_path = Food.sibling_path_prefix(f.path, f.depth)
            for cid, cpath, cdepth in candidates:
                if cdepth == f.depth and cpath.startswith(parent_path) and cid != f.id:
                    food_sub_ids[f.id].add(cid)

    # Batch-fetch child IDs (1 query for all foods with substitute_children)
    children_foods = [f for f in foods if f.substitute_children]
    if children_foods:
        children_q = Q()
        for f in children_foods:
            children_q |= Q(path__startswith=f.path, depth__gt=f.depth)
        candidates = list(Food.objects.filter(children_q).values_list('id', 'path', 'depth'))
        for f in children_foods:
            for cid, cpath, cdepth in candidates:
                if cpath.startswith(f.path) and cdepth > f.depth:
                    food_sub_ids[f.id].add(cid)
    return food_sub_ids


def compute_substitute_flags(foods, household):
    """
    Batch-compute substitute_onhand and substitute_inventory for a page of foods.
    Replaces per-food N+1 queries in the serializer (FoodSerializer.get_substitute_onhand /
    get_substitute_inventory) with 2-4 batch queries. Shared by every viewset whose serializer
    nests FoodSerializer over a page of foods — populate serializer.context['_substitute_onhand']
    / ['_substitute_inventory'] with the two dicts this returns.
    """
    food_sub_ids = _substitute_ids_by_food(foods)

    all_sub_ids = set()
    for sids in food_sub_ids.values():
        all_sub_ids |= sids

    if not all_sub_ids:
        empty = {f.id: False for f in foods}
        return empty, empty.copy()

    # 1 query: which substitutes are available (household inventory, amount>0)?
    available_ids = set(
        Food.objects.filter(id__in=all_sub_ids).filter(_is_available(household))
        .values_list('id', flat=True)
    )

    # 1 query: which substitutes have inventory only? (drives substitute_inventory)
    # Strictly household-scoped (FR-B4): household=None -> IS NULL -> no inventory (no space-wide fallback).
    inventory_q = Q(inventoryentry__amount__gt=0, inventoryentry__inventory_location__household=household)
    inventory_ids = set(
        Food.objects.filter(id__in=all_sub_ids).filter(inventory_q)
        .values_list('id', flat=True)
    )

    sub_onhand = {f.id: bool(food_sub_ids[f.id] & available_ids) for f in foods}
    sub_inventory = {f.id: bool(food_sub_ids[f.id] & inventory_ids) for f in foods}
    return sub_onhand, sub_inventory


def compute_available_substitutes(foods, household):
    """Per food id, the substitutes (direct, siblings, children as flagged) that are on hand for the household: one query for the page."""
    ids_by_food = _substitute_ids_by_food(foods)
    all_ids = set()
    for ids in ids_by_food.values():
        all_ids |= ids
    if not all_ids:
        return {f.id: [] for f in foods}
    available = list(Food.objects.filter(id__in=all_ids).filter(_is_available(household)).distinct())
    return {f.id: [a for a in available if a.id in ids_by_food[f.id]] for f in foods}


def makeable_food_ids(household):
    """Ids of foods that are not on hand themselves but can be made from what is: they have a recipe and every food in
    that recipe's own steps is on hand (or ignorable, or covered by a stocked substitute) or itself makeable. Worked out to a
    fixed point, so a food made from another makeable food counts and two foods that need each other never do. A recipe
    with no ingredient foods makes nothing."""
    from collections import defaultdict
    from cookbook.models import Ingredient
    made = list(Food.objects.filter(recipe__isnull=False).values_list('id', 'recipe_id'))
    if not made:
        return set()
    needs = defaultdict(set)
    for recipe_id, food_id in Ingredient.objects.filter(step__recipe__in={recipe_id for _, recipe_id in made}, food__isnull=False
                                                        ).values_list('step__recipe', 'food_id').distinct():
        needs[recipe_id].add(food_id)
    candidates = {food_id for food_id, _ in made} | set().union(*needs.values())
    covered = resolved_food_ids(candidates, household, include_makeable=False)
    makeable = set()
    changed = True
    while changed:
        changed = False
        for food_id, recipe_id in made:
            if food_id in covered or food_id in makeable:
                continue
            if needs[recipe_id] and needs[recipe_id] <= covered | makeable:
                makeable.add(food_id)
                changed = True
    return makeable


def resolved_food_filters(household, include_makeable=True):
    """The three sets of foods a household need not buy: stocked, ignorable, covered by a stocked substitute or made from
    what is on hand; ones whose stocked child covers them; ones whose stocked sibling covers them. Shared by
    Recipe.objects.cookable, the shopping list and the readiness lists, so what counts as "missing" is the same everywhere.
    include_makeable=False asks for stock alone, for the places that must tell a stocked food from one that can be made."""
    ignorable = Q(ignore_shopping=True, recipe__isnull=True)
    covered = _is_available(household) | _substitute_available(household) | ignorable
    if include_makeable and (makeable := makeable_food_ids(household)):
        covered |= Q(id__in=makeable)
    return Food.objects.filter(covered), children_substitute_filter(household), sibling_substitute_filter(household)


def resolved_food_ids(food_ids, household, include_makeable=True):
    """Of these foods, the ones the household does not need to buy (see resolved_food_filters)."""
    resolved, children, siblings = resolved_food_filters(household, include_makeable)
    covered = Q(id__in=resolved.values('id')) | Q(id__in=children.values('id')) | Q(id__in=siblings.values('id'))
    return set(Food.objects.filter(id__in=food_ids).filter(covered).values_list('id', flat=True))


def missing_food_rows(recipe_ids, household):
    """Per recipe id, the (name, id) of each food in its own steps the household would have to buy, by name. A food a recipe
    makes is left out: not having it is a preparation to plan, not something to shop for."""
    from cookbook.models import Recipe
    needed = set(Recipe.objects.filter(
        id__in=recipe_ids, steps__ingredients__food__isnull=False, steps__ingredients__food__recipe__isnull=True,
    ).values_list('id', 'steps__ingredients__food_id', 'steps__ingredients__food__name'))
    covered = resolved_food_ids({food_id for _, food_id, _ in needed}, household)
    missing = {recipe_id: set() for recipe_id in recipe_ids}
    for recipe_id, food_id, name in needed:
        if food_id not in covered:
            missing[recipe_id].add((name, food_id))
    return {recipe_id: sorted(rows) for recipe_id, rows in missing.items()}


def missing_foods_by_recipe(recipe_ids, household):
    """Per recipe id, the names of the foods in its own steps the household would have to buy, in alphabetical order."""
    return {recipe_id: [name for name, _ in rows] for recipe_id, rows in missing_food_rows(recipe_ids, household).items()}


def prepared_recipe_ids(recipe_ids, household):
    """The sub-recipes of these recipes (a step's sub-recipe, or the recipe of a food used) whose food is on hand,
    so there is nothing to prepare."""
    from cookbook.models import Step
    step_subs = Step.objects.filter(recipe__in=recipe_ids).exclude(step_recipe=None).values('step_recipe')
    food_subs = Food.objects.filter(ingredient__step__recipe__in=recipe_ids).exclude(recipe=None).values('recipe')
    made = dict(Food.objects.filter(Q(recipe__in=step_subs) | Q(recipe__in=food_subs)).values_list('id', 'recipe_id'))
    # on hand, not makeable: a sub-recipe whose food can only be made still has to be planned
    return {made[food_id] for food_id in resolved_food_ids(made.keys(), household, include_makeable=False)}


def annotate_food_substitute_availability(qs, household):
    """Annotate a Food queryset with ``has_substitute_available``: True when a direct substitute,
    or an available one via substitute_children/substitute_siblings, has household stock - the
    same resolution Food.objects.cookable() uses for the makenow badge (FR-G, Stock Up).

    Plain membership checks (pk__in=<queryset>), not correlated Exists()/OuterRef subqueries:
    children_substitute_filter/sibling_substitute_filter already resolve their own OuterRef
    correlations internally and return a closed, self-contained set of satisfied food ids.
    """
    substitute_ids = Food.objects.filter(_substitute_available(household)).values('pk')
    children_ids = children_substitute_filter(household).values('pk')
    sibling_ids = sibling_substitute_filter(household).values('pk')
    return qs.annotate(
        has_substitute_available=Case(
            When(Q(pk__in=substitute_ids) | Q(pk__in=children_ids) | Q(pk__in=sibling_ids), then=Value(True)),
            default=Value(False), output_field=BooleanField(),
        )
    )
