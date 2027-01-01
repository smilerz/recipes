/**
 * Every model of the registry is whole: what it says to name a record by is a field of that record, what its filters send is a parameter
 * of its list request, and its filter texts exist. The records and the requests are read from the sources of the generated client.
 */
import {describe, expect, it} from 'vitest'
import en from '@/locales/en.json'
import * as registry from '@/types/Models'
import type {FilterDef} from '@/composables/modellist/types'
import {RECIPE_FILTER_DEFS} from '@/composables/modellist/RecipeList'
import {INVENTORY_ENTRY_FILTER_DEFS} from '@/composables/modellist/InventoryEntryList'
import apiSource from '@/openapi/apis/ApiApi.ts?raw'

const recordSources = import.meta.glob('../../openapi/models/*.ts', {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const filterModules = import.meta.glob('../../composables/modellist/*.ts', {eager: true}) as Record<string, Record<string, unknown>>

const MODELS = [...registry.SUPPORTED_MODELS.values()]

/** the body of `export interface <name> {`, one entry per field: its name and its type */
function fieldsOf(source: string, name: string): Map<string, string> | undefined {
    const start = source.indexOf(`export interface ${name} {`)
    if (start < 0) return undefined
    const body = source.slice(start, source.indexOf('\n}', start))
    return new Map([...body.matchAll(/^ {4}(?:readonly )?(\w+)\??: ([^;]+);/gm)].map(m => [m[1]!, m[2]!]))
}
const recordFields = (name: string) => fieldsOf(recordSources[`../../openapi/models/${name}.ts`] ?? '', name)

/** is `path` (a.b.c) a field of the record `name`, and of the records it leads to? */
function hasField(name: string, path: string): boolean {
    const [head, ...rest] = path.split('.')
    const type = recordFields(name)?.get(head!)
    if (type === undefined) return false
    return rest.length === 0 || hasField(type.split('|')[0]!.trim(), rest.join('.'))
}

/** the names under which a filter reaches the list request */
const parametersOf = (def: FilterDef) =>
    def.type === 'tag-group' ? def.variantKeys ?? []
        : def.type === 'number-range' || def.type === 'date-range' ? [`${def.key}Gte`, `${def.key}Lte`]
            : [def.key]

/** the filter lists, each with the model whose list endpoint it narrows (the search page and the pantry have lists of their own) */
const FILTERED: [string, FilterDef[]][] = [
    ...MODELS.filter(m => m.filterDefs).map(m => [m.name, m.filterDefs!] as [string, FilterDef[]]),
    ['Recipe', RECIPE_FILTER_DEFS],
    ['InventoryEntry', INVENTORY_ENTRY_FILTER_DEFS],
]

const unsent = (model: string, defs: FilterDef[]) => {
    const request = fieldsOf(apiSource, `Api${model}ListRequest`)
    return defs.flatMap(parametersOf).filter(parameter => !request?.has(parameter)).map(parameter => `${model}.${parameter}`)
}

/** the column of each row's buttons, which the page draws itself */
const MENU_COLUMN = 'action'

/** columns that read no field of the record, each with what draws it: may only shrink */
const NOT_A_FIELD: Record<string, string> = {
    'Space.active': 'ModelListPage draws it: a chip on the space in use, a Select button on the others',
}

/** filters that change the address and the chips, and nothing in the list: may only shrink */
const NOT_SENT: Record<string, string> = {
    'Automation.disabled': 'NOT FIXED (audit R3-FS04-2): the endpoint filters on type only, so it needs the server, or the filter is dropped',
}

describe('the model registry', () => {
    it('holds every model that is defined', () => {
        const defined = Object.entries(registry).filter(([name, value]) => /^T[A-Z]/.test(name) && typeof value === 'object').map(([, value]) => (value as registry.Model).name)
        expect(defined.length).toBeGreaterThan(30)
        expect(MODELS.map(m => m.name).sort()).toEqual([...defined].sort())
    })

    it.each(MODELS.map(m => [m.name, m] as const))('%s names a record by fields the record has', (name, model) => {
        expect(model.toStringKeys, 'getLabel needs toStringKeys').toBeDefined()
        expect(model.toStringKeys.length).toBeGreaterThan(0)
        expect(model.toStringKeys.filter(key => !hasField(name, key))).toEqual([])
    })

    it('shows every column from a field the record has', () => {
        const blank = MODELS.flatMap(model => (model.tableHeaders ?? [])
            .filter(header => header.key !== MENU_COLUMN && !hasField(model.name, header.field ?? header.key))
            .map(header => `${model.name}.${header.field ?? header.key}`))
        expect(blank.sort()).toEqual(Object.keys(NOT_A_FIELD).sort())
    })

    it('sends every filter to its list endpoint', () => {
        expect(FILTERED.flatMap(([model, defs]) => unsent(model, defs)).sort()).toEqual(Object.keys(NOT_SENT).sort())
    })

    it('knows every list of filters there is', () => {
        const lists = Object.values(filterModules).flatMap(module => Object.entries(module)).filter(([name]) => name.endsWith('_FILTER_DEFS'))
        expect(lists.length).toBeGreaterThan(5)
        expect(lists.filter(([, defs]) => !FILTERED.some(([, known]) => known === defs)).map(([name]) => name)).toEqual([])
    })

    it('labels every filter and every choice of one with an existing text', () => {
        const keys = FILTERED.flatMap(([, defs]) => defs).flatMap(d => [d.labelKey, d.suffixKey, ...(d.options ?? []).map(o => o.labelKey)]).filter(k => !!k)
        expect(keys.filter(k => !(k! in en))).toEqual([])
    })

    it('fails a field, a parameter and a list that are not there', () => {
        expect(hasField('InviteLink', 'group.name')).toBe(true)
        expect(hasField('InviteLink', 'role')).toBe(false)
        expect(hasField('AiLog', 'created_at')).toBe(false)
        expect(hasField('InventoryLog', 'entry.food.nope')).toBe(false)
        expect(unsent('Automation', [{key: 'type', labelKey: 'Type', type: 'select'}, {key: 'nope', labelKey: 'Type', type: 'toggle'}])).toEqual(['Automation.nope'])
        expect(unsent('Recipe', [{key: 'servings', labelKey: 'Servings', type: 'number-range'}, {key: 'nope', labelKey: 'Type', type: 'date-range'}])).toEqual(['Recipe.nopeGte', 'Recipe.nopeLte'])
        expect(unsent('Nope', [{key: 'x', labelKey: 'Type', type: 'text'}])).toEqual(['Nope.x'])
    })
})
