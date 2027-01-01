import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { mountPage } from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

// useMessageStore()'s Pinia store calls useI18n() internally on first-ever access, which only
// works synchronously inside a component setup() — the Open/un-open handlers call it from inside
// an async .then()/.catch(), so a real, never-warmed-up store throws here. Stub it out, same as
// InventoryQuickAddDialog.test.ts does for the same reason.
const {addErrorMock, addMessageMock} = vi.hoisted(() => ({addErrorMock: vi.fn(), addMessageMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({addError: addErrorMock, addMessage: addMessageMock}),
}))

import InventoryEntryTable from '@/components/display/InventoryEntryTable.vue'
import {ErrorMessageType} from '@/stores/MessageStore'
import {setTestDisplay} from '@/__tests__/testDisplay'

function entry(over: Record<string, any>) {
    return {
        id: 1, amount: 1, unit: null, subLocation: null,
        food: { id: 10, name: 'Food', shelfLifeDaysOpened: 5 },
        inventoryLocation: { id: 1, name: 'Pantry', isFreezer: false },
        expires: null,
        openedAt: null,
        ...over,
    }
}

describe('InventoryEntryTable — grouped pantry view', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('asks for one page at a time, in the order of its groups', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 0 })
        mountPage(InventoryEntryTable)
        await flushPromises()

        // the mounted PantryBookingDialog's own picker also hits this endpoint, so target the table's call
        const tableCall = apiMock.apiInventoryEntryList.mock.calls.map(c => c[0]).find(p => p.pantryOrdering)
        expect(tableCall).toMatchObject({ page: 1, pageSize: 10, pantryOrdering: 'default' })
    })

    it('loads the page it is given, and goes back to the first when the filters or the sort change', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 25 })
        const wrapper = mountPage(InventoryEntryTable, { props: { page: 2 } })
        await flushPromises()
        const last = () => apiMock.apiInventoryEntryList.mock.calls.map(c => c[0]).filter(p => p.pantryOrdering).at(-1)
        expect(last()).toMatchObject({ page: 2 })
        expect(wrapper.emitted('update:itemCount')!.at(-1)).toEqual([25])

        await wrapper.setProps({ sortField: 'amount', sortDescending: true })
        await flushPromises()

        expect(last()).toMatchObject({ page: 1, pantryOrdering: '-amount' })
        expect(wrapper.emitted('update:page')!.at(-1)).toEqual([1])
    })

    it('reloads from the first page with the page size it is given', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 120 })
        const wrapper = mountPage(InventoryEntryTable, { props: { page: 3, pageSize: 25 } })
        await flushPromises()
        const last = () => apiMock.apiInventoryEntryList.mock.calls.map(c => c[0]).filter(p => p.pantryOrdering).at(-1)
        expect(last()).toMatchObject({ page: 3, pageSize: 25 })

        await wrapper.setProps({ pageSize: 50 })
        await flushPromises()

        expect(last()).toMatchObject({ page: 1, pageSize: 50 })
        expect(wrapper.emitted('update:page')!.at(-1)).toEqual([1])
    })

    it('goes back a page when the page it was on has emptied', async () => {
        apiMock.apiInventoryEntryList.mockImplementation((p: any) => p.pantryOrdering && p.page === 3
            ? Promise.reject({ response: { status: 404 } })
            : Promise.resolve({ results: [], count: 20 }))
        const wrapper = mountPage(InventoryEntryTable, { props: { page: 3 } })
        await flushPromises()

        expect(wrapper.emitted('update:page')!.at(-1)).toEqual([2])
        apiMock.apiInventoryEntryList.mockReset()
    })

    it('shows the loading bar while a page is on its way, and not after', async () => {
        let arrive: (v: any) => void = () => {}
        apiMock.apiInventoryEntryList.mockReturnValue(new Promise(resolve => { arrive = resolve }) as any)
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()
        expect(wrapper.find('.v-progress-linear').exists()).toBe(true)

        arrive({ results: [], count: 0 })
        await flushPromises()

        expect(wrapper.find('.v-progress-linear').exists()).toBe(false)
        apiMock.apiInventoryEntryList.mockReset()
    })

    it('splits entries into Expiring soon and In stock groups', async () => {
        const soon = new Date(); soon.setDate(soon.getDate() + 1)
        const later = new Date(); later.setDate(later.getDate() + 30)
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [
                entry({ id: 1, food: { id: 10, name: 'Milk' }, expires: soon }),
                entry({ id: 2, food: { id: 11, name: 'Rice' }, expires: later }),
            ],
            count: 2,
        })

        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        expect(wrapper.findAll('.mb-6').map(s => [s.get('.text-uppercase').text(), s.findAll('tbody tr td:first-child').map(td => td.text())]))
            .toEqual([['ExpiringSoon', ['Milk']], ['InStock', ['Rice']]])
    })

    // Regression: an already-expired lot was previously lumped into the "Expiring Soon" section
    // instead of getting its own "Expired" section, understating how overdue it actually was.
    it('puts an already-expired lot under Expired, separate from Expiring Soon', async () => {
        const expired = new Date(); expired.setDate(expired.getDate() - 20)
        const soon = new Date(); soon.setDate(soon.getDate() + 1)
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [
                entry({ id: 1, food: { id: 10, name: 'Old Yogurt' }, expires: expired }),
                entry({ id: 2, food: { id: 11, name: 'Fresh Milk' }, expires: soon }),
            ],
            count: 2,
        })

        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        const text = wrapper.text()
        expect(text).toContain('Expired')
        expect(text).toContain('ExpiringSoon')

        const expiredSectionIndex = text.indexOf('Expired')
        const expiringSectionIndex = text.indexOf('ExpiringSoon')
        const oldYogurtIndex = text.indexOf('Old Yogurt')
        const freshMilkIndex = text.indexOf('Fresh Milk')

        // "Old Yogurt" (expired) falls between the Expired heading and the ExpiringSoon heading
        expect(oldYogurtIndex).toBeGreaterThan(expiredSectionIndex)
        expect(oldYogurtIndex).toBeLessThan(expiringSectionIndex)
        // "Fresh Milk" (soon) falls after the ExpiringSoon heading
        expect(freshMilkIndex).toBeGreaterThan(expiringSectionIndex)
    })

    // #11: an opened (or otherwise dated) lot moved into a freezer whose food has no
    // shelf_life_days_frozen configured keeps whatever stale pre-freeze date it had — the backend
    // deliberately never clears it (nothing better to suggest), but the display must not treat that
    // stale date as live: it should read as "no known expiry", not silently count down (or even show
    // "Expired") for something that's actually safely frozen.
    it('shows no date (not a stale one) for a frozen lot whose food has no frozen shelf life configured', async () => {
        const staleExpired = new Date(); staleExpired.setDate(staleExpired.getDate() - 20)
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [
                entry({
                    id: 1, food: { id: 10, name: 'Salsa', shelfLifeDaysFrozen: null },
                    inventoryLocation: { id: 1, name: 'Freezer', isFreezer: true },
                    expires: staleExpired,
                }),
            ],
            count: 1,
        })

        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        const text = wrapper.text()
        expect(text).toContain('Salsa')
        expect(text).toContain('InStock')  // not Expired, not ExpiringSoon
        expect(text).not.toContain('Expired')
        expect(text).not.toContain('ExpiringSoon')
    })

    it('still shows the real computed date for a frozen lot whose food DOES have a frozen shelf life configured', async () => {
        const frozenDate = new Date(); frozenDate.setDate(frozenDate.getDate() + 180)
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [
                entry({
                    id: 1, food: { id: 10, name: 'Peas', shelfLifeDaysFrozen: 180 },
                    inventoryLocation: { id: 1, name: 'Freezer', isFreezer: true },
                    expires: frozenDate,
                }),
            ],
            count: 1,
        })

        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        const text = wrapper.text()
        expect(text).toContain('Peas')
        expect(text).toContain('InStock')
        expect(text).not.toContain('—')
    })
})

