import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeFood, makeIngredient } from '@/__tests__/factories'
import { mountPage } from '@/__tests__/pages/page-mount-helper'

// the message store can only be created inside a component's setup
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/openapi')>()),
    ApiApi: class { constructor() { return apiMock } },
}))

// the page is opened for food 1 unless a test says otherwise
const urlParams = vi.hoisted(() => ({ current: { food_id: '1' } as Record<string, string> }))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useTitle: () => ref(''),
        useUrlSearchParams: () => urlParams.current,
    }
})

import IngredientEditorPage from '@/pages/IngredientEditorPage.vue'
import {ErrorMessageType} from '@/stores/MessageStore'
import {setTestDisplay} from '@/__tests__/testDisplay'
import {makePageScroller, removeScroller, scrollTo} from '@/__tests__/scrollContainer'

// None of these tests touches a picker. Each real one is an autocomplete with its field, menu and overlay (about 19 component
// instances), and the six on this page are about half of everything it renders, enough for the first test to time out on a busy machine.
const PICKER_STUBS = { ModelSelect: { template: '<div class="stub-model-select"/>' } }

describe('IngredientEditorPage', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiIngredientList.mockResolvedValue({
            results: [makeIngredient({ id: 1 }), makeIngredient({ id: 2 })],
            count: 2,
        })
    })

    // the bulk save-all button gave zero feedback when clicked
    // with nothing to save - no request, no toast, no validation message - despite
    // appearing fully enabled. Disable it instead until a row is actually edited.
    it('disables the save-all button until a row is changed', async () => {
        const wrapper = mountPage(IngredientEditorPage, { global: { stubs: PICKER_STUBS } })
        await flushPromises()

        const saveAllButton = wrapper.find('[data-test="save-all-button"]')
        expect(saveAllButton.exists()).toBe(true)
        expect(saveAllButton.classes()).toContain('v-btn--disabled')

        const noteInput = wrapper.find('.note-input input')
        expect(noteInput.exists()).toBe(true)
        await noteInput.setValue('chopped')
        await flushPromises()

        expect(saveAllButton.classes()).not.toContain('v-btn--disabled')
    })
})

// On a phone the table scrolls sideways, which left the row Save/Delete buttons and the Save All button (both in the
// last column) off-screen. Phones get a leading row menu and a Save All bar above the table; desktop is unchanged.
// (the carrot and the scale next to the pickers led to the food and unit lists: the lists are in the app's own menus)
describe('IngredientEditorPage pickers', () => {
    it('have only their menu beside them, no buttons to the food and unit lists', async () => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1 })], count: 1 })
        const ModelSelect = { template: '<div class="stub-model-select"><slot name="append"/></div>' }
        const wrapper = mountPage(IngredientEditorPage, { global: { stubs: { ModelSelect } } })
        await flushPromises()

        expect(wrapper.findAll('.stub-model-select').length).toBeGreaterThan(0)
        // the food and the unit picker above the table each have one button, the menu; the first two pickers are those
        for (const picker of wrapper.findAll('.stub-model-select').slice(0, 2)) {
            expect(picker.findAll('button, a')).toHaveLength(1)
            expect(picker.find('button .fa-ellipsis-vertical').exists()).toBe(true)
        }
        expect(wrapper.html()).not.toContain('fa-carrot')
        expect(wrapper.html()).not.toContain('fa-scale-balanced')
    })
})

