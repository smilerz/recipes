/** A list's page size is its own: each list remembers the size chosen on it, and a list never chosen on has the default. */
import {describe, it, expect, beforeEach, vi} from 'vitest'

// the preference store watches the address for print mode
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: (_key: string, value: any) => ref(value)}
})

import {createPinia, setActivePinia} from 'pinia'
import {usePageSize, PAGE_SIZE_OPTIONS} from '@/composables/usePageSize'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

describe('usePageSize', () => {
    beforeEach(() => {
        localStorage.clear()
        setActivePinia(createPinia())
    })

    it('starts at the default size', () => {
        expect(usePageSize('Food').value).toBe(useUserPreferenceStore().deviceSettings.general_tableItemsPerPage)
    })

    it('keeps a size for each list apart from the others', () => {
        const food = usePageSize('Food')
        const unit = usePageSize('Unit')

        food.value = 50

        expect(usePageSize('Food').value).toBe(50)
        expect(unit.value).toBe(useUserPreferenceStore().deviceSettings.general_tableItemsPerPage)

        // sizes that are not the default, and a second list that chooses after the first
        food.value = 10
        unit.value = 25

        expect(usePageSize('Food').value).toBe(10)
        expect(usePageSize('Unit').value).toBe(25)
    })

    it('has the fallback of a list that pages by another size, until a size is chosen on it', () => {
        const log = usePageSize('CookLog', 25)
        expect(log.value).toBe(25)

        log.value = 100

        expect(usePageSize('CookLog', 25).value).toBe(100)
    })

    it('offers 10, 25, 50 and 100', () => {
        expect(PAGE_SIZE_OPTIONS).toEqual([10, 25, 50, 100])
    })
})
