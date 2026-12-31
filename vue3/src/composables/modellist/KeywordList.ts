/**
 * Keyword-specific configuration for the enhanced ModelListPage.
 */

import type {FilterDef, ActionDef, StatDef, ListSettings, SortDef, ModelItem} from './types'
import {EDIT_ACTION, DELETE_ACTION, MERGE_ACTION, MOVE_ACTION} from './commonActions'

export const KEYWORD_FILTER_DEFS: FilterDef[] = [
    {key: 'hasRecipe', labelKey: 'UsedInRecipes', type: 'tristate', icon: 'fa-solid fa-utensils', group: 'Attributes'},
    {key: 'hasChildren', labelKey: 'Children', type: 'tristate', icon: 'fa-solid fa-sitemap', group: 'Attributes'},
]

export const KEYWORD_ACTION_DEFS: ActionDef[] = [
    EDIT_ACTION,
    MERGE_ACTION,
    MOVE_ACTION,
    DELETE_ACTION,
]

export const KEYWORD_STAT_DEFS: StatDef[] = [
    {key: 'withRecipe', labelKey: 'UsedInRecipes', icon: 'fa-solid fa-utensils', color: 'success'},
    {key: 'withChildren', labelKey: 'Children', icon: 'fa-solid fa-sitemap', color: 'info'},
]

export const KEYWORD_LIST_SETTINGS: ListSettings = {
    settingsKey: 'keyword',
    settingsPanel: true,
    treeEnabled: true,
    statsFooter: true,
    mobileList: true,
    defaults: {
        showStats: true,
    },
}

export const KEYWORD_SORT_OPTIONS: SortDef[] = [
    {key: 'name', labelKey: 'Name'},
    {key: 'numrecipe', labelKey: 'Recipes', defaultDescending: true},
    {key: 'numchild', labelKey: 'Children', defaultDescending: true},
]
