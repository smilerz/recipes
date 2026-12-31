/**
 * UserFile-specific configuration for the enhanced ModelListPage.
 * The backend StandardFilterModelViewSet provides a `query` text filter against name;
 * that's wired through the generic search slot rather than the filter panel.
 */

import type {ActionDef, ListSettings, SortDef, ModelItem} from './types'
import {EDIT_ACTION, DELETE_ACTION} from './commonActions'

export const USERFILE_ACTION_DEFS: ActionDef[] = [
    EDIT_ACTION,
    DELETE_ACTION,
]

export const USERFILE_LIST_SETTINGS: ListSettings = {
    settingsKey: 'userFile',
    settingsPanel: true,
    mobileList: true,
    defaults: {
    },
}

export const USERFILE_SORT_OPTIONS: SortDef[] = [
    {key: 'name', labelKey: 'Name'},
    {key: 'file_size_kb', labelKey: 'Size', defaultDescending: true},
    {key: 'created_at', labelKey: 'date_created', defaultDescending: true},
]
