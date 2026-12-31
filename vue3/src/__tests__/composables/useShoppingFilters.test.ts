import {describe, it, expect, beforeEach, vi} from 'vitest'
import {setActivePinia, createPinia} from 'pinia'
import {ShoppingGroupingOptions} from '@/types/Shopping'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('vue-i18n', () => ({
    useI18n: () => ({t: (key: string) => key}),
}))

vi.mock('vuetify', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vuetify')>()),
    useTheme: () => ({change: vi.fn()}),
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {useShoppingFilters} from '@/composables/useShoppingFilters'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

/**
 * The shopping list's filters are not a server query like the model lists: the show-toggles are the same
 * per-device settings the list already used, and the category is a view-only filter held in memory.
 */
describe('useShoppingFilters', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        const settings = useUserPreferenceStore().deviceSettings
        settings.shopping_show_delayed_entries = false
        settings.shopping_show_checked_entries = false
        settings.shopping_show_selected_supermarket_only = false
        settings.shopping_selected_grouping = ShoppingGroupingOptions.CATEGORY
    })

    it('reads the show toggles from the device settings', () => {
        const settings = useUserPreferenceStore().deviceSettings
        settings.shopping_show_delayed_entries = true
        const f = useShoppingFilters()

        expect(f.getFilter('delayed')).toBe('1')
        expect(f.getFilter('checked')).toBeUndefined()
    })

    it('writes a toggle back to the device settings, so the list rebuilds like before', () => {
        const settings = useUserPreferenceStore().deviceSettings
        const f = useShoppingFilters()

        f.setFilter('checked', '1')
        expect(settings.shopping_show_checked_entries).toBe(true)

        f.setFilter('checked', undefined)
        expect(settings.shopping_show_checked_entries).toBe(false)
    })

    it('keeps the category filter in memory, not in the device settings', () => {
        const f = useShoppingFilters()

        f.setFilter('category', '7')
        expect(f.getFilter('category')).toBe('7')

        f.clearFilter('category')
        expect(f.getFilter('category')).toBeUndefined()
    })

    it('counts the filters that are switched on', () => {
        const f = useShoppingFilters()
        expect(f.activeFilterCount.value).toBe(0)

        f.setFilter('delayed', '1')
        f.setFilter('category', '7')
        expect(f.activeFilterCount.value).toBe(2)
    })

    it('clearAllFilters switches the toggles off and clears the category', () => {
        const settings = useUserPreferenceStore().deviceSettings
        const f = useShoppingFilters()
        f.setFilter('delayed', '1')
        f.setFilter('checked', '1')
        f.setFilter('category', '7')

        f.clearAllFilters()

        expect(settings.shopping_show_delayed_entries).toBe(false)
        expect(settings.shopping_show_checked_entries).toBe(false)
        expect(f.getFilter('category')).toBeUndefined()
        expect(f.activeFilterCount.value).toBe(0)
    })

    it('only offers the supermarket-categories-only filter when grouping by category', () => {
        const settings = useUserPreferenceStore().deviceSettings
        const f = useShoppingFilters()
        expect(f.filterDefs.value.map(d => d.key)).toContain('supermarketOnly')

        settings.shopping_selected_grouping = ShoppingGroupingOptions.RECIPE
        expect(f.filterDefs.value.map(d => d.key)).not.toContain('supermarketOnly')
    })

    // The supermarket and the shopping lists are filters in the panel (shown as the standard filter chips), not
    // pickers of their own. They keep living in the per-device settings the list already reads.
    describe('supermarket and shopping list filters', () => {
        beforeEach(() => {
            resetApiMock()
            const settings = useUserPreferenceStore().deviceSettings
            settings.shopping_selected_supermarket = null
            settings.shopping_selected_shopping_lists = []
        })

        // the supermarket and the lists are not filters of the panel any more: they are pickers above the list's search (and Reset leaves them)
        it('keeps "no list" (-1) among the lists it reads and writes', () => {
            const settings = useUserPreferenceStore().deviceSettings
            const f = useShoppingFilters()
            f.setFilter('lists', [-1, 5])
            expect(settings.shopping_selected_shopping_lists).toEqual([-1, 5])
            expect(f.getFilter('lists')).toBe('-1,5')
        })

        it('does not offer them in the filter panel, which has its own pickers', () => {
            const keys = useShoppingFilters().filterDefs.value.map(d => d.key)
            expect(keys).not.toContain('supermarket')
            expect(keys).not.toContain('lists')
        })

        it('reads the selected supermarket as its id', () => {
            const settings = useUserPreferenceStore().deviceSettings
            const f = useShoppingFilters()
            expect(f.getFilter('supermarket')).toBeUndefined()

            settings.shopping_selected_supermarket = {id: 3, name: 'Marianos'} as any
            expect(f.getFilter('supermarket')).toBe('3')
        })

        it('choosing a supermarket loads it in full (its category order) before it becomes the selection', async () => {
            const settings = useUserPreferenceStore().deviceSettings
            const marianos = {id: 3, name: 'Marianos', categoryToSupermarket: []}
            ;(apiMock as any).apiSupermarketRetrieve = vi.fn().mockResolvedValue(marianos)

            useShoppingFilters().setFilter('supermarket', '3')

            expect((apiMock as any).apiSupermarketRetrieve).toHaveBeenCalledWith({id: 3})
            await vi.waitFor(() => expect(settings.shopping_selected_supermarket).toEqual(marianos))
        })

        it('clearing the supermarket filter clears the selection', () => {
            const settings = useUserPreferenceStore().deviceSettings
            settings.shopping_selected_supermarket = {id: 3, name: 'Marianos'} as any

            useShoppingFilters().clearFilter('supermarket')

            expect(settings.shopping_selected_supermarket).toBeNull()
        })

        it('reads the selected lists as comma separated ids and writes the chosen ones back', () => {
            const settings = useUserPreferenceStore().deviceSettings
            const f = useShoppingFilters()
            settings.shopping_selected_shopping_lists = [5, 6]
            expect(f.getFilter('lists')).toBe('5,6')

            f.setFilter('lists', [7, 8])
            expect(settings.shopping_selected_shopping_lists).toEqual([7, 8])

            f.clearFilter('lists')
            expect(settings.shopping_selected_shopping_lists).toEqual([])
            expect(f.getFilter('lists')).toBeUndefined()
        })

        // which list you are looking at is not a filter: it is not counted and Clear all (Reset) leaves it
        it('does not count them with the filters, and Clear all leaves them', () => {
            const settings = useUserPreferenceStore().deviceSettings
            settings.shopping_selected_supermarket = {id: 3, name: 'Marianos'} as any
            settings.shopping_selected_shopping_lists = [5]
            const f = useShoppingFilters()
            f.setFilter('delayed', '1')
            expect(f.activeFilterCount.value).toBe(1)

            f.clearAllFilters()

            expect(settings.shopping_selected_supermarket).toMatchObject({id: 3})
            expect(settings.shopping_selected_shopping_lists).toEqual([5])
            expect(f.activeFilterCount.value).toBe(0)
        })
    })

    it('groups the definitions for the filter panel', () => {
        const f = useShoppingFilters()
        const groups = f.groupedFilterDefs.value
        expect(Array.from(groups.keys()).length).toBeGreaterThan(0)
        expect(Array.from(groups.values()).flat().map(d => d.key)).toEqual(expect.arrayContaining(['delayed', 'checked', 'category']))
        expect([...groups].map(([name, defs]) => [name, defs.map(d => d.key)])).toEqual([
            ['Status', ['delayed', 'checked', 'supermarketOnly']],
            ['Attributes', ['category']],
        ])
    })
})