describe('IngredientEditorPage on a phone', () => {
    function mountMobile() {
        setTestDisplay({mobileBreakpoint: 9999})
        // the helper's stub of the confirmation dialog is inert; this one answers yes
        const ActionConfirmDialog = defineComponent({ setup(_, { expose }) { expose({ open: () => Promise.resolve(true) }); return () => h('span') } })
        return mountPage(IngredientEditorPage, { global: { plugins: [], stubs: { ActionConfirmDialog, ...PICKER_STUBS } }, attachTo: document.body })
    }

    async function loaded(mount: () => ReturnType<typeof mountMobile>) {
        const wrapper = mount()
        await flushPromises()
        return wrapper
    }

    const noteOf = (wrapper: ReturnType<typeof mountMobile>, row: number) => wrapper.findAll('.note-input input')[row]

    beforeEach(() => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiIngredientList.mockResolvedValue({
            results: [makeIngredient({ id: 1 }), makeIngredient({ id: 2 })],
            count: 2,
        })
        apiMock.apiIngredientUpdate.mockImplementation(async ({ ingredient }: any) => ingredient)
        apiMock.apiIngredientDestroy.mockResolvedValue(undefined)
    })

    afterEach(() => {
        document.body.innerHTML = ''
    })

    // (the table scrolls sideways on a phone: the side with more fades out, header included, or nothing says that it scrolls)
    it('fades the side of the table that has more columns to scroll to', async () => {
        const wrapper = await loaded(mountMobile)
        const scroller = wrapper.get('.v-table__wrapper').element as HTMLElement
        Object.defineProperty(scroller, 'scrollWidth', {value: 900, configurable: true})
        Object.defineProperty(scroller, 'clientWidth', {value: 400, configurable: true})

        scroller.dispatchEvent(new Event('scroll'))
        await flushPromises()
        expect(wrapper.get('[data-test="ingredient-table"]').classes()).toContain('table-fade--right')
        expect(wrapper.get('[data-test="ingredient-table"]').classes()).not.toContain('table-fade--left')

        scroller.scrollLeft = 500
        scroller.dispatchEvent(new Event('scroll'))
        await flushPromises()
        expect(wrapper.get('[data-test="ingredient-table"]').classes()).toContain('table-fade--left')
        expect(wrapper.get('[data-test="ingredient-table"]').classes()).not.toContain('table-fade--right')
    })

    it('replaces the trailing Save/Delete buttons with a menu button at the start of every row', async () => {
        const wrapper = await loaded(mountMobile)
        expect(wrapper.findAll('[data-test="row-menu"]')).toHaveLength(2)
        expect(wrapper.findAll('.v-btn-group')).toHaveLength(0)
        const rows = wrapper.findAll('tbody tr').filter(tr => tr.find('.note-input').exists())
        expect(rows).toHaveLength(2)
        for (const row of rows) {
            expect(row.findAll('td')[0].find('[data-test="row-menu"]').exists()).toBe(true)
        }
    })

    it('shows Save All in a bar above the table, disabled until a row changes and then with the unsaved count', async () => {
        const wrapper = await loaded(mountMobile)
        const bar = wrapper.find('[data-test="save-bar"]')
        expect(bar.exists()).toBe(true)
        expect(bar.find('[data-test="save-all-button"]').classes()).toContain('v-btn--disabled')
        expect(bar.text()).not.toContain('unsaved')

        await noteOf(wrapper, 0).setValue('chopped')
        await flushPromises()
        expect(bar.find('[data-test="save-all-button"]').classes()).not.toContain('v-btn--disabled')
        expect(bar.text()).toContain('1')
        expect(bar.text()).toContain('unsaved')
    })

    it('Save All in the bar saves every changed row', async () => {
        const wrapper = await loaded(mountMobile)
        await noteOf(wrapper, 0).setValue('a')
        await noteOf(wrapper, 1).setValue('b')
        await flushPromises()
        await wrapper.find('[data-test="save-bar"] [data-test="save-all-button"]').trigger('click')
        await flushPromises()
        expect(apiMock.apiIngredientUpdate).toHaveBeenCalledTimes(2)
    })

    // Save All is an action: it steps aside while the page scrolls down and is back on the first scroll up, not only at the top of the page
    it('collapses the Save All bar while the page scrolls down and brings it back on the first scroll up', async () => {
        makePageScroller()
        try {
            const wrapper = await loaded(mountMobile)
            const bar = () => wrapper.get('.chrome-bar--top')
            expect(bar().find('[data-test="save-bar"]').exists()).toBe(true)

            await scrollTo(300)
            expect(bar().classes()).toContain('chrome-bar--collapsed')

            await scrollTo(270)
            await scrollTo(240)
            expect(bar().classes()).not.toContain('chrome-bar--collapsed')
        } finally {
            removeScroller()
        }
    })

    it('marks a changed row so the unsaved edit can be seen', async () => {
        const wrapper = await loaded(mountMobile)
        expect(wrapper.findAll('tr.ingredient-row--changed')).toHaveLength(0)
        await noteOf(wrapper, 1).setValue('x')
        await flushPromises()
        expect(wrapper.findAll('tr.ingredient-row--changed')).toHaveLength(1)
    })

    it('the row menu saves only that row, and only offers it once the row has changed', async () => {
        const wrapper = await loaded(mountMobile)
        await wrapper.findAll('[data-test="row-menu"]')[0].trigger('click')
        await flushPromises()
        expect(document.body.querySelector('[data-test="row-save"]')?.classList.contains('v-list-item--disabled')).toBe(true)
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

        await noteOf(wrapper, 0).setValue('chopped')
        await flushPromises()
        await wrapper.findAll('[data-test="row-menu"]')[0].trigger('click')
        await flushPromises()
        const save = document.body.querySelector('[data-test="row-save"]') as HTMLElement
        expect(save.classList.contains('v-list-item--disabled')).toBe(false)
        save.click()
        await flushPromises()
        expect(apiMock.apiIngredientUpdate).toHaveBeenCalledTimes(1)
        expect(apiMock.apiIngredientUpdate.mock.calls[0][0].id).toBe(1)
    })

    it('the row menu deletes that row once the delete confirmation says so', async () => {
        const wrapper = await loaded(mountMobile)
        await wrapper.findAll('[data-test="row-menu"]')[1].trigger('click')
        await flushPromises()
        const remove = document.body.querySelector('[data-test="row-delete"]') as HTMLElement
        expect(remove).not.toBeNull()
        remove.click()
        await flushPromises()
        expect(apiMock.apiIngredientDestroy).toHaveBeenCalledWith({ id: 2 })
    })
})

