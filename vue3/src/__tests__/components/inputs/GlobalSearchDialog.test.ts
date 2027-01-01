import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({ ...(await importOriginal<any>()), useMessageStore: () => ({ addError, addMessage: vi.fn(), addPreparedMessage: vi.fn() }) }))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/core', async (importOriginal) => ({ ...(await importOriginal<any>()), useStorage: (_k: string, d: any) => ({ value: d }) }))
vi.mock('@vueuse/router', () => ({ useRouteQuery: () => ({ value: false }) }))

import GlobalSearchDialog from '@/components/inputs/GlobalSearchDialog.vue'

describe('GlobalSearchDialog', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({ results: [], count: 0 })
        apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([])
        addError.mockReset()
    })
    afterEach(() => vi.useRealTimers())

    it('does not ask the server which recipes can be made now for every search, it shows names and no cards', async () => {
        const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }] })
        const wrapper = mount(GlobalSearchDialog, {
            global: {
                plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }), router],
                stubs: { VDialog: { template: '<div><slot/></div>' }, VClosableCardTitle: true },
            },
        })
        ;(wrapper.vm as any).searchQuery = 'soup'
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()
        expect(apiMock.apiRecipeList).toHaveBeenCalledWith(expect.objectContaining({ query: 'soup', makenowBadge: false }), expect.anything())
    })

    // the dialog is mounted on every page, so the whole recipe list (the biggest request a page makes) is fetched for a search nobody opens
    describe('loading the recipe list', () => {
        function mountClosed() {
            const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }] })
            return mount(GlobalSearchDialog, {
                global: {
                    plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }), router],
                    stubs: { VDialog: { template: '<div><slot/></div>' }, VClosableCardTitle: true },
                },
            })
        }

        it('does not fetch the recipe list while the search is closed', async () => {
            mountClosed()
            await flushPromises()

            expect(apiMock.apiRecipeFlatList).not.toHaveBeenCalled()
        })

        it('fetches it the first time the search opens, and not again when it is reopened', async () => {
            const wrapper = mountClosed()
            ;(wrapper.vm as any).dialog = true
            await flushPromises()
            ;(wrapper.vm as any).dialog = false
            await flushPromises()
            ;(wrapper.vm as any).dialog = true
            await flushPromises()

            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(1)
        })

        it('tries again at the next open when the first fetch failed, and does not fetch again once it has succeeded', async () => {
            apiMock.apiRecipeFlatList = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
            const wrapper = mountClosed()
            const reopen = async () => {
                ;(wrapper.vm as any).dialog = true
                await flushPromises()
                ;(wrapper.vm as any).dialog = false
                await flushPromises()
            }

            await reopen()
            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(1)
            expect(addError).toHaveBeenCalledTimes(1)
            await reopen()
            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(2)
            await reopen()
            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(2)
        })
    })

    // regression coverage (written after the dialog moved onto DialogShell, not test-first): the search box is part of the header, the results
    // are the body, and the way to the advanced search and Close are the footer
    describe('as a dialog', () => {
        // shows its content only while open, like the real dialog (which teleports it)
        const DialogStub = defineComponent({inheritAttrs: false, props: ['modelValue'], setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) }})

        async function openDialog() {
            const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }, { path: '/view/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } }] })
            const wrapper = mount(GlobalSearchDialog, {
                global: {
                    plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: { Search: 'Search', Advanced: 'Advanced', Close: 'Close', to_navigate: 'to navigate' } }, missingWarn: false, fallbackWarn: false }), router],
                    stubs: { VDialog: DialogStub },
                },
            })
            ;(wrapper.vm as any).dialog = true
            await flushPromises()
            return wrapper
        }

        it('has the search box in the header bar, under the title', async () => {
            const wrapper = await openDialog()

            const header = wrapper.get('.chrome-bar--top')
            expect(header.text()).toContain('Search')
            expect(header.find('input#id_global_search_input').exists()).toBe(true)
        })

        it('lists the results of what is typed and offers the advanced search and Close in the footer', async () => {
            apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([{ id: 3, name: 'Goulash' }])
            const wrapper = await openDialog()
            ;(wrapper.vm as any).searchQuery = 'goul'
            await vi.advanceTimersByTimeAsync(2000)
            await flushPromises()

            expect(wrapper.get('.dialog-stub').text()).toContain('to navigate')
            expect(wrapper.findAll('.v-card.mt-1 .v-card-title').map(c => c.text())).toEqual(['G Goulash', 'goul'])
            const footer = wrapper.get('.chrome-bar--bottom')
            expect(footer.text()).toContain('Advanced')
            expect(footer.text()).toContain('Close')
        })
    })
})

