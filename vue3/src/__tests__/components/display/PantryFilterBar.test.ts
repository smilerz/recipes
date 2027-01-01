import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {flushPromises} from '@vue/test-utils'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

// the ingredient menu links here with ?food_id=
const routeState = vi.hoisted(() => ({query: {} as Record<string, string>}))
vi.mock('vue-router', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useRoute: () => ({query: routeState.query, path: '/pantry'}),
}))

// useUrlFilters reads/writes the URL; the bar only cares about the params it exposes.
const state = vi.hoisted(() => ({filterParams: null as any, setFilter: null as any, clearFilter: null as any, getFilter: null as any, clearAllFilters: null as any}))
vi.mock('@/composables/useUrlFilters', async () => {
    const {ref, computed} = await import('vue')
    state.filterParams = ref({})
    state.setFilter = vi.fn()
    state.clearFilter = vi.fn()
    state.getFilter = vi.fn()
    state.clearAllFilters = vi.fn()
    return {
        useUrlFilters: () => ({
            filterDefs: computed(() => []),
            groupedFilterDefs: computed(() => new Map()),
            filterParams: state.filterParams,
            activeFilterCount: computed(() => Object.keys(state.filterParams.value).length),
            getFilter: state.getFilter,
            setFilter: state.setFilter,
            clearFilter: state.clearFilter,
            clearAllFilters: state.clearAllFilters,
        }),
    }
})

import PantryFilterBar from '@/components/display/PantryFilterBar.vue'
import {PANTRY_SORT_OPTIONS} from '@/utils/pantry_utils'

const STUBS = {
    ListToolbar: {name: 'ListToolbar', props: {hasMultiSelect: Boolean, selectMode: Boolean, disableSearch: Boolean, sortOptions: Array, ordering: String}, emits: ['update:ordering'], template: '<div class="stub-list-toolbar"><slot name="search"/></div>'},
    ModelSelect: {name: 'ModelSelect', props: ['modelValue', 'model'], emits: ['update:modelValue'], template: '<div class="stub-model-select"/>'},
    TabbedDrawer: {name: 'TabbedDrawer', props: ['modelValue'], template: '<div class="stub-drawer"><slot name="filters"/></div>'},
    FilterPanel: {name: 'FilterPanel', template: '<div class="stub-filter-panel"/>'},
}

// a Vuetify instance created at the chosen width, so the desktop/phone layout follows it
function mountBar(props: Record<string, any> = {}, width = 1400) {
    window.innerWidth = width
    return mountPage(PantryFilterBar, {props, global: {stubs: STUBS, plugins: []}})
}

function lastUpdate(wrapper: any) {
    const events = wrapper.emitted('update')
    return events ? events[events.length - 1][0] : undefined
}

