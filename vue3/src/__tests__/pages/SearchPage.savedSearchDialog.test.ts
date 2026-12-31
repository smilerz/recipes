/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * the "SavedSearch" dialog of the search page: name, include-sort checkbox, Create. Mounting copied from SearchPage.test.ts.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {defineComponent} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {h} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

// Track addError calls across the file without pulling useI18n into the test context.
const addErrorSpy = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => {
    const actual = await importOriginal<any>()
    return {
        ...actual,
        useMessageStore: () => ({
            addError: addErrorSpy,
            addPreparedMessage: vi.fn(),
            addMessage: vi.fn(),
            deleteAllMessages: vi.fn(),
            messages: [],
            snackbarQueue: [],
        }),
    }
})

import SearchPage from '@/pages/SearchPage.vue'

// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots, attrs}) { return () => h('div', {class: 'dialog-stub', 'data-max-width': attrs['max-width'] as string}, props.modelValue ? slots.default?.() : []) },
})

const HEAVY_STUBS: Record<string, any> = {
    // a navigation drawer needs a layout around it; here it only has to render its content
    VNavigationDrawer: {template: '<div><slot /></div>'},
    RecipeContextMenu: {render() { return h('div', {class: 'stub-recipe-context-menu'}) }},
    ClosableHelpAlert: {props: ['title', 'text'], render() { return h('div', {class: 'stub-help-alert'}) }},
    RecipeCard: {props: ['recipe'], render() { return h('div', {class: 'stub-recipe-card'}) }},
    KeywordsBar: {props: ['keywords'], render() { return h('div', {class: 'stub-keywords-bar'}) }},
    RandomIcon: {render() { return h('div', {class: 'stub-random-icon'}) }},
    BatchDeleteDialog: {render() { return h('div') }},
    BatchEditRecipeDialog: {render() { return h('div') }},
    // SelectionBar's real mobile/desktop menu-vs-inline-buttons split relies on Vuetify's
    // teleported v-menu positioning, which doesn't render in jsdom's zero-layout environment.
    // That responsive behavior is covered by SelectionBar's own test file - here we only need
    // SearchPage's dialog-wiring logic, so render both slots unconditionally and inline.
    SelectionBar: {
        props: ['selectedCount'],
        emits: ['close', 'select-all', 'select-none'],
        template: '<div><slot name="actions"/><slot name="actions-menu"/></div>',
    },
    ModelSelect: {props: ['model', 'modelValue'], render() { return h('div', {class: 'stub-model-select'}) }},
    ModelListSettingsPanel: {render() { return h('div', {class: 'stub-settings-panel'}) }},
    ModelListFilterChips: {props: ['filterDefs', 'getFilter', 'setFilter', 'clearFilter', 'clearAllFilters', 'activeFilterCount'], render() { return h('div', {class: 'stub-filter-chips'}) }},
}

// The fake clock replaces setImmediate once a test installs it, so keep the real one to model a router that is slow to finish.
const realSetImmediate = globalThis.setImmediate

function makeRouter(initialQuery: Record<string, any> = {}, delayTurns = 0) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', name: 'StartPage', component: {template: '<div/>'}},
            {path: '/advanced-search', name: 'SearchPage', component: {template: '<div/>'}},
            {path: '/recipe/view/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
        ],
    })
    if (delayTurns > 0) {
        router.beforeEach(async () => {
            for (let turn = 0; turn < delayTurns; turn++) await new Promise<void>(resolve => realSetImmediate(resolve))
        })
    }
    return {router, initialQuery}
}

async function mountSearchPage(initialQuery: Record<string, any> = {}, viewMode: 'table' | 'grid' = 'grid', deviceOverrides: Record<string, any> = {}, routerDelayTurns = 0, shallow = false) {
    const prePopulatePlugin: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.deviceSettings = {
                search_itemsPerPage: 25,
                search_viewMode: viewMode,
                search_visibleFilters: [],
                search_showStats: false,
                ...deviceOverrides,
            } as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulatePlugin)

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const {router} = makeRouter({}, routerDelayTurns)

    await router.push({path: '/advanced-search', query: initialQuery})
    await router.isReady()

    const wrapper = mount(SearchPage, {
        shallow,
        global: {
            plugins: [pinia, i18n, router],
            stubs: {...HEAVY_STUBS, VDialog: DialogStub},
        },
    })
    await flushPromises()
    return {wrapper, router}
}


const savedSearchDialog = (wrapper: any) => wrapper.findAll('.dialog-stub').find((d: any) => d.text().includes('SavedSearch'))

