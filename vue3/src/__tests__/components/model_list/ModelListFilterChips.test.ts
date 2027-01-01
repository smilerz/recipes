import {describe, it, expect, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'

// Mock the model registry — getGenericModelFromString is called by the
// chip's nameCache watcher to resolve IDs to names.
// Default to a never-resolving promise so tests that don't care about name
// resolution see the loading state (count fallback) without crashing.
const retrieveSpy = vi.fn(() => new Promise(() => {}))
const listSpy = vi.fn(() => new Promise(() => {}))
vi.mock('@/types/Models', async (importOriginal) => {
    const orig = await importOriginal<any>()
    return {
        ...orig,
        getGenericModelFromString: () => ({
            retrieve: retrieveSpy,
            list: listSpy,
            model: {itemLabel: 'name'},
        }),
    }
})

import ModelListFilterChips from '@/components/model_list/ModelListFilterChips.vue'
import type {FilterDef, FilterType} from '@/composables/modellist/types'
import filterTypesSource from '@/composables/modellist/types.ts?raw'

function mountChips(defs: FilterDef[], filterValues: Record<string, string> = {}, extraProps: Record<string, any> = {}) {
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {Keywords: 'Keywords', Rating: 'Rating', CookedOn: 'Cooked on', Clear_All: 'Clear All', Reset: 'Reset'}},
        missingWarn: false, fallbackWarn: false,
    })

    return mount(ModelListFilterChips, {
        props: {
            filterDefs: defs,
            getFilter: (key: string) => filterValues[key],
            setFilter: vi.fn(),
            clearFilter: vi.fn(),
            clearAllFilters: vi.fn(),
            activeFilterCount: Object.keys(filterValues).length,
            ...extraProps,
        },
        global: {plugins: [i18n]},
    })
}

describe('ModelListFilterChips', () => {
    describe('new types', () => {
        it('renders a chip for tag-select with loading ellipsis while names resolve', () => {
            const wrapper = mountChips(
                [{key: 'keywords', labelKey: 'Keywords', type: 'tag-select', modelName: 'Keyword' as any}],
                {keywords: '1,2,3'},
            )
            const chip = wrapper.find('.v-chip')
            expect(chip.exists()).toBe(true)
            // While names are loading, the chip shows ellipsis instead of count.
            expect(chip.text()).toMatch(/Keywords.*…/)
        })

        it('renders a chip for number-range with both bounds', () => {
            const wrapper = mountChips(
                [{key: 'rating', labelKey: 'Rating', type: 'number-range'}],
                {rating: '3~5'},
            )
            const chip = wrapper.find('.v-chip')
            expect(chip.exists()).toBe(true)
            expect(chip.text()).toMatch(/Rating.*3.*5/)
            expect(chip.text()).toBe('Rating: 3 → 5')
        })

        it('renders a chip for a text filter as "Label: value"', () => {
            const wrapper = mountChips(
                [{key: 'query', labelKey: 'Search', type: 'text'}],
                {query: 'amaro'},
            )
            expect(wrapper.find('.v-chip').text()).toMatch(/Search: amaro/)
        })

        it('does not render a chip for empty tag-select', () => {
            const wrapper = mountChips(
                [{key: 'keywords', labelKey: 'Keywords', type: 'tag-select', modelName: 'Keyword' as any}],
                {},
            )
            expect(wrapper.findAll('.v-chip').length).toBe(0)
        })
    })

    describe('tag-select name resolution', () => {
        it('resolves IDs to names and renders Keywords: pasta, tomato', async () => {
            retrieveSpy.mockReset()
            retrieveSpy
                .mockResolvedValueOnce({id: 1, name: 'pasta'})
                .mockResolvedValueOnce({id: 2, name: 'tomato'})

            const wrapper = mountChips(
                [{key: 'keywords', labelKey: 'Keywords', type: 'tag-select', modelName: 'Keyword' as any}],
                {keywords: '1,2'},
            )
            await flushPromises()
            await flushPromises()

            const chip = wrapper.find('.v-chip')
            expect(chip.text()).toContain('pasta')
            expect(chip.text()).toContain('tomato')
        })

        it('falls back to ellipsis when names are still loading or fetch fails', async () => {
            retrieveSpy.mockReset()
            retrieveSpy.mockRejectedValue(new Error('boom'))

            const wrapper = mountChips(
                [{key: 'keywords', labelKey: 'Keywords', type: 'tag-select', modelName: 'Keyword' as any}],
                {keywords: '99,100,101'},
            )
            // While names are resolving (or after fetch failure), ellipsis.
            const chip = wrapper.find('.v-chip')
            expect(chip.text()).toMatch(/Keywords.*…/)
        })

        it('does not duplicate fetches when the same id appears across renders', async () => {
            retrieveSpy.mockReset()
            retrieveSpy.mockResolvedValue({id: 5, name: 'bread'})

            const wrapper = mountChips(
                [{key: 'keywords', labelKey: 'Keywords', type: 'tag-select', modelName: 'Keyword' as any}],
                {keywords: '5'},
            )
            await flushPromises()
            // Re-mount with the same value should not double-fetch within the same instance.
            // Inside one instance, retrieve is called exactly once for id 5.
            expect(retrieveSpy).toHaveBeenCalledTimes(1)
            wrapper.unmount()
        })
    })

    describe('model-select User name resolution (defect #18)', () => {
        // GET /api/user/{id}/ is restricted to self-only (even for same-space admins),
        // so a 'Created by' chip resolving its label via retrieve() always 403s and
        // falls back to the raw id. Must use list({filterList:[id]}) instead, which
        // is open to any space member.
        it('resolves the createdby chip label via list(), not retrieve()', async () => {
            retrieveSpy.mockReset()
            listSpy.mockReset()
            listSpy.mockResolvedValueOnce({count: 1, results: [{id: 1, name: 'smilerz'}], next: null})

            const wrapper = mountChips(
                [{key: 'createdby', labelKey: 'CreatedBy', type: 'model-select', modelName: 'User' as any}],
                {createdby: '1'},
            )
            await flushPromises()
            await flushPromises()

            expect(listSpy).toHaveBeenCalledWith({filterList: ['1']})
            expect(retrieveSpy).not.toHaveBeenCalled()
            const chip = wrapper.find('.v-chip')
            expect(chip.text()).toContain('smilerz')
        })

        it('falls back to the raw id if the list lookup fails, without erroring', async () => {
            retrieveSpy.mockReset()
            listSpy.mockReset()
            listSpy.mockRejectedValueOnce(new Error('boom'))

            const wrapper = mountChips(
                [{key: 'createdby', labelKey: 'CreatedBy', type: 'model-select', modelName: 'User' as any}],
                {createdby: '1'},
            )
            await flushPromises()
            await flushPromises()

            const chip = wrapper.find('.v-chip')
            expect(chip.text()).toContain('1')
        })
    })
})