describe('PantryFilterBar', () => {
    const originalWidth = window.innerWidth
    afterEach(() => {
        window.innerWidth = originalWidth
    })
    beforeEach(() => {
        state.filterParams.value = {}
        state.setFilter.mockClear()
        state.clearFilter.mockClear()
        state.getFilter.mockReset()
        routeState.query = {}
    })

    // search lives in the filter drawer now (a text filter), not in the toolbar
    it('sends the drawer\'s search text separately from the other filters', async () => {
        const wrapper = mountBar()
        await flushPromises()

        state.filterParams.value = {query: 'dairy', expired: true}
        await flushPromises()

        expect(lastUpdate(wrapper)).toEqual({query: 'dairy', filters: {expired: true}})
    })

    it('leaves the search to the drawer: the toolbar has no search box of its own', async () => {
        const wrapper = mountBar()
        await flushPromises()

        expect(wrapper.findComponent({name: 'ListToolbar'}).props('disableSearch')).toBe(true)
    })

    it('turns the ingredient menu\'s ?food_id= link into the Food filter', async () => {
        routeState.query = {food_id: '5'}
        mountBar()
        await flushPromises()

        expect(state.setFilter).toHaveBeenCalledWith('foodId', '5')
    })

    it('sets no Food filter when there is no ?food_id=', async () => {
        mountBar()
        await flushPromises()

        expect(state.setFilter).not.toHaveBeenCalled()
    })

    it('sets no Food filter for a ?food_id= that is not a number', async () => {
        routeState.query = {food_id: 'milk'}
        mountBar()
        await flushPromises()

        expect(state.setFilter).not.toHaveBeenCalled()
    })

    it('gives the drawer\'s filter panel the same filter functions', async () => {
        const wrapper = mountBar()
        await flushPromises()

        const panel = wrapper.findComponent({name: 'FilterPanel'}).vm.$attrs
        expect([panel['get-filter'], panel['set-filter'], panel['clear-filter'], panel['clear-all-filters']])
            .toEqual([state.getFilter, state.setFilter, state.clearFilter, state.clearAllFilters])
    })

    it('phone: picking the descending field once more goes back to the list\'s own order', async () => {
        const wrapper = mountBar({sortField: 'amount', sortDescending: true}, 600)
        await flushPromises()

        wrapper.findComponent({name: 'ListToolbar'}).vm.$emit('update:ordering', '-amount')

        expect(wrapper.emitted('update:sortField')).toEqual([[null]])
        expect(wrapper.emitted('update:sortDescending')).toEqual([[false]])
    })

    it('emits the active filters', async () => {
        const wrapper = mountBar()
        await flushPromises()

        state.filterParams.value = {expired: true}
        await flushPromises()

        expect(lastUpdate(wrapper)).toEqual({query: '', filters: {expired: true}})
    })

    it.each([true, false])('offers select mode and reflects whether it is on (%s)', async (selectMode) => {
        const wrapper = mountBar({selectMode})
        await flushPromises()

        const toolbar = wrapper.findComponent({name: 'ListToolbar'})
        expect(toolbar.props('hasMultiSelect')).toBe(true)
        expect(toolbar.props('selectMode')).toBe(selectMode)
    })

    it('passes the toolbar\'s select toggle up to the page', async () => {
        const wrapper = mountBar()
        await flushPromises()

        wrapper.findComponent({name: 'ListToolbar'}).vm.$emit('toggle-select')

        expect(wrapper.emitted('toggle-select')).toHaveLength(1)
    })

    it('opens the filter drawer from the toolbar', async () => {
        const wrapper = mountBar()
        await flushPromises()
        expect(wrapper.findComponent({name: 'TabbedDrawer'}).props('modelValue')).toBe(false)

        wrapper.findComponent({name: 'ListToolbar'}).vm.$emit('open-filters')
        await flushPromises()

        expect(wrapper.findComponent({name: 'TabbedDrawer'}).props('modelValue')).toBe(true)
    })

    describe('Food selector, inline with Filters and Select', () => {
        const toolbar = (w: any) => w.findComponent({name: 'ListToolbar'})
        const foodSelect = (w: any) => toolbar(w).findComponent({name: 'ModelSelect'})

        it('puts a Food selector in the toolbar row', async () => {
            const wrapper = mountBar()
            await flushPromises()

            expect(foodSelect(wrapper).exists()).toBe(true)
            expect(foodSelect(wrapper).props('model')).toBe('Food')
        })

        it('shows the Food filter\'s food in the selector (the same state as the drawer\'s Food filter)', async () => {
            state.getFilter.mockImplementation((key: string) => key === 'foodId' ? '104' : undefined)
            const wrapper = mountBar()
            await flushPromises()

            expect(foodSelect(wrapper).props('modelValue')).toBe(104)
        })

        it('shows nothing selected when there is no Food filter', async () => {
            const wrapper = mountBar()
            await flushPromises()

            expect(foodSelect(wrapper).props('modelValue')).toBeNull()
        })

        it('picking a food sets the Food filter', async () => {
            const wrapper = mountBar()
            await flushPromises()

            foodSelect(wrapper).vm.$emit('update:modelValue', 7)

            expect(state.setFilter).toHaveBeenCalledWith('foodId', '7')
        })

        it('clearing the selector clears the Food filter', async () => {
            const wrapper = mountBar()
            await flushPromises()

            foodSelect(wrapper).vm.$emit('update:modelValue', null)

            expect(state.setFilter).toHaveBeenCalledWith('foodId', undefined)
        })
    })

    describe('layout: Food and Location on one line, Filters and Select with them', () => {
        const toolbar = (w: any) => w.findComponent({name: 'ListToolbar'})
        const fields = (w: any) => w.findComponent({name: 'PantryFields'})

        it('desktop: the fields share the toolbar row, and there is no sort menu (the column titles sort)', async () => {
            const wrapper = mountBar({}, 1400)
            await flushPromises()

            expect(toolbar(wrapper).findComponent({name: 'PantryFields'}).exists()).toBe(true)
            expect(toolbar(wrapper).props('sortOptions')).toEqual([])
            // the bar adds no button of its own to the toolbar's and the pickers': the page's + adds
            expect(wrapper.findAll('button, a, .v-btn')).toHaveLength(0)
        })

        it('phone: the toolbar is the one the other lists have, with the pantry sort fields, and the fields get their own row below it', async () => {
            const wrapper = mountBar({}, 600)
            await flushPromises()

            expect(toolbar(wrapper).props('sortOptions')).toEqual(PANTRY_SORT_OPTIONS)
            expect(toolbar(wrapper).findComponent({name: 'PantryFields'}).exists()).toBe(false)
            expect(fields(wrapper).exists()).toBe(true)
            expect(wrapper.findAll('button, a, .v-btn')).toHaveLength(0)
        })

        it('phone: picking a sort field tells the page, starting ascending', async () => {
            const wrapper = mountBar({}, 600)
            await flushPromises()

            toolbar(wrapper).vm.$emit('update:ordering', 'amount')

            expect(wrapper.emitted('update:sortField')![0]).toEqual(['amount'])
        })

        it('phone: picking the sorted field again flips it to descending', async () => {
            const wrapper = mountBar({sortField: 'amount', sortDescending: false}, 600)
            await flushPromises()

            toolbar(wrapper).vm.$emit('update:ordering', '-amount')

            expect(wrapper.emitted('update:sortDescending')![0]).toEqual([true])
        })

        it('phone: the toolbar shows the page sort as its ordering', async () => {
            const wrapper = mountBar({sortField: 'amount', sortDescending: true}, 600)
            await flushPromises()

            expect(toolbar(wrapper).props('ordering')).toBe('-amount')
        })

        it.each([1400, 600])('passes the location picked in the Location picker up to the page (%i px wide)', async (width) => {
            const wrapper = mountBar({}, width)
            await flushPromises()
            const location = wrapper.findAllComponents({name: 'ModelSelect'}).find(s => s.props('model') === 'InventoryLocation')!

            location.vm.$emit('update:modelValue', {id: 4, name: 'Fridge'})

            expect(wrapper.emitted('update:inventoryLocation')).toEqual([[{id: 4, name: 'Fridge'}]])
        })
    })

    // Reset sits with the chips of what it resets, as on the other lists, not in the toolbar
    it('has Reset in the chip row once a filter is set, and none in the toolbar', async () => {
        const wrapper = mountBar()
        await flushPromises()
        expect(wrapper.find('.stub-model-list-filter-chips').exists()).toBe(false)

        state.filterParams.value = {expired: true}
        await flushPromises()

        expect(wrapper.get('.stub-model-list-filter-chips').attributes('show-reset')).toBe('true')
        expect(wrapper.get('.stub-list-toolbar').attributes('show-reset')).not.toBe('true')
    })

    // a drawer cannot sit inside a bar that follows the scroll (the drawer is positioned against the nearest positioned ancestor), so a page
    // that puts the bar in its head says where the drawer goes
    describe('drawer target', () => {
        afterEach(() => {
            document.body.innerHTML = ''
        })

        it('keeps the drawer in the bar unless the page names a target', async () => {
            const wrapper = mountBar()
            await flushPromises()
            expect(wrapper.find('.stub-drawer').exists()).toBe(true)
        })

        it('renders the drawer in the target the page names, outside the bar', async () => {
            const target = document.createElement('div')
            target.id = 'pantry-drawer'
            document.body.appendChild(target)

            const wrapper = mountBar({drawerTarget: '#pantry-drawer'})
            await flushPromises()

            expect(target.querySelector('.stub-drawer')).not.toBeNull()
            expect(wrapper.find('.stub-drawer').exists()).toBe(false)
        })
    })
})

