/**
 * Regression coverage (the table shipped without a test). On a phone each row is a stacked cell and the header row is not needed:
 * an emptied header cell still took the height of a header row, which showed as a blank strip above the rows.
 */
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest'
import {Settings} from 'luxon'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import InventoryEntryLogTable from '@/components/tables/InventoryEntryLogTable.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError})}))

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

const move = {
    id: 2, bookingType: 'move', createdAt: new Date(2026, 2, 5, 12, 0), oldAmount: 7, newAmount: 3,
    oldInventoryLocation: {id: 1, name: 'Pantry'}, newInventoryLocation: {id: 2, name: 'Cellar'}, entry: {food: {name: 'Gin'}},
}
const removal = {...entry, id: 3, bookingType: 'remove', oldAmount: 4, newAmount: 4, entry: {food: {name: 'Lime'}}}

describe('InventoryEntryLogTable rows, paging and errors', () => {
    const locale = Settings.defaultLocale
    beforeAll(() => {
        Settings.defaultLocale = 'en-US'
    })
    afterAll(() => {
        Settings.defaultLocale = locale
    })

    beforeEach(() => {
        resetApiMock()
        addError.mockClear()
        apiMock.apiInventoryLogList = vi.fn().mockResolvedValue({count: 25, results: [move, removal]})
    })

    async function mountTable(props: Record<string, unknown> = {}) {
        const w = mount(InventoryEntryLogTable, {
            props,
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})], stubs: {PaginationBar: true}},
        })
        await flushPromises()
        return w
    }

    const squash = (text: string) => text.replace(/\s+/g, ' ').trim()
    const arrows = (el: {findAll: (s: string) => unknown[]}) => el.findAll('.fa-arrow-right').length

    it('shows type, date, food, amounts and places of each booking on a desktop', async () => {
        phone.on = false
        const w = await mountTable()
        const [moved, removed] = w.findAll('tbody tr').map(r => r.findAll('td'))

        expect(moved!.map(c => squash(c.text()))).toEqual(['Moved', expect.stringMatching(/^Mar 5, 2026, 12:00\sPM$/), 'Gin', '7 3', 'Pantry Cellar'])
        expect(arrows(moved![3]!)).toBe(1)
        expect(arrows(moved![4]!)).toBe(1)
        expect(removed!.map(c => squash(c.text()))).toEqual(['Removed', expect.stringContaining('Dec 20, 2026'), 'Lime', '4', 'Pantry'])
        expect(arrows(removed![3]!)).toBe(0)
        expect(arrows(removed![4]!)).toBe(0)
    })

    it('stacks booking, amounts and places in one cell on a phone', async () => {
        phone.on = true
        const w = await mountTable()
        const [moved, removed] = w.findAll('tbody tr')

        expect(moved!.get('.v-chip').text()).toBe('Moved')
        expect(moved!.get('.mt-1').text()).toBe('Mar 5, 2026')
        expect(squash(moved!.get('.text-end > div:first-child').text())).toBe('7 3')
        expect(squash(moved!.get('.text-end > div:last-child').text())).toBe('Pantry Cellar')
        expect(removed!.get('.v-chip').text()).toBe('Removed')
        expect(removed!.get('.text-end > div:first-child').text()).toBe('4')
        expect(removed!.get('.text-end > div:last-child').text()).toBe('Pantry')
        expect(arrows(removed!)).toBe(0)
    })

    it('asks for the page the paging bar names, and starts over when told to reload', async () => {
        phone.on = false
        const w = await mountTable({updateTrigger: false})
        const bar = w.findComponent({name: 'PaginationBar'})
        expect(apiMock.apiInventoryLogList).toHaveBeenLastCalledWith({page: 1, pageSize: 10})
        expect(bar.props('itemsLength')).toBe(25)

        bar.vm.$emit('update:page', 3)
        await flushPromises()
        expect(apiMock.apiInventoryLogList).toHaveBeenLastCalledWith({page: 3, pageSize: 10})
        expect(bar.props('page')).toBe(3)

        await w.setProps({updateTrigger: true})
        await flushPromises()
        expect(apiMock.apiInventoryLogList).toHaveBeenLastCalledWith({page: 1, pageSize: 10})
        expect(bar.props('page')).toBe(1)
    })

    it('asks for one entry only, and drops the food column, when it is given an entry', async () => {
        phone.on = false
        const w = await mountTable({inventoryEntry: {id: 42}})

        expect(apiMock.apiInventoryLogList).toHaveBeenLastCalledWith({page: 1, pageSize: 10, entryId: 42})
        expect(w.findAll('thead th').map(h => h.text())).toEqual(['BookingType', 'Date', 'Amount', 'InventoryLocation'])
    })

    it('reports a failed load and stops loading', async () => {
        phone.on = false
        const failure = new Error('offline')
        apiMock.apiInventoryLogList = vi.fn().mockRejectedValue(failure)
        const w = await mountTable()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(w.findComponent({name: 'VDataTableServer'}).props('loading')).toBe(false)
    })
})
