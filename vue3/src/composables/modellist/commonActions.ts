/**
 * The row actions that are the same on every model list that has them.
 */
import type {ActionDef, ModelItem} from './types'

const itemParams = (item: ModelItem, modelName: string) => ({model: modelName, id: item.id})

export const EDIT_ACTION: ActionDef = {key: 'edit', labelKey: 'Edit', icon: '$edit', group: 'Actions', routeName: 'ModelEditPage', routeParams: itemParams}

export const DELETE_ACTION: ActionDef = {key: 'delete', labelKey: 'Delete', icon: '$delete', group: 'Actions', isDanger: true, routeName: 'ModelDeletePage', routeParams: itemParams}

export const EDIT_DELETE_ACTIONS: ActionDef[] = [EDIT_ACTION, DELETE_ACTION]

/** carries no route or handler: the list page opens its merge dialog for it */
export const MERGE_ACTION: ActionDef = {key: 'merge', labelKey: 'Merge', icon: 'fa-solid fa-arrows-to-dot', group: 'Actions'}

/** moving is done on the hierarchy tab of the item's editor */
export const MOVE_ACTION: ActionDef = {key: 'move', labelKey: 'Move', icon: 'fa-solid fa-arrow-right', group: 'Actions', routeName: 'ModelEditPage', routeParams: itemParams, routeQuery: () => ({tab: 'hierarchy'})}