// what a chip reads for each type of filter there is: a new type fails here until its chip is decided
describe('ModelListFilterChips: a chip says what is filtered, for every filter type', () => {
    const choices = [{value: 'RECIPE', labelKey: 'Recipe'}, {value: 'FOOD', labelKey: 'Food'}]
    // null: the type's key never has a value of its own (its variants, of type tag-select, have the chips)
    const CHIPS: Record<FilterType, [Partial<FilterDef>, string, string] | null> = {
        'text': [{labelKey: 'Search'}, 'soup', 'Search: soup'],
        'tristate': [{labelKey: 'HasPhoto'}, '0', 'HasPhoto'],
        'toggle': [{labelKey: 'Unrated'}, '1', 'Unrated'],
        'model-select': [{labelKey: 'Category', modelName: 'SupermarketCategory'}, '7', 'Category: Dairy'],
        'number': [{labelKey: 'ExpiringSoon'}, '3', 'ExpiringSoon: 3'],
        'select': [{labelKey: 'Type', options: choices}, 'FOOD', 'Type: Food'],
        'tag-select': [{labelKey: 'Keywords', modelName: 'Keyword'}, '1,2', 'Keywords: …'],
        'tag-group': null,
        'date-range': [{labelKey: 'CookedOn'}, '2025-01-02~', 'Cooked on: ≥ 2025-01-02'],
        'number-range': [{labelKey: 'Rating'}, '3~5', 'Rating: 3 → 5'],
        'rating-half': [{labelKey: 'RatingLte'}, '3.5', 'RatingLte: 3.5'],
        'rating-unrated': [{labelKey: 'RatingGte'}, '3', 'RatingGte: 3'],
    }

    it('has an expectation for every type', () => {
        const declared = filterTypesSource.split('export type FilterType =')[1]!.split('\n')[0]!
        expect([...declared.matchAll(/'([\w-]+)'/g)].map(m => m[1]).sort()).toEqual(Object.keys(CHIPS).sort())
    })

    it.each(Object.entries(CHIPS).filter(([, chip]) => chip !== null))('%s', async (type, chip) => {
        retrieveSpy.mockReset()
        retrieveSpy.mockImplementation(() => type === 'model-select' ? Promise.resolve({id: 7, name: 'Dairy'}) : new Promise(() => {}))
        const [def, value, text] = chip!
        const w = mountChips([{key: 'k', type: type as FilterType, ...def} as FilterDef], {k: value})
        await flushPromises()

        expect(w.findAll('.v-chip')[0].text()).toBe(text)
        w.unmount()
    })

    it('shows a choice that is not one of the filter\'s as it is written', () => {
        const w = mountChips([{key: 'k', labelKey: 'Type', type: 'select', options: choices}], {k: 'NOPE'})

        expect(w.findAll('.v-chip')[0].text()).toBe('Type: NOPE')
        w.unmount()
    })
})