describe('InventoryEntryTable — opened lifecycle', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('shows an enabled Open action for a lot that has not been opened', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [entry({ id: 1 })], count: 1 })
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        expect(wrapper.find('[data-test="open-lot-1"]').isVisible()).toBe(true)
        expect(wrapper.find('[data-test="open-lot-1"]').classes()).not.toContain('open-lot-btn--inactive')
        expect(wrapper.find('[data-test="opened-chip-1"]').exists()).toBe(false)
    })

    // The Open button always stays visible AND present (muted, not hidden or removed) so the
    // row's action icons never shift position or count row to row, and a muted control reads as
    // a clear, continuous UI state rather than an unexplained gap in the button group. Not
    // natively `:disabled` — see openLot()'s comment.
    it('shows an Opened chip and a muted (not hidden) Open action for an already-opened lot', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [entry({ id: 1, openedAt: new Date('2026-08-01') })], count: 1,
        })
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        const openBtn = wrapper.find('[data-test="open-lot-1"]')
        expect(openBtn.isVisible()).toBe(true)
        expect(openBtn.classes()).toContain('open-lot-btn--inactive')
        expect(wrapper.find('[data-test="opened-chip-1"]').exists()).toBe(true)
    })

    it('shows a muted Open action, with an explanatory title, for a food with no configured opened shelf life', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [entry({ id: 1, food: { id: 10, name: 'Salt', shelfLifeDaysOpened: null } })], count: 1,
        })
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        const openBtn = wrapper.find('[data-test="open-lot-1"]')
        expect(openBtn.isVisible()).toBe(true)
        expect(openBtn.classes()).toContain('open-lot-btn--inactive')
        expect(openBtn.attributes('title')).toBe('OpenNotApplicable')
    })

    // A native `:disabled` button can't receive any click/tap event at all — desktop or mobile —
    // so the explanation was only ever reachable via the native `title` attribute's hover-only
    // browser tooltip. Open is no longer natively disabled: tapping it now explains via toast.
    it('tapping a non-actionable Open button explains why via a toast, instead of calling the API', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [entry({ id: 1, food: { id: 10, name: 'Salt', shelfLifeDaysOpened: null } })], count: 1,
        })
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        await wrapper.find('[data-test="open-lot-1"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiInventoryEntryOpenCreate).not.toHaveBeenCalled()
        expect(addMessageMock).toHaveBeenLastCalledWith(expect.anything(), 'OpenNotApplicable', expect.anything())
    })

    it('clicking Open calls the open action and updates the row', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [entry({ id: 1 })], count: 1 })
        apiMock.apiInventoryEntryOpenCreate.mockResolvedValue(
            entry({ id: 1, openedAt: new Date('2026-08-10'), expires: new Date('2026-08-13') }),
        )
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        await wrapper.find('[data-test="open-lot-1"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiInventoryEntryOpenCreate).toHaveBeenCalledWith({ id: 1 })
        expect(wrapper.find('[data-test="opened-chip-1"]').exists()).toBe(true)
        expect(wrapper.find('[data-test="open-lot-1"]').classes()).toContain('open-lot-btn--inactive')
    })

    // Regression: the "still frozen" message used to be keyed off r.expires truthiness instead of
    // actual freezer status, so it could fire for a non-frozen item too (e.g. opening a food with
    // no configured opened shelf life, back when Open was still shown for those).
    it('shows the still-frozen message when opening a lot that is actually in the freezer', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [entry({ id: 1, inventoryLocation: { id: 1, name: 'Freezer', isFreezer: true } })], count: 1,
        })
        apiMock.apiInventoryEntryOpenCreate.mockResolvedValue(
            entry({ id: 1, openedAt: new Date('2026-08-10'), expires: new Date('2027-08-10'), inventoryLocation: { id: 1, name: 'Freezer', isFreezer: true } }),
        )
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        await wrapper.find('[data-test="open-lot-1"]').trigger('click')
        await flushPromises()

        expect(addMessageMock).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ text: 'OpenedStillFrozen' }),
            expect.anything(),
        )
    })

    it('shows the expiry-updated message (not still-frozen) when opening a lot in a non-freezer location', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [entry({ id: 1, inventoryLocation: { id: 1, name: 'Fridge', isFreezer: false } })], count: 1,
        })
        apiMock.apiInventoryEntryOpenCreate.mockResolvedValue(
            entry({ id: 1, openedAt: new Date('2026-08-10'), expires: new Date('2026-08-15'), inventoryLocation: { id: 1, name: 'Fridge', isFreezer: false } }),
        )
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        await wrapper.find('[data-test="open-lot-1"]').trigger('click')
        await flushPromises()

        expect(addMessageMock).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ text: expect.stringContaining('OpenedExpiryUpdated') }),
            expect.anything(),
        )
    })

    it('clicking the Opened chip close icon calls the un-open action and updates the row', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [entry({ id: 1, openedAt: new Date('2026-08-01'), expires: new Date('2026-08-04') })], count: 1,
        })
        apiMock.apiInventoryEntryOpenDestroy.mockResolvedValue(
            entry({ id: 1, openedAt: null, expires: new Date('2026-08-20') }),
        )
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        await wrapper.find('[data-test="opened-chip-1"] .v-chip__close').trigger('click')
        await flushPromises()

        expect(apiMock.apiInventoryEntryOpenDestroy).toHaveBeenCalledWith({ id: 1 })
        expect(wrapper.find('[data-test="opened-chip-1"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="open-lot-1"]').isVisible()).toBe(true)
    })
})

