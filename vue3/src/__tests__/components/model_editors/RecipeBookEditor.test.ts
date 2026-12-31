import {describe, it, expect, vi, beforeEach} from 'vitest'
import {shallowMount, mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import * as components from 'vuetify/components'

// useMessageStore lazily creates its store on first use, and the real store's setup calls
// useI18n() - fine when first triggered from a component's own setup/render, but this test
// invokes the page method directly (bypassing Vue's instance context), so the real store
// must be mocked out rather than lazily constructed mid-test.
const {addMessageMock} = vi.hoisted(() => ({addMessageMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({addMessage: addMessageMock, addError: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

// the preference store (page size) watches the address and uses the router
vi.mock('vue-router', () => ({useRoute: () => ({query: {}}), useRouter: () => ({push: () => Promise.resolve()})}))
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: (_key: string, value: any) => ref(value)}
})

import RecipeBookEditor from '@/components/model_editors/RecipeBookEditor.vue'
import {MessageType} from '@/stores/MessageStore'

function mountEditor() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return shallowMount(RecipeBookEditor, {
        global: {plugins: [createPinia(), i18n]},
    })
}

describe('RecipeBookEditor duplicate-recipe warning (script used $t, undefined outside templates)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        addMessageMock.mockReset()
    })

    it('addRecipeToBook does not throw and warns when the selected recipe is already in the book', () => {
        const wrapper = mountEditor()
        ;(wrapper.vm as any).recipeBookEntries = [{id: 1, book: 1, recipe: 5}]
        ;(wrapper.vm as any).selectedRecipe = {id: 5, name: 'Duplicate Recipe'}

        apiMock.apiRecipeBookEntryCreate = vi.fn()
        expect(() => (wrapper.vm as any).addRecipeToBook()).not.toThrow()
        expect(addMessageMock).toHaveBeenCalled()
        expect(addMessageMock.mock.calls).toEqual([[MessageType.WARNING, 'WarningRecipeBookEntryDuplicate', 5000]])
        expect(apiMock.apiRecipeBookEntryCreate).not.toHaveBeenCalled()
        expect((wrapper.vm as any).recipeBookEntries.map((e: any) => e.id)).toEqual([1])
        expect((wrapper.vm as any).selectedRecipe).toEqual({})
    })
})

describe('RecipeBookEditor list of recipes', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('does not ask the server which recipes can be made now, the table shows names and no cards', () => {
        apiMock.apiRecipeBookEntryList = vi.fn().mockResolvedValue({results: [], count: 0})
        const wrapper = mountEditor()
        ;(wrapper.vm as any).loadRecipeBookEntries({page: 1, sortBy: []})
        expect(apiMock.apiRecipeBookEntryList).toHaveBeenCalledWith(expect.objectContaining({makenowBadge: false}))
    })
})

describe('RecipeBookEditor paging', () => {
    beforeEach(() => {
        localStorage.clear()
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('pages the recipes of the book with the shared bar, not the table\'s own footer', async () => {
        apiMock.apiRecipeBookEntryList = vi.fn().mockResolvedValue({results: [], count: 120})
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const slotted = {template: '<div><slot/></div>'}
        const wrapper = mount(RecipeBookEditor, {
            global: {
                plugins: [createPinia(), i18n],
                stubs: {ModelEditorBase: {template: '<div><slot name="body"/></div>'}, VTabsWindow: slotted, VTabsWindowItem: slotted, TabStrip: true, ModelSelect: true, UserFileField: true, ClosableHelpAlert: true},
            },
        })
        await flushPromises()

        expect(wrapper.find('.v-data-table-footer').exists()).toBe(false)
        expect(wrapper.get('[data-test="page-range"]').text()).toMatch(/^1-\d+ \/ 120$/)

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeBookEntryList.mock.calls.at(-1)![0]).toMatchObject({page: 2})

        // no settings panel here: the bar has the size, and a new size shows the first page of it
        wrapper.findComponent({name: 'PaginationBar'}).vm.$emit('update:pageSize', 25)
        await flushPromises()

        expect(apiMock.apiRecipeBookEntryList.mock.calls.at(-1)![0]).toMatchObject({page: 1, pageSize: 25})
    })
})

describe('RecipeBookEditor add after clearing the select', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('does nothing instead of throwing', () => {
        apiMock.apiRecipeBookEntryCreate = vi.fn()
        const wrapper = mountEditor()
        ;(wrapper.vm as any).selectedRecipe = null

        expect(() => (wrapper.vm as any).addRecipeToBook()).not.toThrow()
        expect(apiMock.apiRecipeBookEntryCreate).not.toHaveBeenCalled()
    })
})

