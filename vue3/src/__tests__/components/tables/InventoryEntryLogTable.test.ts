/** The booking history pages with the same bar as every other list. */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

import InventoryEntryLogTable from '@/components/tables/InventoryEntryLogTable.vue'

describe('InventoryEntryLogTable paging', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiInventoryLogList = vi.fn().mockResolvedValue({results: [], count: 25})
    })

    it('pages with the shared bar, not the table\'s own footer', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const w = mount(InventoryEntryLogTable, {global: {plugins: [createPinia(), i18n]}})
        await flushPromises()

        expect(w.find('.v-data-table-footer').exists()).toBe(false)
        expect(w.get('[data-test="page-range"]').text()).toBe('1-10 / 25')

        await w.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiInventoryLogList.mock.calls.at(-1)![0]).toMatchObject({page: 2, pageSize: 10})
    })
})