describe('SearchPage SavedSearch dialog', () => {
    beforeEach(() => {
        window.sessionStorage.clear()
        resetApiMock()
        addErrorSpy.mockReset()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiCustomFilterList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiRecipeStatsRetrieve = vi.fn().mockResolvedValue({total: 0})
        apiMock.apiCustomFilterCreate = vi.fn().mockResolvedValue({id: 9, name: 'Quick', search: {}})
    })

    it('is closed until saving the search opens it, then asks for a name without the sort option when nothing is sorted', async () => {
        const {wrapper} = await mountSearchPage()
        expect(savedSearchDialog(wrapper)).toBeUndefined()

        ;(wrapper.vm as any).dialog = true
        await flushPromises()
        const dialog = savedSearchDialog(wrapper)!

        expect(dialog.find('.v-card-title').text()).toContain('SavedSearch')
        expect(dialog.text()).toContain('Name')
        expect(dialog.find('.v-checkbox').exists()).toBe(false)
        expect(dialog.text()).toContain('Create')
    })

    it('creates the saved search under the typed name and closes', async () => {
        const {wrapper} = await mountSearchPage({query: 'soup'})
        ;(wrapper.vm as any).dialog = true
        await flushPromises()

        await savedSearchDialog(wrapper)!.find('input[type="text"]').setValue('Quick')
        await savedSearchDialog(wrapper)!.findAll('button').find((b: any) => b.text() == 'Create')!.trigger('click')
        await flushPromises()

        expect(apiMock.apiCustomFilterCreate).toHaveBeenCalledWith({customFilter: expect.objectContaining({name: 'Quick', type: 'RECIPE', search: expect.objectContaining({query: 'soup'})})})
        expect(savedSearchDialog(wrapper)).toBeUndefined()
    })

    it('offers to include the sort order when the search is sorted, and saves it only when ticked', async () => {
        const {wrapper} = await mountSearchPage({ordering: '-rating'})
        ;(wrapper.vm as any).dialog = true
        await flushPromises()
        const checkbox = savedSearchDialog(wrapper)!.find('.v-checkbox')
        expect(checkbox.exists()).toBe(true)
        expect(checkbox.text()).toContain('IncludeSortOrder')

        await savedSearchDialog(wrapper)!.findAll('button').find((b: any) => b.text() == 'Create')!.trigger('click')
        await flushPromises()
        const withoutSort = JSON.stringify((apiMock.apiCustomFilterCreate as any).mock.calls[0][0].customFilter.search)

        ;(wrapper.vm as any).dialog = true
        await flushPromises()
        await savedSearchDialog(wrapper)!.find('.v-checkbox input').setValue(true)
        await savedSearchDialog(wrapper)!.findAll('button').find((b: any) => b.text() == 'Create')!.trigger('click')
        await flushPromises()
        const withSort = JSON.stringify((apiMock.apiCustomFilterCreate as any).mock.calls[1][0].customFilter.search)

        expect(withoutSort).not.toContain('rating')
        expect(withSort).toContain('rating')
    })

    it('closes from the X of its header without saving anything', async () => {
        const {wrapper} = await mountSearchPage()
        ;(wrapper.vm as any).dialog = true
        await flushPromises()

        const buttons = savedSearchDialog(wrapper)!.findAll('.v-card-title .v-btn')
        expect(buttons).toHaveLength(1)
        await buttons[buttons.length - 1].trigger('click')

        expect(savedSearchDialog(wrapper)).toBeUndefined()
        expect(apiMock.apiCustomFilterCreate).not.toHaveBeenCalled()
        expect((wrapper.vm as any).dialog).toBe(false)
        expect((wrapper.vm as any).selectedCustomFilter).toBeNull()
    })

    it('is a small dialog, not as wide as the page', async () => {
        const {wrapper} = await mountSearchPage()
        ;(wrapper.vm as any).dialog = true
        await flushPromises()

        expect(Number.parseInt(savedSearchDialog(wrapper)!.attributes('data-max-width') ?? '9999')).toBeLessThanOrEqual(600)
        expect(savedSearchDialog(wrapper)!.attributes('data-max-width')).toBe('500px')
    })

    it('starts with an empty name each time saving opens it', async () => {
        const {wrapper} = await mountSearchPage({query: 'soup'})
        const nameInput = () => savedSearchDialog(wrapper)!.find('input[type="text"]')
        await (wrapper.vm as any).saveCustomFilter()
        await flushPromises()
        await nameInput().setValue('Left over')
        ;(wrapper.vm as any).dialog = false
        await flushPromises()

        await (wrapper.vm as any).saveCustomFilter()
        await flushPromises()

        expect((nameInput().element as HTMLInputElement).value).toBe('')
    })

    it('reports a refused create and selects no saved search', async () => {
        const failure = new Error('name taken')
        apiMock.apiCustomFilterCreate = vi.fn().mockRejectedValue(failure)
        const {wrapper} = await mountSearchPage({query: 'soup'})
        ;(wrapper.vm as any).dialog = true
        await flushPromises()

        await savedSearchDialog(wrapper)!.find('input[type="text"]').setValue('Quick')
        await savedSearchDialog(wrapper)!.findAll('button').find((b: any) => b.text() == 'Create')!.trigger('click')
        await flushPromises()

        expect(addErrorSpy.mock.calls.map(call => call[1])).toEqual([failure])
        expect((wrapper.vm as any).selectedCustomFilter).toBeNull()
        expect((wrapper.vm as any).loading).toBeFalsy()
    })
})
