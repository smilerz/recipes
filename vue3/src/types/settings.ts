import {ShoppingList, Supermarket} from "@/openapi";

export type DeviceSettings = {
    shopping_show_checked_entries: boolean
    shopping_show_delayed_entries: boolean
    shopping_show_selected_supermarket_only: boolean
    shopping_selected_grouping: string
    shopping_selected_supermarket: Supermarket | null
    shopping_selected_shopping_lists: number[]
    shopping_item_info_created_by: boolean
    shopping_item_info_mealplan: boolean
    shopping_item_info_recipe: boolean
    shopping_input_autocomplete: boolean
    shopping_show_debug: boolean
    shopping_showFoodImages: boolean
    shopping_show_search: boolean

    // 'auto': the day list on a phone, the calendar elsewhere; 'list' / 'calendar' force one of them on every screen size
    mealplan_view: 'auto' | 'list' | 'calendar'
    mealplan_displayPeriod: string
    mealplan_displayPeriodCount: number
    // DEPRECATED (the silent server-side add behind it is deprecated; the preview is always shown) - ignored.
    // Kept so a value already stored in a browser still loads; remove on or after 2026-12-28 (30 days after this ships).
    mealplan_shopping_skipPreview: boolean
    mealplan_startingDayOfWeek: number
    mealplan_displayWeekNumbers: boolean

    recipe_mergeStepOverview: boolean,
    recipe_overviewShowActions: boolean,
    recipe_stepShowActions: boolean,
    recipe_overviewShowCheckboxes: boolean,
    recipe_stepShowCheckboxes: boolean,
    recipe_overviewExpanded: boolean,
    recipe_overviewInlineStatus: boolean,
    recipe_overviewNotesDisplay: 'bubble' | 'inline' | 'truncate',
    recipe_stepInlineStatus: boolean,
    recipe_stepNotesDisplay: 'bubble' | 'inline' | 'truncate',
    recipe_notesTruncateLength: number,
    recipe_contextMenuColor: 'never' | 'onhand' | 'shopping' | 'substitute',
    recipe_substitutesExpandedByDefault: boolean,
    recipe_showAuthor: boolean,
    recipe_showTimeChips: boolean,
    recipe_showServings: boolean,
    recipe_showFootCreatedBy: boolean,
    recipe_showFootCreatedDate: boolean,
    recipe_showFootUpdatedDate: boolean,
    recipe_showFootImportedFrom: boolean,

    search_itemsPerPage: number,
    search_viewMode: 'table'|'grid',
    search_visibleFilters: String[],
    search_includeChildren: boolean,
    search_inlineFilters: string[],
    search_drawerFilters: string[],
    search_savedSearchInline: boolean,
    search_savedSearchInPanel: boolean,
    search_showStats: boolean,

    start_showMealPlan: boolean,

    general_tableItemsPerPage: number
    /** the page size chosen on each list, by the list's name; a list not in it pages by general_tableItemsPerPage */
    general_pageSizes: Record<string, number>
    general_closedHelpAlerts: String[]
    general_showModelListDescription: boolean

    // Lookback window of the Stock up / Use up dialogs, in days. Stock up is null until a period is chosen, so it follows
    // the shopping list's recent-days setting.
    pantry_stockUpLookbackDays: number | null
    pantry_useUpLookbackDays: number

    card_showRating: boolean
    card_showAuthor: boolean
    card_showLastCooked: boolean
    card_showNewBadge: boolean
    card_showMakeNowBadge: boolean
    card_show_cook_time: boolean
    card_maxKeywords: number
    card_visibleMenuItems: string[]

    // Model list settings are stored with dynamic keys: `${settingsKey}_${suffix}`
    // e.g. food_hiddenColumns, keyword_treeView, unit_quickActions
    // Index signature allows new models without adding explicit properties. Typed as
    // `unknown` (not `any`) so dynamic-key reads must be narrowed with a cast at the
    // access site instead of silently propagating `any` through the codebase; explicit
    // properties above keep their declared types (they take precedence over the index).
    [key: string]: unknown
}

export type StartPageSectionMode = 'meal_plan' | 'recent' | 'new' | 'keyword' | 'random' | 'created_by' | 'rating' | 'books' | 'food' | 'saved_search'

export interface StartPageSection {
    mode: StartPageSectionMode
    enabled: boolean
    min_recipes?: number
    filter_id?: number
    // Show a random slice of the section's recipes rather than a fixed one (D09). Undefined is
    // treated as ON — the scroller prop defaults to true — so existing sections randomize by
    // default. Only meaningful for the sample modes (rating/keyword/books/food/saved_search/
    // created_by); ignored for recent/new/random.
    randomize?: boolean
}