// #9: History/Open/Remove/Move were the only row actions — no way to directly correct an
// existing lot's amount/unit without subtract-then-re-add. Edit opens the shared
// PantryBookingDialog in its new 'edit' mode (see PantryBookingDialog.test.ts for the actual
// PATCH behavior); this only proves the row wires the click through to the right dialog state.
describe('InventoryEntryTable — direct edit action (#9)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('clicking Edit opens the booking dialog in edit mode for the correct entry', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [entry({ id: 1 })], count: 1 })
        // opening PantryBookingDialog with an inventoryEntryId re-fetches the entry
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry({ id: 1 }))
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        await wrapper.find('[data-test="edit-lot-1"]').trigger('click')
        await flushPromises()

        expect((wrapper.vm as any).bookingMode).toBe('edit')
        expect((wrapper.vm as any).bookingEntry?.id).toBe(1)
        expect((wrapper.vm as any).bookingDialog).toBe(true)
    })
})

// #12: the pantry table had no user-controllable sort — each group used a fixed comparator
// (name for In Stock). onSortSelect() lets the user override every group uniformly.
describe('InventoryEntryTable — sort control (#12)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    function foodNames(wrapper: ReturnType<typeof mountPage>) {
        return wrapper.findAll('tbody tr').map(r => r.find('td').text())
    }

    it('defaults to sorting In Stock alphabetically by name, unchanged from before #12', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [
                entry({ id: 1, food: { id: 10, name: 'Zucchini' } }),
                entry({ id: 2, food: { id: 11, name: 'Apple' } }),
            ], count: 2,
        })
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        expect(foodNames(wrapper)).toEqual(['Apple', 'Zucchini'])
    })

})