describe('RecipeBookEditor adding and removing recipes', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockReset()
    })

    const entry = (id: number, recipe: number) => ({id, book: 4, recipe})

    function mountBook() {
        const wrapper = mountEditor()
        const vm = wrapper.vm as any
        vm.editingObj = {id: 4, name: 'Weeknights'}
        vm.recipeBookEntries = [entry(11, 1), entry(12, 2), entry(13, 3)]
        return vm
    }

    const ids = (vm: any) => vm.recipeBookEntries.map((e: any) => e.id)

    it('adds a recipe that is not in the book yet, at the end, and empties the picker', async () => {
        apiMock.apiRecipeBookEntryCreate.mockResolvedValue(entry(14, 9))
        const vm = mountBook()
        vm.selectedRecipe = {id: 9, name: 'Soup'}

        vm.addRecipeToBook()
        await flushPromises()

        expect(apiMock.apiRecipeBookEntryCreate.mock.calls).toEqual([[{recipeBookEntry: {book: 4, recipe: 9}}]])
        expect(ids(vm)).toEqual([11, 12, 13, 14])
        expect(vm.selectedRecipe).toEqual({})
        expect(addMessageMock).not.toHaveBeenCalled()
    })

    it('removes the recipe and offers Undo, which puts it back where it was', async () => {
        apiMock.apiRecipeBookEntryDestroy = vi.fn().mockResolvedValue(undefined)
        apiMock.apiRecipeBookEntryCreate.mockResolvedValue(entry(21, 2))
        const vm = mountBook()

        vm.removeRecipeFromBook(vm.recipeBookEntries[1])
        await flushPromises()

        expect(apiMock.apiRecipeBookEntryDestroy.mock.calls).toEqual([[{id: 12}]])
        expect(ids(vm)).toEqual([11, 13])
        expect(addMessageMock.mock.calls.map(c => [c[0], c[1], c[4].label])).toEqual([[MessageType.SUCCESS, {title: 'Removed', text: ''}, 'Undo']])

        addMessageMock.mock.calls[0]![4].callback()
        await flushPromises()

        expect(apiMock.apiRecipeBookEntryCreate.mock.calls).toEqual([[{recipeBookEntry: {book: 4, recipe: 2}}]])
        expect(ids(vm)).toEqual([11, 21, 13])
    })

    it('keeps the recipe in the list when removing it fails, with no Undo', async () => {
        apiMock.apiRecipeBookEntryDestroy = vi.fn().mockRejectedValue(new Error('no'))
        const vm = mountBook()

        vm.removeRecipeFromBook(vm.recipeBookEntries[1])
        await flushPromises()

        expect(ids(vm)).toEqual([11, 12, 13])
        expect(addMessageMock).not.toHaveBeenCalled()
    })
})

describe('RecipeBookEditor a book with more than one page of recipes', () => {
    beforeEach(() => {
        localStorage.clear()
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockReset()
    })

    const entry = (id: number, recipe: number) => ({id, book: 4, recipe})
    const page = () => ({results: [entry(11, 1), entry(12, 2)], count: 40})

    /** the first page of two of a book with 40 recipes; `lookup` answers the question whether a recipe is in the book */
    async function openBook(lookup: () => Promise<any> = () => Promise.resolve({results: [], count: 0})) {
        apiMock.apiRecipeBookEntryList.mockImplementation((args: any) => args.recipe === undefined ? Promise.resolve(page()) : lookup())
        const vm = mountEditor().vm as any
        vm.editingObj = {id: 4, name: 'Weeknights'}
        vm.loadRecipeBookEntries({page: 1, itemsPerPage: 2})
        await flushPromises()
        return vm
    }

    const add = async (vm: any, recipe: number) => {
        vm.selectedRecipe = {id: recipe, name: 'Soup'}
        vm.addRecipeToBook()
        await flushPromises()
    }

    const ids = (vm: any) => vm.recipeBookEntries.map((e: any) => e.id)

    it('warns about a recipe that is in the book on another page, and does not add it', async () => {
        const vm = await openBook(() => Promise.resolve({results: [entry(30, 9)], count: 1}))

        await add(vm, 9)

        expect(apiMock.apiRecipeBookEntryList).toHaveBeenLastCalledWith(expect.objectContaining({book: 4, recipe: 9, makenowBadge: false}))
        expect(apiMock.apiRecipeBookEntryCreate).not.toHaveBeenCalled()
        expect(addMessageMock.mock.calls).toEqual([[MessageType.WARNING, 'WarningRecipeBookEntryDuplicate', 5000]])
        expect(ids(vm)).toEqual([11, 12])
        expect(vm.itemCount).toBe(40)
        expect(vm.selectedRecipe).toEqual({})
    })

    it('counts a recipe that is added', async () => {
        apiMock.apiRecipeBookEntryCreate.mockResolvedValue(entry(41, 9))
        const vm = await openBook()

        await add(vm, 9)

        expect(ids(vm)).toEqual([11, 12, 41])
        expect(vm.itemCount).toBe(41)
    })

    it('lists and counts a recipe once when add is pressed twice before the server answers', async () => {
        apiMock.apiRecipeBookEntryCreate.mockResolvedValue(entry(41, 9))
        const vm = await openBook()
        vm.selectedRecipe = {id: 9, name: 'Soup'}

        vm.addRecipeToBook()
        vm.addRecipeToBook()
        await flushPromises()

        expect(ids(vm)).toEqual([11, 12, 41])
        expect(vm.itemCount).toBe(41)
    })

    it('adds nothing and says so when the book cannot be searched', async () => {
        const vm = await openBook(() => Promise.reject(new Error('offline')))

        await add(vm, 9)

        expect(apiMock.apiRecipeBookEntryCreate).not.toHaveBeenCalled()
        expect(vm.itemCount).toBe(40)
        expect(vm.selectedRecipe).toEqual({id: 9, name: 'Soup'})
    })

    it('counts a removed recipe out, and in again on Undo', async () => {
        apiMock.apiRecipeBookEntryDestroy = vi.fn().mockResolvedValue(undefined)
        apiMock.apiRecipeBookEntryCreate.mockResolvedValue(entry(21, 2))
        const vm = await openBook()

        vm.removeRecipeFromBook(vm.recipeBookEntries[1])
        await flushPromises()
        expect(vm.itemCount).toBe(39)

        addMessageMock.mock.calls[0]![4].callback()
        await flushPromises()
        expect(vm.itemCount).toBe(40)
    })
})