describe('GlobalSearchDialog results and keyboard', () => {
    const DialogStub = defineComponent({inheritAttrs: false, props: ['modelValue'], setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) }})
    let mounted: ReturnType<typeof mount>[] = []

    beforeEach(() => {
        vi.useFakeTimers()
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0})
        apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([])
        addError.mockReset()
    })
    afterEach(() => {
        mounted.forEach(w => w.unmount())
        mounted = []
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    async function mountSearch() {
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}, {path: '/advanced-search', name: 'SearchPage', component: {template: '<div/>'}}, {path: '/view/recipe/:id', name: 'RecipeViewPage', component: {template: '<div/>'}}]})
        const push = vi.spyOn(router, 'push').mockResolvedValue(undefined)
        const wrapper = mount(GlobalSearchDialog, {global: {
            plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {Search: 'Search', AllRecipes: 'All recipes'}}, missingWarn: false, fallbackWarn: false}), router],
            stubs: {VDialog: DialogStub},
        }})
        mounted.push(wrapper)
        await flushPromises()
        return {wrapper, push}
    }

    async function press(key: string, init: KeyboardEventInit = {}) {
        const event = new KeyboardEvent('keydown', {key, cancelable: true, ...init})
        window.dispatchEvent(event)
        await flushPromises()
        return event
    }

    async function openAndType(text: string) {
        const mount_ = await mountSearch()
        await press('k', {ctrlKey: true})
        await mount_.wrapper.get('input#id_global_search_input').setValue(text)
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()
        return mount_
    }

    // the avatar of a recipe without a picture shows the first letter of its name, so the card text starts with it
    const names = (w: ReturnType<typeof mount>) => w.findAll('.v-card.mt-1 .v-card-title').map(c => c.find('.v-avatar').exists() ? c.text().slice(1).trim() : c.text())
    const selected = (w: ReturnType<typeof mount>) => w.findAll('.dialog-stub .v-card.v-card--variant-tonal').map(c => names(w)[w.findAll('.dialog-stub .v-card.mt-1').findIndex(x => x.element === c.element)])

    it('opens on Ctrl+K and stops the browser from acting on it, but not on a plain k', async () => {
        const {wrapper} = await mountSearch()

        const plain = await press('k')
        expect(wrapper.find('input#id_global_search_input').exists()).toBe(false)
        expect(plain.defaultPrevented).toBe(false)

        const ctrl = await press('k', {ctrlKey: true})
        expect(wrapper.find('input#id_global_search_input').exists()).toBe(true)
        expect(ctrl.defaultPrevented).toBe(true)
    })

    it('opens on Cmd+K too, the shortcut of a Mac keyboard, and stops the browser from acting on it', async () => {
        const {wrapper} = await mountSearch()

        const cmd = await press('k', {metaKey: true})

        expect(wrapper.find('input#id_global_search_input').exists()).toBe(true)
        expect(cmd.defaultPrevented).toBe(true)
    })

    it('offers all recipes and the first five before anything is typed', async () => {
        apiMock.apiRecipeFlatList.mockResolvedValue([1, 2, 3, 4, 5, 6].map(id => ({id, name: `Recipe ${id}`})))
        const {wrapper} = await mountSearch()
        await press('k', {ctrlKey: true})

        expect(names(wrapper)).toEqual(['All recipes', 'Recipe 1', 'Recipe 2', 'Recipe 3', 'Recipe 4', 'Recipe 5'])
    })

    it('lists at most ten recipes whose name holds the typed text, ignoring case, then the advanced search', async () => {
        const soups = Array.from({length: 11}, (_, i) => ({id: i + 1, name: `Soup ${i + 1}`}))
        apiMock.apiRecipeFlatList.mockResolvedValue([{id: 99, name: 'Bread'}, ...soups])
        const {wrapper} = await openAndType('SOUP')

        expect(names(wrapper)).toEqual([...soups.slice(0, 10).map(s => s.name), 'SOUP'])
    })

    it('fills up with at most five of the server\'s results when fewer than three names match, none twice', async () => {
        apiMock.apiRecipeFlatList.mockResolvedValue([{id: 1, name: 'Leek soup'}])
        apiMock.apiRecipeList.mockResolvedValue({results: [1, 2, 3, 4, 5, 6].map(id => ({id, name: id === 1 ? 'Leek soup' : `Server ${id}`}))})
        const {wrapper} = await openAndType('leek')

        expect(names(wrapper)).toEqual(['Leek soup', 'Server 2', 'Server 3', 'Server 4', 'Server 5', 'leek'])
    })

    it('leaves the server\'s results out when three names match', async () => {
        apiMock.apiRecipeFlatList.mockResolvedValue([1, 2, 3].map(id => ({id, name: `Soup ${id}`})))
        apiMock.apiRecipeList.mockResolvedValue({results: [{id: 50, name: 'Server soup'}]})
        const {wrapper} = await openAndType('soup')

        expect(names(wrapper)).toEqual(['Soup 1', 'Soup 2', 'Soup 3', 'soup'])
    })

    it('reports a search that did not reach the server, but not one that was aborted', async () => {
        const failure = Object.assign(new Error('down'), {cause: new Error('offline')})
        apiMock.apiRecipeList.mockRejectedValue(failure)
        await openAndType('soup')
        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])

        addError.mockClear()
        mounted.forEach(w => w.unmount())
        mounted = []
        apiMock.apiRecipeList.mockRejectedValue(Object.assign(new Error('aborted'), {name: 'AbortError'}))
        await openAndType('soup')
        expect(addError).not.toHaveBeenCalled()

        // the shape the API client gives an abort: its own error around the browser's
        mounted.forEach(w => w.unmount())
        mounted = []
        apiMock.apiRecipeList.mockRejectedValue(Object.assign(new Error('fetch'), {name: 'FetchError', cause: {name: 'AbortError'}}))
        await openAndType('soup')
        expect(addError).not.toHaveBeenCalled()
    })

    it('moves the highlight with the arrows, stopping at the top, and Enter opens the highlighted recipe', async () => {
        apiMock.apiRecipeFlatList.mockResolvedValue([1, 2, 3].map(id => ({id: id * 10, name: `Soup ${id}`})))
        const {wrapper, push} = await openAndType('soup')
        expect(selected(wrapper)).toEqual(['Soup 1'])

        await press('ArrowDown')
        await press('ArrowDown')
        expect(selected(wrapper)).toEqual(['Soup 3'])
        await press('ArrowUp')
        expect(selected(wrapper)).toEqual(['Soup 2'])
        await press('ArrowUp')
        await press('ArrowUp')
        expect(selected(wrapper)).toEqual(['Soup 1'])
        await press('ArrowDown')
        await press('Enter')

        expect(push.mock.calls).toEqual([[{name: 'RecipeViewPage', params: {id: 20}}]])
        expect(wrapper.find('input#id_global_search_input').exists()).toBe(false)
    })

    const loading = (w: ReturnType<typeof mount>) => w.findComponent({name: 'VTextField'}).props('loading')

    it('shows on the search box that the recipe list is still loading', async () => {
        let arrive: (recipes: any[]) => void = () => {}
        apiMock.apiRecipeFlatList.mockReturnValue(new Promise(resolve => { arrive = resolve }))
        const {wrapper} = await mountSearch()
        await press('k', {ctrlKey: true})
        expect(loading(wrapper)).toBe(true)

        arrive([])
        await flushPromises()

        expect(loading(wrapper)).toBe(false)
    })

    it('shows on the search box that a search is running, also after one it replaced was aborted', async () => {
        apiMock.apiRecipeList.mockImplementation((_request: any, init: {signal: AbortSignal}) => new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})))
        }))
        const {wrapper} = await openAndType('so')
        expect(loading(wrapper)).toBe(true)

        await wrapper.get('input#id_global_search_input').setValue('soup')
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()

        expect(apiMock.apiRecipeList).toHaveBeenCalledTimes(2)
        expect(loading(wrapper)).toBe(true)
    })

    it('stops showing a running search once the box is emptied', async () => {
        apiMock.apiRecipeList.mockImplementation((_request: any, init: {signal: AbortSignal}) => new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})))
        }))
        const {wrapper} = await openAndType('so')

        await wrapper.get('input#id_global_search_input').setValue('')
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()

        expect(loading(wrapper)).toBe(false)
    })

    it('opens the advanced search with the typed text from its row', async () => {
        const {wrapper, push} = await openAndType('stew')

        await wrapper.findAll('.v-card.mt-1 .v-card-title').at(-1)!.trigger('click')

        expect(push.mock.calls).toEqual([[{name: 'SearchPage', query: {query: 'stew'}}]])
    })

    it('stops listening to the keyboard once it is gone', async () => {
        const {wrapper} = await mountSearch()
        wrapper.unmount()
        mounted = []

        const event = await press('k', {ctrlKey: true})
        expect(event.defaultPrevented).toBe(false)
    })
})

