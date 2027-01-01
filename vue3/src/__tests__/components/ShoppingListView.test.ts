/**
 * Opening the meal-plan-scoped Shopping List tab (MealPlanEditor -> ShoppingListView with
 * a mealPlanId prop) triggered a full, unfiltered load of every shopping list entry in the
 * household instead of just the entries for that one meal plan - onMounted() called
 * useShoppingStore().refreshFromAPI() with no arguments even though the API (and the store
 * function itself) already support scoping the request via a mealplan filter.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {VTabs} from 'vuetify/components'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

vi.mock('@/openapi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/openapi')>()
    return {
        ...actual,
        ApiApi: class {constructor() { return apiMock }},
    }
})

vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {
        ...(await importOriginal<typeof import('@vueuse/core')>()),
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
    onBeforeRouteLeave: () => {},
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

import ShoppingListView from '@/components/display/ShoppingListView.vue'
import SelectionBar from '@/components/common/SelectionBar.vue'
import ShoppingUndoButton from '@/components/display/ShoppingUndoButton.vue'
import PageHeaderActions from '@/components/common/PageHeaderActions.vue'
import TabSwitchMenu from '@/components/display/TabSwitchMenu.vue'
import ListToolbar from '@/components/model_list/ListToolbar.vue'
import ModelListFilterChips from '@/components/model_list/ModelListFilterChips.vue'
import TabbedDrawer from '@/components/common/TabbedDrawer.vue'
import {useShoppingStore} from '@/stores/ShoppingStore'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

const confirmResult = {value: true}
const stockUpOpen = vi.fn()
const confirmOpen = vi.fn(async () => confirmResult.value)

function mountView(props: Record<string, any> = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)

    // avoid the auto-sync setTimeout loop scheduling with a NaN delay from an empty userSettings default
    useUserPreferenceStore().userSettings.shoppingAutoSync = 0
    // the info panel open (the default) takes the head out of the pinned bar; these tests are about the bar
    useUserPreferenceStore().deviceSettings.general_showModelListDescription = false

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ShoppingListView, {
        props,
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ModelSelect: {template: '<div class="stub-model-select"/>'},
                ShoppingLineItem: {template: '<div class="stub-shopping-line-item"/>'},
                NumberScalerDialog: {template: '<div class="stub-number-scaler"/>'},
                SupermarketEditor: {template: '<div class="stub-supermarket-editor"/>'},
                ShoppingListEntryInput: {template: '<div class="stub-shopping-list-entry-input"/>'},
                ModelEditDialog: {template: '<div class="stub-model-edit-dialog"/>'},
                ShoppingExportDialog: {props: ['modelValue'], template: '<div class="stub-shopping-export-dialog" :data-open="String(!!modelValue)"/>'},
                StockUpDialog: {template: '<div class="stub-stock-up-dialog"/>', setup(_: any, {expose}: any) {
                    expose({open: stockUpOpen})
                    return {}
                }},
                MealPlanShoppingDialog: {props: ['modelValue'], template: '<div class="stub-mealplan-shopping" :data-open="String(!!modelValue)"/>'},
                AddToShoppingDialog: {template: '<div class="stub-add-to-shopping-dialog"/>'},
                ShoppingListSelectChip: {template: '<div class="stub-shopping-list-select-chip"/>'},
                CategorySelectChip: {template: '<div class="stub-category-select-chip"/>'},
                // answers the Ignore confirmation with whatever the test sets
                ActionConfirmDialog: {
                    template: '<div class="stub-action-confirm"/>',
                    setup(_: any, {expose}: any) {
                        expose({open: confirmOpen})
                        return {}
                    },
                },
                // the real chips look up the label of a model-select filter through the generic model API
                ModelListFilterChips: {props: ['filterDefs', 'activeFilterCount'], template: '<div class="stub-filter-chips"/>'},
                // the real drawer is a v-navigation-drawer, which needs the app's v-layout around it
                TabbedDrawer: {
                    props: ['modelValue', 'activeTab', 'tabs', 'pinnable', 'pinned'],
                    template: '<div class="stub-tabbed-drawer"><slot name="filters"/><slot name="settings"/></div>',
                },
            },
        },
    })
}

describe('ShoppingListView', () => {
    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: [], timestamp: new Date()})
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: []})
        ;(apiMock as any).apiSupermarketList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: []})
        ;(apiMock as any).apiShoppingListList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: []})
    })

    // The loop re-schedules itself forever (every second while auto sync is off) and was only stopped by leaving the route, so a list
    // that was merely unmounted - the meal plan's Shopping tab when its dialog closes, or a test - kept polling, and in the tests a
    // timer firing after the environment was torn down failed the run with "window is not defined".
    // The listener that pauses background sync while the tab is hidden was added on every mount and never removed, so each time the
    // list was opened another one stayed on the window for good.
    describe('the listener that pauses sync while the tab is hidden', () => {
        const listenersFor = (spy: any) => spy.mock.calls.filter((c: any[]) => c[0] === 'visibilitychange').map((c: any[]) => c[1])

        it('is removed when the list is unmounted', async () => {
            const add = vi.spyOn(window, 'addEventListener')
            const remove = vi.spyOn(window, 'removeEventListener')
            try {
                const w = mountView()
                await flushPromises()
                w.unmount()

                const added = listenersFor(add)
                expect(added).toHaveLength(1)
                expect(listenersFor(remove)).toEqual(added)
            } finally {
                add.mockRestore()
                remove.mockRestore()
            }
        })

        it('still pauses sync while the tab is hidden and resumes it when it is visible', async () => {
            const w = mountView()
            await flushPromises()
            const setVisibility = (state: string) => {
                Object.defineProperty(document, 'visibilityState', {value: state, configurable: true})
                window.dispatchEvent(new Event('visibilitychange'))
            }

            try {
                setVisibility('hidden')
                expect(useShoppingStore().autoSyncHasFocus).toBe(false)
                setVisibility('visible')
                expect(useShoppingStore().autoSyncHasFocus).toBe(true)
            } finally {
                delete (document as any).visibilityState
                w.unmount()
            }
        })
    })

    describe('empty list, refresh and retry', () => {
        const emptyState = (w: any) => w.find('[data-test="shopping-empty"]')

        it('says the list is empty once it has loaded with nothing in it', async () => {
            const w = mountView()
            expect(emptyState(w).exists()).toBe(false)
            await flushPromises()

            expect(emptyState(w).exists()).toBe(true)
            w.unmount()
        })

        const answerWith = (...results: any[]) => {
            ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: results.length, next: null, results, timestamp: new Date()})
        }
        const entry = (over: Record<string, any>) => ({id: 1, amount: 1, checked: false, food: {id: 1, name: 'Milk'}, createdBy: {id: 1, displayName: 'a'}, shoppingLists: [], ...over})

        it('does not call the list empty when its entries are only hidden', async () => {
            answerWith(entry({delayUntil: new Date(Date.now() + 3600_000)}))
            const w = mountView()
            await flushPromises()

            expect(emptyState(w).exists()).toBe(false)
            w.unmount()
        })

        it('says the list is empty when everything on it is ticked off', async () => {
            answerWith(entry({checked: true}))
            const w = mountView()
            await flushPromises()

            expect(emptyState(w).exists()).toBe(true)
            w.unmount()
        })

        it('does not call the list empty when reloading it failed', async () => {
            const w = mountView()
            await flushPromises()
            ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockRejectedValue(new Error('offline'))

            useShoppingStore().refreshFromAPI()
            await flushPromises()

            expect(emptyState(w).exists()).toBe(false)
            w.unmount()
        })

        it('reloads the list from its Refresh menu item', async () => {
            const w = mountView()
            await flushPromises()
            const list = (apiMock as any).apiShoppingListEntryList
            list.mockClear()

            const menu = w.findComponent(PageHeaderActions).props('menu') as any[]
            menu.find(i => i.key === 'refresh').action()
            await flushPromises()

            expect(list.mock.calls).toEqual([[{pageSize: 50, page: 1}]])
            w.unmount()
        })

        it('offers Retry where the sync has failed, which sends the queue at once', async () => {
            const send = vi.fn().mockResolvedValue({timestamp: new Date()})
            ;(apiMock as any).apiShoppingListEntryBulkCreate = send
            const w = mountView()
            await flushPromises()
            useShoppingStore().itemCheckSyncQueue = [{ids: [1], checked: true, status: 'waiting_failed_before'}] as any
            await flushPromises()

            vi.useFakeTimers()
            try {
                await w.find('[data-test="shopping-sync-retry"]').trigger('click')
                await vi.advanceTimersByTimeAsync(0)

                expect(send).toHaveBeenCalledTimes(1)
            } finally {
                vi.useRealTimers()
                w.unmount()
            }
        })
    })

    it('stops its auto sync loop when it is unmounted, so no timer outlives it', async () => {
        const pending: Array<() => void> = []
        const realSetTimeout = window.setTimeout.bind(window)
        // auto sync is off in these tests, so the loop checks again every second; keep those timers instead of running them
        const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((callback: () => void, ms?: number, ...args: unknown[]) => {
            if (ms === 1000) {
                pending.push(callback)
                return 1
            }
            return realSetTimeout(callback, ms, ...args)
        }) as any)

        try {
            const w = mountView()
            await flushPromises()
            expect(pending).toHaveLength(1)

            w.unmount()
            pending[0]()

            expect(pending, 'the loop scheduled another timer after the list was gone').toHaveLength(1)
        } finally {
            spy.mockRestore()
        }
    })

    it('scopes the initial entry load to the given meal plan instead of fetching the whole shopping list', async () => {
        const w = mountView({mealPlanId: 42})
        await flushPromises()

        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledWith(expect.objectContaining({mealplan: 42}))

        w.unmount()
    })

    it('loads the full, unscoped list when no meal plan id is given', async () => {
        const w = mountView({})
        await flushPromises()

        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledWith(expect.not.objectContaining({mealplan: expect.anything()}))

        w.unmount()
    })

    // The batch actions live in the shared SelectionBar (same bar as the model lists and the pantry),
    // not in a bespoke banner, so more actions can be added without crowding it.
    describe('select mode', () => {
        // Vuetify counts anything under 1280px as mobile, which moves the actions into a closed menu.
        const originalWidth = window.innerWidth
        beforeEach(() => {
            window.innerWidth = 1400
        })
        afterEach(() => {
            window.innerWidth = originalWidth
        })

        it('shows the shared SelectionBar with the batch chips only while select mode is on', async () => {
            const w = mountView({})
            await flushPromises()
            expect(w.findComponent(SelectionBar).exists()).toBe(false)

            ;(w.vm as any).selectEnabled = true
            await flushPromises()

            const bar = w.findComponent(SelectionBar)
            expect(bar.exists()).toBe(true)
            expect(bar.find('.stub-shopping-list-select-chip').exists()).toBe(true)
            expect(bar.find('.stub-category-select-chip').exists()).toBe(true)

            w.unmount()
        })

        it('on a phone the List and Category choices are rows of the Actions menu, not chips', async () => {
            window.innerWidth = 500
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            await flushPromises()

            const actions = w.findComponent(SelectionBar).findAll('button').find(b => b.text().includes('Actions'))
            await actions!.trigger('click')
            await flushPromises()

            const rows = document.body.querySelectorAll('.stub-shopping-list-select-chip[row], .stub-category-select-chip[row]')
            expect(rows.length).toBe(2)

            w.unmount()
        })

        it('closing the bar leaves select mode and clears the selection', async () => {
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            ;(w.vm as any).selectedLines = [{food: {id: 1}, entries: new Map()}]
            await flushPromises()

            w.findComponent(SelectionBar).vm.$emit('close')
            await flushPromises()

            expect((w.vm as any).selectEnabled).toBe(false)
            expect((w.vm as any).selectedLines).toEqual([])

            w.unmount()
        })

        it('Select none clears the selection but stays in select mode', async () => {
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            ;(w.vm as any).selectedLines = [{food: {id: 1}, entries: new Map()}]
            await flushPromises()

            w.findComponent(SelectionBar).vm.$emit('select-none')
            await flushPromises()

            expect((w.vm as any).selectEnabled).toBe(true)
            expect((w.vm as any).selectedLines).toEqual([])

            w.unmount()
        })

        it('shows how many items are selected in the bar', async () => {
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            ;(w.vm as any).selectedLines = [{food: {id: 1}, entries: new Map()}, {food: {id: 2}, entries: new Map()}]
            await flushPromises()

            expect(w.findComponent(SelectionBar).props('selectedCount')).toBe(2)
            expect(w.findComponent(SelectionBar).text()).toContain('Select (2)')

            w.unmount()
        })
    })

    // The controls row is the shared ListToolbar (same Select toggle as the recipe search, the model
    // lists and the pantry) instead of a row of icon-only chip-group buttons.
    describe('toolbar', () => {
        const originalWidth = window.innerWidth
        beforeEach(() => {
            window.innerWidth = 1400
        })
        afterEach(() => {
            window.innerWidth = originalWidth
        })

        it('uses the shared ListToolbar with a Select toggle, not the icon-only select buttons', async () => {
            const w = mountView({})
            await flushPromises()

            const toolbar = w.findComponent(ListToolbar)
            expect(toolbar.exists()).toBe(true)
            expect(toolbar.props('hasMultiSelect')).toBe(true)
            expect(toolbar.props('disableSearch')).toBe(false)
            expect(w.find('.fa-list-check').exists()).toBe(false)
            // the toggle itself, pressed, starts select mode
            await toolbar.get('button[title="Select"]').trigger('click')
            await flushPromises()
            expect(w.findComponent(SelectionBar).exists()).toBe(true)

            w.unmount()
        })

        it('toggling Select in the toolbar enters and leaves select mode and clears the selection', async () => {
            const w = mountView({})
            await flushPromises()
            const toolbar = w.findComponent(ListToolbar)
            toolbar.vm.$emit('toggle-select')
            await flushPromises()
            expect((w.vm as any).selectEnabled).toBe(true)
            expect(toolbar.props('selectMode')).toBe(true)

            ;(w.vm as any).selectedLines = [{food: {id: 1}, entries: new Map()}]
            toolbar.vm.$emit('toggle-select')
            await flushPromises()
            expect((w.vm as any).selectEnabled).toBe(false)
            expect((w.vm as any).selectedLines).toEqual([])

            w.unmount()
        })

        // Undo is in the title row, with the page's other actions, where a wrong tap in the shop is corrected in one tap. The select bar
        // replaces the head in select mode and the meal plan dialog has no head, so Undo is there too.
        it('puts Undo in the title row next to the info and menu buttons, not in the tabs or the search toolbar', async () => {
            const w = mountView({})
            await flushPromises()

            expect(w.findComponent(ListToolbar).find('[data-test="shopping-undo"]').exists()).toBe(false)
            expect(w.find('.v-tabs').find('[data-test="shopping-undo"]').exists()).toBe(false)
            expect(w.findComponent(PageHeaderActions).find('[data-test="shopping-undo"]').exists()).toBe(true)

            w.unmount()
        })

        it('has a menu with Stock up and Select, and no Stock up button of its own', async () => {
            const w = mountView({})
            await flushPromises()

            const menu = w.findComponent(PageHeaderActions).props('menu') as any[]
            expect(menu.map(i => i.key)).toEqual(expect.arrayContaining(['stockup', 'select', 'export']))
            expect(w.find('.v-tabs').text()).not.toContain('Stock')
            expect(w.findComponent(PageHeaderActions).props('create')).toBeFalsy()

            const run = async (key: string) => {
                menu.find((m: any) => m.key === key).action()
                await flushPromises()
            }
            stockUpOpen.mockClear()
            await run('stockup')
            expect(stockUpOpen).toHaveBeenCalledTimes(1)
            expect(w.get('.stub-shopping-export-dialog').attributes('data-open')).toBe('false')
            await run('export')
            expect(w.get('.stub-shopping-export-dialog').attributes('data-open')).toBe('true')
            await run('select')
            expect(w.findComponent(SelectionBar).exists()).toBe(true)

            w.unmount()
        })

        it('has a menu item that opens the meal plan shopping dialog', async () => {
            const w = mountView({})
            await flushPromises()
            expect(w.get('.stub-mealplan-shopping').attributes('data-open')).toBe('false')

            const menu = w.findComponent(PageHeaderActions).props('menu') as any[]
            const entry = menu.find(m => m['key'] === 'mealplan')
            expect(entry).toBeDefined()
            entry.action()
            await flushPromises()

            expect(w.get('.stub-mealplan-shopping').attributes('data-open')).toBe('true')
            w.unmount()
        })

        it('keeps Undo reachable in select mode, in the select bar', async () => {
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            await flushPromises()

            expect(w.findComponent(SelectionBar).find('[data-test="shopping-undo"]').exists()).toBe(true)
            expect(w.findComponent(ListToolbar).find('[data-test="shopping-undo"]').exists()).toBe(false)

            w.unmount()
        })

        it('the meal plan list has no tab bar, so Undo gets a row of its own, still outside the search toolbar', async () => {
            const w = mountView({mealPlanId: 42})
            await flushPromises()

            expect(w.find('.v-tabs').exists()).toBe(false)
            expect(w.findComponent(ShoppingUndoButton).exists()).toBe(true)
            expect(w.findComponent(ListToolbar).find('[data-test="shopping-undo"]').exists()).toBe(false)

            w.unmount()
        })

        // The tabs are the two views. Which list you are looking at (the supermarket and the lists) is chosen in two pickers above the search.
        // Which supermarket and which lists you are looking at is chosen on two tabs, each with a dropdown: the tab itself opens the editor
        // of what is chosen, the arrow chooses.
        it('has a tab each for the supermarket and the shopping lists, named after what is chosen', async () => {
            const w = mountView({})
            await flushPromises()
            const settings = useUserPreferenceStore().deviceSettings
            useShoppingStore().shoppingLists = [{id: 5, name: 'Weekly'}, {id: 6, name: 'Party'}] as any

            expect(w.find('[data-test="tab-supermarket"]').text()).toContain('Supermarket')
            expect(w.find('[data-test="tab-lists"]').text()).toBe('List')

            settings.shopping_selected_supermarket = {id: 3, name: 'Marianos', categoryToSupermarket: []} as any
            settings.shopping_selected_shopping_lists = [5]
            await flushPromises()

            expect(w.find('[data-test="tab-supermarket"]').text()).toContain('Marianos')
            expect(w.find('[data-test="tab-lists"]').text()).toContain('Weekly')

            settings.shopping_selected_shopping_lists = [-1]
            await flushPromises()
            expect(w.find('[data-test="tab-lists"]').text()).toBe('None')
            expect(w.findAllComponents(TabSwitchMenu)[1].props('noneId')).toBe(-1)
            w.unmount()
        })

        it('chooses the supermarket and the lists from the arrows on the tabs, which change the filters', async () => {
            const w = mountView({})
            await flushPromises()
            const store = useShoppingStore()
            store.supermarkets = [{id: 3, name: 'Marianos'}, {id: 4, name: 'Jewel'}] as any
            store.shoppingLists = [{id: 5, name: 'Weekly'}, {id: 6, name: 'Party'}] as any
            await flushPromises()

            const [supermarket, lists] = w.findAllComponents(TabSwitchMenu)
            expect(supermarket.props('items').map((i: any) => i.name)).toEqual(['Marianos', 'Jewel'])
            expect(supermarket.props('multiple')).toBeFalsy()
            expect(lists.props('items').map((i: any) => i.name)).toEqual(['Weekly', 'Party'])
            expect(lists.props('multiple')).toBe(true)

            const setFilter = vi.spyOn((w.vm as any).shoppingFilters, 'setFilter').mockImplementation(() => {})
            supermarket.vm.$emit('select', [4])
            expect(setFilter).toHaveBeenCalledWith('supermarket', '4')
            supermarket.vm.$emit('select', [])
            expect(setFilter).toHaveBeenCalledWith('supermarket', undefined)
            lists.vm.$emit('select', [5, 6])
            expect(setFilter).toHaveBeenCalledWith('lists', [5, 6])

            w.unmount()
        })

        it('opens the supermarket editor from the supermarket tab and the shopping lists from the lists tab', async () => {
            const w = mountView({})
            await flushPromises()
            useShoppingStore().shoppingLists = [{id: 5, name: 'Weekly'}, {id: 6, name: 'Party'}] as any

            ;(w.vm as any).currentTab = 'selected_supermarket'
            await flushPromises()
            expect(w.find('.stub-supermarket-editor').exists()).toBe(true)

            ;(w.vm as any).currentTab = 'shopping_lists'
            await flushPromises()
            expect(w.findAll('[data-test="edit-shopping-list"]').length).toBe(2)
            expect(w.find('[data-test="create-shopping-list"]').exists()).toBe(true)
            w.unmount()
        })

        it('has no row of pickers above the search', async () => {
            const w = mountView({})
            await flushPromises()
            // the only two choosers are the ones on the tabs, none in or above the search
            expect(w.findAllComponents(TabSwitchMenu)).toHaveLength(2)
            expect(w.findComponent(VTabs).findAllComponents(TabSwitchMenu)).toHaveLength(2)
            expect(w.findComponent(ListToolbar).findAllComponents(TabSwitchMenu)).toHaveLength(0)
            w.unmount()
        })

        it('has no supermarket or shopping list filters in the panel: they are the pickers', async () => {
            const w = mountView({})
            await flushPromises()

            expect((w.vm as any).shoppingFilters.filterDefs.value.map((d: any) => d.key)).not.toEqual(expect.arrayContaining(['supermarket']))
            expect((w.vm as any).shoppingFilters.filterDefs.value.map((d: any) => d.key).filter((k: string) => ['supermarket', 'lists'].includes(k))).toEqual([])
            expect(w.findComponent(ListToolbar).find('.stub-shopping-list-select-chip').exists()).toBe(false)

            w.unmount()
        })
    })

    // Search over the items, the filter drawer and chips, and the settings tab: the same controls the other
    // list pages have. The view filters the already-loaded, grouped list on the client.
    describe('search and filters', () => {
        const originalWidth = window.innerWidth
        beforeEach(() => {
            window.innerWidth = 1400
        })
        afterEach(() => {
            window.innerWidth = originalWidth
        })

        function category(name: string, foods: {id: number, name: string}[]) {
            return {name, foods: new Map(foods.map(f => [f.id, {food: {id: f.id, name: f.name}, entries: new Map()}]))}
        }

        async function mountWithList(props: Record<string, any> = {}) {
            const w = mountView(props)
            await flushPromises()
            const store = useShoppingStore()
            store.initialized = true
            store.supermarketCategories = [{id: 3, name: 'Dairy'}, {id: 4, name: 'Produce'}] as any
            const grouped = [
                category('Produce', [{id: 1, name: 'apple'}, {id: 2, name: 'banana'}]),
                category('Dairy', [{id: 3, name: 'milk'}]),
            ] as any
            store.entriesByGroup = grouped
            store.entriesByGroupMealPlan = grouped
            await flushPromises()
            return w
        }

        it('shows every item when nothing is searched or filtered', async () => {
            const w = await mountWithList()
            expect(w.findAll('.stub-shopping-line-item').length).toBe(3)
            w.unmount()
        })

        it('searching filters the items by name and drops categories left empty', async () => {
            const w = await mountWithList()

            w.findComponent(ListToolbar).vm.$emit('update:query', 'APP')
            await flushPromises()

            expect(w.findAll('.stub-shopping-line-item').length).toBe(1)
            expect(w.text()).toContain('Produce')
            expect(w.text()).not.toContain('Dairy')
            w.unmount()
        })

        it('the category filter shows only that category', async () => {
            const w = await mountWithList()

            ;(w.vm as any).shoppingFilters.setFilter('category', '3')
            await flushPromises()

            expect(w.findAll('.stub-shopping-line-item').length).toBe(1)
            expect(w.text()).toContain('Dairy')
            expect(w.text()).not.toContain('Produce')
            w.unmount()
        })

        it('select all only selects the items that are showing', async () => {
            const w = await mountWithList()
            w.findComponent(ListToolbar).vm.$emit('update:query', 'milk')
            await flushPromises()

            ;(w.vm as any).selectAll()

            expect((w.vm as any).selectedLines.map((l: any) => l.food.name)).toEqual(['milk'])
            w.unmount()
        })

        const selectedNames = (w: any) => w.vm.selectedLines.map((l: any) => l.food.name).sort()

        it('select all after a partial selection selects every item once', async () => {
            const w = await mountWithList()
            const vm = w.vm as any
            vm.selectEnabled = true
            vm.selectedLines = [Array.from(useShoppingStore().entriesByGroup[0].foods.values())[0]]

            vm.selectAll()
            vm.selectAll()

            expect(selectedNames(w)).toEqual(['apple', 'banana', 'milk'])
            expect(vm.isAllSelected()).toBe(true)
            w.unmount()
        })

        it('select all on a category twice selects its items once and keeps the others selected', async () => {
            const w = await mountWithList()
            const vm = w.vm as any
            const [produce, dairy] = useShoppingStore().entriesByGroup
            vm.selectAll(dairy)

            vm.selectAll(produce)
            vm.selectAll(produce)

            expect(selectedNames(w)).toEqual(['apple', 'banana', 'milk'])
            expect(vm.isAllSelected(produce)).toBe(true)
            w.unmount()
        })

        // grouped by recipe or by who added it, one food has a line in each group, each with its own entries
        it('select all keeps both lines of a food that is in two groups', async () => {
            const w = await mountWithList()
            const vm = w.vm as any
            const group = (name: string, entryId: number) => ({name, foods: new Map([[1, {food: {id: 1, name: 'apple'}, entries: new Map([[entryId, {id: entryId}]])}]])})
            useShoppingStore().entriesByGroup = [group('Pie', 10), group('Salad', 11)] as any

            vm.selectAll()
            vm.selectAll()

            expect(vm.selectedLines.flatMap((l: any) => Array.from(l.entries.keys()))).toEqual([10, 11])
            w.unmount()
        })

        it('offers Filters and Settings in a drawer on the main list, with active filters as chips', async () => {
            const w = await mountWithList()
            const toolbar = w.findComponent(ListToolbar)
            expect(toolbar.props('hasFilters')).toBe(true)
            expect(toolbar.props('disableSearch')).toBe(false)
            expect(w.findComponent(TabbedDrawer).props('tabs').map((t: any) => t.key)).toEqual(['filters', 'settings'])
            expect(w.findComponent(ModelListFilterChips).exists()).toBe(false)

            toolbar.vm.$emit('open-filters')
            await flushPromises()
            expect(w.findComponent(TabbedDrawer).props('modelValue')).toBe(true)

            ;(w.vm as any).shoppingFilters.setFilter('delayed', '1')
            await flushPromises()
            expect(w.findComponent(ModelListFilterChips).exists()).toBe(true)
            w.unmount()
        })


        // the top row is the page's head: a band across the screen like every other page's, outside the page column
        it('has the top bar and the select bar across the screen, like every page head', async () => {
            const w = await mountWithList()
            // the bar spans the screen; only its content is in the page's container (PageColumn), so it lines up with the page
            const barOf = (el: Element) => el.closest('.chrome-bar')!
            expect(barOf(w.find('.v-tabs').element).parentElement!.closest('.v-container')).toBeNull()
            expect(barOf(w.find('.v-tabs').element).classList).toContain('chrome-bar--top')

            ;(w.vm as any).selectEnabled = true
            await flushPromises()
            expect(barOf(w.findComponent(SelectionBar).element).parentElement!.closest('.v-container')).toBeNull()
            expect(barOf(w.findComponent(SelectionBar).element).classList).toContain('chrome-bar--top')
            w.unmount()
        })

        // On a phone the top bar (tabs, Undo, Stock up) can be wider than the screen. Like every sideways row it says so by
        // fading at the edge with more to show, not with an arrow button of its own.
        it('has no arrow icons of its own on the top bar: the overflow shows as a fade', async () => {
            const w = await mountWithList()
            const tabs = w.findComponent(VTabs)
            expect(tabs.props('nextIcon')).not.toBe('fa-solid fa-chevron-right')
            expect(tabs.props('prevIcon')).not.toBe('fa-solid fa-chevron-left')
            // the slide group says which side has more (that draws the fade), and no chevron is drawn as an icon of the bar
            expect(tabs.props('showArrows')).toBe(true)
            expect(w.get('.chrome-bar--top .v-tabs').classes()).toContain('tab-strip')
            expect(w.get('.chrome-bar--top .v-tabs').findAll('.fa-chevron-right, .fa-chevron-left')).toHaveLength(0)
            w.unmount()
        })

        // The search field can be hidden per device (a setting in the Settings tab); a search typed before it is
        // hidden must not go on filtering the list unseen.
        it('hides the search field with a per-device setting, and clears a search typed before', async () => {
            const w = await mountWithList()
            expect(w.findComponent(ListToolbar).props('disableSearch')).toBe(false)
            w.findComponent(ListToolbar).vm.$emit('update:query', 'milk')
            await flushPromises()
            expect(w.findAll('.stub-shopping-line-item').length).toBe(1)

            ;(useUserPreferenceStore().deviceSettings as any).shopping_show_search = false
            await flushPromises()

            expect(w.findComponent(ListToolbar).props('disableSearch')).toBe(true)
            // (a device setting change rebuilds the grouped list from the store, which this test seeded by hand)
            expect((w.vm as any).query).toBe('')
            w.unmount()
        })

        it('shows the search field unless the setting is explicitly off (devices that never had the setting)', async () => {
            const w = await mountWithList()
            ;(useUserPreferenceStore().deviceSettings as any).shopping_show_search = undefined
            await flushPromises()

            expect(w.findComponent(ListToolbar).props('disableSearch')).toBe(false)
            w.unmount()
        })

        it('the Settings tab has a switch for showing the search field', async () => {
            const w = await mountWithList()
            expect(w.text()).toContain('ShowSearchField')
            const field = w.findAllComponents({name: 'VSwitch'}).find(s => s.props('label') === 'ShowSearchField')!
            await field.get('input').setValue(true)
            await field.get('input').setValue(false)
            await flushPromises()
            expect(useUserPreferenceStore().deviceSettings.shopping_show_search).toBe(false)
            expect(w.findComponent(ListToolbar).props('disableSearch')).toBe(true)
            w.unmount()
        })

        // Information and the shopping lists are collapsible sections (the lists start collapsed), in the order
        // Information, Shopping list, Export.
        // the shopping lists are edited on the lists tab, not here any more
        it('the Settings tab has a collapsible Information section above Export, and no shopping lists', async () => {
            const w = await mountWithList()
            useShoppingStore().shoppingLists = [{id: 5, name: 'Weekly'}] as any
            await flushPromises()

            const parts = w.findAll('.collapsible-header, [data-test="export-shopping"]')
                .filter(el => el.attributes('data-test') === 'export-shopping' || ['Information', 'Shopping_list'].includes(el.text()))
            expect(parts.map(el => el.attributes('data-test') ?? el.text())).toEqual(['Information', 'export-shopping'])

            expect(parts[0].attributes('aria-expanded')).toBe('true')
            w.unmount()
        })

        // (they are the account's, not this device's: in a section of their own, below the display settings, above Information)
        it('the Settings tab has the account settings of the shopping list, in a section called Account', async () => {
            const w = await mountWithList()
            await flushPromises()

            const headers = w.findAll('.collapsible-header').map(el => el.text())
            expect(headers.indexOf('Account')).toBeGreaterThan(-1)
            expect(headers.indexOf('Account')).toBeLessThan(headers.indexOf('Information'))
            expect(w.find('[data-test="shopping-account-settings"]').exists()).toBe(true)
            w.unmount()
        })

        it('the filter and settings panel can be pinned, and the pin is remembered per device', async () => {
            const w = await mountWithList()
            const settings = useUserPreferenceStore().deviceSettings as any
            const drawer = () => w.findComponent(TabbedDrawer)
            expect(drawer().props('pinnable')).not.toBe(false)
            expect(drawer().props('pinned')).toBe(false)

            settings.shopping_settingsPinned = true
            await flushPromises()
            expect(drawer().props('pinned')).toBe(true)

            drawer().vm.$emit('update:pinned', false)
            await flushPromises()
            expect(settings.shopping_settingsPinned).toBe(false)
            w.unmount()
        })

        // Reset sits with the chips of what it resets, not in the toolbar
        it('Reset clears the search and the filters', async () => {
            const w = await mountWithList()
            w.findComponent(ListToolbar).vm.$emit('update:query', 'milk')
            ;(w.vm as any).shoppingFilters.setFilter('category', '3')
            await flushPromises()
            expect(w.findComponent('.stub-filter-chips').attributes('show-reset')).toBe('true')
            expect(w.findComponent(ListToolbar).text()).not.toContain('Reset')

            ;(w.findComponent('.stub-filter-chips') as any).vm.$emit('reset')
            await flushPromises()

            expect(w.findAll('.stub-shopping-line-item').length).toBe(3)
            expect(w.find('.stub-filter-chips').exists()).toBe(false)
            w.unmount()
        })

        // Reset is with the chips everywhere; the embedded list has no chips, and its search field clears itself
        it('has no Reset in the embedded meal plan list\'s toolbar either', async () => {
            const w = await mountWithList({mealPlanId: 42})
            w.findComponent(ListToolbar).vm.$emit('update:query', 'milk')
            await flushPromises()

            expect(w.findComponent(ListToolbar).text()).not.toContain('Reset')
            expect(w.find('.stub-filter-chips').exists()).toBe(false)
            // an emptied search shows every item again
            expect(w.findAll('.stub-shopping-line-item').length).toBe(1)
            w.findComponent(ListToolbar).vm.$emit('update:query', '')
            await flushPromises()
            expect(w.findAll('.stub-shopping-line-item').length).toBe(3)
            w.unmount()
        })

        // the tabs and, on the shopping tab, the toolbar are one bar that follows the scroll; the embedded meal plan list has no head
        it('has the tabs and the toolbar in one bar on the page', async () => {
            const w = await mountWithList()
            const bar = w.get('.chrome-bar--top')

            expect(bar.find('.v-tabs').exists()).toBe(true)
            expect(bar.findComponent(ListToolbar).exists()).toBe(true)
            expect(w.findAll('.chrome-bar--top')).toHaveLength(1)
            w.unmount()
        })

        it('has no head bar in the meal plan list, which has its own toolbar', async () => {
            const w = await mountWithList({mealPlanId: 42})

            expect(w.find('.chrome-bar--top').exists()).toBe(false)
            expect(w.findComponent(ListToolbar).exists()).toBe(true)
            w.unmount()
        })

        it('the meal plan list keeps search but has no filter drawer', async () => {
            const w = await mountWithList({mealPlanId: 42})
            const toolbar = w.findComponent(ListToolbar)

            expect(toolbar.props('disableSearch')).toBe(false)
            expect(toolbar.props('hasFilters')).toBe(false)
            expect(w.findComponent(TabbedDrawer).exists()).toBe(false)
            w.unmount()
        })
    })

    // Batch actions on the selected foods, in the shared SelectionBar. Every action works on all entries of
    // the selected foods.
    describe('batch actions', () => {
        const originalWidth = window.innerWidth
        beforeEach(() => {
            window.innerWidth = 1400
            confirmResult.value = true
            confirmOpen.mockClear()
        })
        afterEach(() => {
            window.innerWidth = originalWidth
        })

        const entryA = {id: 10, amount: 2, food: {id: 1}} as any
        const entryB = {id: 11, amount: 3, food: {id: 1}} as any
        const entryC = {id: 12, amount: 1, food: {id: 2}} as any

        function line(id: number, name: string, entries: any[], inInventory = 'False') {
            return {food: {id, name, inInventory}, entries: new Map(entries.map(e => [e.id, e]))}
        }

        async function selectApplesAndBananas(inventory: {apple?: string, banana?: string} = {}) {
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            ;(w.vm as any).selectedLines = [line(1, 'apple', [entryA, entryB], inventory.apple), line(2, 'banana', [entryC], inventory.banana)]
            await flushPromises()
            return w
        }

        const button = (w: any, key: string) => w.findComponent(SelectionBar).find(`[data-test="batch-${key}"]`)

        it('offers delay, double, halve, ignore and bought, disabled until something is selected', async () => {
            const w = mountView({})
            await flushPromises()
            ;(w.vm as any).selectEnabled = true
            await flushPromises()

            for (const key of ['delay', 'double', 'halve', 'ignore', 'bought']) {
                expect(button(w, key).exists()).toBe(true)
                expect(button(w, key).attributes('disabled')).toBeDefined()
            }

            ;(w.vm as any).selectedLines = [line(1, 'apple', [entryA])]
            await flushPromises()
            expect(button(w, 'delay').attributes('disabled')).toBeUndefined()
            w.unmount()
        })

        it('Delay postpones every entry of the selected foods, with undo', async () => {
            const w = await selectApplesAndBananas()
            const spy = vi.spyOn(useShoppingStore(), 'delayEntries').mockImplementation(() => {})

            await button(w, 'delay').trigger('click')

            expect(spy).toHaveBeenCalledWith([entryA, entryB, entryC], true, true)
            expect((w.vm as any).selectedLines).toEqual([])
            w.unmount()
        })

        it('Double and Halve scale every entry of the selected foods, with undo', async () => {
            const w = await selectApplesAndBananas()
            const spy = vi.spyOn(useShoppingStore(), 'scaleEntries').mockResolvedValue([] as any)

            await button(w, 'double').trigger('click')
            expect(spy).toHaveBeenLastCalledWith([entryA, entryB, entryC], 2, true)

            ;(w.vm as any).selectedLines = [line(2, 'banana', [entryC])]
            await flushPromises()
            await button(w, 'halve').trigger('click')
            expect(spy).toHaveBeenLastCalledWith([entryC], 0.5, true)
            w.unmount()
        })

        it('Ignore asks first, then ignores the foods; cancelling changes nothing', async () => {
            const w = await selectApplesAndBananas()
            const spy = vi.spyOn(useShoppingStore(), 'setFoodIgnoredState').mockImplementation(() => {})

            confirmResult.value = false
            await button(w, 'ignore').trigger('click')
            await flushPromises()
            expect(confirmOpen).toHaveBeenCalledTimes(1)
            expect(spy).not.toHaveBeenCalled()

            confirmResult.value = true
            await button(w, 'ignore').trigger('click')
            await flushPromises()
            expect(spy).toHaveBeenCalledWith([entryA, entryB, entryC], true, true)
            w.unmount()
        })

        it('Bought checks the entries off and puts foods that are not in the pantry there in one request', async () => {
            const w = await selectApplesAndBananas({banana: 'True'})
            const check = vi.spyOn(useShoppingStore(), 'setEntriesCheckedState').mockImplementation(() => {})
            ;(apiMock as any).apiInventoryEntryStockUpCreate = vi.fn().mockResolvedValue({})

            await button(w, 'bought').trigger('click')
            await flushPromises()

            expect(check).toHaveBeenCalledWith([entryA, entryB, entryC], true, true)
            expect((apiMock as any).apiInventoryEntryStockUpCreate).toHaveBeenCalledTimes(1)
            expect((apiMock as any).apiInventoryEntryStockUpCreate.mock.calls[0][0]).toStrictEqual({stockUp: {items: [{food: 1, unit: null, amount: 5}]}})
            w.unmount()
        })

        const gram = {id: 7, name: 'g'}
        const piece = {id: 8, name: 'pc'}
        const bought = (amount: number, unit: any = null, more: any = {}) => ({id: ++boughtId, amount, unit, checked: false, food: {id: 1}, ...more})
        let boughtId = 100

        async function itemsSentFor(lines: any[]) {
            const w = await selectApplesAndBananas()
            const send = vi.fn().mockResolvedValue({})
            ;(apiMock as any).apiInventoryEntryStockUpCreate = send
            ;(apiMock as any).apiShoppingListEntryBulkCreate = vi.fn().mockResolvedValue({timestamp: new Date()})
            ;(w.vm as any).selectedLines = lines
            await flushPromises()

            await button(w, 'bought').trigger('click')
            await flushPromises()

            w.unmount()
            return send.mock.calls[0][0].stockUp.items
        }

        it('Bought sends each unit of a food on its own, with the amounts of one unit added up', async () => {
            const items = await itemsSentFor([line(1, 'apple', [bought(200, gram), bought(2, piece), bought(300, gram)])])

            expect(items).toStrictEqual([{food: 1, unit: 7, amount: 500}, {food: 1, unit: 8, amount: 2}])
        })

        it('Bought counts in the history what went into the pantry, one for each unit of a food', async () => {
            await itemsSentFor([line(1, 'apple', [bought(200, gram), bought(2, piece)])])

            expect(useShoppingStore().undoStack.at(-1)!.count).toBe(2)
        })

        it('Bought reads an entry without an amount as the stock up dialog does: one of its unit, else the food\'s pack', async () => {
            const banana = line(2, 'banana', [bought(0)])
            Object.assign(banana.food, {shoppingAmount: 6, preferredShoppingUnit: piece})

            const items = await itemsSentFor([line(1, 'apple', [bought(0, gram)]), banana])

            expect(items).toStrictEqual([{food: 1, unit: 7, amount: 1}, {food: 2, unit: 8, amount: 6}])
        })

        it('Bought leaves out entries that were ticked off before, unless all of a food\'s entries were', async () => {
            const items = await itemsSentFor([
                line(1, 'apple', [bought(2, null, {checked: true}), bought(3)]),
                line(2, 'banana', [bought(4, null, {checked: true, completedAt: new Date(2027, 0, 1)}), bought(5, null, {checked: true, completedAt: new Date(2027, 0, 2)})]),
            ])

            expect(items).toStrictEqual([{food: 1, unit: null, amount: 3}, {food: 2, unit: null, amount: 9}])
        })

        it('Bought sends no more than the four decimals the pantry takes', async () => {
            const items = await itemsSentFor([line(1, 'apple', [bought(0.1), bought(0.2)])])

            expect(items).toStrictEqual([{food: 1, unit: null, amount: 0.3}])
        })

        it('Bought does not call the pantry when every selected food is already in it', async () => {
            const w = await selectApplesAndBananas({apple: 'True', banana: 'True'})
            vi.spyOn(useShoppingStore(), 'setEntriesCheckedState').mockImplementation(() => {})
            ;(apiMock as any).apiInventoryEntryStockUpCreate = vi.fn().mockResolvedValue({})

            await button(w, 'bought').trigger('click')
            await flushPromises()

            expect((apiMock as any).apiInventoryEntryStockUpCreate).not.toHaveBeenCalled()
            w.unmount()
        })

        it('the shopping list chip adds the chosen lists to the selection and can create a new list', async () => {
            const w = await selectApplesAndBananas()
            const spy = vi.spyOn(useShoppingStore(), 'addEntriesToShoppingLists').mockResolvedValue(undefined as any)
            ;(w.vm as any).selectedShoppingLists = [{id: 5, name: 'Party'}]

            const chip = w.findComponent(SelectionBar).findComponent('.stub-shopping-list-select-chip')
            expect(chip.attributes('hide-create')).toBeUndefined()
            ;(chip as any).vm.$emit('update')
            await flushPromises()

            expect(spy).toHaveBeenCalledWith([entryA, entryB, entryC], [{id: 5, name: 'Party'}], true)
            w.unmount()
        })

        it('the category chip changes the category of the selection, with undo', async () => {
            const w = await selectApplesAndBananas()
            const spy = vi.spyOn(useShoppingStore(), 'updateCategories').mockImplementation(() => {})
            const selection = (w.vm as any).selectedLines

            const chip = w.findComponent(SelectionBar).findComponent('.stub-category-select-chip')
            ;(chip as any).vm.$emit('update', {id: 3, name: 'Baking'})
            await flushPromises()

            expect(spy).toHaveBeenCalledWith(selection, {id: 3, name: 'Baking'}, true)
            w.unmount()
        })

        // Checking off and adding to the pantry are two separate things in the history; the pantry one is a note
        // that cannot be undone, so nothing is announced with a toast.
        it('Bought adds a separate "added to pantry" note to the history and shows the foods as in the pantry', async () => {
            const w = await selectApplesAndBananas({banana: 'True'})
            vi.spyOn(useShoppingStore(), 'setEntriesCheckedState').mockImplementation(() => {})
            ;(apiMock as any).apiInventoryEntryStockUpCreate = vi.fn().mockResolvedValue({})
            const toast = vi.spyOn(useMessageStore(), 'addPreparedMessage')

            await button(w, 'bought').trigger('click')
            await flushPromises()

            const note = useShoppingStore().undoStack.at(-1)!
            expect(note.type).toBe('PANTRY_ADD')
            expect(note.count).toBe(1)
            expect(toast).not.toHaveBeenCalled()
            expect(entryA.food.inInventory).toBe('True')
            w.unmount()
        })

        it('Bought leaves no pantry note when every selected food was already in the pantry', async () => {
            const w = await selectApplesAndBananas({apple: 'True', banana: 'True'})
            vi.spyOn(useShoppingStore(), 'setEntriesCheckedState').mockImplementation(() => {})
            ;(apiMock as any).apiInventoryEntryStockUpCreate = vi.fn().mockResolvedValue({})

            await button(w, 'bought').trigger('click')
            await flushPromises()

            expect(useShoppingStore().undoStack.some(i => i.type === 'PANTRY_ADD')).toBe(false)
            w.unmount()
        })
    })

    // deleting a recipe from the list asks first, naming it, and only a yes deletes it
    describe('deleting a recipe of the list', () => {
        beforeEach(() => {
            resetApiMock()
            confirmOpen.mockClear()
            apiMock.apiShoppingListRecipeDestroy.mockResolvedValue({})
        })

        it('asks about the recipe by name, and deletes it on a yes', async () => {
            confirmResult.value = true
            const w = mountView()
            await flushPromises()

            await (w.vm as any).confirmDeleteListRecipe({id: 5, name: 'Pasta'})
            await flushPromises()

            expect(confirmOpen).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: 'Pasta', subtext: 'ShoppingListRecipe'}], confirmColor: 'error'}))
            expect(apiMock.apiShoppingListRecipeDestroy).toHaveBeenCalledWith({id: 5})
            w.unmount()
        })

        it('names the recipe the way the list does, by the name of its recipe', async () => {
            confirmResult.value = true
            const w = mountView()
            await flushPromises()

            await (w.vm as any).confirmDeleteListRecipe({id: 6, name: '', recipe: 3, recipeData: {name: 'Lasagne'}})
            await flushPromises()

            expect(confirmOpen).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: 'Lasagne', subtext: 'ShoppingListRecipe'}]}))
            w.unmount()
        })

        it('keeps it when the answer is no', async () => {
            confirmResult.value = false
            const w = mountView()
            await flushPromises()

            await (w.vm as any).confirmDeleteListRecipe({id: 5, name: 'Pasta'})
            await flushPromises()

            expect(apiMock.apiShoppingListRecipeDestroy).not.toHaveBeenCalled()
            confirmResult.value = true
            w.unmount()
        })
    })
})

// Double and Ignore run through the real store, down to what is sent to the server; then the sync and a failed load
describe('ShoppingListView with the real store', () => {
    const originalWidth = window.innerWidth
    beforeEach(() => {
        window.innerWidth = 1400
        confirmResult.value = true
        resetApiMock()
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: [], timestamp: new Date()})
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: []})
        ;(apiMock as any).apiSupermarketList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: []})
        ;(apiMock as any).apiShoppingListList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: []})
    })
    afterEach(() => {
        window.innerWidth = originalWidth
    })

    async function selectOne(entries: any[]) {
        const w = mountView({})
        await flushPromises()
        ;(w.vm as any).selectEnabled = true
        ;(w.vm as any).selectedLines = [{food: {id: 1, name: 'apple'}, entries: new Map(entries.map(e => [e.id, e]))}]
        await flushPromises()
        return w
    }
    const entry = (id: number, amount: number) => ({id, amount, checked: false, food: {id: 1, name: 'apple'}}) as any

    it('Double sends every entry with twice its amount', async () => {
        const update = vi.fn().mockImplementation(async ({shoppingListEntry}: any) => shoppingListEntry)
        ;(apiMock as any).apiShoppingListEntryUpdate = update
        const w = await selectOne([entry(10, 2), entry(11, 3)])

        await w.findComponent(SelectionBar).get('[data-test="batch-double"]').trigger('click')
        await flushPromises()

        expect(update.mock.calls.map((c: any[]) => [c[0].id, c[0].shoppingListEntry.amount])).toEqual([[10, 4], [11, 6]])
        w.unmount()
    })

    it('Bought ticks every selected entry off and sends them to the server as checked', async () => {
        const send = vi.fn().mockResolvedValue({timestamp: new Date()})
        ;(apiMock as any).apiShoppingListEntryBulkCreate = send
        ;(apiMock as any).apiInventoryEntryStockUpCreate = vi.fn().mockResolvedValue({})
        const entries = [entry(10, 2), entry(11, 3)]
        const w = await selectOne(entries)

        await w.findComponent(SelectionBar).get('[data-test="batch-bought"]').trigger('click')

        expect(entries.map(e => e.checked)).toEqual([true, true])
        expect(useShoppingStore().undoStack.filter(i => i.type === 'CHECKED')).toHaveLength(1)
        await vi.waitFor(() => expect(send).toHaveBeenCalled())
        expect(send.mock.calls.map((c: any[]) => [c[0].shoppingListEntryBulk.ids, c[0].shoppingListEntryBulk.checked])).toEqual([[[10, 11], true]])
        w.unmount()
    })

    it('Ignore saves the food as ignored', async () => {
        const update = vi.fn().mockResolvedValue({})
        ;(apiMock as any).apiFoodPartialUpdate = update
        const put = vi.fn().mockResolvedValue({})
        ;(apiMock as any).apiFoodUpdate = put
        const w = await selectOne([entry(10, 2)])

        await w.findComponent(SelectionBar).get('[data-test="batch-ignore"]').trigger('click')
        await flushPromises()

        expect(update).toHaveBeenCalledTimes(1)
        expect(update.mock.calls[0][0]).toStrictEqual({id: 1, patchedFood: {ignoreShopping: true}})
        expect(put).not.toHaveBeenCalled()
        w.unmount()
    })

    it.each([
        ['syncs at the interval that is set, again and again', 7, 7000, 2],
        ['does not sync while auto sync is off', 0, 1000, 0],
    ])('%s', async (_case, interval, step, syncs) => {
        vi.useFakeTimers()
        try {
            const w = mountView({})
            useUserPreferenceStore().userSettings.shoppingAutoSync = interval as number
            const sync = vi.fn()
            useShoppingStore().autoSync = sync
            // (the account settings save a change of the interval; that save is not what is tested here)
            vi.spyOn(useUserPreferenceStore(), 'updateUserSettings').mockResolvedValue(undefined as any)
            // the loop started before the interval was set (the mount sets it to off): it looks again after a second, then keeps the interval
            await vi.advanceTimersByTimeAsync(1000)
            sync.mockClear()

            await vi.advanceTimersByTimeAsync((step as number) - 1)
            expect(sync).not.toHaveBeenCalled()
            await vi.advanceTimersByTimeAsync((step as number) + 1)

            expect(sync).toHaveBeenCalledTimes(syncs as number)
            w.unmount()
        } finally {
            vi.useRealTimers()
        }
    })

    it('reports a list that could not be loaded, and is free to load again', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockRejectedValue(failure)
        const w = mountView({})
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(useShoppingStore().currentlyUpdating).toBe(false)
        w.unmount()
    })
})
