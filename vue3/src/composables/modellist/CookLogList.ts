/**
 * CookLog-specific configuration for the enhanced ModelListPage.
 */

import type {FilterDef, ActionDef, ListSettings, SortDef, ModelItem} from './types'
import {EDIT_ACTION, DELETE_ACTION} from './commonActions'

export const COOKLOG_FILTER_DEFS: FilterDef[] = [
    {key: 'recipe', labelKey: 'Recipe', type: 'model-select', icon: 'fa-solid fa-book', modelName: 'Recipe', group: 'Attributes'},
]

export const COOKLOG_ACTION_DEFS: ActionDef[] = [
    EDIT_ACTION,
    DELETE_ACTION,
]

export const COOKLOG_LIST_SETTINGS: ListSettings = {
    settingsKey: 'cookLog',
    settingsPanel: true,
    mobileList: true,
    defaults: {
        mobileSubtitle: ['createdAt'],
    },
}

export const COOKLOG_SORT_OPTIONS: SortDef[] = [
    {key: 'created_at', labelKey: 'date_created', defaultDescending: true},
    {key: 'rating', labelKey: 'Rating', defaultDescending: true},
    {key: 'recipe__name', labelKey: 'Recipe'},
]