describe('useShoppingFilters failure and guard cases', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        const settings = useUserPreferenceStore().deviceSettings
        settings.shopping_selected_supermarket = null
        settings.shopping_selected_shopping_lists = []
    })

    it('keeps the selected supermarket and reports the error when the chosen one cannot be loaded', async () => {
        const settings = useUserPreferenceStore().deviceSettings
        settings.shopping_selected_supermarket = {id: 1, name: 'Old'} as any
        const error = new Error('offline')
        ;(apiMock as any).apiSupermarketRetrieve = vi.fn().mockRejectedValue(error)
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        useShoppingFilters().setFilter('supermarket', '3')

        await vi.waitFor(() => expect(addError).toHaveBeenCalledTimes(1))
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, error)
        expect(settings.shopping_selected_supermarket).toEqual({id: 1, name: 'Old'})
    })

    it('drops list ids that are not numbers', () => {
        const settings = useUserPreferenceStore().deviceSettings

        useShoppingFilters().setFilter('lists', ['5', 'abc', '7'] as any)

        expect(settings.shopping_selected_shopping_lists).toEqual([5, 7])
    })

    // every write of a device setting rebuilds the grouped list
    it('does not write the list selection again when it has not changed', () => {
        const settings = useUserPreferenceStore().deviceSettings
        settings.shopping_selected_shopping_lists = [5, 6]
        const held = settings.shopping_selected_shopping_lists

        useShoppingFilters().setFilter('lists', [5, 6])

        expect(settings.shopping_selected_shopping_lists).toBe(held)
    })

    it('takes an empty category as no category', () => {
        const f = useShoppingFilters()
        f.setFilter('category', '7')

        f.setFilter('category', '')

        expect(f.getFilter('category')).toBeUndefined()
        expect(f.activeFilterCount.value).toBe(0)
    })
})
