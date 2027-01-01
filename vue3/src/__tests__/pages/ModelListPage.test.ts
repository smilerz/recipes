import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, defineComponent, h } from 'vue'

// the real store needs a component's setup to be created; the page only tells it about errors
const {addError, addPreparedMessage} = vi.hoisted(() => ({addError: vi.fn(), addPreparedMessage: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn(), addPreparedMessage}),
}))
import { flushPromises } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { mountPage } from '@/__tests__/pages/page-mount-helper'
import BatchDeleteDialog from '@/components/dialogs/BatchDeleteDialog.vue'
import { makeUser, makeGroup, makeSpace, makeUserSpace, makeUserPreference } from '@/__tests__/factories'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { setTestDisplay } from '@/__tests__/testDisplay'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

const mockList = vi.fn().mockResolvedValue({ results: [], count: 0 })

const mockTreeModel = {
    model: {
        name: 'Food',
        icon: 'fa-solid fa-carrot',
        localizationKey: 'Food',
        localizationKeyDescription: 'FoodDescription',
        disableCreate: false,
        disableSearch: false,
        disableDelete: false,
        disableList: false,
        disableUpdate: false,
        isMerge: true,
        isAdvancedDelete: true,
        isTree: true,
        listSettings: { treeEnabled: true, settingsKey: 'Food' },
        tableHeaders: [{ title: 'Name', key: 'name' }, { title: 'Actions', key: 'action' }],
    },
    list: mockList,
    stats: vi.fn().mockResolvedValue({}),
    getTableHeaders: () => [{ title: 'Name', key: 'name' }, { title: 'Actions', key: 'action' }],
    getLabel: (obj: any) => obj?.name ?? '',
}

// the resolver stands in for the real one; with `byRoute` on, the model's name is the one the real resolver gives the string it is asked for
const resolver = vi.hoisted(() => ({byRoute: false, real: false}))
vi.mock('@/types/Models', async () => {
    const actual = await vi.importActual<any>('@/types/Models')
    return {
        ...actual,
        getGenericModelFromString: (name: string, t: any) => resolver.real
            ? actual.getGenericModelFromString(name, t)
            : resolver.byRoute
            ?{...mockTreeModel, model: {...mockTreeModel.model, name: actual.getGenericModelFromString(name, t).model.name}}
            : mockTreeModel,
    }
})

// treeViewEnabled allows tests to simulate the user having tree view enabled.
// Injected into the TANDOOR_DEVICE_SETTINGS storage so Pinia's useUserPreferenceStore
// sees Food_treeView=true and treeActive flips false→true during model init (the bug).
let treeViewEnabled = false

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (key: string, defaultValue: any) => {
            if (key === 'TANDOOR_DEVICE_SETTINGS' && treeViewEnabled) {
                return ref({ ...(typeof defaultValue === 'object' ? defaultValue : {}), Food_treeView: true })
            }
            return ref(defaultValue)
        },
        useTitle: () => ref(''),
        useResizeObserver: () => ({ stop: vi.fn() }),
    }
})

// Mutable per-test override: default returns the defaultValue, but tests can
// override specific keys (e.g. page=2) to reproduce FOOD-01.
const routeQueryOverrides: Record<string, any> = {}
// Cache the ref per key so a test can mutate it after mount (e.g. type a query).
const routeQueryRefs: Record<string, any> = {}
vi.mock('@vueuse/router', async () => {
    const { ref } = await import('vue')
    return {
        useRouteQuery: (key: string, defaultValue: any, opts?: any) => {
            if (!(key in routeQueryRefs)) {
                routeQueryRefs[key] = ref(key in routeQueryOverrides ? routeQueryOverrides[key] : defaultValue)
            }
            return routeQueryRefs[key]
        },
    }
})

import {PreparedMessage} from '@/stores/MessageStore'
import ModelListPage from '@/pages/ModelListPage.vue'

// the role the signed-in user has in the space: a plain user, an admin, or the space owner (who is an admin too)
function signInAs(role: 'user' | 'admin' | 'owner') {
    const store = useUserPreferenceStore()
    store.userSettings = makeUserPreference({ user: makeUser({ id: 5 }) }) as any
    store.activeSpace = makeSpace({ id: 1, createdBy: makeUser({ id: role === 'owner' ? 5 : 9 }) }) as any
    store.userSpaces = [makeUserSpace({ space: 1, groups: [makeGroup({ name: role === 'user' ? 'user' : 'admin' })] })] as any
}