describe('InventoryEntryTable — pantry discovery filters', () => {
    beforeEach(() => {
        resetApiMock()
    })

    function tableCall() {
        return apiMock.apiInventoryEntryList.mock.calls.map(c => c[0]).filter(p => p.pantryOrdering).at(-1)
    }

    it('sends the search query and filters to the list call, including children for a query', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 0 })
        mountPage(InventoryEntryTable, { props: { query: 'dairy', filters: { expired: true, expiringSoon: 3 } } })
        await flushPromises()

        expect(tableCall()).toMatchObject({ query: 'dairy', includeChildren: true, expired: true, expiringSoon: 3 })
    })

    it('includes children when a food is picked', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 0 })
        mountPage(InventoryEntryTable, { props: { food: { id: 7, name: 'Dairy' } } })
        await flushPromises()

        expect(tableCall()).toMatchObject({ foodId: 7, includeChildren: true })
    })

    it('reloads when the query changes', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 0 })
        const wrapper = mountPage(InventoryEntryTable, { props: { query: 'milk' } })
        await flushPromises()
        apiMock.apiInventoryEntryList.mockClear()

        await wrapper.setProps({ query: 'flour' })
        await flushPromises()

        expect(tableCall()).toMatchObject({ query: 'flour' })
    })
})


describe('InventoryEntryTable — add to shopping row action', () => {
    beforeEach(() => {
        resetApiMock()
        addMessageMock.mockClear()
    })

    async function mountWithLot() {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [entry({ id: 5, food: { id: 10, name: 'Flour' } })], count: 1 })
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()
        return wrapper
    }

    it('one click adds the lot\'s food to the shopping list and says so', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({ count: 0, results: [] })
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({})
        const wrapper = await mountWithLot()

        await wrapper.find('[data-test="shop-lot-5"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiShoppingListEntryCreate).toHaveBeenCalledTimes(1)
        expect(apiMock.apiShoppingListEntryCreate.mock.calls[0][0].shoppingListEntry.food.id).toBe(10)
        expect(addMessageMock).toHaveBeenCalled()
    })

    it('does not add a duplicate when the food is already on the shopping list', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({ count: 1, results: [{}] })
        const wrapper = await mountWithLot()

        await wrapper.find('[data-test="shop-lot-5"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiShoppingListEntryCreate).not.toHaveBeenCalled()
        expect(addMessageMock).toHaveBeenCalled()
    })
})

