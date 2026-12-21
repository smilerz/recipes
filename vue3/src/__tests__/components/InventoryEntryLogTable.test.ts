/**
 * Regression coverage (the table shipped without a test). On a phone each row is a stacked cell and the header row is not needed:
 * an emptied header cell still took the height of a header row, which showed as a blank strip above the rows.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import InventoryEntryLogTable from '@/components/tables/InventoryEntryLogTable.vue'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const {phone} = vi.hoisted(() => ({phone: {on: true}}))
vi.mock('vuetify', async (importOriginal) => {
    const original = await importOriginal<any>()
    const {computed} = await import('vue')
    return {
        ...original,
        useDisplay: () => {
            const real = original.useDisplay()
            return new Proxy(real, {get: (target, key) => key === 'mobile' ? computed(() => phone.on) : (target as any)[key]})
        },
    }
})

const entry = {
    id: 1, bookingType: 'add', createdAt: new Date(2026, 11, 20), oldAmount: 0, newAmount: 2,
    oldInventoryLocation: {id: 1, name: 'Pantry'}, newInventoryLocation: {id: 1, name: 'Pantry'}, entry: {food: {name: 'Rum'}},
}

describe('InventoryEntryLogTable header', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiInventoryLogList = vi.fn().mockResolvedValue({count: 1, results: [entry]})
    })

    async function mountTable() {
        const w = mount(InventoryEntryLogTable, {
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})], stubs: {PaginationBar: true}},
        })
        await flushPromises()
        return w
    }

    it('draws no header row on a phone, so no blank strip sits above the rows', async () => {
        phone.on = true
        const w = await mountTable()

        expect(w.find('tbody tr').exists()).toBe(true)
        expect(w.find('thead').exists()).toBe(false)
    })

    it('keeps its column headers on a desktop', async () => {
        phone.on = false
        const w = await mountTable()

        expect(w.find('thead th').exists()).toBe(true)
    })
})