const USER_SPACE_HEADER_ACTIONS = [
    { type: 'button', key: 'createUser', labelKey: 'CreateUser', icon: 'fa-solid fa-user-plus', dialogKey: 'createUser', requires: 'admin' },
    { type: 'button', key: 'invites', labelKey: 'Invites', icon: 'fa-solid fa-link', routeName: 'ModelListPage', routeParams: { model: 'InviteLink' }, requires: 'owner' },
]

describe('ModelListPage', () => {
    beforeEach(() => {
        resetApiMock()
        mockList.mockReset().mockResolvedValue({ results: [], count: 0 })
        for (const k of Object.keys(routeQueryOverrides)) delete routeQueryOverrides[k]
        for (const k of Object.keys(routeQueryRefs)) delete routeQueryRefs[k]
        treeViewEnabled = false
        resolver.byRoute = false
        resolver.real = false
    })

    // the history is a list of recipes looked at: a row leads to its recipe, and the list offers no way to empty it
    it.each([['a desktop', 0, 'ModelListDataTable', 'tbody tr'], ['a phone', 9999, 'ModelListMobileView', '.mobile-list-content .v-list-item']])(
        'opens the recipe of a history row clicked on %s', async (_, mobileBreakpoint, list, row) => {
            if (mobileBreakpoint) setTestDisplay({ mobileBreakpoint })
            resolver.real = true
            apiMock.apiViewLogList.mockResolvedValue({ results: [{ id: 3, recipe: 42, recipeName: 'Soup', createdAt: new Date() }], count: 1 } as any)
            // the phone list is the real one; the table asks for its first page itself
            const wrapper = mountPage(ModelListPage, { props: { model: 'ViewLog' }, global: { stubs: { [list]: false } } })
            await flushPromises()
            const push = vi.spyOn(wrapper.vm.$router, 'push')

            await wrapper.get(row).trigger('click')

            expect(push.mock.calls).toEqual([[{ name: 'RecipeViewPage', params: { id: 42 } }]])
        })

    it('renders back button', async () => {
        const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()
        expect(wrapper.text()).toContain('Back')

        const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})
        const back = wrapper.get('[data-test="page-back"]')
        expect(back.text()).toBe('Back')
        await back.trigger('click')
        expect(go.mock.calls).toEqual([[-1]])
        go.mockRestore()
    })

    it('stays in select mode after a batch dialog has done its work', async () => {
        const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()
        ;(wrapper.vm as any).selectMode = true
        await flushPromises()

        wrapper.findComponent(BatchDeleteDialog).vm.$emit('change')
        await flushPromises()

        expect((wrapper.vm as any).selectMode).toBe(true)
    })

    // a slow list answers out of order while someone types
    it('ignores the answer to a search that a newer one has replaced', async () => {
        const answers: Array<(r: any) => void> = []
        const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()
        mockList.mockImplementation(() => new Promise(resolve => answers.push(resolve)))

        ;(wrapper.vm as any).loadItems({page: 1, itemsPerPage: 25})
        ;(wrapper.vm as any).loadItems({page: 1, itemsPerPage: 25})
        answers[1]({results: [{id: 2, name: 'newer'}], count: 1})
        await flushPromises()
        answers[0]({results: [{id: 1, name: 'older'}], count: 9})
        await flushPromises()

        expect((wrapper.vm as any).itemCount).toBe(1)
        expect((wrapper.vm as any).items.map((i: any) => i.name)).toEqual(['newer'])
    })

    it('keeps loading, and does not go back to page 1, when a replaced search fails late', async () => {
        const answers: Array<{resolve: (r: any) => void, reject: (e: any) => void}> = []
        const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()
        mockList.mockClear().mockImplementation(() => new Promise((resolve, reject) => answers.push({resolve, reject})))

        ;(wrapper.vm as any).loadItems({page: 2, itemsPerPage: 25})
        ;(wrapper.vm as any).loadItems({page: 2, itemsPerPage: 25})
        answers[0].reject({response: {status: 404}})
        await flushPromises()

        expect((wrapper.vm as any).loading).toBe(true)
        expect(mockList).toHaveBeenCalledTimes(2)
    })

    // The route string is whatever the URL says (/list/food as well as /list/Food); the model it resolves to is what decides
    // which batch dialog is rendered. A lowercase URL used to leave Batch Edit silently doing nothing.
    it.each(['Food', 'food', 'FOOD'])('renders the Batch Edit Food dialog for the route /list/%s', async (route) => {
        resolver.byRoute = true
        const wrapper = mountPage(ModelListPage, { props: { model: route } })
        await flushPromises()
        expect(wrapper.find('.stub-batch-edit-food-dialog').exists()).toBe(true)
        expect(wrapper.find('.stub-batch-edit-user-space-dialog').exists()).toBe(false)
    })

    it.each(['UserSpace', 'userspace'])('renders the Batch Edit User Space dialog for the route /list/%s', async (route) => {
        resolver.byRoute = true
        const wrapper = mountPage(ModelListPage, { props: { model: route } })
        await flushPromises()
        expect(wrapper.find('.stub-batch-edit-user-space-dialog').exists()).toBe(true)
        expect(wrapper.find('.stub-batch-edit-food-dialog').exists()).toBe(false)
    })

    it('opens the create-user dialog from the UserSpace list header, and only there', async () => {
        mockTreeModel.model.name = 'UserSpace'
        ;(mockTreeModel.model as any).headerActions = USER_SPACE_HEADER_ACTIONS
        try {
            const wrapper = mountPage(ModelListPage, { props: { model: 'UserSpace' } })
            signInAs('admin')
            await flushPromises()
            expect(wrapper.find('.stub-user-space-create-user-dialog').attributes('data-open')).toBe('false')

            const button = wrapper.findAll('button').find(b => b.text().includes('CreateUser'))
            expect(button, 'the header action renders as a button').toBeDefined()
            await button!.trigger('click')
            await flushPromises()

            expect(wrapper.find('.stub-user-space-create-user-dialog').attributes('data-open')).toBe('true')
        } finally {
            mockTreeModel.model.name = 'Food'
            delete (mockTreeModel.model as any).headerActions
        }

        const food = mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()
        expect(food.find('.stub-user-space-create-user-dialog').exists()).toBe(false)
    })

    it.each([
        ['a plain user', 'user', [], ['CreateUser', 'Invites']],
        ['an admin who is not the owner', 'admin', ['CreateUser'], ['Invites']],
        ['the space owner', 'owner', ['CreateUser', 'Invites'], []],
    ] as const)('shows %s only the header buttons they can use', async (_name, role, shown, hidden) => {
        mockTreeModel.model.name = 'UserSpace'
        ;(mockTreeModel.model as any).headerActions = USER_SPACE_HEADER_ACTIONS
        try {
            const wrapper = mountPage(ModelListPage, { props: { model: 'UserSpace' } })
            signInAs(role)
            await flushPromises()

            const labels = wrapper.findAll('button, a').map(b => b.text())
            for (const label of shown) expect(labels.some(l => l.includes(label)), `${label} is shown`).toBe(true)
            for (const label of hidden) expect(labels.some(l => l.includes(label)), `${label} is hidden`).toBe(false)
        } finally {
            mockTreeModel.model.name = 'Food'
            delete (mockTreeModel.model as any).headerActions
        }
    })

    it('FOOD-01: page=2 URL param is not reset to page=1 by treeActive init on a tree model', async () => {
        // Simulate navigating to ?page=2 when the user has tree view enabled.
        // Bug: treeActive transitions false→true in onBeforeMount (model not yet set → model set),
        // which fires watch([ordering, filterParams, treeActive]) → loadItems({page:1}),
        // overriding the URL page param and snapping the view back to page 1.
        treeViewEnabled = true   // simulate user having tree view on in localStorage
        routeQueryOverrides['page'] = 2

        mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()

        const pageCalls = mockList.mock.calls.map((c: any[]) => c[0]?.page)
        expect(
            pageCalls,
            `list() was called with page=1 — treeActive init reset the page. All page calls: ${JSON.stringify(pageCalls)}`
        ).not.toContain(1)
    })

    it('the very first filter/ordering change ever is not swallowed by the shared skip-first guard', async () => {
        // Bug: watch([ordering, filterParams, treeActive]) unconditionally skips its
        // very first firing, on the assumption there's always an init-caused
        // treeActive false->true flip to absorb it harmlessly (see FOOD-01 above).
        // That assumption only holds when tree view is enabled. With tree view OFF
        // (the default — treeActive never changes), the watcher's first-ever firing
        // IS the user's own first filter/ordering interaction, and the guard eats it:
        // URL/chip update, but no fetch. A second, differing interaction then works
        // normally because the flag is already consumed.
        mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()

        mockList.mockClear()
        // '-name' (not 'name') so it actually suspends tree mode and is sent as
        // effectiveOrdering — 'name' alone is treated as tree-compatible and suppressed.
        routeQueryRefs['ordering'].value = '-name'
        await flushPromises()

        const calls = mockList.mock.calls.map((c: any[]) => c[0]?.ordering)
        expect(
            calls,
            `list() was never called after the first-ever ordering change — calls: ${JSON.stringify(calls)}`
        ).toContain('-name')
    })

    it('R09-2: searching while on page>1 reloads at page 1, never requesting the stale page', async () => {
        // On page 2, entering a query must reset to page 1 before the request fires.
        // Bug: the desktop table re-fetched on :search change with the stale page,
        // yielding GET ?page=2&query=... → backend 404 (out of range) before recovering.
        routeQueryOverrides['page'] = 2
        mountPage(ModelListPage, { props: { model: 'Food' } })
        await flushPromises()

        mockList.mockClear()   // ignore the initial page-2 load
        routeQueryRefs['query'].value = 'choc'
        await flushPromises()

        const calls = mockList.mock.calls.map((c: any[]) => c[0])
        expect(
            calls.some(c => c?.page === 2 && c?.query === 'choc'),
            `a stale out-of-range request fired: ${JSON.stringify(calls)}`
        ).toBe(false)
        expect(
            calls.some(c => c?.page === 1 && c?.query === 'choc'),
            `expected a page-1 reload for the new query: ${JSON.stringify(calls)}`
        ).toBe(true)
    })

    // each list has its own page size: the one chosen on the Food list is not the Unit list's
    it('keeps the page size chosen on a list for that list only', async () => {
        const wrapper = mountPage(ModelListPage, {props: {model: 'Food'}})
        await flushPromises()

        ;(wrapper.vm as any).loadItems({page: 1, itemsPerPage: 25})
        await flushPromises()

        const settings = useUserPreferenceStore().deviceSettings
        expect(settings.general_pageSizes).toEqual({Food: 25})
        expect(settings.general_tableItemsPerPage).toBe(50)
    })

    // the page number lives in the URL, so a reload, a bookmark or emptying the last page can ask for a page the list no longer has
    describe('a page past the end of the list', () => {
        beforeEach(() => {
            addError.mockClear()
            addPreparedMessage.mockClear()
        })
        const notFound = () => Object.assign(new Error('Not Found'), {response: {status: 404}})

        it('shows the first page instead, with a not found message', async () => {
            routeQueryOverrides['page'] = 3
            mockList.mockImplementation((params: any) => params.page > 1 ? Promise.reject(notFound()) : Promise.resolve({results: [], count: 0}))
            const wrapper = mountPage(ModelListPage, {props: {model: 'Food'}})
            await flushPromises()
            mockList.mockClear()
            ;(wrapper.vm as any).loadItems({page: 3})
            await flushPromises()

            expect(mockList.mock.calls.map((c: any[]) => c[0]?.page)).toEqual([3, 1])
            expect(routeQueryRefs['page'].value).toBe(1)
            expect(addPreparedMessage).toHaveBeenCalledWith(PreparedMessage.NOT_FOUND)
            expect(addError).not.toHaveBeenCalled()
            expect(wrapper.find('[data-test="past-end"]').exists()).toBe(false)
        })

        // deleting the last item of the last page is not the user asking for a page that is not there
        it('steps back to page 1 on its own after a task emptied the page', async () => {
            routeQueryOverrides['page'] = 3
            const wrapper = mountPage(ModelListPage, {props: {model: 'Food'}})
            await flushPromises()
            mockList.mockClear()
            mockList.mockImplementation((params: any) => params.page > 1 ? Promise.reject(notFound()) : Promise.resolve({results: [], count: 0}))

            ;(wrapper.vm as any).reloadAfterMutation()
            await flushPromises()

            expect(mockList.mock.calls.map((c: any[]) => c[0]?.page)).toEqual([3, 1])
            expect(addPreparedMessage).not.toHaveBeenCalled()
            expect(wrapper.find('[data-test="past-end"]').exists()).toBe(false)
        })

        it('still reports a 404 for page 1, and does not ask again', async () => {
            mockList.mockImplementation(() => Promise.reject(notFound()))
            mountPage(ModelListPage, {props: {model: 'Food'}})
            await flushPromises()
            addError.mockClear()
            mockList.mockClear()
            routeQueryRefs['query'].value = 'x'
            await flushPromises()

            expect(mockList).toHaveBeenCalledTimes(1)
            expect(addError).toHaveBeenCalled()
        })
    })

    // the rows of before stay, so the page has to say they are not what was asked for
    it('says a failed load above the list and loads it again on Retry', async () => {
        const wrapper = mountPage(ModelListPage, {props: {model: 'Food'}})
        await flushPromises()
        mockList.mockClear().mockRejectedValueOnce(new Error('server down'))
        routeQueryRefs['query'].value = 'x'
        await flushPromises()

        expect(wrapper.find('.request-state__bar').exists()).toBe(true)
        expect(wrapper.find('.v-data-table-rows-no-data').exists()).toBe(false)
        await wrapper.get('.request-state__bar button').trigger('click')
        await flushPromises()

        expect(mockList).toHaveBeenCalledTimes(2)
        expect(mockList.mock.calls[1]![0]).toEqual(mockList.mock.calls[0]![0])
        expect(wrapper.find('.request-state__bar').exists()).toBe(false)
    })

    it('does not keep the numbers of the list of before when the model changes', async () => {
        const wrapper = mountPage(ModelListPage, {props: {model: 'Food'}})
        await flushPromises()
        ;(wrapper.vm as any).stats = {totalCount: 7}
        ;(wrapper.vm as any).rawItems = [{id: 1, name: 'Flour'}]
        mockList.mockImplementation(() => new Promise(() => {}))

        await wrapper.setProps({model: 'Unit'})
        await flushPromises()

        expect((wrapper.vm as any).stats).toEqual({})
        expect((wrapper.vm as any).rawItems).toEqual([])
    })

    // switching space is something you do, so it is a button; the chip beside it only says which space is the current one
    it('offers a button to switch to another space', async () => {
        mockTreeModel.model.name = 'Space'
        const stubs = { ModelListDataTable: { template: '<div><slot name="item.active" :item="{id: 2, name: \'Other\'}"/></div>' } }
        try {
            const wrapper = mountPage(ModelListPage, { props: { model: 'Space' }, global: { stubs } })
            const store = useUserPreferenceStore()
            store.activeSpace = makeSpace({ id: 1 }) as any
            const switchSpace = vi.spyOn(store, 'switchSpace').mockImplementation(() => undefined as any)
            await flushPromises()

            const button = wrapper.get('[data-test="space-select"]')
            expect(button.element.tagName).toBe('BUTTON')
            await button.trigger('click')
            expect(switchSpace).toHaveBeenCalled()
        } finally {
            mockTreeModel.model.name = 'Food'
        }
    })

    // the stats of the list sit above the footer with the page buttons, on a desktop table and on a phone list alike: the page fills the slot of
    // the table (its bottom) or of the phone list (before its footer) with the card
    describe('stats card of the list', () => {
        const listSettings = mockTreeModel.model.listSettings
        // the table and the phone list show only the slot the page is meant to fill with the card
        const stubs = {
            // like the real table, it asks for its first page as soon as it is shown
            ModelListDataTable: { emits: ['update:options'], mounted() { (this as any).$emit('update:options', { page: 1, itemsPerPage: 25 }) }, template: '<div class="stub-table"><slot name="bottom"/></div>' },
            ModelListMobileView: { template: '<div class="stub-phone-list"><slot name="before-footer"/></div>' },
            VDataTableFooter: { template: '<div class="v-data-table-footer"/>' },
        }

        beforeEach(() => {
            mockList.mockResolvedValue({ results: [{ id: 1, name: 'Butter' }], count: 1 })
            // the model of these lists has a stats card and a list for phones, as Food does
            mockTreeModel.model.listSettings = { ...listSettings, statsFooter: true, mobileList: true, defaults: { showStats: true } } as any
            ;(mockTreeModel.model as any).isPaginated = true
        })

        afterEach(() => {
            mockTreeModel.model.listSettings = listSettings
            delete (mockTreeModel.model as any).isPaginated
        })

        // the card shows no error of its own
        it('says so when the numbers are not found', async () => {
            addError.mockClear()
            const stats = (mockTreeModel as any).stats
            // the page reads them more than once on opening, and only the newest answer counts
            stats.mockRejectedValue({response: {status: 404, clone: () => ({json: async () => ({})})}})
            mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs } })
            await flushPromises()

            expect(addError).toHaveBeenCalled()
            stats.mockResolvedValue({})
        })

        it('is above the footer of the table on a desktop', async () => {
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs } })
            await flushPromises()

            expect(wrapper.find('.stub-table .stub-model-list-stats-footer').exists()).toBe(true)
            // one card, ahead of the page's own paging bar
            const cards = wrapper.findAll('.stub-model-list-stats-footer')
            expect(cards).toHaveLength(1)
            const pager = wrapper.get('[data-test="pagination-bar"]').element
            expect(cards[0].element.compareDocumentPosition(pager) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        })

        it('is followed by the paging bar, which pages the table', async () => {
            mockList.mockResolvedValue({ results: [{ id: 1, name: 'Butter' }], count: 100 })
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs } })
            await flushPromises()

            await wrapper.get('[data-test="page-next"]').trigger('click')
            await flushPromises()

            expect(mockList.mock.calls.at(-1)![0].page).toBe(2)
        })

        // edge to edge, like the head: a bar inside the page's column is inset by its margins
        it.each([['a desktop', 0], ['a phone', 9999]])('has the paging bar outside the page column on %s', async (_, mobileBreakpoint) => {
            if (mobileBreakpoint) setTestDisplay({ mobileBreakpoint })
            mockList.mockResolvedValue({ results: [{ id: 1, name: 'Butter' }], count: 100 })
            // like the real phone list, the stand-in asks for its first page as soon as it is shown
            const ModelListMobileView = { emits: ['update:options'], mounted() { (this as any).$emit('update:options', { page: 1, itemsPerPage: 25 }) }, template: '<div class="stub-phone-list"><slot name="before-footer"/></div>' }
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs: { ...stubs, ModelListMobileView } } })
            await flushPromises()

            const bars = wrapper.findAll('[data-test="pagination-bar"]')
            expect(bars).toHaveLength(1)
            expect(bars[0].element.closest('.v-container')).toBeNull()
        })

        it('is above the footer of the list on a phone', async () => {
            setTestDisplay({ mobileBreakpoint: 9999 })
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs } })
            await flushPromises()

            expect(wrapper.find('.stub-phone-list .stub-model-list-stats-footer').exists()).toBe(true)
            expect(wrapper.findAll('.stub-model-list-stats-footer')).toHaveLength(1)
        })
    })

    // the actions at the top of a list (Back and the create button, the search and filter toolbar, the selection bar) are one bar: it steps
    // aside while the page scrolls down and is back on the first scroll up
    describe('top bar', () => {
        // the head pins once the description is closed (open, it scrolls with the page)
        const closeDescription = async (wrapper: ReturnType<typeof mountPage>) => {
            if (wrapper.find('[data-test="model-description"]').exists()) {
                (wrapper.get('[data-test="description-toggle"]').element as HTMLButtonElement).click()
                await flushPromises()
            }
        }

        // one head in two states, its controls in the same place in both: the info button opens and closes the description
        it('opens the description under the title row, where the info button becomes an up arrow, and pins the head while closed', async () => {
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
            await flushPromises()
            const info = () => wrapper.get('[data-test="description-toggle"]').element as HTMLButtonElement
            const open = () => wrapper.find('[data-test="page-description"] [data-test="model-description"]').exists()
            const backs = () => wrapper.findAll('button').filter(b => b.text() === 'Back')
            if (!open()) {
                info().click()
                await flushPromises()
            }
            expect(info().querySelector('.fa-chevron-up')).not.toBeNull()
            expect(info().getAttribute('aria-expanded')).toBe('true')
            expect(wrapper.findAll('[data-test="page-title"]')).toHaveLength(1)
            expect(backs()).toHaveLength(1)
            expect(wrapper.find('.chrome-bar--top').exists()).toBe(false)

            info().click()
            await flushPromises()

            expect(open()).toBe(false)
            expect(info().querySelector('.fa-circle-info')).not.toBeNull()
            expect(info().getAttribute('aria-expanded')).toBe('false')
            const bar = wrapper.get('.chrome-bar--top')
            expect(bar.text()).toContain('Back')
            expect(bar.find('.stub-list-toolbar').exists()).toBe(true)
        })

        // Reset (search, filters and sort) sits with the chips of what it resets, not in the toolbar
        it('has Reset in the chip row, not the toolbar, once the search is changed', async () => {
            routeQueryOverrides['query'] = 'butter'
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
            await flushPromises()
            await closeDescription(wrapper)

            const bar = wrapper.get('.chrome-bar--top')
            expect(bar.get('.stub-model-list-filter-chips').attributes('show-reset')).toBe('true')
            expect(bar.get('.stub-list-toolbar').attributes('show-reset')).not.toBe('true')
        })

        // clearing the filters rewrites the whole URL from what the route holds at that moment; the search and the sort written at once with it
        // were overwritten by that stale copy, so a reset left the search in the URL and it came back on reload
        it('resets the filters first and the search and the sort after, so the one does not overwrite the other', async () => {
            routeQueryOverrides['query'] = 'butter'
            routeQueryOverrides['ordering'] = '-name'
            const chips = { emits: ['reset'], template: '<button class="stub-reset" @click="$emit(\'reset\')"/>' }
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs: { ModelListFilterChips: chips } } })
            await flushPromises()

            await wrapper.get('.stub-reset').trigger('click')
            expect(routeQueryRefs['query'].value).toBe('butter')
            expect(routeQueryRefs['ordering'].value).toBe('-name')

            await flushPromises()
            expect(routeQueryRefs['query'].value).toBe('')
            expect(routeQueryRefs['ordering'].value).toBe('')
        })

        it('has no chip row when nothing is set', async () => {
            const wrapper = mountPage(ModelListPage, { props: { model: 'Food' } })
            await flushPromises()

            expect(wrapper.find('.chrome-bar--top .stub-model-list-filter-chips').exists()).toBe(false)

            // with the description closed the head is pinned, so the bar is there for the chips to be in
            await closeDescription(wrapper)
            expect(wrapper.get('.chrome-bar--top').find('.stub-list-toolbar').exists()).toBe(true)
            expect(wrapper.find('.stub-model-list-filter-chips').exists()).toBe(false)
        })

    })
})