describe('InventoryEntryTable — select mode', () => {
    beforeEach(() => {
        resetApiMock()
    })

    const lots = () => [entry({ id: 5, food: { id: 10, name: 'Flour' } }), entry({ id: 6, food: { id: 11, name: 'Salt' } })]

    async function mountSelect(props: Record<string, any> = {}) {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: lots(), count: 2 })
        const wrapper = mountPage(InventoryEntryTable, { props })
        await flushPromises()
        return wrapper
    }

    it('shows no selection checkboxes by default', async () => {
        const wrapper = await mountSelect()
        expect(wrapper.find('[data-test^="select-lot-"]').exists()).toBe(false)
    })

    it('shows a checkbox for every lot in select mode', async () => {
        const wrapper = await mountSelect({ selectMode: true })
        expect(wrapper.findAll('[data-test^="select-lot-"]')).toHaveLength(2)
    })

    it('checking a lot emits the selection including that lot', async () => {
        const wrapper = await mountSelect({ selectMode: true })

        await wrapper.find('[data-test="select-lot-5"] input').setValue(true)

        const emitted = wrapper.emitted('update:selected')!
        expect((emitted[emitted.length - 1][0] as any[]).map(l => l.id)).toEqual([5])
    })

    it('unchecking removes the lot from the selection', async () => {
        const wrapper = await mountSelect({ selectMode: true })
        await wrapper.find('[data-test="select-lot-5"] input').setValue(true)
        await wrapper.setProps({ selected: wrapper.emitted('update:selected')![0][0] as any })

        await wrapper.find('[data-test="select-lot-5"] input').setValue(false)

        const emitted = wrapper.emitted('update:selected')!
        expect(emitted[emitted.length - 1][0]).toEqual([])
    })

    it('shows lots that are in the selected prop as checked', async () => {
        const wrapper = await mountSelect({ selectMode: true, selected: [{ id: 6 }] })

        expect((wrapper.find('[data-test="select-lot-6"] input').element as HTMLInputElement).checked).toBe(true)
        expect((wrapper.find('[data-test="select-lot-5"] input').element as HTMLInputElement).checked).toBe(false)
    })

    it('selectAll selects every loaded lot', async () => {
        const wrapper = await mountSelect({ selectMode: true })

        ;(wrapper.vm as any).selectAll()

        const emitted = wrapper.emitted('update:selected')!
        expect((emitted[emitted.length - 1][0] as any[]).map(l => l.id)).toEqual([5, 6])
    })

    // "all" is the page on screen; what was ticked on other pages stays ticked
    it('selectAll adds this page to what is already ticked', async () => {
        const wrapper = await mountSelect({ selected: [entry({ id: 99, food: { id: 9, name: 'Elsewhere' } })] })
        ;(wrapper.vm as any).selectAll()
        const [ticked] = wrapper.emitted('update:selected')!.at(-1) as any[]
        expect(ticked.map((l: any) => l.id)).toEqual([99, ...lots().map((l: any) => l.id)])
    })
})