describe('IngredientEditorPage on a desktop', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiIngredientList.mockResolvedValue({
            results: [makeIngredient({ id: 1 }), makeIngredient({ id: 2 })],
            count: 2,
        })
    })

    it('keeps the Save/Delete buttons in the last column and has no phone save bar or row menu', async () => {
        const wrapper = mountPage(IngredientEditorPage, { global: { stubs: PICKER_STUBS } })
        await flushPromises()
        expect(wrapper.findAll('.v-btn-group')).toHaveLength(2)
        expect(wrapper.find('[data-test="save-bar"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="row-menu"]').exists()).toBe(false)
    })
})

describe('IngredientEditorPage a list that cannot be read', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
    })

    it('says so above the table and loads it again on Retry', async () => {
        apiMock.apiIngredientList
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ results: [makeIngredient({ id: 3 })], count: 1 })
        const wrapper = mountPage(IngredientEditorPage, { global: { plugins: [], stubs: { ...PICKER_STUBS } } })
        await flushPromises()

        expect(wrapper.find('.request-state__bar').exists()).toBe(true)
        await wrapper.get('.request-state__bar button').trigger('click')
        await flushPromises()

        expect((wrapper.vm as any).items.map((i: any) => i.id)).toEqual([3])
        expect(wrapper.find('.request-state__bar').exists()).toBe(false)
    })
})

describe('IngredientEditorPage a list that failed, then no food and no unit', () => {
    it('says there is no data rather than showing an empty table', async () => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiIngredientList.mockRejectedValue(new Error('offline'))
        const wrapper = mountPage(IngredientEditorPage, { global: { plugins: [], stubs: { ...PICKER_STUBS } } })
        await flushPromises()

        const vm = wrapper.vm as any
        vm.selectedFood = undefined
        vm.selectedUnit = undefined
        vm.refreshPage()
        await flushPromises()

        expect(wrapper.find('.v-data-table-rows-no-data').exists()).toBe(true)
    })
})

