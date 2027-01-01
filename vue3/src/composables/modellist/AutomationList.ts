/**
 * Automation-specific configuration for the enhanced ModelListPage.
 */

import type {FilterDef, ActionDef, StatDef, ListSettings, SortDef, ModelItem} from './types'
import {AutomationTypeEnum} from '@/openapi'
import {EDIT_ACTION, DELETE_ACTION} from './commonActions'

/** Build select options from AutomationTypeEnum values with matching i18n keys. */
const AUTOMATION_TYPE_OPTIONS: {value: string, labelKey: string}[] = Object.values(AutomationTypeEnum).map(v => ({
    value: v,
    labelKey: v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/ /g, '_'),
}))

export const AUTOMATION_FILTER_DEFS: FilterDef[] = [
    {key: 'type', labelKey: 'Type', type: 'select', icon: 'fa-solid fa-robot', options: AUTOMATION_TYPE_OPTIONS, group: 'Attributes'},
    {key: 'disabled', labelKey: 'Disabled', type: 'tristate', icon: 'fa-solid fa-toggle-off', group: 'Status'},
]

export const AUTOMATION_ACTION_DEFS: ActionDef[] = [
    {key: 'toggle-disabled', labelKey: 'Disabled', icon: 'fa-solid fa-toggle-off', isToggle: true, toggleField: 'disabled', activeColor: 'error', inactiveColor: '', group: 'Status',
        isActive: (item: ModelItem) => item.disabled,
        colorResolver: (item: ModelItem) => item.disabled ? 'error' : 'success',
    },
    EDIT_ACTION,
    DELETE_ACTION,
]

export const AUTOMATION_SORT_OPTIONS: SortDef[] = [
    {key: 'name', labelKey: 'Name'},
    {key: 'type', labelKey: 'Type'},
    {key: 'order', labelKey: 'Order'},
]

export const AUTOMATION_STAT_DEFS: StatDef[] = [
    {key: 'enabled', labelKey: 'Enabled', icon: 'fa-solid fa-toggle-on', color: 'success'},
    {key: 'disabled', labelKey: 'Disabled', icon: 'fa-solid fa-toggle-off', color: 'error'},
]

export const AUTOMATION_LIST_SETTINGS: ListSettings = {
    settingsKey: 'automation',
    settingsPanel: true,
    statsFooter: true,
    mobileList: true,
    defaults: {
        showStats: true,
    },
}