describe('InventoryEntryTable — explaining an empty result', () => {
    beforeEach(() => {
        resetApiMock()
    })

    const empty = () => apiMock.apiInventoryEntryList.mockResolvedValue({ results: [], count: 0 })
    const emptyText = (wrapper: any) => wrapper.find('[data-test="pantry-empty"]').text()

    it('says the pantry is empty when nothing is filtered', async () => {
        empty()
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()

        expect(emptyText(wrapper)).toContain('NoPantryEntries')
        expect(apiMock.apiFoodList).not.toHaveBeenCalled()
    })

    it('says nothing in the pantry matches when a search or filter is active', async () => {
        empty()
        const wrapper = mountPage(InventoryEntryTable, { props: { filters: { expired: true } } })
        await flushPromises()

        expect(emptyText(wrapper)).toContain('PantryNoMatches')
        expect(emptyText(wrapper)).not.toContain('NoPantryEntries')
    })

    it('adds how many foods match the search but are not in the pantry', async () => {
        empty()
        apiMock.apiFoodList.mockResolvedValue({ count: 5, results: [] })
        const wrapper = mountPage(InventoryEntryTable, { props: { query: 'amaro' } })
        await flushPromises()

        expect(apiMock.apiFoodList).toHaveBeenCalledWith(expect.objectContaining({ query: 'amaro', pageSize: 1 }))
        expect(emptyText(wrapper)).toContain('PantryNoMatches')
        expect(emptyText(wrapper)).toContain('PantryFoodsNotStocked')
    })

    it('leaves the foods hint out when no food matches the search either', async () => {
        empty()
        apiMock.apiFoodList.mockResolvedValue({ count: 0, results: [] })
        const wrapper = mountPage(InventoryEntryTable, { props: { query: 'zzzz' } })
        await flushPromises()

        expect(emptyText(wrapper)).toContain('PantryNoMatches')
        expect(emptyText(wrapper)).not.toContain('PantryFoodsNotStocked')
    })

    it('shows neither message when there are lots', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results: [entry({ id: 5 })], count: 1 })
        const wrapper = mountPage(InventoryEntryTable, { props: { query: 'flour' } })
        await flushPromises()

        expect(wrapper.find('[data-test="pantry-empty"]').exists()).toBe(false)
        expect(apiMock.apiFoodList).not.toHaveBeenCalled()
    })
})


describe('InventoryEntryTable — sortable column titles', () => {
    beforeEach(() => {
        resetApiMock()
    })

    const lots = () => [
        entry({ id: 1, amount: 5, food: { id: 10, name: 'Zucchini' } }),
        entry({ id: 2, amount: 1, food: { id: 11, name: 'Apple' } }),
        entry({ id: 3, amount: 3, food: { id: 12, name: 'Mango' } }),
    ]
    async function mountLots(props: Record<string, any> = {}, results: any[] = lots()) {
        apiMock.apiInventoryEntryList.mockResolvedValue({ results, count: results.length })
        const wrapper = mountPage(InventoryEntryTable, { props })
        await flushPromises()
        return wrapper
    }
    const names = (w: any) => w.findAll('tbody tr').map((r: any) => r.find('td').text())
    const title = (w: any, label: string) => w.findAll('th button').find((b: any) => b.text().includes(label))

    it('clicking a title sorts by that column, again flips it, a third time returns to the default order', async () => {
        const wrapper = await mountLots()

        await title(wrapper, 'Amount').trigger('click')
        expect(names(wrapper)).toEqual(['Apple', 'Mango', 'Zucchini'])        // amount 1, 3, 5

        await title(wrapper, 'Amount').trigger('click')
        expect(names(wrapper)).toEqual(['Zucchini', 'Mango', 'Apple'])        // descending

        await title(wrapper, 'Amount').trigger('click')
        expect(names(wrapper)).toEqual(['Apple', 'Mango', 'Zucchini'])        // default: In stock by name
    })

    it('shows the arrow on the sorted column only', async () => {
        const wrapper = await mountLots()

        await title(wrapper, 'Amount').trigger('click')

        expect(wrapper.find('th[aria-sort="ascending"]').text()).toContain('Amount')
        expect(wrapper.findAll('th[aria-sort="ascending"]')).toHaveLength(1)
    })

    it('shows the same sorted column in every section\'s header', async () => {
        const past = new Date(Date.now() - 3 * 86400000)
        const wrapper = await mountLots({}, [
            entry({ id: 1, amount: 2, expires: past, food: { id: 10, name: 'Old' } }),
            entry({ id: 2, amount: 4, food: { id: 11, name: 'Fresh' } }),
        ])

        await title(wrapper, 'Amount').trigger('click')

        expect(wrapper.findAll('th[aria-sort="ascending"]')).toHaveLength(2)
    })

    it('follows a sort the page controls (the phone control lives in the toolbar)', async () => {
        const wrapper = await mountLots({ sortField: 'amount', sortDescending: true })

        expect(names(wrapper)).toEqual(['Zucchini', 'Mango', 'Apple'])
        expect(wrapper.find('th[aria-sort="descending"]').text()).toContain('Amount')
    })

    it('tells the page when a title is clicked', async () => {
        const wrapper = await mountLots()

        await title(wrapper, 'Amount').trigger('click')

        expect(wrapper.emitted('update:sortField')![0]).toEqual(['amount'])
        expect(wrapper.emitted('update:sortDescending')).toBeUndefined()   // still ascending, unchanged
    })
})

