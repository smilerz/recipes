/**
 * #4: PantryPage had no way to quickly add a lot for the food selected in the top filter -
 * useInventoryActions.quickAddToInventory existed and was already wired into the Food list page,
 * but never wired into PantryPage itself.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

// the preference store watches the address for print mode
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: (_key: string, value: any) => ref(value)}
})
const {routerPush} = vi.hoisted(() => ({routerPush: vi.fn(() => Promise.resolve())}))
vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: routerPush}),
}))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    // the values put into a message are part of what it says, so they are kept after the key
    useI18n: () => ({t: (key: string, values?: unknown) => values && typeof values === 'object' ? `${key} ${JSON.stringify(values)}` : key}),
}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const quickAddToInventory = vi.fn()
vi.mock('@/composables/useInventoryActions', () => ({
    useInventoryActions: () => ({quickAddToInventory}),
}))

const {addFoodsToShopping, moveLots, setLotsExpiry, deleteLots, addMessage, addError, selectAll, tableLoad} = vi.hoisted(() => ({
    addError: vi.fn(),
    addFoodsToShopping: vi.fn(), moveLots: vi.fn(), setLotsExpiry: vi.fn(), deleteLots: vi.fn(), addMessage: vi.fn(), selectAll: vi.fn(), tableLoad: vi.fn(),
}))
vi.mock('@/composables/usePantryBatchActions', () => ({
    usePantryBatchActions: () => ({addFoodsToShopping, moveLots, setLotsExpiry, deleteLots}),
}))
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({addMessage, addError}),
}))

import {VListItem} from 'vuetify/components'
import PantryPage from '@/pages/PantryPage.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {makeHousehold, makeSpace, makeUser, makeUserPreference, makeUserSpace} from '@/__tests__/factories'

function mountPage() {
    const pinia = createPinia()
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(PantryPage, {
        global: {
            plugins: [pinia, i18n],
            stubs: {
                'model-select': {name: 'ModelSelect', props: ['model'], template: '<div/>'},
                'inventory-entry-table': {name: 'InventoryEntryTable', props: ['food', 'inventoryLocation', 'query', 'filters', 'selectMode', 'selected', 'sortField', 'sortDescending', 'page', 'pageSize', 'itemCount'], template: '<div/>', methods: {load: tableLoad, selectAll}},
                'pantry-filter-bar': {name: 'PantryFilterBar', props: ['selectMode', 'inventoryLocation', 'sortField', 'sortDescending'], template: '<div/>'},
                'pantry-batch-dialog': {name: 'PantryBatchDialog', props: ['modelValue', 'mode', 'count'], template: '<div/>'},
                'pantry-booking-dialog': {name: 'PantryBookingDialog', props: ['modelValue', 'bookingMode'], template: '<div/>'},
                'stock-up-dialog': {template: '<div/>', methods: {open: vi.fn()}},
                'use-up-dialog': {template: '<div/>', methods: {open: vi.fn()}},
                'inventory-quick-add-dialog': {name: 'InventoryQuickAddDialog', template: '<div/>'},
            },
        },
    })
}

// the pantry has no settings panel, so its paging bar has the page size, and the size is the pantry's own
// the + opens one menu (Add first, then Stock up and Use up): pressing Add is the + and then its first item
async function pressAdd(w: any, root = '') {
    await w.get(`${root}[data-test="page-create"]`.trim()).trigger('click')
    await flushPromises()
    await w.findAllComponents(VListItem)[0].trigger('click')
}

describe('PantryPage page size', () => {
    beforeEach(() => localStorage.clear())

    it('gives the paging bar and the table the size, and a new size goes back to the first page', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [], count: 120})
        const w = mountPage()
        await flushPromises()
        const bar = () => w.findComponent({name: 'PaginationBar'})
        const table = () => w.findComponent({name: 'InventoryEntryTable'})
        expect(bar().props('pageSize')).toBe(50)
        expect(table().props('pageSize')).toBe(50)

        bar().vm.$emit('update:pageSize', 25)
        await flushPromises()

        expect(table().props('pageSize')).toBe(25)
        expect(bar().props('itemsPerPage')).toBe(25)
        expect(useUserPreferenceStore().deviceSettings.general_pageSizes).toEqual({Pantry: 25})
        w.unmount()
    })
})

// without a household nothing in the pantry works: the page is off, with only the way to set one up
describe('PantryPage without a household', () => {
    beforeEach(() => routerPush.mockClear())

    async function mountFor(household: unknown, owner = true) {
        const w = mountPage()
        const store = useUserPreferenceStore()
        store.userSettings = makeUserPreference({user: makeUser({id: 7})}) as any
        store.activeSpace = makeSpace({id: 1, createdBy: makeUser({id: owner ? 7 : 8})}) as any
        store.userSpaces = [makeUserSpace({space: 1, household: household as any})]
        await flushPromises()
        return w
    }

    it('shows only a link to the household setup, with nothing of the pantry', async () => {
        const w = await mountFor(null)

        expect(w.get('[data-test="pantry-needs-household"]').text()).toContain('PantryNeedsHousehold')
        expect(w.findComponent({name: 'InventoryEntryTable'}).exists()).toBe(false)
        expect(w.find('[data-test="page-create"]').exists()).toBe(false)
        expect(w.find('[data-test="header-action-stock"]').exists()).toBe(false)

        await w.get('[data-test="pantry-setup-household"]').trigger('click')

        expect(routerPush).toHaveBeenCalledWith({name: 'HouseholdPage'})
        w.unmount()
    })

    // only the space owner can create a household (the server refuses anyone else), so a member is told whom to ask
    it('tells a member to ask the space owner, with no button', async () => {
        const w = await mountFor(null, false)

        expect(w.get('[data-test="pantry-needs-household"]').text()).toContain('PantryAskOwner')
        expect(w.find('[data-test="pantry-setup-household"]').exists()).toBe(false)
        w.unmount()
    })

    it('is the normal pantry when the user has a household', async () => {
        const w = await mountFor(makeHousehold())

        expect(w.find('[data-test="pantry-needs-household"]').exists()).toBe(false)
        expect(w.findComponent({name: 'InventoryEntryTable'}).exists()).toBe(true)
        w.unmount()
    })
})

// the info panel's open or closed state is a device setting, kept in the browser: each test starts from the default
beforeEach(() => localStorage.clear())

describe('PantryPage head', () => {
    // the title, its actions and the filter bar are one bar that follows the scroll; the filter drawer cannot sit in it, so the page gives it a target
    // (while the info panel is open the head scrolls away with the page, as on every list: the panel is closed here)
    it('has the title and the filter bar in one bar', async () => {
        const w = mountPage()
        await w.get('[data-test="description-toggle"]').trigger('click')
        const bar = w.get('.chrome-bar--top')

        expect(bar.text()).toContain('Pantry')
        expect(bar.findComponent({name: 'PantryFilterBar'}).exists()).toBe(true)
        w.unmount()
    })

    // a page with something to add has its + at the top right; this one opens the add dialog, whatever the filter bar holds
    it('has an Add button among the title actions that opens the add dialog', async () => {
        const w = mountPage()
        await w.get('[data-test="description-toggle"]').trigger('click')

        await pressAdd(w, '.chrome-bar--top ')

        expect(w.findComponent({name: 'PantryBookingDialog'}).props('modelValue')).toBe(true)
        w.unmount()
    })

    it('has a target for the filter drawer outside the bar, and tells the filter bar about it', () => {
        const w = mountPage()

        expect(w.find('.chrome-bar--top #pantry-drawer').exists()).toBe(false)
        expect(w.find('#pantry-drawer').exists()).toBe(true)
        expect(w.findComponent({name: 'PantryFilterBar'}).attributes('drawer-target')).toBe('#pantry-drawer')
        w.unmount()
    })
})

describe('PantryPage', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        quickAddToInventory.mockReset()
    })

    // the + at the top right is the one Add: with a food filtered it is the quick add for that food, otherwise the add dialog
    it('the + opens the add dialog when no food is filtered', async () => {
        const w = mountPage()
        await flushPromises()
        await w.get('[data-test="description-toggle"]').trigger('click')

        await pressAdd(w)

        expect(w.findComponent({name: 'PantryBookingDialog'}).props('modelValue')).toBe(true)
        expect(quickAddToInventory).not.toHaveBeenCalled()
        w.unmount()
    })

    it('quickAdd does nothing when no food is selected', async () => {
        const w = mountPage()
        await flushPromises()

        ;(w.vm as any).quickAdd()
        await flushPromises()

        expect(quickAddToInventory).not.toHaveBeenCalled()
        w.unmount()
    })

    it('quickAdd adds the selected food to inventory and reloads the entry table', async () => {
        quickAddToInventory.mockResolvedValue(true)
        const w = mountPage()
        await flushPromises()

        ;(w.vm as any).food = {id: 5, name: 'Flour', shelfLifeDays: 30, shelfLifeDaysFrozen: 90, description: 'not passed on'}
        const loadSpy = vi.spyOn((w.vm as any).entryTable, 'load')

        ;(w.vm as any).quickAdd()
        await flushPromises()

        expect(quickAddToInventory).toHaveBeenCalledTimes(1)
        const [food, dialog, t] = quickAddToInventory.mock.calls[0]
        expect(food).toStrictEqual({id: 5, name: 'Flour', shelfLifeDays: 30, shelfLifeDaysFrozen: 90})
        expect(dialog).toBeTruthy()
        expect(dialog).toBe(w.findComponent({name: 'InventoryQuickAddDialog'}).vm)
        expect(typeof t).toBe('function')
        expect(t('Added', {count: 3})).toBe('Added {"count":3}')
        expect(loadSpy).toHaveBeenCalledTimes(1)

        w.unmount()
    })

    it('passes the filter bar\'s search and filters on to the entry table', async () => {
        const w = mountPage()
        await flushPromises()

        w.findComponent({name: 'PantryFilterBar'}).vm.$emit('update', {query: 'dairy', filters: {expired: true}})
        await flushPromises()

        const table = w.findComponent({name: 'InventoryEntryTable'})
        expect(table.props('query')).toBe('dairy')
        expect(table.props('filters')).toEqual({expired: true})
        w.unmount()
    })
})

describe('PantryPage — select mode and batch actions', () => {
    // Vuetify counts anything under 1280px as mobile, which moves the batch actions into a closed menu.
    const originalWidth = window.innerWidth
    beforeEach(() => {
        window.innerWidth = 1400
        setActivePinia(createPinia())
        resetApiMock()
        addFoodsToShopping.mockReset()
        moveLots.mockReset()
        setLotsExpiry.mockReset()
        deleteLots.mockReset()
        addMessage.mockReset()
        selectAll.mockReset()
        tableLoad.mockReset()
    })

    afterEach(() => {
        window.innerWidth = originalWidth
    })

    const lots = [
        {id: 1, food: {id: 10, name: 'Flour'}, amount: 1, inventoryLocation: {id: 1, name: 'Shelf'}},
        {id: 2, food: {id: 11, name: 'Salt'}, amount: 2, inventoryLocation: {id: 1, name: 'Shelf'}},
    ]

    async function mountInSelectMode(selected: any[] = lots) {
        const w = mountPage()
        await flushPromises()
        w.findComponent({name: 'PantryFilterBar'}).vm.$emit('toggle-select')
        await flushPromises()
        w.findComponent({name: 'InventoryEntryTable'}).vm.$emit('update:selected', selected)
        await flushPromises()
        return w
    }

    it('shows the selection bar only while in select mode', async () => {
        const w = mountPage()
        await flushPromises()
        expect(w.find('[data-test="batch-shopping"]').exists()).toBe(false)

        w.findComponent({name: 'PantryFilterBar'}).vm.$emit('toggle-select')
        await flushPromises()

        expect(w.find('[data-test="batch-shopping"]').exists()).toBe(true)
        expect(w.findComponent({name: 'InventoryEntryTable'}).props('selectMode')).toBe(true)
        w.unmount()
    })

    it('adds the selected lots\' foods to the shopping list and reports the result', async () => {
        addFoodsToShopping.mockResolvedValue({added: 2, alreadyListed: 1, failed: 0})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-shopping"]').trigger('click')
        await flushPromises()

        expect(addFoodsToShopping).toHaveBeenCalledWith(lots)
        expect(addMessage).toHaveBeenCalled()
        expect(addMessage.mock.calls).toEqual([['success', 'PantryBatchShopping {"added":2,"listed":1}', 4000]])
        w.unmount()
    })

    // what was already on the list counts as done, so the warning says 4 done and 2 failed
    it('counts the foods already listed as done in the warning of a partly failed shopping add', async () => {
        addFoodsToShopping.mockResolvedValue({added: 1, alreadyListed: 3, failed: 2})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-shopping"]').trigger('click')
        await flushPromises()

        expect(addMessage.mock.calls).toEqual([['warning', 'PantryBatchPartial {"updated":4,"failed":2}', 4000]])
        w.unmount()
    })

    it('warns, and never reports success, when no lot could be moved', async () => {
        moveLots.mockResolvedValue({updated: 0, failed: 2})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-move"]').trigger('click')
        w.findComponent({name: 'PantryBatchDialog'}).vm.$emit('confirm', {id: 3, name: 'Fridge'})
        await flushPromises()

        expect(addMessage.mock.calls).toEqual([['warning', 'PantryBatchPartial {"updated":0,"failed":2}', 4000]])
        w.unmount()
    })

    it('clears the expiry of the selected lots when the dialog confirms no date', async () => {
        setLotsExpiry.mockResolvedValue({updated: 2, failed: 0})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-expiry"]').trigger('click')
        w.findComponent({name: 'PantryBatchDialog'}).vm.$emit('confirm', null)
        await flushPromises()

        expect(setLotsExpiry.mock.calls).toStrictEqual([[lots, null]])
        expect(addMessage.mock.calls).toEqual([['success', 'PantryBatchUpdated {"count":2}', 4000]])
        w.unmount()
    })

    // select mode is the user's to turn off: a task clears what was ticked and leaves it on
    it('stays in select mode with nothing ticked, and reloads, after a batch action', async () => {
        addFoodsToShopping.mockResolvedValue({added: 2, alreadyListed: 0, failed: 0})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-shopping"]').trigger('click')
        await flushPromises()

        expect(w.get('[data-test="batch-shopping"]').attributes('disabled')).toBeDefined()
        expect(tableLoad).toHaveBeenCalledTimes(1)
        w.unmount()
    })

    it('does nothing with an empty selection', async () => {
        const w = await mountInSelectMode([])

        expect(w.find('[data-test="batch-shopping"]').attributes('disabled')).toBeDefined()
        for (const key of ['shopping', 'move', 'expiry', 'delete']) {
            expect(w.get(`[data-test="batch-${key}"]`).attributes('disabled')).toBeDefined()
            await w.get(`[data-test="batch-${key}"]`).trigger('click')
        }
        await flushPromises()
        expect(addFoodsToShopping).not.toHaveBeenCalled()
        expect(w.findComponent({name: 'PantryBatchDialog'}).props('modelValue')).toBe(false)
        w.unmount()
    })

    it('moves the selected lots to the chosen location', async () => {
        moveLots.mockResolvedValue({updated: 2, failed: 0})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-move"]').trigger('click')
        const dialog = w.findComponent({name: 'PantryBatchDialog'})
        expect(dialog.props('mode')).toBe('location')
        expect(dialog.props('modelValue')).toBe(true)
        dialog.vm.$emit('confirm', {id: 3, name: 'Fridge'})
        await flushPromises()

        expect(moveLots).toHaveBeenCalledWith(lots, {id: 3, name: 'Fridge'})
        expect(tableLoad).toHaveBeenCalledTimes(1)
        w.unmount()
    })

    it('sets the expiry of the selected lots, and can clear it with null', async () => {
        setLotsExpiry.mockResolvedValue({updated: 2, failed: 0})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-expiry"]').trigger('click')
        const dialog = w.findComponent({name: 'PantryBatchDialog'})
        expect(dialog.props('mode')).toBe('expires')
        const date = new Date(2027, 5, 15)
        dialog.vm.$emit('confirm', date)
        await flushPromises()

        expect(setLotsExpiry).toHaveBeenCalledWith(lots, date)

        w.findComponent({name: 'InventoryEntryTable'}).vm.$emit('update:selected', lots)
        await flushPromises()
        await w.find('[data-test="batch-expiry"]').trigger('click')
        dialog.vm.$emit('confirm', null)
        await flushPromises()
        expect(setLotsExpiry).toHaveBeenLastCalledWith(lots, null)
        w.unmount()
    })

    it('warns instead of celebrating when some lots failed', async () => {
        moveLots.mockResolvedValue({updated: 1, failed: 1})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-move"]').trigger('click')
        w.findComponent({name: 'PantryBatchDialog'}).vm.$emit('confirm', {id: 3, name: 'Fridge'})
        await flushPromises()

        expect(addMessage.mock.calls[0][0]).toBe('warning')
        expect(addMessage.mock.calls[0][1]).toBe('PantryBatchPartial {"updated":1,"failed":1}')
        w.unmount()
    })

    it('deletes only the lots still ticked in the confirmation', async () => {
        deleteLots.mockResolvedValue({deleted: 1, failed: 0})
        const w = await mountInSelectMode()

        await w.find('[data-test="batch-delete"]').trigger('click')
        await flushPromises()
        const confirm = w.findComponent({name: 'ActionConfirmDialog'}).vm as any
        confirm.toggleEntry({id: 2})
        confirm.confirm()
        await flushPromises()

        expect(deleteLots).toHaveBeenCalledWith([lots[0]])
        expect(addMessage).toHaveBeenCalled()
        expect(addMessage.mock.calls).toEqual([['success', 'PantryBatchDeleted {"count":1}', 4000]])
        expect(tableLoad).toHaveBeenCalledTimes(1)
        w.unmount()
    })

    it('leaves out the lots unticked in the move dialog', async () => {
        moveLots.mockResolvedValue({updated: 1, failed: 0})
        const w = await mountInSelectMode()
        await w.find('[data-test="batch-move"]').trigger('click')
        const dialog = w.findComponent({name: 'PantryBatchDialog'})

        dialog.vm.$emit('update:excluded', [2])
        dialog.vm.$emit('confirm', {id: 3, name: 'Fridge'})
        await flushPromises()

        expect(moveLots).toHaveBeenCalledWith([lots[0]], {id: 3, name: 'Fridge'})
        w.unmount()
    })

    it('select-all asks the table to select everything it loaded', async () => {
        const w = await mountInSelectMode([])

        ;(w.vm as any).selectAll()

        expect(selectAll).toHaveBeenCalled()
        w.unmount()
    })
})

describe('PantryPage — layout order', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('puts the filter bar in the top bar, before the list, once the info panel is closed', async () => {
        const w = mountPage()
        await flushPromises()
        await w.get('[data-test="description-toggle"]').trigger('click')

        const toolbar = w.findComponent({name: 'PantryFilterBar'}).element
        const table = w.findComponent({name: 'InventoryEntryTable'}).element

        const topBar = w.get('.chrome-bar--top').element
        expect(topBar.contains(toolbar)).toBe(true)
        expect(topBar.contains(table)).toBe(false)

        expect(toolbar.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        w.unmount()
    })
})

describe('PantryPage — Food lives in the filter drawer', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        quickAddToInventory.mockReset()
    })

    const filterBar = (w: any) => w.findComponent({name: 'PantryFilterBar'})

    it('says nothing when the read of the food chosen before fails late', async () => {
        const fail: Array<(e: any) => void> = []
        apiMock.apiFoodRetrieve.mockImplementation((() => new Promise((_, reject) => fail.push(reject))) as any)
        const w = mountPage()
        await flushPromises()
        addError.mockReset()

        filterBar(w).vm.$emit('update', {query: '', filters: {foodId: 5}})
        await flushPromises()
        filterBar(w).vm.$emit('update', {query: '', filters: {foodId: 6}})
        await flushPromises()
        fail[0](new Error('late'))
        await flushPromises()

        expect(addError).not.toHaveBeenCalled()
        w.unmount()
    })

    // the food kept here is what Add books, so a late answer for the food chosen before must not replace it
    it.each([[{foodId: 6}, {id: 6, name: 'Sugar'}], [{}, undefined]])('ignores a late answer for the food chosen before (%j)', async (filters, expected) => {
        const answers: Array<(r: any) => void> = []
        apiMock.apiFoodRetrieve.mockImplementation((() => new Promise(resolve => answers.push(resolve))) as any)
        const w = mountPage()
        await flushPromises()

        filterBar(w).vm.$emit('update', {query: '', filters: {foodId: 5}})
        await flushPromises()
        filterBar(w).vm.$emit('update', {query: '', filters})
        await flushPromises()
        answers[1]?.({id: 6, name: 'Sugar'})
        await flushPromises()
        answers[0]({id: 5, name: 'Flour'})
        await flushPromises()

        expect((w.vm as any).food).toEqual(expected)
        w.unmount()
    })

    it('has no pickers of its own beside the filter bar', async () => {
        const w = mountPage()
        await flushPromises()

        expect(filterBar(w).exists()).toBe(true)
        expect(w.findComponent({name: 'InventoryEntryTable'}).exists()).toBe(true)
        expect(w.findAllComponents({name: 'ModelSelect'})).toHaveLength(0)
        w.unmount()
    })

    it('knows the food chosen in the drawer\'s Food filter', async () => {
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 5, name: 'Flour'})
        const w = mountPage()
        await flushPromises()

        filterBar(w).vm.$emit('update', {query: '', filters: {foodId: 5}})
        await flushPromises()

        expect(apiMock.apiFoodRetrieve).toHaveBeenCalledWith({id: 5})
        expect((w.vm as any).food).toMatchObject({id: 5, name: 'Flour'})
        w.unmount()
    })

    it('forgets the food when the Food filter is cleared', async () => {
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 5, name: 'Flour'})
        const w = mountPage()
        await flushPromises()
        filterBar(w).vm.$emit('update', {query: '', filters: {foodId: 5}})
        await flushPromises()

        filterBar(w).vm.$emit('update', {query: '', filters: {}})
        await flushPromises()

        expect((w.vm as any).food).toBeUndefined()
        w.unmount()
    })

    it('Add quick-adds the filtered food when there is one', async () => {
        quickAddToInventory.mockResolvedValue(true)
        const w = mountPage()
        await flushPromises()
        ;(w.vm as any).food = {id: 5, name: 'Flour'}

        await pressAdd(w)
        await flushPromises()

        expect(quickAddToInventory).toHaveBeenCalledTimes(1)
        w.unmount()
    })

    it('Add opens the add dialog (which has its own food picker) when no food is filtered', async () => {
        const w = mountPage()
        await flushPromises()

        await pressAdd(w)
        await flushPromises()

        const dialog = w.findComponent({name: 'PantryBookingDialog'})
        expect(quickAddToInventory).not.toHaveBeenCalled()
        expect(dialog.props('modelValue')).toBe(true)
        expect(dialog.props('bookingMode')).toBe('add')
        w.unmount()
    })

    it('reloads the list after the add dialog saves', async () => {
        const w = mountPage()
        await flushPromises()
        await pressAdd(w)
        tableLoad.mockClear()

        w.findComponent({name: 'PantryBookingDialog'}).vm.$emit('update')
        await flushPromises()

        expect(tableLoad).toHaveBeenCalledTimes(1)
        expect(tableLoad).toHaveBeenCalledTimes(1)
        w.unmount()
    })
})

describe('PantryPage — compact header on a phone', () => {
    // Vuetify counts anything under 1145px as mobile in these tests; 1400 is desktop
    const originalWidth = window.innerWidth
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })
    afterEach(() => {
        window.innerWidth = originalWidth
    })

    // the help is the info panel every list has (open until closed, as on the lists), and there is no subtitle
    it.each([1400, 600])('has the help in the info panel, which the info button closes (width %s)', async width => {
        window.innerWidth = width
        const w = mountPage()
        await flushPromises()
        expect(w.get('[data-test="page-description"]').text()).toContain('PantryHelp')

        await w.get('[data-test="description-toggle"]').trigger('click')

        expect(w.find('[data-test="page-description"]').exists()).toBe(false)
        expect(w.text()).not.toContain('PantryHelp')
        w.unmount()
    })

    // the head is the same everywhere: one + whose menu has Add and the tasks done here, then under a divider Inventory Booking; the other related pages are links in the info panel
    it.each([1400, 600])('has one + with Add, Stock up, Use up and under a divider Inventory Booking, and the other related pages in the info panel (width %s)', async width => {
        window.innerWidth = width
        const w = mountPage()
        await flushPromises()

        expect(w.find('[data-test="header-action-stock"]').exists()).toBe(false)
        expect(w.find('[data-test="pantry-header-actions"]').exists()).toBe(false)
        expect(w.find('[data-test="page-more"]').exists()).toBe(false)

        await w.get('[data-test="page-create"]').trigger('click')
        await flushPromises()
        const items = w.findAllComponents(VListItem)
        expect(items.map(item => item.props('title'))).toEqual(['Add', 'StockUp', 'UseUp', 'InventoryBooking'])
        expect(items[3].props('to')).toEqual({name: 'InventoryBookingPage'})
        expect(w.findAllComponents({name: 'VDivider'}).length).toBe(1)

        // (no router in the test: the links are plain router-link elements)
        expect(w.get('[data-test="pantry-description"]').findAll('router-link').map(l => l.text())).toEqual(['History', 'InventoryLocation'])
        w.unmount()
    })
})

describe('PantryPage — the toolbar and the table share location and sort', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    const bar = (w: any) => w.findComponent({name: 'PantryFilterBar'})
    const table = (w: any) => w.findComponent({name: 'InventoryEntryTable'})

    it('filters the table by the location chosen in the toolbar', async () => {
        const w = mountPage()
        await flushPromises()

        bar(w).vm.$emit('update:inventoryLocation', {id: 4, name: 'Fridge'})
        await flushPromises()

        expect(table(w).props('inventoryLocation')).toEqual({id: 4, name: 'Fridge'})
        expect(bar(w).props('inventoryLocation')).toEqual({id: 4, name: 'Fridge'})
        w.unmount()
    })

    it('keeps the phone sort icon and the column titles on one sort', async () => {
        const w = mountPage()
        await flushPromises()

        bar(w).vm.$emit('update:sortField', 'amount')
        bar(w).vm.$emit('update:sortDescending', true)
        await flushPromises()

        expect(table(w).props('sortField')).toBe('amount')
        expect(table(w).props('sortDescending')).toBe(true)

        // and the other way: a column title clicked in the table reaches the toolbar's icon
        table(w).vm.$emit('update:sortField', 'name')
        await flushPromises()
        expect(bar(w).props('sortField')).toBe('name')
        w.unmount()
    })
})

describe('PantryPage paging', () => {
    it('pages the entries from the footer of the page', async () => {
        setActivePinia(createPinia())
        const w = mountPage()
        useUserPreferenceStore().deviceSettings.general_pageSizes = {Pantry: 10}
        await flushPromises()
        const table = w.findComponent({name: 'InventoryEntryTable'})
        table.vm.$emit('update:itemCount', 25)
        await flushPromises()
        expect(w.find('.chrome-bar--bottom [data-test="page-range"]').text()).toBe('1-10 / 25')

        await w.get('[data-test="page-next"]').trigger('click')

        expect(table.props('page')).toBe(2)
        w.unmount()
    })
})