// deleting the food or the unit this page was opened for asks first, naming it, and only a yes deletes it
describe('IngredientEditorPage deleting the food or the unit it is about', () => {
    const open = vi.fn()
    const ConfirmStub = defineComponent({ setup(_, { expose }) { expose({ open }); return () => h('span') } })

    async function mountFor(params: Record<string, string>) {
        urlParams.current = params
        // the pickers show only what is in their `append` slot, which holds the menu with the Delete entry
        const ModelSelect = { template: '<div class="stub-select-append"><slot name="append"/></div>' }
        const wrapper = mountPage(IngredientEditorPage, { global: { stubs: { ActionConfirmDialog: ConfirmStub, ...PICKER_STUBS, ModelSelect } }, attachTo: document.body })
        await flushPromises()
        return wrapper
    }

    async function pressDeleteInMenuOf(wrapper: Awaited<ReturnType<typeof mountFor>>, which: number) {
        await wrapper.findAll('.stub-select-append button')[which].trigger('click')
        await flushPromises()
        const remove = [...document.body.querySelectorAll('.v-list-item')].find(i => i.textContent?.trim() === 'Delete') as HTMLElement
        remove.click()
        await flushPromises()
    }

    beforeEach(() => {
        resetApiMock()
        open.mockReset()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiUnitRetrieve = vi.fn().mockResolvedValue({ id: 4, name: 'cup' })
        apiMock.apiFoodDestroy = vi.fn().mockResolvedValue({})
        apiMock.apiUnitDestroy = vi.fn().mockResolvedValue({})
        apiMock.apiIngredientList.mockResolvedValue({ results: [], count: 0 })
    })

    afterEach(() => { urlParams.current = { food_id: '1' } })

    // the two pickers can be changed faster than the list answers
    it('keeps the newest answer when an older list request answers after it', async () => {
        const wrapper = await mountFor({ food_id: '1' })
        const answers: Array<(r: any) => void> = []
        apiMock.apiIngredientList.mockImplementation(() => new Promise(resolve => answers.push(resolve)))
        const vm = wrapper.vm as any

        vm.loadItems({ page: 1, itemsPerPage: 50 })
        vm.loadItems({ page: 1, itemsPerPage: 50 })
        answers[1]({ results: [makeIngredient({ id: 8 })], count: 1 })
        await flushPromises()
        answers[0]({ results: [makeIngredient({ id: 7 })], count: 9 })
        await flushPromises()

        expect(vm.items.map((i: any) => i.id)).toEqual([8])
        expect(vm.tableItemCount).toBe(1)
    })

    it('stays busy and says nothing when an older list request fails while the newest is pending', async () => {
        const wrapper = await mountFor({ food_id: '1' })
        const fail: Array<(e: any) => void> = []
        apiMock.apiIngredientList.mockImplementation(() => new Promise((_, reject) => fail.push(reject)))
        const vm = wrapper.vm as any
        addError.mockReset()

        vm.loadItems({ page: 1, itemsPerPage: 50 })
        vm.ingredientsLoading = true
        vm.loadItems({ page: 1, itemsPerPage: 50 })
        fail[0](new Error('late'))
        await flushPromises()

        expect(vm.ingredientsLoading).toBe(true)
        expect(addError).not.toHaveBeenCalled()
    })

    it('does not fill the table again when the filters are cleared before the list answers', async () => {
        const wrapper = await mountFor({ food_id: '1' })
        let answer: (r: any) => void = () => {}
        apiMock.apiIngredientList.mockImplementation(() => new Promise(resolve => answer = resolve))
        const vm = wrapper.vm as any

        vm.loadItems({ page: 1, itemsPerPage: 50 })
        vm.selectedFood = null
        vm.loadItems({ page: 1, itemsPerPage: 50 })
        answer({ results: [makeIngredient({ id: 7 })], count: 1 })
        await flushPromises()

        expect(vm.items).toEqual([])
        expect(vm.ingredientsLoading).toBe(false)
    })

    it.each([
        ['Food', { food_id: '1' }, 'apiFoodDestroy', 'confirmDeleteFood', 'selectedFood'],
        ['Unit', { unit_id: '4' }, 'apiUnitDestroy', 'confirmDeleteUnit', 'selectedUnit'],
    ])('reports a %s that cannot be deleted and keeps it chosen', async (_name, params, destroy, confirm, selected) => {
        const failure = new Error('in use')
        ;(apiMock as any)[destroy] = vi.fn().mockRejectedValue(failure)
        open.mockResolvedValueOnce(true)
        const wrapper = await mountFor(params as any)

        await (wrapper.vm as any)[confirm]()
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.DELETE_ERROR, failure)
        expect((wrapper.vm as any)[selected]).not.toBeNull()
        expect((wrapper.vm as any).filtersLoading).toBe(false)
    })

    // no settings panel here: the table's bar has the size (50 until chosen), and a new size shows the first page of it
    it('has the page size in the table\'s paging bar', async () => {
        apiMock.apiIngredientList.mockResolvedValue({ results: [], count: 120 })
        const wrapper = await mountFor({ food_id: '1' })
        const bar = () => wrapper.findComponent({ name: 'PaginationBar' })
        expect(bar().props('pageSize')).toBe(50)

        bar().vm.$emit('update:pageSize', 25)
        await flushPromises()

        expect(apiMock.apiIngredientList.mock.calls.at(-1)![0]).toMatchObject({ page: 1, pageSize: 25 })
    })

    it('leaves the food when the answer is no', async () => {
        open.mockResolvedValueOnce(false)
        const wrapper = await mountFor({ food_id: '1' })

        await (wrapper.vm as any).confirmDeleteFood()
        await flushPromises()

        expect(apiMock.apiFoodDestroy).not.toHaveBeenCalled()
    })

    it('asks from the Delete entry of the food menu', async () => {
        open.mockResolvedValueOnce(true)
        const wrapper = await mountFor({ food_id: '1' })

        await pressDeleteInMenuOf(wrapper, 0)

        expect(open).toHaveBeenCalledWith(expect.objectContaining({ entries: [{ text: 'Flour', subtext: 'Food' }], confirmColor: 'error' }))
        expect(apiMock.apiFoodDestroy).toHaveBeenCalledWith({ id: 1 })
        wrapper.unmount()
    })

    it('asks from the Delete entry of the unit menu', async () => {
        open.mockResolvedValueOnce(true)
        const wrapper = await mountFor({ unit_id: '4' })

        await pressDeleteInMenuOf(wrapper, 1)

        expect(open).toHaveBeenCalledWith(expect.objectContaining({ entries: [{ text: 'cup', subtext: 'Unit' }], confirmColor: 'error' }))
        expect(apiMock.apiUnitDestroy).toHaveBeenCalledWith({ id: 4 })
        expect(apiMock.apiFoodDestroy).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('asks from the Delete button of a row on a desktop, and deletes the row on a yes', async () => {
        open.mockResolvedValueOnce(true)
        const second = makeIngredient({ id: 2, food: makeFood({ name: 'Onion' }), usedInRecipes: [{ id: 5, name: 'Soup' }] as any })
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1 }), second], count: 2 })
        apiMock.apiIngredientDestroy.mockResolvedValue({})
        ;(apiMock as any).apiIngredientDeleteSummaryList = vi.fn().mockResolvedValue([{ id: 2, protecting: 0, cascading: 2, nulling: 0, shopping: 2 }])
        const wrapper = await mountFor({ food_id: '1' })

        await wrapper.findAll('.v-btn-group')[1].findAll('button')[1].trigger('click')
        await flushPromises()

        // the question names the ingredient and where it is used, and counts the shopping items that go with it
        const [asked] = open.mock.calls.at(-1)!
        expect(asked.entries).toEqual([{ text: expect.stringContaining('Onion'), subtext: 'Soup' }])
        expect(asked.message).toContain('ShoppingItemsDeletedToo')
        expect((apiMock as any).apiIngredientDeleteSummaryList).toHaveBeenCalledWith({ ids: [2] })
        expect(apiMock.apiIngredientDestroy).toHaveBeenCalledWith({ id: 2 })
        wrapper.unmount()
    })
})