describe('InventoryEntryTable — sections, phone layout, history and failed open', () => {
    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        setTestDisplay(undefined)
    })

    // a fixed day, so that which section a lot lands in does not depend on when the tests run
    const lots = () => [
        entry({id: 1, food: {id: 10, name: 'Rice', shelfLifeDaysOpened: 5}, expires: new Date(Date.UTC(2099, 0, 1))}),
        entry({id: 2, food: {id: 11, name: 'Yogurt', shelfLifeDaysOpened: 5}, expires: new Date(Date.UTC(2000, 0, 1))}),
    ]
    async function mountTable(results: any[] = lots()) {
        apiMock.apiInventoryEntryList.mockResolvedValue({results, count: results.length})
        const wrapper = mountPage(InventoryEntryTable)
        await flushPromises()
        return wrapper
    }
    const sections = (w: any) => w.findAll('.mb-6').map((s: any) => [s.get('.text-uppercase').text(), s.findAll('tbody tr td:first-child').map((td: any) => td.text())])

    it('lists each lot under its own section title, the expired one first', async () => {
        const wrapper = await mountTable()

        expect(sections(wrapper)).toEqual([['Expired', ['Yogurt']], ['InStock', ['Rice']]])
        wrapper.unmount()
    })

    it('has a plain Actions column title that does not sort', async () => {
        const wrapper = await mountTable()
        const actions = wrapper.findAll('thead th').filter((th: any) => th.text() === 'Actions')
        expect(actions).toHaveLength(2)

        await actions[0].trigger('click')
        await flushPromises()

        expect(wrapper.emitted('update:sortField')).toBeUndefined()
        expect(actions[0].find('button').exists()).toBe(false)
        wrapper.unmount()
    })

    it('shows the lots as a list on a phone, with an Actions button on each', async () => {
        setTestDisplay({mobileBreakpoint: 9999})
        const wrapper = await mountTable()

        expect(wrapper.find('table').exists()).toBe(false)
        expect(wrapper.findAll('.mb-6 .v-list-item [aria-label="Actions"]')).toHaveLength(2)
        expect(wrapper.text()).toContain('1 Yogurt')
        wrapper.unmount()
    })

    it('opens the history of the lot whose History button was pressed', async () => {
        ;(apiMock as any).apiInventoryLogList = vi.fn().mockResolvedValue({results: [], count: 0})
        const wrapper = await mountTable()
        const log = () => wrapper.findComponent({name: 'InventoryEntryLogDialog'})
        expect(log().props('modelValue')).toBe(false)

        await wrapper.get('tbody button[title="History"]').trigger('click')
        await flushPromises()

        expect(log().props('modelValue')).toBe(true)
        expect(log().props('inventoryEntry')).toMatchObject({id: 2})
        wrapper.unmount()
    })

    it('reports a lot that could not be opened, and leaves it unopened', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiInventoryEntryOpenCreate = vi.fn().mockRejectedValue(failure)
        const wrapper = await mountTable()

        await wrapper.get('[data-test="open-lot-2"]').trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure]])
        expect(wrapper.find('[data-test="opened-chip-2"]').exists()).toBe(false)
        wrapper.unmount()
    })

    // by name ascending is how In stock already stands, so that title is pressed twice
    it.each([['Food', 'name', 2], ['InventoryLocation', 'location', 1], ['Expires', 'expires', 1]])(
        'sorts the lots of a section by the %s title', async (label, field, clicks) => {
            // both in stock: by name Rice comes first; by location, by expiry and by name descending Yogurt does
            const wrapper = await mountTable([
                entry({id: 1, food: {id: 11, name: 'Yogurt'}, inventoryLocation: {id: 1, name: 'Cellar'}, expires: new Date(Date.UTC(2099, 0, 1))}),
                entry({id: 2, food: {id: 10, name: 'Rice'}, inventoryLocation: {id: 2, name: 'Shelf'}, expires: new Date(Date.UTC(2099, 0, 2))}),
            ])
            expect(sections(wrapper)).toEqual([['InStock', ['Rice', 'Yogurt']]])

            for (let n = 0; n < clicks; n++) {
                await wrapper.findAll('th button').find((b: any) => b.text().includes(label))!.trigger('click')
                await flushPromises()
            }

            const order = ['Yogurt', 'Rice']
            expect(wrapper.emitted('update:sortField')![0]).toEqual([field])
            expect(sections(wrapper)).toEqual([['InStock', order]])
            wrapper.unmount()
        })

    it('writes the unit after the amount, the place within the location and marks a freezer', async () => {
        const wrapper = await mountTable([entry({id: 1, amount: 2, unit: {id: 1, name: 'kg'}, subLocation: 'Top shelf', inventoryLocation: {id: 2, name: 'Chest', isFreezer: true}})])

        const cells = wrapper.findAll('tbody td')
        expect(cells[1].text()).toBe('2 kg')
        expect(cells[2].text()).toBe('Chest · Top shelf')
        expect(cells[2].find('.fa-snowflake').exists()).toBe(true)
        wrapper.unmount()
    })

    it.each([[500, 3], [404, 1]])('reports a list that failed with %s on page %s, and stays on it', async (status, page) => {
        const failure = {response: {status}}
        // only the page asked for fails: stepping back from it would be answered, not repeated for ever
        apiMock.apiInventoryEntryList.mockImplementation((p: any) => p.pantryOrdering && p.page === page ? Promise.reject(failure) : Promise.resolve({results: [], count: 0}))
        const wrapper = mountPage(InventoryEntryTable, {props: {page}})
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(wrapper.emitted('update:page')).toBeUndefined()
        apiMock.apiInventoryEntryList.mockReset()
        wrapper.unmount()
    })

    it('reports a food that could not be added to the shopping list', async () => {
        const failure = new Error('offline')
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 0, results: []})
        apiMock.apiShoppingListEntryCreate.mockRejectedValue(failure)
        const wrapper = await mountTable()

        await wrapper.get('[data-test="shop-lot-1"]').trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure]])
        wrapper.unmount()
    })

    it('says nothing matches, without a hint or an error, when the foods not in the pantry cannot be counted', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 0})
        apiMock.apiFoodList.mockRejectedValue(new Error('offline'))
        const wrapper = mountPage(InventoryEntryTable, {props: {query: 'amaro'}})
        await flushPromises()

        const text = wrapper.find('[data-test="pantry-empty"]').text()
        expect(text).toContain('PantryNoMatches')
        expect(text).not.toContain('PantryFoodsNotStocked')
        expect(addErrorMock).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('reports an un-open that failed', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiInventoryEntryOpenDestroy = vi.fn().mockRejectedValue(failure)
        const wrapper = await mountTable([entry({id: 3, openedAt: new Date(Date.UTC(2026, 0, 5))})])

        await wrapper.get('[data-test="opened-chip-3"] .v-chip__close').trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure]])
        wrapper.unmount()
    })
})