// a row action that asks for confirmation: which question, and what a yes and a no do
describe('ModelListPage row actions that need confirmation', () => {
    const open = vi.fn()
    const Confirm = defineComponent({ setup(_, { expose }) { expose({ open }); return () => h('span') } })
    const ActionMenu = defineComponent({ name: 'ActionMenu', props: ['item'], emits: ['action'], template: '<div/>' })
    // shows the flag of the listed row, asks for the first page like the real table, and hands the page a copy of the row
    const Table = defineComponent({
        props: ['items'],
        emits: ['update:options'],
        mounted() { (this as any).$emit('update:options', { page: 1, itemsPerPage: 25 }) },
        template: '<div><span class="flag">{{ items[0]?.onhand }}</span><slot v-if="items[0]" name="item.action" :item="{...items[0]}"/></div>',
    })
    const partialUpdate = vi.fn()

    beforeEach(() => {
        resetApiMock()
        open.mockReset()
        partialUpdate.mockReset().mockResolvedValue({})
        addPreparedMessage.mockClear()
        for (const k of Object.keys(routeQueryOverrides)) delete routeQueryOverrides[k]
        for (const k of Object.keys(routeQueryRefs)) delete routeQueryRefs[k]
        treeViewEnabled = false
        resolver.byRoute = false
        ;(mockTreeModel as any).partialUpdate = partialUpdate
    })

    afterEach(() => {
        delete (mockTreeModel.model as any).actionDefs
        delete (mockTreeModel as any).partialUpdate
    })

    async function run(action: Record<string, any>, onhand = false) {
        ;(mockTreeModel.model as any).actionDefs = [{ key: 'act', labelKey: 'Act', icon: 'fa-solid fa-bolt', ...action }]
        mockList.mockReset().mockResolvedValue({ results: [{ id: 4, name: 'Butter', onhand }], count: 1 })
        const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs: { ModelListDataTable: Table, ActionMenu, ActionConfirmDialog: Confirm } } })
        await flushPromises()
        wrapper.findComponent(ActionMenu).vm.$emit('action', 'act', wrapper.findComponent(ActionMenu).props('item'))
        await flushPromises()
        return wrapper
    }

    const toggle = { isToggle: true, toggleField: 'onhand', requiresConfirmation: true }

    it('leaves it to the confirmation handler to switch a toggle off, and shows the new state', async () => {
        const confirmationHandler = vi.fn(async (item: any) => { item.onhand = false; return true })
        const wrapper = await run({ ...toggle, confirmationHandler }, true)

        expect(confirmationHandler).toHaveBeenCalledTimes(1)
        expect(wrapper.get('.flag').text()).toBe('false')
        expect(partialUpdate).not.toHaveBeenCalled()
    })

    it('leaves a toggle on when its confirmation handler says no', async () => {
        const confirmationHandler = vi.fn(async () => false)
        const wrapper = await run({ ...toggle, confirmationHandler }, true)

        expect(confirmationHandler).toHaveBeenCalledTimes(1)
        expect(wrapper.get('.flag').text()).toBe('true')
        expect(partialUpdate).not.toHaveBeenCalled()
    })

    it('switches off a toggle that has no confirmation handler without asking', async () => {
        await run({ ...toggle }, true)

        expect(open).not.toHaveBeenCalled()
        expect(partialUpdate).toHaveBeenCalledWith(4, { onhand: false })
    })

    it.each([[true, 1], [false, 0]])('switches a toggle on only if the activation question is answered yes (%s)', async (answer, updates) => {
        const activationConfirmationHandler = vi.fn(async () => answer)
        const confirmationHandler = vi.fn(async () => true)
        await run({ ...toggle, activationConfirmationHandler, confirmationHandler }, false)

        expect(activationConfirmationHandler).toHaveBeenCalledTimes(1)
        expect(confirmationHandler).not.toHaveBeenCalled()
        expect(partialUpdate.mock.calls).toEqual(updates ? [[4, { onhand: true }]] : [])
    })

    it.each([[true, 1], [false, 0]])('runs an action with its own question only on a yes (%s)', async (answer, runs) => {
        const confirmationHandler = vi.fn(async () => answer)
        const handler = vi.fn(async () => {})
        await run({ requiresConfirmation: true, confirmationHandler, handler })

        expect(confirmationHandler).toHaveBeenCalledTimes(1)
        expect(open).not.toHaveBeenCalled()
        expect(handler).toHaveBeenCalledTimes(runs)
    })

    it.each([[true, 1, true, 'error'], [false, 0, false, 'primary']])('asks the general question for an action without its own (answer %s)', async (answer, runs, isDanger, color) => {
        open.mockResolvedValue(answer)
        const handler = vi.fn(async () => {})
        await run({ requiresConfirmation: true, isDanger, handler })

        expect(open).toHaveBeenCalledWith({ title: 'Confirm', message: 'ConfirmAction', confirmLabel: 'Act', confirmColor: color, confirmIcon: 'fa-solid fa-bolt' })
        expect(handler).toHaveBeenCalledTimes(runs)
    })

    it('runs an action that needs no confirmation without asking', async () => {
        const handler = vi.fn(async () => {})
        await run({ handler })

        expect(open).not.toHaveBeenCalled()
        expect(handler).toHaveBeenCalledTimes(1)
    })
})