describe('PantryFilterBar chip row and phone fields', () => {
    const originalWidth = window.innerWidth

    beforeEach(() => {
        state.filterParams.value = {expired: true}
        state.setFilter.mockClear()
        state.clearAllFilters.mockClear()
        state.getFilter.mockReset()
        routeState.query = {}
    })

    afterEach(() => {
        window.innerWidth = originalWidth
    })

    const chips = (w: any) => w.findComponent('.stub-model-list-filter-chips')

    it('clears every filter from the Reset of the chip row', async () => {
        const wrapper = mountBar()
        await flushPromises()

        chips(wrapper).vm.$emit('reset')

        expect(state.clearAllFilters).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })

    it('opens the filter drawer from the chip row', async () => {
        const wrapper = mountBar()
        await flushPromises()

        chips(wrapper).vm.$emit('open-filters')
        await flushPromises()

        expect(wrapper.findComponent({name: 'TabbedDrawer'}).props('modelValue')).toBe(true)
        wrapper.unmount()
    })

    it('sets the Food filter from the fields under the toolbar on a phone', async () => {
        const wrapper = mountBar({}, 600)
        await flushPromises()

        wrapper.findComponent({name: 'PantryFields'}).vm.$emit('update:food-id', 9)

        expect(state.setFilter.mock.calls).toEqual([['foodId', '9']])
        wrapper.unmount()
    })
})