describe('GlobalSearchDialog, opening a result', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0})
        apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([{id: 3, name: 'Goulash'}])
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('goes to the recipe without writing to the console', async () => {
        const router = createRouter({history: createMemoryHistory(), routes: [
            {path: '/', component: {template: '<div/>'}},
            {path: '/recipe/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
            {path: '/advanced-search', name: 'SearchPage', component: {template: '<div/>'}},
        ]})
        const wrapper = mount(GlobalSearchDialog, {
            global: {
                plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), router],
                stubs: {VDialog: {template: '<div><slot/></div>'}, VClosableCardTitle: true},
            },
        })
        ;(wrapper.vm as any).dialog = true
        ;(wrapper.vm as any).searchQuery = 'goul'
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})

        ;(wrapper.vm as any).goToSelectedRecipe((wrapper.vm as any).searchResults.findIndex((result: any) => result.recipeId === 3))
        await flushPromises()

        expect(router.currentRoute.value.fullPath).toBe('/recipe/3')
        expect(log).not.toHaveBeenCalled()
    })
})

describe('GlobalSearchDialog search failure without a cause', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        resetApiMock()
        addError.mockReset()
        apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([])
    })
    afterEach(() => vi.useRealTimers())

    it('is reported', async () => {
        const failure = new Error('500')
        apiMock.apiRecipeList = vi.fn().mockRejectedValue(failure)
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}, {path: '/advanced-search', name: 'SearchPage', component: {template: '<div/>'}}]})
        const wrapper = mount(GlobalSearchDialog, {global: {
            plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), router],
            stubs: {VDialog: {template: '<div><slot/></div>'}, VClosableCardTitle: true},
        }})
        ;(wrapper.vm as any).searchQuery = 'soup'
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        wrapper.unmount()
    })
})