// leaving a space cannot be taken back without a new invite, so the row action asks first
describe('ModelListPage leaving a space', () => {
    const open = vi.fn()
    const Confirm = defineComponent({ setup(_, { expose }) { expose({ open }); return () => h('span') } })
    const ActionMenu = defineComponent({ name: 'ActionMenu', props: ['item'], emits: ['action'], template: '<div/>' })
    const Table = defineComponent({
        props: ['items'],
        emits: ['update:options'],
        mounted() { (this as any).$emit('update:options', { page: 1, itemsPerPage: 25 }) },
        template: '<div><slot v-if="items[0]" name="item.action" :item="items[0]"/></div>',
    })

    beforeEach(() => {
        resetApiMock()
        open.mockReset()
        for (const k of Object.keys(routeQueryOverrides)) delete routeQueryOverrides[k]
        for (const k of Object.keys(routeQueryRefs)) delete routeQueryRefs[k]
        treeViewEnabled = false
        resolver.byRoute = false
        apiMock.apiUserSpaceDestroy = vi.fn().mockResolvedValue(undefined)
    })

    afterEach(() => { delete (mockTreeModel.model as any).actionDefs })

    async function leave(answer: boolean) {
        const { TSpace } = await import('@/types/Models')
        ;(mockTreeModel.model as any).actionDefs = (TSpace as any).actionDefs
        mockList.mockReset().mockResolvedValue({ results: [{ id: 4, name: 'Family', createdBy: { id: 999 } }], count: 1 })
        open.mockResolvedValue(answer)
        const wrapper = mountPage(ModelListPage, { props: { model: 'Food' }, global: { stubs: { ModelListDataTable: Table, ActionMenu, ActionConfirmDialog: Confirm } } })
        await flushPromises()
        useUserPreferenceStore().userSpaces = [makeUserSpace({ id: 9, space: 4 })]
        wrapper.findComponent(ActionMenu).vm.$emit('action', 'leave', wrapper.findComponent(ActionMenu).props('item'))
        await flushPromises()
        return wrapper
    }

    it('asks before leaving and keeps the membership on a no', async () => {
        await leave(false)

        expect(open).toHaveBeenCalledWith(expect.objectContaining({ confirmColor: 'error' }))
        expect(apiMock.apiUserSpaceDestroy).not.toHaveBeenCalled()
    })

    it('leaves on a yes', async () => {
        await leave(true)

        expect(open).toHaveBeenCalledTimes(1)
        expect(apiMock.apiUserSpaceDestroy.mock.calls).toEqual([[{ id: 9 }]])
    })
})