describe('IngredientEditorPage saving, paging and deleting rows', () => {
    const ConfirmYes = defineComponent({ setup(_, { expose }) { expose({ open: () => Promise.resolve(true) }); return () => h('span') } })

    async function mountDesktop() {
        const wrapper = mountPage(IngredientEditorPage, { global: { stubs: { ActionConfirmDialog: ConfirmYes, ...PICKER_STUBS } } })
        await flushPromises()
        return wrapper
    }

    const notes = (wrapper: Awaited<ReturnType<typeof mountDesktop>>) => wrapper.findAll('.note-input input').map(i => (i.element as HTMLInputElement).value)

    beforeEach(() => {
        resetApiMock()
        apiMock.apiFoodRetrieve.mockResolvedValue(makeFood({ id: 1, name: 'Flour' }))
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1, note: 'first' }), makeIngredient({ id: 2, note: 'second' })], count: 2 })
        apiMock.apiIngredientUpdate.mockImplementation(async ({ ingredient }: any) => ingredient)
        apiMock.apiIngredientDestroy.mockResolvedValue(undefined)
        ;(apiMock as any).apiIngredientDeleteSummaryList = vi.fn().mockResolvedValue([])
    })

    it('asks for the second page of the food\'s ingredients from the Next button', async () => {
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1 })], count: 120 })
        const wrapper = await mountDesktop()

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiIngredientList.mock.calls.at(-1)![0]).toEqual({ food: 1, page: 2, pageSize: 50 })
    })

    it('Save All sends only the row that was changed', async () => {
        const wrapper = await mountDesktop()
        await wrapper.findAll('.note-input input')[1].setValue('changed')

        await wrapper.get('[data-test="save-all-button"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiIngredientUpdate).toHaveBeenCalledTimes(1)
        expect(apiMock.apiIngredientUpdate.mock.calls[0][0]).toMatchObject({ id: 2, ingredient: { note: 'changed' } })
    })

    it('reports a row save that fails, and keeps what was typed', async () => {
        const failure = new Error('boom')
        apiMock.apiIngredientUpdate.mockRejectedValue(failure)
        const wrapper = await mountDesktop()
        addError.mockReset()
        await wrapper.findAll('.note-input input')[0].setValue('typed')

        await wrapper.get('[data-test="save-all-button"]').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(notes(wrapper)).toEqual(['typed', 'second'])
    })

    it('takes a deleted row out of the table', async () => {
        const wrapper = await mountDesktop()
        expect(notes(wrapper)).toEqual(['first', 'second'])

        await wrapper.findAll('.v-btn-group')[0].findAll('button')[1].trigger('click')
        await flushPromises()

        expect(apiMock.apiIngredientDestroy).toHaveBeenCalledWith({ id: 1 })
        expect(notes(wrapper)).toEqual(['second'])
    })

    const bar = (wrapper: Awaited<ReturnType<typeof mountDesktop>>) => wrapper.findComponent({ name: 'PaginationBar' })
    const pagesAsked = () => apiMock.apiIngredientList.mock.calls.map(c => c[0].page)
    const deleteRow = async (wrapper: Awaited<ReturnType<typeof mountDesktop>>, row: number) => {
        await wrapper.findAll('.v-btn-group')[row].findAll('button')[1].trigger('click')
        await flushPromises()
    }

    it('moves the pager along with each Next, asking for each page once', async () => {
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1 })], count: 120 })
        const wrapper = await mountDesktop()
        apiMock.apiIngredientList.mockClear()

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()
        expect(bar(wrapper).props('page')).toBe(2)

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(bar(wrapper).props('page')).toBe(3)
        expect(pagesAsked()).toEqual([2, 3])
    })

    it('starts at the first page again when another food is chosen', async () => {
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1 })], count: 120 })
        const wrapper = await mountDesktop()
        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()
        apiMock.apiIngredientList.mockClear()

        ;(wrapper.vm as any).selectedFood = makeFood({ id: 2, name: 'Salt' })
        ;(wrapper.vm as any).refreshPage()
        await flushPromises()

        expect(apiMock.apiIngredientList.mock.calls.map(c => [c[0].food, c[0].page])).toEqual([[2, 1]])
        expect(bar(wrapper).props('page')).toBe(1)
    })

    it('keeps a row whose save failed marked as changed, and Save All sends it again', async () => {
        apiMock.apiIngredientUpdate.mockRejectedValueOnce(new Error('boom'))
        const wrapper = await mountDesktop()
        await wrapper.findAll('.note-input input')[0].setValue('typed')
        const saveAll = () => wrapper.get('[data-test="save-all-button"]')

        await saveAll().trigger('click')
        await flushPromises()
        expect(saveAll().classes()).not.toContain('v-btn--disabled')

        await saveAll().trigger('click')
        await flushPromises()

        expect(apiMock.apiIngredientUpdate).toHaveBeenCalledTimes(2)
        expect(apiMock.apiIngredientUpdate.mock.calls[1][0]).toMatchObject({ id: 1, ingredient: { note: 'typed' } })
        expect(saveAll().classes()).toContain('v-btn--disabled')
    })

    it('counts one fewer after a row is deleted', async () => {
        const wrapper = await mountDesktop()
        expect(bar(wrapper).props('itemsLength')).toBe(2)

        await deleteRow(wrapper, 0)

        expect(bar(wrapper).props('itemsLength')).toBe(1)
    })

    it('goes back a page when the only row of the last page is deleted', async () => {
        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 1 })], count: 51 })
        const wrapper = await mountDesktop()
        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()
        apiMock.apiIngredientList.mockClear()

        await deleteRow(wrapper, 0)

        expect(pagesAsked()).toEqual([1])
        expect(bar(wrapper).props('page')).toBe(1)
    })

    it('leaves the count alone when the deleted row is no longer listed by the time the server answers', async () => {
        let done!: () => void
        apiMock.apiIngredientDestroy.mockReturnValue(new Promise<void>(resolve => done = resolve))
        const wrapper = await mountDesktop()
        await deleteRow(wrapper, 0)

        apiMock.apiIngredientList.mockResolvedValue({ results: [makeIngredient({ id: 8 })], count: 7 })
        ;(wrapper.vm as any).selectedFood = makeFood({ id: 2, name: 'Salt' })
        ;(wrapper.vm as any).refreshPage()
        await flushPromises()
        done()
        await flushPromises()

        expect(bar(wrapper).props('itemsLength')).toBe(7)
    })

    it('keeps the pager on the rows shown when the next page cannot be loaded, and Next tries again', async () => {
        apiMock.apiIngredientList.mockResolvedValueOnce({ results: [makeIngredient({ id: 1, note: 'first page' })], count: 120 })
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({ results: [makeIngredient({ id: 2, note: 'second page' })], count: 120 })
        const wrapper = await mountDesktop()
        const next = async () => {
            await wrapper.get('[data-test="page-next"]').trigger('click')
            await flushPromises()
        }

        await next()
        expect(bar(wrapper).props('page')).toBe(1)
        expect(notes(wrapper)).toEqual(['first page'])

        await next()
        expect(pagesAsked()).toEqual([1, 2, 2])
        expect(bar(wrapper).props('page')).toBe(2)
        expect(notes(wrapper)).toEqual(['second page'])
    })

    it('reloads the page when every row on it is deleted and later pages hold more', async () => {
        apiMock.apiIngredientList.mockResolvedValueOnce({ results: [makeIngredient({ id: 1 })], count: 120 })
            .mockResolvedValue({ results: [makeIngredient({ id: 2, note: 'moved up' })], count: 119 })
        const wrapper = await mountDesktop()
        apiMock.apiIngredientList.mockClear()

        await deleteRow(wrapper, 0)

        expect(pagesAsked()).toEqual([1])
        expect(notes(wrapper)).toEqual(['moved up'])
    })
})
