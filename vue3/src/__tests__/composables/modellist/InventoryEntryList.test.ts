// @vitest-environment node
import {describe, it, expect} from 'vitest'
import type {ApiInventoryEntryListRequest} from '@/openapi'
import en from '@/locales/en.json'
import {INVENTORY_ENTRY_FILTER_DEFS} from '@/composables/modellist/InventoryEntryList'

describe('InventoryEntryList filters', () => {
    // a key the request does not have is silently dropped by the generated client
    it('names every filter as the list request does, with the right control', () => {
        const expected: [keyof ApiInventoryEntryListRequest, string, string | undefined][] = [
            ['query', 'text', undefined],
            ['foodId', 'model-select', 'Food'],
            ['inShoppingList', 'tristate', undefined],
            ['hasRecipe', 'tristate', undefined],
            ['supermarketCategory', 'model-select', 'SupermarketCategory'],
            ['expired', 'tristate', undefined],
            ['expiringSoon', 'number', undefined],
        ]
        expect(INVENTORY_ENTRY_FILTER_DEFS.map(d => [d.key, d.type, d.modelName])).toEqual(expected)
    })

    it('labels every filter with an existing text', () => {
        const keys = INVENTORY_ENTRY_FILTER_DEFS.flatMap(d => [d.labelKey, d.suffixKey, d.group]).filter((k): k is string => !!k)
        expect(keys.filter(k => !(k in en))).toEqual([])
    })
})
