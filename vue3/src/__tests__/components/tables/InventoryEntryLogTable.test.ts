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
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'
import {Settings} from 'luxon'

// the expected dates are written the American way, whatever the machine's language
Settings.defaultLocale = 'en-US'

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

describe('InventoryEntryLogTable rows', () => {
    const log = {
        id: 1, bookingType: 'remove', createdAt: new Date(2026, 11, 20, 9, 30), oldAmount: 5, newAmount: 2,
        oldInventoryLocation: {id: 1, name: 'Pantry'}, newInventoryLocation: {id: 2, name: 'Cellar'}, entry: {food: {name: 'Rum'}},
    }

    function mountTable(props: Record<string, any> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        return mount(InventoryEntryLogTable, {props, global: {plugins: [createPinia(), i18n]}})
    }

    beforeEach(() => resetApiMock())

    it('shows what was booked, of which food, how the amount and the place changed', async () => {
        apiMock.apiInventoryLogList = vi.fn().mockResolvedValue({results: [log], count: 1})
        const w = mountTable()
        await flushPromises()

        const row = w.get('tbody tr').text()
        for (const part of ['Removed', 'Rum', 'Dec 20, 2026', '5', '2', 'Pantry', 'Cellar']) expect(row).toContain(part)
        // old before new, each pair in its own cell: the digits alone are also in the date
        const cells = w.findAll('tbody tr td').map(cell => cell.text())
        expect(cells).toContainEqual(expect.stringMatching(/^5\s+2$/))
        expect(cells).toContainEqual(expect.stringMatching(/^Pantry\s+Cellar$/))
    })

    it('asks for one entry\'s bookings only, and leaves the food column out', async () => {
        apiMock.apiInventoryLogList = vi.fn().mockResolvedValue({results: [log], count: 1})
        const w = mountTable({inventoryEntry: {id: 44}})
        await flushPromises()

        expect(apiMock.apiInventoryLogList.mock.calls[0]![0]).toEqual({page: 1, pageSize: 10, entryId: 44})
        expect(w.get('tbody tr').text()).not.toContain('Rum')
    })

    it('reports bookings that cannot be loaded, and stops loading', async () => {
        const failure = new Error('nope')
        apiMock.apiInventoryLogList = vi.fn().mockRejectedValue(failure)
        const w = mountTable()
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(w.findComponent({name: 'VDataTableServer'}).props('loading')).toBe(false)
    })
})
