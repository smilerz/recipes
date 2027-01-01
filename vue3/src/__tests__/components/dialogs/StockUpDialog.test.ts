/**
 * StockUpDialog seeding contract (D3, DEC-1).
 *
 * The dialog must seed rows from the checked shopping entries' OWN amount
 * and unit — the "gram default" defect came from discarding them and
 * falling back to the user's default unit. Pack fallback and aggregation
 * cases live in pantry_utils.test.ts; these tests cover the dialog wiring:
 * entry -> row -> stock-up payload, one row per (food, unit).
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {useShoppingStore} from '@/stores/ShoppingStore'
import {ErrorMessageType} from '@/stores/MessageStore'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_key: string, defaultValue: any) => ({value: defaultValue})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

const {addMessageMock, addErrorMock, confirmMock} = vi.hoisted(() => ({addMessageMock: vi.fn(), addErrorMock: vi.fn(), confirmMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addMessage: addMessageMock, addError: addErrorMock})}))

import StockUpDialog from '@/components/dialogs/StockUpDialog.vue'
import {createTestRouter} from '@/__tests__/testRouter'

const L = {id: 5, name: 'l'}
const CUP = {id: 6, name: 'cup'}

function mountDialog(userPreferenceOverrides: Record<string, any> = {}) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference(userPreferenceOverrides) as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    setActivePinia(pinia)

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {StockUpOlderNotShown: '{count} older not shown'}}, missingWarn: false, fallbackWarn: false})
    return mount(StockUpDialog, {
        attachTo: document.body,
        global: {
            plugins: [pinia, i18n, createTestRouter()],
            stubs: {
                // Declare props + emit so the freezer test can drive the location select's
                // update:modelValue (the Unit and Location selects are both ModelSelect now,
                // distinguished by their `model` prop).
                ModelSelect: {
                    props: ['modelValue', 'model', 'items'],
                    emits: ['update:modelValue'],
                    template: '<div class="model-select-stub" :data-model="model" />',
                },
                VClosableCardTitle: {template: '<div class="title-stub" />'},
                // pulls in UserPreferenceStore/useStorage (no jsdom backing); not under test
                ClosableHelpAlert: {template: '<div class="help-alert-stub" />'},
                // the discard-edits question: each test decides the answer
                ActionConfirmDialog: {template: '<div class="confirm-stub" />', setup: () => ({open: confirmMock}), },
            },
        },
    })
}

function clickConfirm() {
    const btn = [...document.querySelectorAll('.v-btn')]
        .find(b => b.textContent?.includes('StockUp') || b.textContent?.includes('Stock up')) as HTMLElement | undefined
    btn?.click()
}

describe('StockUpDialog seeding (D3)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryLocationList.mockResolvedValue({results: []})
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    it("SU-01: seeds and posts the entry's own amount and unit — never a default unit", async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [
            {food: {id: 1, name: 'Milk'}, amount: 2, unit: L, checked: true},
        ]})
        apiMock.apiInventoryEntryStockUpCreate.mockResolvedValue({created: 1})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        // seeded straight from the nested food — no per-food refetch (perf: no N+1)
        expect(apiMock.apiFoodRetrieve).not.toHaveBeenCalled()

        clickConfirm()
        await flushPromises()

        expect(apiMock.apiInventoryEntryStockUpCreate).toHaveBeenCalledTimes(1)
        const {items} = apiMock.apiInventoryEntryStockUpCreate.mock.calls[0][0].stockUp
        expect(items).toEqual([expect.objectContaining({food: 1, amount: 2, unit: 5})])
    })

    it('SU-13: leaves a note in the shopping undo history that foods went to the pantry (listed, but cannot be undone there)', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [
            {food: {id: 1, name: 'Milk'}, amount: 2, unit: L, checked: true},
            {food: {id: 2, name: 'Eggs'}, amount: 1, unit: null, checked: true},
        ]})
        apiMock.apiInventoryEntryStockUpCreate.mockResolvedValue({created: 2})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        clickConfirm()
        await flushPromises()

        const note = useShoppingStore().undoStack.at(-1)
        expect(note?.type).toBe('PANTRY_ADD')
        expect(note?.count).toBe(2)
    })

    it('SU-02: renders one row per (food, unit) for mixed-unit entries and posts both', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [
            {food: {id: 1, name: 'Milk'}, amount: 1, unit: L, checked: true},
            {food: {id: 1, name: 'Milk'}, amount: 2, unit: CUP, checked: true},
        ]})
        apiMock.apiInventoryEntryStockUpCreate.mockResolvedValue({created: 2})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect(document.querySelectorAll('.v-checkbox').length).toBe(2)

        clickConfirm()
        await flushPromises()

        const {items} = apiMock.apiInventoryEntryStockUpCreate.mock.calls[0][0].stockUp
        expect(items).toEqual([
            expect.objectContaining({food: 1, amount: 1, unit: 5}),
            expect.objectContaining({food: 1, amount: 2, unit: 6}),
        ])
    })

    it('SU-03: information-free entry posts the pack; no pack means amount 1 with null unit', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [
            {food: {id: 2, name: 'Potatoes', shoppingAmount: 5, preferredShoppingUnit: {id: 7, name: 'bag'}}, amount: 0, unit: null, checked: true},
            {food: {id: 3, name: 'Basil'}, amount: 0, unit: null, checked: true},
        ]})
        apiMock.apiInventoryEntryStockUpCreate.mockResolvedValue({created: 2})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        clickConfirm()
        await flushPromises()

        const {items} = apiMock.apiInventoryEntryStockUpCreate.mock.calls[0][0].stockUp
        // rows sort alphabetically by food within a shop day, so Basil precedes Potatoes
        expect(items).toEqual([
            expect.objectContaining({food: 3, amount: 1, unit: null}),
            expect.objectContaining({food: 2, amount: 5, unit: 7}),
        ])
    })

    it('SU-05: fetch is bounded by shoppingRecentDays, not unbounded history', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: []})

        const wrapper = mountDialog({shoppingRecentDays: 30})
        void (wrapper.vm as any).open()
        await flushPromises()

        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledTimes(1)
        const call = apiMock.apiShoppingListEntryList.mock.calls[0][0]
        expect(call.checked).toBe(true)
        expect(call.updatedAfter).toBeInstanceOf(Date)
        const daysAgo = (Date.now() - call.updatedAfter.getTime()) / (1000 * 60 * 60 * 24)
        expect(daysAgo).toBeGreaterThan(29)
        expect(daysAgo).toBeLessThan(31)
    })

    it('SU-04: switching a row to a freezer location clears the auto shelf-life expiry (DEC-4 B)', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: [
            {id: 3, name: 'Pantry', isFreezer: false},
            {id: 9, name: 'Chest freezer', isFreezer: true},
        ]})
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [
            {food: {id: 3, name: 'Basil', shelfLifeDays: 7}, amount: 1, unit: null, checked: true},
        ]})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        const row = (wrapper.vm as any).rows[0]
        expect(row.expires).toBeTruthy()               // shelf-life prefill present
        const seeded = row.expires

        // drive the location ModelSelect's emit so the @update:model-value binding is load-bearing
        const locationSelect = wrapper.findAllComponents('.model-select-stub')
            .find((c: any) => c.props('model') === 'InventoryLocation')! as any
        locationSelect.vm.$emit('update:modelValue', {id: 9, name: 'Chest freezer', isFreezer: true})
        await flushPromises()
        expect(row.expires).toBeNull()                 // freezer mutes the auto suggestion

        locationSelect.vm.$emit('update:modelValue', {id: 3, name: 'Pantry', isFreezer: false})
        await flushPromises()
        expect(row.expires).toBe(seeded)               // switching back restores it
    })
})

describe('StockUpDialog lookback period', () => {
    const MILK = {food: {id: 1, name: 'Milk'}, amount: 2, unit: L, checked: true}

    function daysAgo(call: any) {
        return (Date.now() - call.updatedAfter.getTime()) / (1000 * 60 * 60 * 24)
    }

    async function openDialog(entries: any[] = [MILK], count?: number, overrides: Record<string, any> = {}) {
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: count ?? entries.length, results: entries})
        const wrapper = mountDialog(overrides)
        void (wrapper.vm as any).open()
        await flushPromises()
        return wrapper
    }

    async function choosePeriod(wrapper: any, days: number) {
        wrapper.findComponent({name: 'LookbackPeriodSelect'}).vm.$emit('update:modelValue', days)
        await flushPromises()
    }

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryLocationList.mockResolvedValue({results: []})
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    it('SU-06: asks for the newest 50 completed entries first', async () => {
        await openDialog()

        const call = apiMock.apiShoppingListEntryList.mock.calls[0][0]
        expect(call.ordering).toBe('-completed_at')
        expect(call.pageSize).toBe(50)
    })

    it('SU-07: looks back over the period chosen on this device', async () => {
        const wrapper = mountDialog({shoppingRecentDays: 7})
        useUserPreferenceStore().deviceSettings.pantry_stockUpLookbackDays = 90
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 0, results: []})
        void (wrapper.vm as any).open()
        await flushPromises()

        const days = daysAgo(apiMock.apiShoppingListEntryList.mock.calls[0][0])
        expect(days).toBeGreaterThan(89)
        expect(days).toBeLessThan(91)
    })

    it('SU-08: picking another period reloads the list over that period and remembers it', async () => {
        const wrapper = await openDialog()

        await choosePeriod(wrapper, 30)

        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledTimes(2)
        const days = daysAgo(apiMock.apiShoppingListEntryList.mock.calls[1][0])
        expect(days).toBeGreaterThan(29)
        expect(days).toBeLessThan(31)
        expect(useUserPreferenceStore().deviceSettings.pantry_stockUpLookbackDays).toBe(30)
        expect(confirmMock).not.toHaveBeenCalled() // nothing was edited, so nothing to ask
    })

    it('SU-09: offers the period selector when nothing was bought in the period', async () => {
        const wrapper = await openDialog([])

        expect(wrapper.findComponent({name: 'LookbackPeriodSelect'}).exists()).toBe(true)
        const state = wrapper.findComponent({name: 'StateBlock'})
        expect([state.props('state'), state.props('message')]).toEqual(['empty', 'NoRecentPurchases'])

        // and it is a way out of the empty list: another period brings its purchases
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 1, results: [MILK]})
        await choosePeriod(wrapper, 90)

        expect(wrapper.findComponent({name: 'StateBlock'}).exists()).toBe(false)
        expect((wrapper.vm as any).rows.map((r: any) => r.food.name)).toEqual(['Milk'])
    })

    it('SU-10: says how many older entries are not shown when the period holds more than one page', async () => {
        const wrapper = await openDialog([MILK], 121)

        expect(document.body.querySelector('[data-test="stock-up-older-not-shown"]')?.textContent).toContain('120 older not shown')
    })

    it('SU-11: says nothing about older entries when everything fits on the page', async () => {
        await openDialog([MILK], 1)

        expect(document.body.querySelector('[data-test="stock-up-older-not-shown"]')).toBeNull()
    })

    it('SU-12: asks before changing the period once a row was edited, and keeps everything when declined', async () => {
        const wrapper = await openDialog()
        ;(wrapper.vm as any).rows[0].checked = false
        confirmMock.mockResolvedValue(false)

        await choosePeriod(wrapper, 30)

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledTimes(1)
        expect(useUserPreferenceStore().deviceSettings.pantry_stockUpLookbackDays).not.toBe(30)
        expect((wrapper.vm as any).rows[0].checked).toBe(false)
    })

    it('SU-14: reloads over the new period and discards the edits when the question is confirmed', async () => {
        const wrapper = await openDialog()
        ;(wrapper.vm as any).rows[0].checked = false
        confirmMock.mockResolvedValue(true)

        await choosePeriod(wrapper, 30)

        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledTimes(2)
        expect(useUserPreferenceStore().deviceSettings.pantry_stockUpLookbackDays).toBe(30)
        expect((wrapper.vm as any).rows[0].checked).toBe(true)
    })
})

// Regression coverage (not test-first)
describe('StockUpDialog period change, the question and the unchanged period', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryLocationList.mockResolvedValue({results: []})
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 1, results: [{food: {id: 1, name: 'Milk'}, amount: 2, unit: null, checked: true}]})
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    async function choose(wrapper: any, days: number) {
        wrapper.findComponent({name: 'LookbackPeriodSelect'}).vm.$emit('update:modelValue', days)
        await flushPromises()
    }

    it('does nothing for the period already chosen, and asks with its own title, message and button otherwise', async () => {
        const wrapper = mountDialog({shoppingRecentDays: 7})
        void (wrapper.vm as any).open()
        await flushPromises()
        ;(wrapper.vm as any).rows[0].checked = false

        await choose(wrapper, 7)
        expect(confirmMock).not.toHaveBeenCalled()
        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledTimes(1)

        confirmMock.mockResolvedValue(false)
        await choose(wrapper, 30)
        expect(confirmMock.mock.calls).toEqual([[{title: 'LookBackChangeTitle', message: 'LookBackChangeMessage', confirmLabel: 'LookBackChangeConfirm'}]])
    })
})

describe('StockUpDialog reads every inventory location', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addErrorMock.mockClear()
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    it('SU-ALL: more locations than one page holds are all offered', async () => {
        const all = Array.from({length: 250}, (_, i) => ({id: i + 1, name: `Place ${i + 1}`, isFreezer: false}))
        apiMock.apiInventoryLocationList.mockImplementation(async (p: any) => ({count: 250, results: all.slice((p.page - 1) * p.pageSize, p.page * p.pageSize)}))
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 0, results: []})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect((wrapper.vm as any).locations).toHaveLength(250)
    })
})

describe('StockUpDialog choosing and saving rows', () => {
    const entries = [
        {food: {id: 1, name: 'Basil', shelfLifeDays: 7}, amount: 1, unit: null, checked: true},
        {food: {id: 2, name: 'Milk'}, amount: 2, unit: L, checked: true},
    ]
    const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent!.trim() === text)!
    const sentFoods = () => apiMock.apiInventoryEntryStockUpCreate.mock.calls[0][0].stockUp.items.map((i: any) => i.food)

    beforeEach(() => {
        resetApiMock()
        apiMock.apiInventoryLocationList.mockResolvedValue({results: []})
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 2, results: entries})
        apiMock.apiInventoryEntryStockUpCreate.mockResolvedValue({created: 2})
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    async function openDialog() {
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        return wrapper
    }

    async function chooseFromSelectMenu(item: string) {
        button('Select').click()
        await flushPromises()
        ;[...document.querySelectorAll('.v-overlay__content .v-list-item')].find(i => i.textContent!.trim() === item)!.dispatchEvent(new MouseEvent('click', {bubbles: true}))
        await flushPromises()
    }

    it('SU-15: a row that was unticked is neither counted nor sent', async () => {
        const wrapper = await openDialog()
        await wrapper.findAllComponents({name: 'VCheckbox'})[0]!.find('input').setValue(false)

        button('StockUp (1)').click()
        await flushPromises()

        expect(sentFoods()).toEqual([2])
        expect(addMessageMock.mock.calls[0]![1]).toBe('StockedN')
        wrapper.unmount()
    })

    it('SU-16: Select none unticks every row and leaves nothing to stock up; Select all ticks them again', async () => {
        const wrapper = await openDialog()
        const ticks = () => (wrapper.vm as any).rows.map((r: any) => r.checked)

        await chooseFromSelectMenu('SelectNone')

        expect(ticks()).toEqual([false, false])
        expect(button('StockUp (0)').disabled).toBe(true)

        await chooseFromSelectMenu('SelectAll')

        expect(ticks()).toEqual([true, true])
        expect(button('StockUp (2)').disabled).toBe(false)
        wrapper.unmount()
    })

    it('SU-17: closes and says what was stocked once it is saved', async () => {
        const wrapper = await openDialog()
        const shell = () => wrapper.findComponent({name: 'DialogShell'}).props('modelValue')
        expect(shell()).toBe(true)

        button('StockUp (2)').click()
        await flushPromises()

        expect(shell()).toBe(false)
        expect(wrapper.emitted('stocked')).toHaveLength(1)
        expect(addMessageMock.mock.calls).toEqual([['success', 'StockedN', 3000]])
        wrapper.unmount()
    })

    it('SU-18: a save that fails is reported; the dialog stays open and nothing counts as stocked', async () => {
        const failure = new Error('down')
        apiMock.apiInventoryEntryStockUpCreate.mockRejectedValue(failure)
        const wrapper = await openDialog()
        const notes = useShoppingStore().undoStack.length

        button('StockUp (2)').click()
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, failure]])
        expect(wrapper.findComponent({name: 'DialogShell'}).props('modelValue')).toBe(true)
        expect(wrapper.emitted('stocked')).toBeUndefined()
        expect(addMessageMock).not.toHaveBeenCalled()
        expect(useShoppingStore().undoStack).toHaveLength(notes)
        expect(button('StockUp (2)').classList).not.toContain('v-btn--loading')
        wrapper.unmount()
    })

    it('SU-19: locations that cannot be read do not stop the rows loading; their rows have no location', async () => {
        apiMock.apiInventoryLocationList.mockRejectedValue(new Error('down'))
        const wrapper = await openDialog()

        expect((wrapper.vm as any).rows.map((r: any) => [r.food.name, r.location])).toEqual([['Basil', null], ['Milk', null]])
        expect(addErrorMock).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('SU-20: a failed load of the purchases is reported and stops loading', async () => {
        const failure = new Error('down')
        apiMock.apiShoppingListEntryList.mockRejectedValue(failure)
        const wrapper = await openDialog()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(wrapper.findAllComponents({name: 'StateBlock'}).map(s => s.props('state'))).not.toContain('loading')
        wrapper.unmount()
    })

    const states = (wrapper: any) => wrapper.findAllComponents({name: 'StateBlock'}).map((s: any) => s.props('state'))
    const retry = () => [...document.querySelectorAll('.state-block--error button')][0] as HTMLButtonElement

    it('SU-22: a failed load shows an error, not an empty period, and Retry loads again', async () => {
        apiMock.apiShoppingListEntryList.mockRejectedValueOnce(new Error('down'))
        const wrapper = await openDialog()
        expect(states(wrapper)).toEqual(['error'])
        expect((wrapper.vm as any).dirty).toBe(false)

        retry().click()
        await flushPromises()

        expect(states(wrapper)).toEqual([])
        expect((wrapper.vm as any).rows.map((r: any) => r.food.name)).toEqual(['Basil', 'Milk'])
        wrapper.unmount()
    })

    it('SU-23: an earlier load that fails late does not replace the later rows with an error', async () => {
        const wrapper = await openDialog()
        let fail!: (e: unknown) => void
        apiMock.apiShoppingListEntryList.mockReturnValueOnce(new Promise((_, reject) => fail = reject))
        void (wrapper.vm as any).open()
        void (wrapper.vm as any).open()
        await flushPromises()
        addErrorMock.mockClear()

        fail(new Error('late'))
        await flushPromises()

        expect(states(wrapper)).toEqual([])
        expect((wrapper.vm as any).rows.map((r: any) => r.food.name)).toEqual(['Basil', 'Milk'])
        expect(addErrorMock).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('SU-24: an earlier load that answers late does not replace the later rows', async () => {
        const wrapper = await openDialog()
        let answer!: (r: unknown) => void
        apiMock.apiShoppingListEntryList.mockReturnValueOnce(new Promise(resolve => answer = resolve))
        void (wrapper.vm as any).open()
        void (wrapper.vm as any).open()
        await flushPromises()

        answer({count: 1, results: [entries[1]]})
        await flushPromises()

        expect((wrapper.vm as any).rows.map((r: any) => r.food.name)).toEqual(['Basil', 'Milk'])
        wrapper.unmount()
    })

    it('SU-21: an expiry date the user typed stays when the row moves into a freezer and back', async () => {
        const wrapper = await openDialog()
        const row = (wrapper.vm as any).rows[0]
        const seeded = row.expires
        const date = [...document.querySelectorAll('input[type="date"]')][0] as HTMLInputElement
        date.value = '2031-05-04'
        date.dispatchEvent(new Event('input'))
        await flushPromises()
        expect(seeded).not.toBe('2031-05-04')

        const location = wrapper.findAllComponents('.model-select-stub').find((c: any) => c.props('model') === 'InventoryLocation')! as any
        location.vm.$emit('update:modelValue', {id: 9, name: 'Chest freezer', isFreezer: true})
        await flushPromises()
        expect(row.expires).toBe('2031-05-04')

        location.vm.$emit('update:modelValue', {id: 3, name: 'Pantry', isFreezer: false})
        await flushPromises()
        expect(row.expires).toBe('2031-05-04')
        wrapper.unmount()
    })
})

describe('StockUpDialog setting the location of the selected rows', () => {
    const PANTRY = {id: 3, name: 'Pantry', isFreezer: false}
    const FREEZER = {id: 9, name: 'Chest freezer', isFreezer: true}
    const control = () => document.querySelector('[data-test="set-location-selected"]') as HTMLButtonElement

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiInventoryLocationList.mockResolvedValue({results: [FREEZER, PANTRY]})
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 3, results: [
            {food: {id: 1, name: 'Basil', shelfLifeDays: 7}, amount: 1, unit: null, checked: true},
            {food: {id: 2, name: 'Milk', shelfLifeDays: 7}, amount: 2, unit: L, checked: true},
            {food: {id: 3, name: 'Peas', shelfLifeDays: 7}, amount: 1, unit: null, checked: true},
        ]})
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    async function openDialog() {
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        return wrapper
    }

    async function setSelectedTo(name: string) {
        control().click()
        await flushPromises()
        ;[...document.querySelectorAll('.v-overlay__content .v-list-item')].find(i => i.textContent!.trim() === name)!.dispatchEvent(new MouseEvent('click', {bubbles: true}))
        await flushPromises()
    }

    const rows = (wrapper: any) => wrapper.vm.rows as any[]

    it('SU-25: changes the location of the selected rows and of no other row', async () => {
        const wrapper = await openDialog()
        await wrapper.findAllComponents({name: 'VCheckbox'})[1]!.find('input').setValue(false)
        const seeded = rows(wrapper)[0].expires

        await setSelectedTo('Chest freezer')

        expect(rows(wrapper).map(r => r.location.id)).toEqual([9, 3, 9])
        // a freezer mutes the shelf life suggestion, as choosing it on the row does
        expect(rows(wrapper).map(r => r.expires)).toEqual([null, seeded, null])
        expect((wrapper.vm as any).dirty).toBe(true)
        wrapper.unmount()
    })

    it('SU-26: can be used again, and the rows start at the lowest-id location as before', async () => {
        const wrapper = await openDialog()
        expect(rows(wrapper).map(r => r.location.id)).toEqual([3, 3, 3])
        const seeded = rows(wrapper)[0].expires

        await setSelectedTo('Chest freezer')
        await setSelectedTo('Pantry')

        expect(rows(wrapper).map(r => r.location.id)).toEqual([3, 3, 3])
        expect(rows(wrapper).map(r => r.expires)).toEqual([seeded, seeded, seeded])
        wrapper.unmount()
    })

    it('SU-27: is disabled when no row is selected', async () => {
        const wrapper = await openDialog()
        expect(control().disabled).toBe(false)

        rows(wrapper).forEach(r => r.checked = false)
        await flushPromises()

        expect(control().disabled).toBe(true)
        wrapper.unmount()
    })
})