// a list's Reset is here, with the chips of what it resets: it undoes the search, the filters and the sort, so it stands in for Clear All
describe('ModelListFilterChips reset', () => {
    const defs: FilterDef[] = [{key: 'rating', labelKey: 'Rating', type: 'number-range'} as FilterDef]

    it('has Clear All, which clears the filters only, unless the list has a Reset', () => {
        const w = mountChips(defs, {rating: '3'})
        expect(w.text()).toContain('Clear All')
        expect(w.find('[data-test="chips-reset"]').exists()).toBe(false)
    })

    it('has Reset instead of Clear All when the list has one, and Reset tells its list', async () => {
        const w = mountChips(defs, {rating: '3'}, {showReset: true})
        expect(w.text()).not.toContain('Clear All')

        await w.get('[data-test="chips-reset"]').trigger('click')

        expect(w.text()).toContain('Reset')
        expect(w.emitted('reset')).toHaveLength(1)
    })

    it('has Reset even when nothing is filtered but the search or the sort was changed', () => {
        const w = mountChips(defs, {}, {showReset: true})
        expect(w.find('[data-test="chips-reset"]').exists()).toBe(true)
    })
})

describe('ModelListFilterChips chips', () => {
    const rating: FilterDef = {key: 'rating', labelKey: 'Rating', type: 'number-range'}
    const cookedon: FilterDef = {key: 'cookedon', labelKey: 'CookedOn', type: 'date-range'}

    it('writes a range with one or two bounds', () => {
        const label = (def: FilterDef, value: string) => {
            const w = mountChips([def], {[def.key]: value})
            const text = w.findAll('.v-chip')[0].text()
            w.unmount()
            return text
        }

        expect(label(rating, '3~5')).toBe('Rating: 3 → 5')
        expect(label(rating, '3~')).toBe('Rating: ≥ 3')
        expect(label(rating, '~5')).toBe('Rating: ≤ 5')
        expect(label(cookedon, '2025-01-02~2025-03-04')).toBe('Cooked on: 2025-01-02 → 2025-03-04')
    })

    it('removes only its own filter from the close button', async () => {
        const clearFilter = vi.fn()
        const setFilter = vi.fn()
        const w = mountChips([rating, cookedon], {rating: '3~5', cookedon: '2025-01-02~'}, {clearFilter, setFilter})

        await w.findAll('.v-chip')[1].get('.v-chip__close').trigger('click')

        expect(clearFilter.mock.calls).toEqual([['cookedon']])
        expect(setFilter).not.toHaveBeenCalled()
        expect(w.emitted('open-filters')).toBeUndefined()
        w.unmount()
    })

    it('flips a tristate on click, in both directions', async () => {
        const def: FilterDef = {key: 'onhand', labelKey: 'OnHand', type: 'tristate'}
        for (const [value, flipped] of [['1', '0'], ['0', '1']]) {
            const setFilter = vi.fn()
            const w = mountChips([def], {onhand: value}, {setFilter})

            await w.findAll('.v-chip')[0].trigger('click')

            expect(setFilter.mock.calls).toEqual([['onhand', flipped]])
            expect(w.emitted('open-filters')).toBeUndefined()
            w.unmount()
        }
    })

    it('opens the filter panel on a click on a range', async () => {
        const setFilter = vi.fn()
        const w = mountChips([rating], {rating: '3~5'}, {setFilter})

        await w.findAll('.v-chip')[0].trigger('click')

        expect(w.emitted('open-filters')).toHaveLength(1)
        expect(setFilter).not.toHaveBeenCalled()
        w.unmount()
    })

    it('names a model other than User through retrieve()', async () => {
        retrieveSpy.mockReset()
        listSpy.mockReset()
        retrieveSpy.mockResolvedValue({id: 7, name: 'Dairy'})
        const w = mountChips([{key: 'category', labelKey: 'Category', type: 'model-select', modelName: 'SupermarketCategory' as any}], {category: '7'})
        await flushPromises()

        expect(retrieveSpy.mock.calls).toEqual([[7]])
        expect(listSpy).not.toHaveBeenCalled()
        expect(w.findAll('.v-chip')[0].text()).toBe('Category: Dairy')
        w.unmount()
    })

    it('clears all filters once from Clear All', async () => {
        const clearAllFilters = vi.fn()
        const clearFilter = vi.fn()
        const w = mountChips([rating], {rating: '3~5'}, {clearAllFilters, clearFilter})

        await w.findAll('.v-chip').find(c => c.text() === 'Clear All')!.trigger('click')

        expect(clearAllFilters).toHaveBeenCalledTimes(1)
        expect(clearFilter).not.toHaveBeenCalled()
        w.unmount()
    })
})
