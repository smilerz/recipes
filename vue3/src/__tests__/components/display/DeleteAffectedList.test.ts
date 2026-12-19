/** What deleting one item would touch: what blocks it, what goes with it and what changes, each paged. */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia} from 'pinia'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import DeleteAffectedList from '@/components/display/DeleteAffectedList.vue'

const page = (names: string[], count = names.length) => ({results: names.map((name, i) => ({id: i + 1, model: 'MealPlan', name})), count})

describe('DeleteAffectedList', () => {
    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiFoodProtectingList = vi.fn().mockResolvedValue(page([]))
        ;(apiMock as any).apiFoodCascadingList = vi.fn().mockResolvedValue(page(['Lunch'], 30))
        ;(apiMock as any).apiFoodNullingList = vi.fn().mockResolvedValue(page(['Stew']))
    })

    it('lists only the kinds that have something, and pages each', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const w = mount(DeleteAffectedList, {props: {model: 'Food', itemId: 2}, global: {plugins: [createPinia(), i18n]}})
        await flushPromises()

        expect(w.find('[data-test="affected-protecting"]').exists()).toBe(false)
        expect(w.get('[data-test="affected-cascading"]').text()).toContain('Lunch')
        expect(w.get('[data-test="affected-nulling"]').text()).toContain('Stew')

        await w.get('[data-test="affected-cascading"] [data-test="page-next"]').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodCascadingList.mock.calls.at(-1)[0]).toMatchObject({id: 2, page: 2, pageSize: 10})
    })
})