describe('RecipeBookEditor removing the last recipe of a page', () => {
    beforeEach(() => {
        localStorage.clear()
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockReset()
    })

    const entry = (id: number) => ({id, book: 4, recipe: id})

    /** a book whose entries the server holds, shown two a page, at page `page` */
    async function openAt(page: number, ids: number[]) {
        let stored = ids.map(entry)
        apiMock.apiRecipeBookEntryList.mockImplementation((args: any) =>
            Promise.resolve({results: stored.slice((args.page - 1) * 2, args.page * 2), count: stored.length}))
        apiMock.apiRecipeBookEntryDestroy = vi.fn().mockImplementation(async (args: any) => {
            stored = stored.filter(e => e.id !== args.id)
        })
        apiMock.apiRecipeBookEntryCreate.mockImplementation(async () => {
            stored.push(entry(99))
            return entry(99)
        })
        const vm = mountEditor().vm as any
        vm.editingObj = {id: 4, name: 'Weeknights'}
        vm.loadRecipeBookEntries({page, itemsPerPage: 2})
        await flushPromises()
        return vm
    }

    const remove = async (vm: any, index: number) => {
        vm.removeRecipeFromBook(vm.recipeBookEntries[index])
        await flushPromises()
    }
    const shown = (vm: any) => [vm.tablePage, vm.recipeBookEntries.map((e: any) => e.id), vm.itemCount]

    it('goes to the page before when the last page is emptied', async () => {
        const vm = await openAt(2, [1, 2, 3])
        vm.pageSize = 2

        await remove(vm, 0)

        expect(shown(vm)).toEqual([1, [1, 2], 2])
    })

    it('fills an emptied page from the ones after it', async () => {
        const vm = await openAt(1, [1, 2, 3])
        vm.pageSize = 2

        await remove(vm, 0)
        await remove(vm, 0)

        expect(shown(vm)).toEqual([1, [3], 1])
    })

    it('takes both off when a second is removed before the first has come back', async () => {
        const vm = await openAt(1, [1, 2, 3])
        vm.pageSize = 2

        const [first, second] = vm.recipeBookEntries
        vm.removeRecipeFromBook(first)
        vm.removeRecipeFromBook(second)
        await flushPromises()

        expect(shown(vm)).toEqual([1, [3], 1])
    })

    it('shows the page as the server has it on an Undo after the page was filled again', async () => {
        const vm = await openAt(1, [1, 2, 3, 4, 5])
        vm.pageSize = 2
        await remove(vm, 0)
        await remove(vm, 0)

        addMessageMock.mock.calls.at(-1)![4].callback()
        await flushPromises()

        expect(shown(vm)).toEqual([1, [3, 4], 4])
    })

    it('shows the page as the server has it on an Undo when the next page arrived after the remove', async () => {
        const vm = await openAt(1, [1, 2, 3, 4, 5])
        vm.pageSize = 2
        let arrive: () => void = () => {}
        apiMock.apiRecipeBookEntryList.mockImplementationOnce(() => new Promise(resolve => {
            arrive = () => resolve({results: [entry(4), entry(5)], count: 4})
        }))

        vm.removeRecipeFromBook(vm.recipeBookEntries[0])
        vm.loadRecipeBookEntries({page: 2, itemsPerPage: 2})
        await flushPromises()
        arrive()
        await flushPromises()
        addMessageMock.mock.calls.at(-1)![4].callback()
        await flushPromises()

        expect(shown(vm)).toEqual([2, [4, 5], 5])
    })

    it('shows the page as the server has it on an Undo from another page', async () => {
        const vm = await openAt(2, [1, 2, 3])
        vm.pageSize = 2
        await remove(vm, 0)

        addMessageMock.mock.calls[0]![4].callback()
        await flushPromises()

        expect(shown(vm)).toEqual([1, [1, 2], 3])
    })

    it('stays on an empty first page when the book is empty', async () => {
        const vm = await openAt(1, [1])
        vm.pageSize = 2
        apiMock.apiRecipeBookEntryList.mockClear()

        await remove(vm, 0)

        expect(shown(vm)).toEqual([1, [], 0])
        expect(apiMock.apiRecipeBookEntryList).not.toHaveBeenCalled()
    })
})
