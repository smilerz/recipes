/**
 * Regression coverage for InventoryQuickAddDialog.
 *
 * - open() imperative API: default location selection, pre-filled
 *   amount/unit, and resolve-prior-promise-on-reopen.
 * - Manage-mode add (defect, visually confirmed on preview): clicking
 *   "Add" in the Pantry manage dialog posted a payload with a blank
 *   food.name and no inventory_location.household, so the backend
 *   returned 400. These tests lock in that handleManageAdd sends the
 *   household (from the selected location) and a non-blank food name
 *   (threaded via openManage).
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {ErrorMessageType} from '@/stores/MessageStore'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

// The component only ever calls useMessageStore().addError inline, so a stub
// store lets us assert on it without pulling the real store's useI18n (which
// must run inside a setup function) into the test's top-level scope.
const {addErrorMock} = vi.hoisted(() => ({addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError: addErrorMock})}))

import InventoryQuickAddDialog from '@/components/dialogs/InventoryQuickAddDialog.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(InventoryQuickAddDialog, {
        attachTo: document.body,
        global: {
            plugins: [createPinia(), i18n, router],
            stubs: {
                // ModelSelect makes its own API calls on load; the Unit field is
                // irrelevant to these tests (unit stays null).
                ModelSelect: {template: '<div class="model-select-stub" />'},
                VClosableCardTitle: {template: '<div class="title-stub" />'},
                // v-dialog activator="model" trips a Vuetify activator watcher under
                // jsdom; the dialog's own behavior is not under test here.
                ExpiryPresetDialog: {template: '<div class="freezer-dialog-stub" />'},
            },
        },
    })
}

function clickAdd() {
    const addBtn = [...document.querySelectorAll('.v-btn')]
        .find(b => b.textContent?.includes('Add')) as HTMLElement | undefined
    addBtn?.click()
}

describe('InventoryQuickAddDialog manage-mode add', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock(); addErrorMock.mockClear() })

    it('ICM-ADD-01: posts inventory_location.household from the selected location', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 99})
        const wrapper = mountDialog()

        // openManage returns a promise that only resolves when the dialog
        // closes — do NOT await it, just let its internal entry-list load run.
        void (wrapper.vm as any).openManage({
            title: 'Pantry: celery',
            foodId: 42,
            foodName: 'celery',
            locations: [{value: 2, label: 'Bar Cart', household: {id: 1, name: 'Default'}}],
            defaultLocationId: 2,
            amount: 4,
            unit: null,
        })
        await flushPromises()

        clickAdd()
        await flushPromises()

        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledTimes(1)
        const payload = apiMock.apiInventoryEntryCreate.mock.calls[0][0].inventoryEntry
        expect(payload.inventoryLocation.household).toEqual({id: 1, name: 'Default'})
        wrapper.unmount()
    })

    it('ICM-ADD-03: surfaces a FETCH_ERROR when the existing-entries load fails', async () => {
        const err = new Error('boom')
        apiMock.apiInventoryEntryList.mockRejectedValue(err)
        const wrapper = mountDialog()

        void (wrapper.vm as any).openManage({
            title: 'Pantry: celery',
            foodId: 42,
            foodName: 'celery',
            locations: [{value: 2, label: 'Bar Cart', household: {id: 1, name: 'Default'}}],
            defaultLocationId: 2,
            amount: 4,
            unit: null,
        })
        await flushPromises()

        // A failed load must be signalled — not silently rendered as an empty
        // pantry (which would invite duplicate adds).
        expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, err)
        // ...while the dialog still opens with an empty list so it stays usable.
        expect((wrapper.vm as any).existingEntries).toEqual([])
        wrapper.unmount()
    })
})

describe('InventoryQuickAddDialog expiry field (FR-C2/FR-D6 gap + DEC-4 freezer)', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock() })

    it('QA-EXP-01: shows an editable expires date field', async () => {
        const w = mountDialog()
        void (w.vm as any).open({
            title: 'Add', locations: [{value: 3, label: 'Pantry'}], defaultLocationId: 3,
        })
        await flushPromises()

        expect(document.querySelector('input[type="date"]')).toBeTruthy()
        // editable: it takes what is typed
        const field = document.querySelector('input[type="date"]') as HTMLInputElement
        expect([field.disabled, field.readOnly]).toEqual([false, false])
        field.value = '2031-02-03'
        field.dispatchEvent(new Event('input'))
        await flushPromises()
        expect((w.vm as any).expires).toBe('2031-02-03')
        w.unmount()
    })

    it('QA-EXP-02: quick-add resolves with the chosen expiry', async () => {
        const w = mountDialog()
        const promise = (w.vm as any).open({
            title: 'Add', locations: [{value: 3, label: 'Pantry'}], defaultLocationId: 3,
        }) as Promise<any>
        await flushPromises()

        // drive the real input so the v-model wiring is load-bearing, not just the ref
        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement
        dateInput.value = '2026-12-24'
        dateInput.dispatchEvent(new Event('input'))
        await flushPromises()
        clickAdd()
        const result = await promise
        // let VDialog's close watcher (await nextTick -> overlay focus handling)
        // finish while the component is still mounted, else it NPEs under jsdom
        await flushPromises()

        expect(result.expires).toBe('2026-12-24')
        w.unmount()
    })

    it('QA-EXP-03: the freezer prefill button shows only for freezer locations', async () => {
        const w = mountDialog()
        void (w.vm as any).open({
            title: 'Add',
            locations: [{value: 3, label: 'Pantry'}, {value: 9, label: 'Chest freezer', isFreezer: true}],
            defaultLocationId: 3,
        })
        await flushPromises()
        expect(document.querySelector('[data-test="freezer-expiry-btn"]')).toBeNull()

        ;(w.vm as any).selectedLocationId = 9
        await flushPromises()
        expect(document.querySelector('[data-test="freezer-expiry-btn"]')).toBeTruthy()
        w.unmount()
    })
})

describe('InventoryQuickAddDialog expiry preview (#5: pre-populate/highlight instead of a post-save-only reveal)', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('QA-EXP-04: seeds expires from the plain shelf life for a non-freezer default location', async () => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 0, 15, 12))
        const w = mountDialog()
        void (w.vm as any).open({
            title: 'Add',
            locations: [{value: 3, label: 'Pantry'}],
            defaultLocationId: 3,
            shelfLifeDays: 7,
            shelfLifeDaysFrozen: 90,
        })
        await flushPromises()

        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement
        expect(dateInput.value).not.toBe('')
        // today plus the 7 days, not the 90 of the freezer
        expect(dateInput.value).toBe('2026-01-22')
        vi.useRealTimers()
        w.unmount()
    })

    it('QA-EXP-05: switching to a freezer location re-seeds expires from the frozen number', async () => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 0, 15, 12))
        const w = mountDialog()
        void (w.vm as any).open({
            title: 'Add',
            locations: [{value: 3, label: 'Pantry'}, {value: 9, label: 'Chest freezer', isFreezer: true}],
            defaultLocationId: 3,
            shelfLifeDays: 7,
            shelfLifeDaysFrozen: 90,
        })
        await flushPromises()
        const pantrySeed = (w.vm as any).expires

        ;(w.vm as any).selectedLocationId = 9
        await flushPromises()

        expect((w.vm as any).expires).not.toBe(pantrySeed)
        expect((w.vm as any).expires).not.toBeNull()
        // today plus 7 before the switch, today plus 90 after it, and the field shows it
        expect([pantrySeed, (w.vm as any).expires]).toEqual(['2026-01-22', '2026-04-15'])
        expect((document.querySelector('input[type="date"]') as HTMLInputElement).value).toBe('2026-04-15')
        vi.useRealTimers()
        w.unmount()
    })

    it('QA-EXP-06: a freezer location with no frozen shelf life mutes the suggestion (null), not the plain number', async () => {
        const w = mountDialog()
        void (w.vm as any).open({
            title: 'Add',
            locations: [{value: 3, label: 'Pantry'}, {value: 9, label: 'Chest freezer', isFreezer: true}],
            defaultLocationId: 3,
            shelfLifeDays: 7,
            shelfLifeDaysFrozen: null,
        })
        await flushPromises()

        ;(w.vm as any).selectedLocationId = 9
        await flushPromises()

        expect((w.vm as any).expires).toBeNull()
        w.unmount()
    })

    it('QA-EXP-07: a user-typed date survives a location change (only the untouched seed gets replaced)', async () => {
        const w = mountDialog()
        void (w.vm as any).open({
            title: 'Add',
            locations: [{value: 3, label: 'Pantry'}, {value: 9, label: 'Chest freezer', isFreezer: true}],
            defaultLocationId: 3,
            shelfLifeDays: 7,
            shelfLifeDaysFrozen: 90,
        })
        await flushPromises()

        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement
        dateInput.value = '2031-06-15'
        dateInput.dispatchEvent(new Event('input'))
        await flushPromises()

        ;(w.vm as any).selectedLocationId = 9
        await flushPromises()

        expect((w.vm as any).expires).toBe('2031-06-15')
        w.unmount()
    })
})

describe('InventoryQuickAddDialog open() API', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('exposes open() as the imperative API', async () => {
        document.body.innerHTML = ''
        const w = mountDialog()
        expect(typeof (w.vm as any).open).toBe('function')
        expect(document.querySelector('input[type="date"]')).toBeNull()

        void (w.vm as any).open({title: 'Add', locations: [{value: 1, label: 'Pantry'}]})
        await flushPromises()

        // calling it is what shows the form
        expect(document.querySelector('input[type="date"]')).not.toBeNull()
        w.unmount()
    })

    it('open() returns a pending Promise', async () => {
        document.body.innerHTML = ''
        const w = mountDialog()
        const p = (w.vm as any).open({
            title: 'Add',
            locations: [{value: 1, label: 'Pantry'}],
        })
        expect(p).toBeInstanceOf(Promise)
        const settled = vi.fn()
        p.then(settled)
        await flushPromises()
        expect(settled).not.toHaveBeenCalled()

        // Cancel is what settles it, with nothing
        ;([...document.querySelectorAll('.v-btn')].find(b => b.textContent?.trim() === 'Cancel') as HTMLElement).click()
        await flushPromises()
        expect(settled.mock.calls).toEqual([[null]])
        w.unmount()
    })

    it('a second open() while one is pending resolves prior promise as null', async () => {
        const w = mountDialog()
        const api = w.vm as any
        const first = api.open({title: 'First', locations: [{value: 1, label: 'X'}]})
        await flushPromises()
        api.open({title: 'Second', locations: [{value: 2, label: 'Y'}]})
        await expect(first).resolves.toBeNull()
        w.unmount()
    })
})

describe('InventoryQuickAddDialog reads every lot of the food', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock() })

    it('QA-ALL: a food with more lots than one page holds shows all of them', async () => {
        const lots = Array.from({length: 250}, (_, i) => ({id: i + 1, amount: 1, food: {id: 42, name: 'celery'}}))
        apiMock.apiInventoryEntryList.mockImplementation(async (p: any) => ({count: 250, results: lots.slice((p.page - 1) * p.pageSize, p.page * p.pageSize)}))
        const wrapper = mountDialog()

        void (wrapper.vm as any).openManage({
            title: 'Pantry: celery', foodId: 42, foodName: 'celery',
            locations: [{value: 2, label: 'Bar Cart', household: {id: 1, name: 'Default'}}], defaultLocationId: 2, amount: 4, unit: null,
        })
        await flushPromises()

        expect((wrapper.vm as any).existingEntries).toHaveLength(250)
        wrapper.unmount()
    })
})

describe('InventoryQuickAddDialog and unsaved input', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock() })
    const asked = () => document.querySelector('.v-overlay-container')?.textContent?.includes('Discard') ?? false
    const settled = vi.fn()
    const openAdd = async () => {
        document.body.innerHTML = ''
        settled.mockClear()
        const w = mountDialog()
        void (w.vm as any).open({title: 'Add', locations: [{value: 3, label: 'Pantry'}], defaultLocationId: 3}).then(settled)
        await flushPromises()
        return w
    }
    const cancelButton = () => [...document.querySelectorAll('.v-btn')].find(b => b.textContent?.trim() === 'Cancel') as HTMLElement | undefined

    it('draws the Cancel button itself and closes it untouched without asking', async () => {
        const w = await openAdd()
        cancelButton()?.click()
        await flushPromises()

        expect(w.findComponent({name: 'ActionConfirmDialog'}).exists()).toBe(false)
        // closed: the caller is answered with nothing, and no question is on screen
        expect(settled.mock.calls).toEqual([[null]])
        expect(document.body.textContent).not.toContain('WarnPageLeave')
        w.unmount()
    })

    it('asks before closing once the amount was changed', async () => {
        const w = await openAdd()
        const field = w.findComponent({name: 'VNumberInput'})
        field.vm.$emit('update:modelValue', 7)
        await flushPromises()
        cancelButton()?.click()
        await flushPromises()

        expect(w.findComponent({name: 'ActionConfirmDialog'}).exists()).toBe(true)
        // the question is on screen and the dialog has not answered its caller
        expect(document.body.textContent).toContain('WarnPageLeave')
        expect(settled).not.toHaveBeenCalled()
        w.unmount()
    })
})

describe('InventoryQuickAddDialog manage-mode entry labels', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock() })

    it('names each lot by amount, unit and location, leaving out what is missing', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [
            {id: 1, amount: 2, unit: {name: 'kg'}, inventoryLocation: {name: 'Cellar'}},
            {id: 2, amount: 0, unit: null, inventoryLocation: {name: 'Shelf'}},
            {id: 3, amount: 3, unit: null, inventoryLocation: {}},
            {id: 4, unit: null, inventoryLocation: {name: 'Shelf'}},
        ]})
        const wrapper = mountDialog()

        void (wrapper.vm as any).openManage({title: 'Pantry: celery', foodId: 42, foodName: 'celery', locations: []})
        await flushPromises()

        const labels = [...document.querySelectorAll('.v-list-item-title')].map(e => e.textContent!.trim())
        expect(labels).toEqual(['2 kg · Cellar', '0 · Shelf', '3', '· Shelf'])
        wrapper.unmount()
    })
})

// Regression coverage (not test-first): both ways of opening fill the form from the same options
describe('InventoryQuickAddDialog fills the form from what it is opened with', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 99})
        document.body.innerHTML = ''
    })

    const LOCATIONS = [{value: 1, label: 'Pantry'}, {value: 2, label: 'Cellar'}]
    const UNIT = {id: 3, name: 'g'}

    const given = {title: 'Flour', foodId: 42, foodName: 'flour', locations: LOCATIONS, defaultLocationId: 2, amount: 4, unit: UNIT, shelfLifeDays: 5}
    const only = {title: 'Salt', foodId: 43, foodName: 'salt', locations: [LOCATIONS[0]]}
    const inFiveDays = () => {
        const d = new Date()
        d.setDate(d.getDate() + 5)
        return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
    }
    const dateField = () => (document.querySelector('input[type="date"]') as HTMLInputElement).value

    it.each([['open', given, {locationId: 2, amount: 4, unit: UNIT}], ['open', only, {locationId: 1, amount: 1, unit: null}]] as const)(
        '%s() starts the form on the options and resolves with them', async (_method, options, expected) => {
            const w = mountDialog()
            const result = (w.vm as any).open(options)
            await flushPromises()
            const expires = 'shelfLifeDays' in options ? inFiveDays() : ''
            expect(w.findComponent(DialogShell).props('title')).toBe(options.title)
            expect(dateField()).toBe(expires)

            clickAdd()

            await expect(result).resolves.toEqual({...expected, expires: expires || null})
            w.unmount()
        })

    it.each([[given, {locationId: 2, amount: 4, unit: UNIT}], [only, {locationId: 1, amount: 1, unit: null}]] as const)(
        'openManage() starts the form on the options and adds with them (%#)', async (options, expected) => {
            const w = mountDialog()
            void (w.vm as any).openManage(options)
            await flushPromises()
            const expires = 'shelfLifeDays' in options ? inFiveDays() : ''
            expect(w.findComponent(DialogShell).props('title')).toBe(options.title)
            expect(dateField()).toBe(expires)

            clickAdd()
            await flushPromises()

            const sent = apiMock.apiInventoryEntryCreate.mock.calls[0][0].inventoryEntry
            expect([sent.inventoryLocation.id, sent.amount, sent.unit]).toEqual([expected.locationId, expected.amount, expected.unit])
            // the server refuses a food without its name
            expect(sent.food).toEqual({id: options.foodId, name: options.foodName})
            expect(sent.expires?.toISOString().slice(0, 10) ?? null).toBe(expires || null)
            w.unmount()
        })
})

describe('InventoryQuickAddDialog manage mode, closing and deleting', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock(); addErrorMock.mockClear() })

    const options = {title: 'Pantry: celery', foodId: 42, foodName: 'celery', locations: [{value: 2, label: 'Bar Cart'}], defaultLocationId: 2}

    it('answers the caller when it is closed before the entries have loaded', async () => {
        let loaded: (answer: any) => void = () => {}
        apiMock.apiInventoryEntryList.mockReturnValue(new Promise(resolve => loaded = resolve))
        const w = mountDialog()
        let answer: unknown = 'no answer'
        void (w.vm as any).openManage(options).then((r: unknown) => answer = r)
        await flushPromises()

        w.findComponent(DialogShell).vm.$emit('update:modelValue', false)
        await flushPromises()
        loaded({results: []})
        await flushPromises()

        expect(answer).toEqual({hasEntries: false})
        w.unmount()
    })

    it('names the button that deletes a lot', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [{id: 5, amount: 1}]})
        const w = mountDialog()
        void (w.vm as any).openManage(options)
        await flushPromises()

        const remove = document.body.querySelector('.v-list-item .v-btn') as HTMLElement
        expect(remove.getAttribute('aria-label')).toBe('Delete')
        w.unmount()
    })

    it('does not say the food has no lots when they could not be read', async () => {
        apiMock.apiInventoryEntryList.mockRejectedValue(new Error('offline'))
        const w = mountDialog()
        let answer: unknown = 'no answer'
        void (w.vm as any).openManage(options).then((r: unknown) => answer = r)
        await flushPromises()

        w.findComponent(DialogShell).vm.$emit('update:modelValue', false)
        await flushPromises()

        expect(answer).toEqual({hasEntries: null})
        w.unmount()
    })
})
