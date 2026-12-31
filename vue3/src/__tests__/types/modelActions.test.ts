/**
 * The row actions that open a page or a dialog, per model: what each one is and where it leads.
 */
import {describe, expect, it} from 'vitest'
import {SUPPORTED_MODELS} from '@/types/Models'

const EDIT = {key: 'edit', labelKey: 'Edit', icon: '$edit', group: 'Actions', routeName: 'ModelEditPage', params: {model: 'M', id: 7}}
const DELETE = {key: 'delete', labelKey: 'Delete', icon: '$delete', group: 'Actions', isDanger: true, routeName: 'ModelDeletePage', params: {model: 'M', id: 7}}
const MERGE = {key: 'merge', labelKey: 'Merge', icon: 'fa-solid fa-arrows-to-dot', group: 'Actions'}
const MOVE = {key: 'move', labelKey: 'Move', icon: 'fa-solid fa-arrow-right', group: 'Actions', routeName: 'ModelEditPage', params: {model: 'M', id: 7}, query: {tab: 'hierarchy'}}

function shape(model: string, key: string) {
    const def = SUPPORTED_MODELS.get(model)?.actionDefs?.find(d => d.key === key)
    if (!def) return undefined
    const {routeParams, routeQuery, ...rest} = def
    return {...rest, ...(routeParams ? {params: routeParams({id: 7} as any, 'M')} : {}), ...(routeQuery ? {query: routeQuery({id: 7} as any)} : {})}
}

const modelsWith = (key: string, expected: object) =>
    [...SUPPORTED_MODELS.keys()].filter(model => sameAs(shape(model, key), expected)).sort()

function sameAs(actual: object | undefined, expected: object) {
    try {
        expect(actual).toStrictEqual(expected)
        return true
    } catch {
        return false
    }
}

const withAction = (key: string) => [...SUPPORTED_MODELS.keys()].filter(model => shape(model, key)).sort()

describe('model row actions', () => {
    it('edit, delete, merge and move are what they are on every model that has them', () => {
        expect({
            edit: modelsWith('edit', EDIT),
            delete: modelsWith('delete', DELETE),
            merge: modelsWith('merge', MERGE),
            move: modelsWith('move', MOVE),
        }).toMatchInlineSnapshot(`
          {
            "delete": [
              "automation",
              "cooklog",
              "customfilter",
              "food",
              "inventorylocation",
              "keyword",
              "mealtype",
              "propertytype",
              "recipeimport",
              "supermarket",
              "supermarketcategory",
              "sync",
              "unit",
              "userfile",
              "userspace",
            ],
            "edit": [
              "automation",
              "cooklog",
              "food",
              "inventorylocation",
              "keyword",
              "mealtype",
              "propertytype",
              "space",
              "supermarket",
              "supermarketcategory",
              "sync",
              "unit",
              "userfile",
              "userspace",
            ],
            "merge": [
              "food",
              "keyword",
              "unit",
            ],
            "move": [
              "food",
              "keyword",
            ],
          }
        `)
        // the one edit of its own: a saved search is edited on the search page
        expect(withAction('edit').filter(m => !modelsWith('edit', EDIT).includes(m))).toEqual(['customfilter'])
        expect(withAction('delete')).toEqual(modelsWith('delete', DELETE))
        expect(withAction('merge')).toEqual(modelsWith('merge', MERGE))
        expect(withAction('move')).toEqual(modelsWith('move', MOVE))
    })
})
