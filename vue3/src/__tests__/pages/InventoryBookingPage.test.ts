/**
 * #33: rapid double-click on Save in the inventory-booking form created 2 duplicate
 * InventoryEntry rows - save() had no in-flight guard even though formLoading already
 * existed and was tracked (just never checked before dispatching another save).
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {useMessageStore} from '@/stores/MessageStore'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'

vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
const routeQueryStart: Record<string, any> = vi.hoisted(() => ({}))
// the address's own query, read once when the page opens
const addressQuery: Record<string, string> = vi.hoisted(() => ({}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (k: string, d: any) => ref(k in routeQueryStart ? routeQueryStart[k] : d)}))
vi.mock('vue-router', () => ({
    useRoute: () => ({query: addressQuery}),
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
}))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import InventoryBookingPage from '@/pages/InventoryBookingPage.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

function mountPage() {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.activeSpace = {id: 1} as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(InventoryBookingPage, {
        global: {
            plugins: [pinia, i18n],
            stubs: {
                'model-select': {template: '<div/>'},
                'v-date-input': {template: '<div><input type="date" /><slot name="append-inner"/></div>'},
                'expiry-preset-dialog': {template: '<div/>'},
                'inventory-entry-log-dialog': {template: '<div/>'},
                'model-edit-dialog': {template: '<div/>'},
                'inventory-entry-log-table': {template: '<div/>'},
                'closable-help-alert': {props: ['text'], template: '<div class="stub-help-alert">{{ text }}</div>'},
            },
        },
    })
}

describe('InventoryBookingPage', () => {
    beforeEach(() => {
        localStorage.clear()
        setActivePinia(createPinia())
        resetApiMock()
        for (const k of Object.keys(routeQueryStart)) delete routeQueryStart[k]
        for (const k of Object.keys(addressQuery)) delete addressQuery[k]
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 0} as any)
    })

    it('rapid double-click Save does not create duplicate InventoryEntry rows (#33)', async () => {
        let resolveCreate: (v: any) => void = () => {}
        apiMock.apiInventoryEntryCreate.mockReturnValue(new Promise(resolve => { resolveCreate = resolve }))

        const w = mountPage()
        await flushPromises()

        // simulate a rapid double-click: two calls before the first request resolves
        ;(w.vm as any).save()
        ;(w.vm as any).save()
        await flushPromises()

        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledTimes(1)

        resolveCreate({id: 1, food: {id: 1, name: 'Flour'}, inventoryLocation: {id: 1, name: 'Pantry'}, amount: 1})
        await flushPromises()

        w.unmount()
    })

    // #2: Remove/Move/Edit collapsed into a single editInventory() that PATCHes only whichever fields
    // actually changed (amount/unit from the Amount tab, location/subLocation from the Location
    // tab) — same never-touch-expires pattern as the old moveInventory(), now also covering the
    // freeze/thaw recompute toast that moveInventory had but the old removeInventory() lacked.
    it('editInventory sends a partial update that omits expires, not a full PUT', async () => {
        const w = mountPage()
        await flushPromises()

        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 1,
            inventoryLocation: {id: 1, name: 'Freezer', isFreezer: true},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        ;(w.vm as any).inventoryEntry = entry
        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Pantry', isFreezer: false}
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, inventoryLocation: {id: 2, name: 'Pantry', isFreezer: false}, expires: new Date('2026-08-13')})

        ;(w.vm as any).form.editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryUpdate).not.toHaveBeenCalled()
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledTimes(1)
        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].id).toBe(5)
        expect(call[0].patchedInventoryEntry).not.toHaveProperty('expires')
        expect(call[0].patchedInventoryEntry.inventoryLocation).toEqual({id: 2, name: 'Pantry', isFreezer: false})

        w.unmount()
    })

    it('editInventory patches both amount and location in one call when both changed', async () => {
        const w = mountPage()
        await flushPromises()

        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: {id: 1, name: 'g'}, amount: 1,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        ;(w.vm as any).inventoryEntry = entry
        ;(w.vm as any).inventoryEntrySelected()
        ;(w.vm as any).amount = 5
        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Freezer', isFreezer: true}
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, amount: 5, inventoryLocation: {id: 2, name: 'Freezer', isFreezer: true}})

        ;(w.vm as any).form.editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledTimes(1)
        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].patchedInventoryEntry).toEqual({
            amount: 5,
            inventoryLocation: {id: 2, name: 'Freezer', isFreezer: true},
        })

        w.unmount()
    })

    // Reconsidered post-UAT: leaving Location blank-on-select (the original #4 fix) was judged
    // counter-intuitive — a user editing a lot expects to see where it currently is. Pre-populating
    // with the newly selected entry's own location/subLocation also structurally prevents the
    // original cross-entry corruption bug (the dirty-check in editInventory() compares by reference/
    // value against whatever is currently loaded, which is now always the CURRENT entry's own data,
    // never a leftover from a previously edited entry).
    it('inventoryEntrySelected pre-populates inventoryLocation/subLocation with the newly selected entry\'s own values, not a stale value from a previous entry', async () => {
        const w = mountPage()
        await flushPromises()

        const entryA = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 1,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: null, subLocation: 'Top Shelf',
        }
        ;(w.vm as any).inventoryEntry = entryA
        ;(w.vm as any).inventoryEntrySelected()
        expect((w.vm as any).inventoryLocation).toEqual({id: 1, name: 'Pantry', isFreezer: false})
        expect((w.vm as any).subLocation).toBe('Top Shelf')

        // simulate having visited the Location tab and picked a different location for entry A
        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Freezer', isFreezer: true}

        const entryB = {
            id: 6, food: {id: 2, name: 'Carrots'}, unit: null, amount: 3,
            inventoryLocation: {id: 3, name: 'Garage', isFreezer: false},
            expires: null, subLocation: '',
        }
        ;(w.vm as any).inventoryEntry = entryB
        ;(w.vm as any).inventoryEntrySelected()

        expect((w.vm as any).inventoryLocation).toEqual({id: 3, name: 'Garage', isFreezer: false})
        expect((w.vm as any).subLocation).toBe('')

        // and only changing B's amount patches only that: nothing of A's Freezer comes along
        ;(w.vm as any).amount = 5
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entryB, amount: 5})

        ;(w.vm as any).form.editInventory()
        await flushPromises()

        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].id).toBe(6)
        expect(call[0].patchedInventoryEntry).not.toHaveProperty('inventoryLocation')
        expect(call[0].patchedInventoryEntry).toEqual({amount: 5})

        w.unmount()
    })

    // Consume moved into the Edit dialog per feedback (not a new per-row icon) — matches the
    // equivalent PantryBookingDialog.vue button.
    it('the Consume button zeroes the Amount field, ready for Save', async () => {
        const w = mountPage()
        await flushPromises()

        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 4,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: null, subLocation: '',
        }
        ;(w.vm as any).bookingMode = 'edit'
        ;(w.vm as any).inventoryEntry = entry
        ;(w.vm as any).inventoryEntrySelected()
        await flushPromises()

        expect((w.vm as any).amount).toBe(4)

        const consumeBtn = w.find('[data-test="consume-lot-btn"]')
        expect(consumeBtn.exists()).toBe(true)
        await consumeBtn.trigger('click')

        expect((w.vm as any).amount).toBe(0)

        w.unmount()
    })

    it('editInventory sends nothing when nothing changed', async () => {
        const w = mountPage()
        await flushPromises()

        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: {id: 1, name: 'g'}, amount: 1,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        ;(w.vm as any).inventoryEntry = entry
        ;(w.vm as any).inventoryEntrySelected()

        ;(w.vm as any).form.editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryPartialUpdate).not.toHaveBeenCalled()

        w.unmount()
    })

    it('reports an edit the server refuses, and keeps what was typed', async () => {
        const failure = new Error('rejected')
        apiMock.apiInventoryEntryPartialUpdate.mockRejectedValue(failure)
        const w = mountPage()
        await flushPromises()
        const addError = vi.spyOn(useMessageStore(), 'addError')
        ;(w.vm as any).bookingMode = 'edit'
        ;(w.vm as any).inventoryEntry = {id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 4, inventoryLocation: {id: 1, name: 'Pantry'}, expires: null, subLocation: ''}
        ;(w.vm as any).inventoryEntrySelected()
        ;(w.vm as any).amount = 2

        ;(w.vm as any).form.editInventory()
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect((w.vm as any).amount).toBe(2)
        addError.mockRestore()
        w.unmount()
    })

    // #13/#2: the Current Stock table only had icon buttons per row for the old Remove/Move —
    // click:row now starts the unified Edit on that entry.
    it('clicking a Current Stock row starts an Edit on that entry (#13/#2)', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [{
                id: 9, food: {id: 1, name: 'Peas'}, unit: null, amount: 2,
                inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
                expires: null, code: 'ABC', subLocation: '',
            }],
            count: 1,
        })
        const w = mountPage()
        ;(w.vm as any).food = {id: 1, name: 'Peas'}
        ;(w.vm as any).loadItems({page: 1, itemsPerPage: 10})
        await flushPromises()

        const row = w.find('tbody tr')
        expect(row.exists()).toBe(true)
        await row.trigger('click')
        await flushPromises()

        expect((w.vm as any).bookingMode).toBe('edit')
        expect((w.vm as any).inventoryEntry?.id).toBe(9)

        w.unmount()
    })

    // Regression guard: without stopping propagation on the row's own action buttons, clicking
    // History would also bubble into the row-click handler and silently flip bookingMode to
    // 'edit' as an unwanted side effect.
    it('clicking the History button does not also trigger the row click handler', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [{
                id: 9, food: {id: 1, name: 'Peas'}, unit: null, amount: 2,
                inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
                expires: null, code: 'ABC', subLocation: '',
            }],
            count: 1,
        })
        const w = mountPage()
        ;(w.vm as any).food = {id: 1, name: 'Peas'}
        ;(w.vm as any).loadItems({page: 1, itemsPerPage: 10})
        await flushPromises()

        const historyBtn = w.find('[data-test="stock-history-btn"]')
        expect(historyBtn.exists()).toBe(true)
        await historyBtn.trigger('click')
        await flushPromises()

        expect((w.vm as any).bookingMode).toBe('add')
        expect((w.vm as any).entryLogDialog).toBe(true)

        w.unmount()
    })

    // #2: Add + tabbed Edit only — Remove/Move no longer exist as separate modes.
    const chooseMode = async (w: ReturnType<typeof mountPage>, mode: 'Add' | 'Edit') => {
        await w.findAll('[data-test="section-book"] .v-btn-toggle .v-btn').find(b => b.text() === mode)!.trigger('click')
        await flushPromises()
    }

    it('defaults to the Amount tab in Edit mode', async () => {
        const w = mountPage()
        await flushPromises()

        await chooseMode(w, 'Edit')

        const book = w.get('[data-test="section-book"]')
        expect(book.findAll('.v-tab--selected').map(t => t.text())).toEqual(['Amount'])
        expect(book.find('[data-test="consume-lot-btn"]').exists()).toBe(true)
        expect(book.text()).not.toContain('SubLocation')

        w.unmount()
    })

    // Defect found post-UAT: Current Stock showed nothing at all until a Food or Location filter
    // was set, even though the Pantry page's own list never required a filter — confusing default
    // ("empty despite having stock"). loadItems() now always fetches (paginated, like Pantry).
    it('Current Stock loads the unfiltered paginated list by default, not an empty table', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [{
                id: 9, food: {id: 1, name: 'Peas'}, unit: null, amount: 2,
                inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
                expires: null, code: 'ABC', subLocation: '',
            }],
            count: 1,
        })
        const w = mountPage()
        ;(w.vm as any).loadItems({page: 1, itemsPerPage: 10})
        await flushPromises()

        expect((w.vm as any).items).toHaveLength(1)
        const [call] = apiMock.apiInventoryEntryList.mock.calls
        expect(call[0]).not.toHaveProperty('foodId')
        expect(call[0]).not.toHaveProperty('inventoryLocationId')

        w.unmount()
    })

    // Defect found post-UAT: the snowflake freezer-expiry button on the Add form's Expires field
    // showed unconditionally, even for a non-freezer location — InventoryQuickAddDialog.vue gates
    // the equivalent button on `selectedLocationIsFreezer`, this page never did.
    it('only shows the freezer-expiry (snowflake) button on Expires when the selected location is a freezer', async () => {
        const w = mountPage()
        await flushPromises()

        expect(w.find('[data-test="freezer-expiry-btn"]').exists()).toBe(false)

        ;(w.vm as any).inventoryLocation = {id: 1, name: 'Pantry', isFreezer: false}
        await flushPromises()
        expect(w.find('[data-test="freezer-expiry-btn"]').exists()).toBe(false)

        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Freezer', isFreezer: true}
        await flushPromises()
        expect(w.find('[data-test="freezer-expiry-btn"]').exists()).toBe(true)

        w.unmount()
    })

    // New defect found during UAT: the Current Stock table's Food-column expiry chip and the
    // Edit-mode "selected entry" summary card both formatted `expires` unconditionally, so a
    // lot with no expiry rendered a literal "Invalid DateTime" chip instead of showing nothing.
    // the row with a date shows that the chip is there to be seen, so its absence on the other one means something
    it.each([['no expiry', 0, 'Peas', 0], ['an expiry', 1, 'Rice', 1]])('shows an expiry chip, and never "Invalid DateTime", as the lot with %s has one', async (_, index, food, chips) => {
        const lot = (id: number, name: string, expires: Date | null) => ({
            id, food: {id, name}, unit: null, amount: 2, inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires, code: 'ABC', subLocation: '',
        })
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [lot(9, 'Peas', null), lot(10, 'Rice', new Date(2027, 2, 1))], count: 2} as any)
        const w = mountPage()
        ;(w.vm as any).loadItems({page: 1, itemsPerPage: 10})
        await flushPromises()

        const row = w.findAll('tbody tr')[index]!
        expect(row.text()).toContain(food)
        expect(row.findAll('[data-test="expiry-chip"]')).toHaveLength(chips)

        // the same lot in the summary card of the form, once picked for editing
        await row.trigger('click')
        await flushPromises()

        const card = w.get('[data-test="section-book"] .v-card--variant-outlined')
        expect(card.text()).toContain(food)
        expect(card.findAll('[data-test="expiry-chip"]')).toHaveLength(chips)
        expect(w.text()).not.toContain('Invalid DateTime')

        w.unmount()
    })

    // The page has its own help box and the form fields add the CodeHelp one in Add mode, so look at the text, not just the box.
    const helpTexts = (w: ReturnType<typeof mountPage>) => w.findAll('.stub-help-alert').map(box => box.text())

    it('shows the CodeHelp alert in Add mode, and not in Edit mode', async () => {
        const w = mountPage()
        await flushPromises()
        expect(helpTexts(w)).toContain('CodeHelp')

        await chooseMode(w, 'Edit')

        expect(helpTexts(w)).not.toContain('CodeHelp')
        w.unmount()
    })

    it('explains the page in a dismissable help box in both modes', async () => {
        const w = mountPage()
        await flushPromises()
        expect(helpTexts(w)).toContain('InventoryBookingHelp')
        // outside the three sections, so it is there on each of them
        const box = w.findAll('.stub-help-alert').filter(b => b.text() === 'InventoryBookingHelp')
        expect(box).toHaveLength(1)
        expect(box[0].element.closest('[data-test^="section-"]')).toBeNull()

        await chooseMode(w, 'Edit')
        expect(helpTexts(w)).toContain('InventoryBookingHelp')

        w.unmount()
    })

    // Phase 2 of the InventoryBookingPage/PantryBookingDialog consolidation: the page's post-Add
    // confirm step previously had 3 hardcoded preset buttons (keep Location, keep Food, reset
    // both) with no test coverage at all. It now shares the dialog's copy-picker (a multi-select
    // of fields + one Copy button) via useInventoryEntryForm.
    describe('post-Add confirm step (copy-picker)', () => {
        it('a successful Add opens the confirm dialog with the created entry', async () => {
            const created = {
                id: 9, food: {id: 1, name: 'Rice'}, unit: {id: 1, name: 'g'}, amount: 2,
                inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: null, code: 'ABC', subLocation: '',
            }
            apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
            const w = mountPage()
            await flushPromises()

            ;(w.vm as any).food = created.food
            await (w.vm as any).save()
            await flushPromises()

            expect((w.vm as any).bookingConfirmDialog).toBe(true)
            expect((w.vm as any).bookingConfirmEntry).toEqual(created)

            w.unmount()
        })

        it('copyConfirmEntry() copies only the selected fields onto a reset form and returns to Add mode', async () => {
            const created = {
                id: 9, food: {id: 1, name: 'Rice'}, unit: {id: 1, name: 'g'}, amount: 2,
                inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: null, code: 'ABC', subLocation: 'Top Shelf',
            }
            apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
            const w = mountPage()
            await flushPromises()

            await (w.vm as any).save()
            await flushPromises()

            ;(w.vm as any).selectedCopyOptions = ['inventoryLocation']
            ;(w.vm as any).copyConfirmEntry()
            await flushPromises()

            expect((w.vm as any).inventoryLocation).toEqual(created.inventoryLocation)
            expect((w.vm as any).food).toBeNull()
            expect((w.vm as any).bookingMode).toBe('add')
            expect((w.vm as any).bookingConfirmDialog).toBe(false)

            w.unmount()
        })
    })

    it('loads commonUnits on mount, for the Unit field\'s quick-pick chips', async () => {
        const item = {
            id: 1, food: {id: 1, name: 'Rice'}, amount: 1, code: 'ABC', expires: null,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, subLocation: '',
        }
        apiMock.apiInventoryEntryList.mockResolvedValue({
            results: [
                {...item, unit: {id: 1, name: 'g'}}, {...item, unit: {id: 1, name: 'g'}}, {...item, unit: {id: 2, name: 'cup'}},
            ], count: 3,
        } as any)
        const w = mountPage()
        await flushPromises()

        expect((w.vm as any).commonUnits.map((u: any) => u.id)).toEqual([1, 2])

        w.unmount()
    })

    // one view, one footer: booking, the stock and the history each have the page to themselves
    describe('tabs', () => {
        const entry = {id: 7, code: 'A', amount: 1, food: {id: 1, name: 'Flour'}, inventoryLocation: {id: 1, name: 'Pantry'}}
        const section = (w: any, name: string) => w.find(`[data-test="section-${name}"]`)
        const shown = (w: any) => ['book', 'stock', 'history'].filter(name => !(section(w, name).attributes('style') ?? '').includes('display: none'))
        const footer = (w: any) => w.find('.chrome-bar--bottom')
        const choose = async (w: any, name: string) => {
            await w.get(`[data-test="tab-${name}"]`).trigger('click')
            await flushPromises()
        }

        beforeEach(() => apiMock.apiInventoryEntryList.mockResolvedValue({results: [entry], count: 25} as any))

        it('shows one section at a time, starting with booking', async () => {
            const w = mountPage()
            await flushPromises()
            expect(shown(w)).toEqual(['book'])
            await choose(w, 'stock')
            expect(shown(w)).toEqual(['stock'])
            await choose(w, 'history')
            expect(shown(w)).toEqual(['history'])
        })

        it('has Save and Reset in the footer while booking, the paging while on the stock, and neither on the history', async () => {
            const w = mountPage()
            useUserPreferenceStore().deviceSettings.general_pageSizes = {InventoryBooking: 10}
            await flushPromises()
            expect(footer(w).text()).toContain('Save')
            expect(footer(w).text()).toContain('Reset')
            expect(section(w, 'book').find('.v-card-actions').exists()).toBe(false)

            await choose(w, 'stock')
            expect(footer(w).text()).not.toContain('Save')
            expect(footer(w).find('[data-test="page-range"]').text()).toBe('1-10 / 25')
            expect(section(w, 'stock').find('[data-test="page-range"]').exists()).toBe(false)

            await choose(w, 'history')
            expect(footer(w).exists()).toBe(false)
        })

        // the content is a card in 8 of the 12 columns: the page says so once, and the head and the footer are in the same columns
        it('has the head and the footer in the same columns as the card', async () => {
            const w = mountPage()
            await flushPromises()
            const columnOf = (el: Element) => el.closest('.v-col')!.classList.contains('v-col--cols-md-8')

            expect(columnOf(w.get('[data-test="page-title"]').element)).toBe(true)
            expect(columnOf(w.get('.dialog-actions').element)).toBe(true)
            expect(columnOf(w.get('[data-test="section-book"] .v-card').element)).toBe(true)
            expect(columnOf(w.get('[data-test="section-stock"] .v-card').element)).toBe(true)
            expect(columnOf(w.findAll('.stub-help-alert')[0].element)).toBe(true)
        })

        it('asks for the page of the stock it shows', async () => {
            const w = mountPage()
            useUserPreferenceStore().deviceSettings.general_pageSizes = {InventoryBooking: 10}
            await flushPromises()
            await choose(w, 'stock')
            await footer(w).get('[data-test="page-next"]').trigger('click')
            await flushPromises()

            expect(apiMock.apiInventoryEntryList.mock.calls.at(-1)![0]).toMatchObject({page: 2, pageSize: 10})
        })

        // the page has no settings panel: its paging bar has the size, and the size is this page's own
        it('has the page size in the paging bar, and a new size shows the first page of it', async () => {
            const w = mountPage()
            await flushPromises()
            await choose(w, 'stock')
            await footer(w).get('[data-test="page-next"]').trigger('click')
            await flushPromises()

            w.findComponent({name: 'PaginationBar'}).vm.$emit('update:pageSize', 25)
            await flushPromises()

            expect(apiMock.apiInventoryEntryList.mock.calls.at(-1)![0]).toMatchObject({page: 1, pageSize: 25})
            expect(useUserPreferenceStore().deviceSettings.general_pageSizes).toEqual({InventoryBooking: 25})
        })

        it('goes to booking when an edit is started from the stock', async () => {
            const w = mountPage()
            await flushPromises()
            await choose(w, 'stock')

            await w.get('tbody tr').trigger('click')
            await flushPromises()

            expect(shown(w)).toEqual(['book'])
        })

        it('has no button of its own to the pantry at the top', async () => {
            const w = mountPage()
            await flushPromises()
            expect(w.find('.chrome-bar--top [aria-label="Pantry"]').exists()).toBe(false)
            const top = w.get('.chrome-bar--top')
            // nothing but the way back and the three tabs
            expect(top.findAll('button, a').map(b => b.text() || b.attributes('aria-label'))).toEqual(['Back', 'InventoryBooking', 'Stock', 'History'])
            expect(top.text()).toContain('InventoryBooking')
            expect(top.text()).not.toContain('Pantry')
        })
    })

    it('an inventory entry that does not exist is reported and the page goes back to adding', async () => {
        routeQueryStart.inventoryEntryId = '99999999'
        routeQueryStart.bookingMode = 'edit'
        apiMock.apiInventoryEntryRetrieve.mockRejectedValue(new Error('Not Found'))

        const w = mountPage()
        await flushPromises()

        expect(useMessageStore().messages.length).toBe(1)
        expect((w.vm as any).bookingMode).toBe('add')
    })
})

describe('InventoryBookingPage opened from a link', () => {
    it('stays busy and says nothing when an older stock request fails while the newest is pending', async () => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 0} as any)
        const w = mountPage()
        await flushPromises()
        const fail: Array<(e: any) => void> = []
        apiMock.apiInventoryEntryList.mockImplementation((() => new Promise((_, reject) => fail.push(reject))) as any)
        const addError = vi.spyOn(useMessageStore(), 'addError')
        const vm = w.vm as any

        vm.loadItems({page: 1, itemsPerPage: 10})
        vm.loadItems({page: 1, itemsPerPage: 10})
        fail[0](new Error('late'))
        await flushPromises()

        expect(vm.tableLoading).toBe(true)
        expect(addError).not.toHaveBeenCalled()
        addError.mockRestore()
        w.unmount()
    })

    it('says the stock could not be read and loads it again on Retry', async () => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 0} as any)
        apiMock.apiInventoryEntryList.mockRejectedValueOnce(new Error('offline'))
        const w = mountPage()
        await flushPromises()

        expect(w.find('.request-state__bar').exists()).toBe(true)
        const asked = apiMock.apiInventoryEntryList.mock.calls.length
        await w.get('.request-state__bar button').trigger('click')
        await flushPromises()

        expect(apiMock.apiInventoryEntryList.mock.calls.length).toBe(asked + 1)
        expect(w.find('.request-state__bar').exists()).toBe(false)
        w.unmount()
    })

    it('keeps the newest stock list when an older request answers after it', async () => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 0} as any)
        const w = mountPage()
        await flushPromises()
        const answers: Array<(r: any) => void> = []
        apiMock.apiInventoryEntryList.mockImplementation((() => new Promise(resolve => answers.push(resolve))) as any)
        const vm = w.vm as any

        vm.loadItems({page: 1, itemsPerPage: 10})
        vm.loadItems({page: 1, itemsPerPage: 10})
        // the table asks again itself once it has the new page size, so "newest" is read after it has
        await flushPromises()
        answers.at(-1)!({results: [], count: 2})
        await flushPromises()
        answers[0]({results: [], count: 9})
        await flushPromises()

        expect(vm.itemCount).toBe(2)
        w.unmount()
    })

    beforeEach(() => {
        localStorage.clear()
        setActivePinia(createPinia())
        resetApiMock()
        for (const k of Object.keys(routeQueryStart)) delete routeQueryStart[k]
        for (const k of Object.keys(addressQuery)) delete addressQuery[k]
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 0} as any)
    })

    const saveButton = (w: ReturnType<typeof mountPage>) => w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Save'))!

    it('selects the food of food_id, and books it', async () => {
        addressQuery.food_id = '42'
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 42, name: 'Rye'} as any)
        apiMock.apiInventoryEntryCreate.mockReturnValue(new Promise(() => {}))

        const w = mountPage()
        await flushPromises()
        await saveButton(w).trigger('click')

        expect(apiMock.apiFoodRetrieve).toHaveBeenCalledWith({id: 42})
        expect(apiMock.apiInventoryEntryList).toHaveBeenCalledWith(expect.objectContaining({foodId: 42, page: 1}))
        expect(apiMock.apiInventoryEntryCreate.mock.calls[0][0].inventoryEntry.food).toEqual({id: 42, name: 'Rye'})
        w.unmount()
    })

    it('fills the form with the lot of inventoryEntryId in Edit mode', async () => {
        routeQueryStart.inventoryEntryId = '7'
        routeQueryStart.bookingMode = 'edit'
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue({
            id: 7, food: {id: 11, name: 'Lentils'}, unit: {id: 3, name: 'kg'}, amount: 4,
            inventoryLocation: {id: 2, name: 'Shelf'}, expires: null, code: 'X', subLocation: '',
        } as any)

        const w = mountPage()
        await flushPromises()

        expect(apiMock.apiInventoryEntryRetrieve).toHaveBeenCalledWith({id: 7})
        const book = w.get('[data-test="section-book"]')
        expect(book.get('.v-card--variant-outlined').text()).toContain('Lentils')
        expect(book.text()).toContain('InStock: 4 kg')
        expect(apiMock.apiInventoryEntryList).toHaveBeenCalledWith(expect.objectContaining({foodId: 11}))
        w.unmount()
    })

    it('reports a save that fails, offers no next step and lets Save be pressed again', async () => {
        addressQuery.food_id = '42'
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 42, name: 'Rye'} as any)
        const failure = new Error('rejected')
        apiMock.apiInventoryEntryCreate.mockRejectedValue(failure)
        const w = mountPage()
        await flushPromises()
        const addError = vi.spyOn(useMessageStore(), 'addError')

        await saveButton(w).trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(w.findAllComponents({name: 'DialogShell'}).find(d => d.props('title') === 'Saved')!.props('modelValue')).toBe(false)
        expect(saveButton(w).attributes('disabled')).toBeUndefined()
        await saveButton(w).trigger('click')
        await flushPromises()
        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledTimes(2)
        expect(apiMock.apiInventoryEntryCreate.mock.calls[1][0].inventoryEntry.food).toEqual({id: 42, name: 'Rye'})
        w.unmount()
    })
})
