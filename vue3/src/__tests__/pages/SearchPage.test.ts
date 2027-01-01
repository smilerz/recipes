/**
 * SearchPage integration tests.
 *
 * Unit tests for URL ↔ filter ↔ API mapping live in useUrlFilters.test.ts
 * and RecipeList.test.ts. This file covers mount-time fetch, live re-query,
 * and empty-state behavior.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import * as components from 'vuetify/components'
import {createRouter, createMemoryHistory} from 'vue-router'
import {h} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {mintSeed, SEED_TTL_MS} from '@/utils/randomSeed'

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
import {setTestDisplay} from '@/__tests__/testDisplay'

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
        props: ['selectedCount', 'actions'],
        emits: ['close', 'select-all', 'select-none'],
        template: '<div><button v-for="a in actions" :key="a.key" :data-test="a.dataTest" @click="a.run()"></button><slot name="actions"/><slot name="actions-menu"/></div>',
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
            stubs: HEAVY_STUBS,
        },
    })
    await flushPromises()
    return {wrapper, router}
}

/**
 * The page with every component it renders stubbed, which costs a few tens of milliseconds instead of about a second (the page renders
 * some 550 components). For tests that drive the page through `vm` and check its state and its API calls with positive assertions
 * only: they cannot pass just because a stubbed child did nothing, and they never look at what is rendered. A test that reads the
 * DOM, or asserts that something was NOT called (a real child might be what calls it), uses mountSearchPage.
 */
async function mountLogicOnly(initialQuery: Record<string, any> = {}, viewMode: 'table' | 'grid' = 'grid', deviceOverrides: Record<string, any> = {}, routerDelayTurns = 0) {
    return mountSearchPage(initialQuery, viewMode, deviceOverrides, routerDelayTurns, true)
}

describe('SearchPage (Phase 3 rewrite)', () => {
    afterEach(() => vi.unstubAllGlobals())

    beforeEach(() => {
        window.sessionStorage.clear()
        vi.useRealTimers()
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiCustomFilterList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiRecipeStatsRetrieve = vi.fn().mockResolvedValue({total: 0, makenow_ready: 0, new: 0, unrated: 0, never_cooked: 0, private: 0})
    })

    describe('batch actions', () => {
        it('Batch Edit and Delete All actions are present once items are selected', async () => {
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).selectMode = true
            ;(wrapper.vm as any).selectedItems = [{id: 1, name: 'Rice'}]
            await wrapper.vm.$nextTick()

            expect(wrapper.find('[data-test="batch-edit-action"]').exists()).toBe(true)
            expect(wrapper.find('[data-test="batch-delete-action"]').exists()).toBe(true)
        })

        it('clicking Batch Edit opens BatchEditRecipeDialog', async () => {
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).selectMode = true
            ;(wrapper.vm as any).selectedItems = [{id: 1, name: 'Rice'}]
            await wrapper.vm.$nextTick()

            expect((wrapper.vm as any).batchEditDialog).toBe(false)
            await wrapper.find('[data-test="batch-edit-action"]').trigger('click')
            expect((wrapper.vm as any).batchEditDialog).toBe(true)
        })

        it('clicking Delete All opens BatchDeleteDialog', async () => {
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).selectMode = true
            ;(wrapper.vm as any).selectedItems = [{id: 1, name: 'Rice'}]
            await wrapper.vm.$nextTick()

            expect((wrapper.vm as any).batchDeleteDialog).toBe(false)
            await wrapper.find('[data-test="batch-delete-action"]').trigger('click')
            expect((wrapper.vm as any).batchDeleteDialog).toBe(true)
        })

        it('clicking Add to Meal Plan opens BatchAddToMealPlanDialog', async () => {
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).selectMode = true
            ;(wrapper.vm as any).selectedItems = [{id: 1, name: 'Rice'}]
            await wrapper.vm.$nextTick()

            expect((wrapper.vm as any).batchMealPlanDialog).toBe(false)
            await wrapper.find('[data-test="batch-mealplan-action"]').trigger('click')
            expect((wrapper.vm as any).batchMealPlanDialog).toBe(true)
        })

        it('clicking Export opens BatchExportDialog', async () => {
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).selectMode = true
            ;(wrapper.vm as any).selectedItems = [{id: 1, name: 'Rice'}]
            await wrapper.vm.$nextTick()

            expect((wrapper.vm as any).batchExportDialog).toBe(false)
            await wrapper.find('[data-test="batch-export-action"]').trigger('click')
            expect((wrapper.vm as any).batchExportDialog).toBe(true)
        })

        it('onBatchActionComplete reloads the recipe list and stays in select mode', async () => {
            const {wrapper} = await mountLogicOnly()
            ;(wrapper.vm as any).selectMode = true
            const callsBefore = (apiMock.apiRecipeList as any).mock.calls.length

            ;(wrapper.vm as any).onBatchActionComplete()
            await flushPromises()

            expect((wrapper.vm as any).selectMode).toBe(true)
            expect((apiMock.apiRecipeList as any).mock.calls.length).toBeGreaterThan(callsBefore)
        })
    })

    describe('initial fetch', () => {
        it('calls apiRecipeList on mount with default params (no filters)', async () => {
            await mountLogicOnly()
            expect(apiMock.apiRecipeList).toHaveBeenCalled()
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.page).toBe(1)
            expect(arg.pageSize).toBe(25)
        })

        // whether make now is asked for is decided for every request by the API client (makenowBadge.ts), not per page
        describe('select mode on the cards of the grid', () => {
            // the selection checkbox sits at the top left of a card; the cards use this class to keep the cook time next to it
            const mountWithRecipes = async () => {
                apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [{id: 1, name: 'A'}, {id: 2, name: 'B'}], count: 2, next: null, previous: null})
                return mountSearchPage({}, 'grid')
            }

            it('marks every card of the grid while select mode is on', async () => {
                const {wrapper} = await mountWithRecipes()
                expect(wrapper.findAll('.recipe-select-mode')).toHaveLength(0)
                ;(wrapper.vm as any).selectMode = true
                await flushPromises()
                expect(wrapper.findAll('.recipe-select-mode')).toHaveLength(2)
            })

            it('stops marking them when select mode is turned off again', async () => {
                const {wrapper} = await mountWithRecipes()
                ;(wrapper.vm as any).selectMode = true
                await flushPromises()
                ;(wrapper.vm as any).selectMode = false
                await flushPromises()
                expect(wrapper.findAll('.recipe-select-mode')).toHaveLength(0)
            })
        })

        it('does not ask for make now itself', async () => {
            await mountSearchPage({}, 'grid', {card_showMakeNowBadge: true})
            expect((apiMock.apiRecipeList as any).mock.calls[0][0]).not.toHaveProperty('makenowBadge')
        })

        describe('when the make now badge is switched', () => {
            async function mountAndSwitch() {
                const scrollTo = vi.fn()
                window.scrollTo = scrollTo as any
                const {wrapper} = await mountSearchPage()
                ;(wrapper.vm as any).selectedItems = [{id: 1}, {id: 2}]
                scrollTo.mockClear()
                const calls = apiMock.apiRecipeList as any
                const before = calls.mock.calls.length
                const store = (wrapper.vm.$pinia as any)._s.get('user_preference_store')
                store.deviceSettings.card_showMakeNowBadge = true
                await flushPromises()
                return {wrapper, scrollTo, requests: calls.mock.calls.length - before}
            }

            it('shows the new cards but keeps the selection', async () => {
                const {wrapper, requests} = await mountAndSwitch()
                expect(requests).toBe(1)
                expect((wrapper.vm as any).selectedItems).toEqual([{id: 1}, {id: 2}])
            })

            it('does not scroll back to the top', async () => {
                const {scrollTo} = await mountAndSwitch()
                expect(scrollTo).not.toHaveBeenCalled()
            })
        })

        it('still clears the selection and scrolls to the top for an ordinary search', async () => {
            const scrollTo = vi.fn()
            window.scrollTo = scrollTo as any
            const {wrapper} = await mountLogicOnly()
            ;(wrapper.vm as any).selectedItems = [{id: 1}]
            scrollTo.mockClear()
            ;(wrapper.vm as any).searchRecipes({page: 2})
            await flushPromises()
            expect((wrapper.vm as any).selectedItems).toEqual([])
            expect(scrollTo).toHaveBeenCalled()
        })

        it.each([true, false])('searches again when the make now badge is turned %s, so the cards on screen follow the setting', async (on) => {
            const {wrapper} = await mountSearchPage({}, 'grid', {card_showMakeNowBadge: !on})
            const calls = apiMock.apiRecipeList as any
            const before = calls.mock.calls.length
            const store = (wrapper.vm.$pinia as any)._s.get('user_preference_store')
            store.deviceSettings.card_showMakeNowBadge = on
            await flushPromises()
            expect(calls.mock.calls.length).toBeGreaterThan(before)
        })

        it('translates ?keywords=1,2 into a keywords array on the API call', async () => {
            await mountLogicOnly({keywords: '1,2'})
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.keywords).toEqual([1, 2])
        })

        it('translates ?ratingGte=3 into ratingGte on the API call', async () => {
            await mountLogicOnly({ratingGte: '3'})
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.ratingGte).toBe(3)
        })

        it('passes ?ordering=-lastcooked to the API call', async () => {
            await mountLogicOnly({ordering: '-lastcooked'})
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.sortOrder).toBe('-lastcooked')
        })

        it('passes ?query=pasta to the API call', async () => {
            await mountLogicOnly({query: 'pasta'})
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.query).toBe('pasta')
        })

        // #11: a Food/Keyword/Unit database-page "Recipes" count link means recipes tagged with
        // exactly that hierarchy node - ?includeChildren=false on arrival must actually apply,
        // not get silently overridden by the persisted device default (which defaults true).
        it('honors ?includeChildren=false from a database-page deep link', async () => {
            await mountLogicOnly({foods: '5', includeChildren: 'false'})
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.includeChildren).toBe(false)
        })

        it('does not persist a deep link\'s includeChildren=false to the device setting', async () => {
            await mountSearchPage({foods: '5', includeChildren: 'false'})
            expect(useUserPreferenceStore().deviceSettings.search_includeChildren).not.toBe(false)
        })

        it('still defaults to includeChildren=true without the query param', async () => {
            await mountLogicOnly({foods: '5'})
            const arg = (apiMock.apiRecipeList as any).mock.calls[0][0]
            expect(arg.includeChildren).toBe(true)
        })
    })

    describe('a search that fails or is overtaken', () => {
        const none = {results: [], count: 0, next: null, previous: null}

        it('says the search failed, not that nothing matches, and Retry asks again', async () => {
            apiMock.apiRecipeList = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(none)
            const {wrapper} = await mountSearchPage()

            expect(wrapper.find('.state-block--error').exists()).toBe(true)
            expect(wrapper.find('.state-block--empty').exists()).toBe(false)

            await wrapper.get('[data-test="error-state-retry"]').trigger('click')
            await flushPromises()

            expect(apiMock.apiRecipeList).toHaveBeenCalledTimes(2)
            expect(wrapper.find('.state-block--error').exists()).toBe(false)
            expect(wrapper.find('.state-block--empty').exists()).toBe(true)
            wrapper.unmount()
        })

        it('keeps the progress bar of the newer request when the older one is aborted', async () => {
            apiMock.apiRecipeList = vi.fn().mockImplementation((_params: any, init: any) => new Promise((_resolve, reject) => {
                init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {name: 'AbortError'})))
            }))
            const {wrapper} = await mountSearchPage()

            ;(wrapper.vm as any).searchRecipes()
            await flushPromises()

            expect(wrapper.find('.v-container > .v-progress-linear').exists()).toBe(true)
            expect(wrapper.find('.state-block--empty').exists()).toBe(false)
            wrapper.unmount()
        })

        it('does not show a late failure of an overtaken request over the newer answer', async () => {
            let fail!: (e: unknown) => void
            apiMock.apiRecipeList = vi.fn().mockReturnValueOnce(new Promise((_, reject) => fail = reject)).mockResolvedValue(none)
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).searchRecipes()
            await flushPromises()

            fail(new Error('late'))
            await flushPromises()

            expect(wrapper.find('.state-block--error').exists()).toBe(false)
            expect(wrapper.find('.state-block--empty').exists()).toBe(true)
            wrapper.unmount()
        })
    })

    describe('direct URL params', () => {
        it('fires exactly one apiRecipeList call on mount', async () => {
            await mountSearchPage({keywords: '1,2'})
            expect((apiMock.apiRecipeList as any).mock.calls.length).toBe(1)
        })
    })

    // Locked in pre-upstream-sync: our searchRecipes catch must silently drop
    // AbortError (both `err.name === 'AbortError'` and wrapped via `err.cause`)
    // rather than surfacing an error toast. Upstream's parallel fix (11fcc4667)
    // used unsafe `err.cause.name` with no optional chaining; our rewritten
    // version is strictly safer. This test prevents a literal port during
    // rebase from regressing the optional-chained guard.
    describe('AbortError swallowing', () => {
        it('does not toast a plain AbortError on apiRecipeList rejection', async () => {
            addErrorSpy.mockClear()
            apiMock.apiRecipeList = vi.fn().mockRejectedValue(Object.assign(new Error('aborted'), {name: 'AbortError'}))
            const {wrapper} = await mountSearchPage()
            await flushPromises()
            expect(addErrorSpy).not.toHaveBeenCalled()
            wrapper.unmount()
        })

        it('does not toast when an AbortError is wrapped in err.cause', async () => {
            addErrorSpy.mockClear()
            const wrapped = Object.assign(new Error('wrapped'), {
                name: 'TypeError',
                cause: {name: 'AbortError'},
            })
            apiMock.apiRecipeList = vi.fn().mockRejectedValue(wrapped)
            const {wrapper} = await mountSearchPage()
            await flushPromises()
            expect(addErrorSpy).not.toHaveBeenCalled()
            wrapper.unmount()
        })

        it('still toasts a non-abort error', async () => {
            addErrorSpy.mockClear()
            apiMock.apiRecipeList = vi.fn().mockRejectedValue(new Error('boom'))
            const {wrapper} = await mountLogicOnly()
            await flushPromises()
            expect(addErrorSpy).toHaveBeenCalled()
            wrapper.unmount()
        })
    })

    describe('live re-query', () => {
        it('re-fetches when ordering changes', async () => {
            vi.useFakeTimers({shouldAdvanceTime: true})
            const {wrapper, router} = await mountLogicOnly()
            const callsBefore = (apiMock.apiRecipeList as any).mock.calls.length
            await router.push({path: '/advanced-search', query: {ordering: '-rating'}})
            await flushPromises()
            vi.advanceTimersByTime(350)
            await flushPromises()
            const callsAfter = (apiMock.apiRecipeList as any).mock.calls.length
            expect(callsAfter).toBeGreaterThan(callsBefore)
            const arg = (apiMock.apiRecipeList as any).mock.calls[callsAfter - 1][0]
            expect(arg.sortOrder).toBe('-rating')
            wrapper.unmount()
            vi.useRealTimers()
        })

        it('re-fetches when filters change', async () => {
            vi.useFakeTimers({shouldAdvanceTime: true})
            const {wrapper, router} = await mountLogicOnly()
            const callsBefore = (apiMock.apiRecipeList as any).mock.calls.length
            await router.push({path: '/advanced-search', query: {internal: '1'}})
            await flushPromises()
            vi.advanceTimersByTime(350)
            await flushPromises()
            const callsAfter = (apiMock.apiRecipeList as any).mock.calls.length
            expect(callsAfter).toBeGreaterThan(callsBefore)
            wrapper.unmount()
            vi.useRealTimers()
        })

        // #13: the "Include Children" switch (settings tab) writes search_includeChildren
        // to device settings - buildSearchParams() does read it on the NEXT search, but
        // toggling the switch by itself never triggered a re-query, so results looked
        // unchanged until the user changed something else (query/filter/sort/page).
        it('re-fetches when includeChildren changes', async () => {
            vi.useFakeTimers({shouldAdvanceTime: true})
            const {wrapper} = await mountLogicOnly()
            const callsBefore = (apiMock.apiRecipeList as any).mock.calls.length

            useUserPreferenceStore().deviceSettings.search_includeChildren = false
            await flushPromises()
            vi.advanceTimersByTime(350)
            await flushPromises()

            const callsAfter = (apiMock.apiRecipeList as any).mock.calls.length
            expect(callsAfter).toBeGreaterThan(callsBefore)
            const arg = (apiMock.apiRecipeList as any).mock.calls[callsAfter - 1][0]
            expect(arg.includeChildren).toBe(false)
            wrapper.unmount()
            vi.useRealTimers()
        })

        // E-1: when the stats footer is on, SearchPage hits the stats endpoint on
        // mount and renders the result; the toggle gates both the request and the UI.
        it('does not fetch stats when search_showStats is false', async () => {
            await mountSearchPage()
            await flushPromises()
            expect(apiMock.apiRecipeStatsRetrieve).not.toHaveBeenCalled()
        })

        it('stat-chip apply-filter replaces existing filters, does not append', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
            const {wrapper} = await mountSearchPage({unrated: '1', internal: '1'})
            const vm = wrapper.vm as any
            // Sanity: both preexisting filters are active in the composable state before the click
            expect(vm.filterParams.unrated).toBe(1)
            expect(vm.filterParams.internal).toBe(1)
            // Jump to "Ready to cook" (what a makenow chip click emits). applyStatFilter
            // calls clearAllFilters() + setFilter(makenow, 1) synchronously; the URL
            // flush is asynchronous via nextTick → router.replace and was observed
            // racing Vue Router's reactive currentRoute update under test-env load,
            // so assert on filterParams (what actually drives the API call) rather
            // than the router's reactive query ref.
            vm.applyStatFilter({makenow: '1'})
            // Prior filters must be cleared
            expect(vm.filterParams.unrated).toBeUndefined()
            expect(vm.filterParams.internal).toBeUndefined()
            // New filter is applied
            expect(vm.filterParams.makenow).toBe(1)
        })

        it('fetches stats on mount when search_showStats is on', async () => {
            // The OpenAPI client's RecipeStatsFromJSON converts snake_case to the
            // TypeScript interface shape (makenowReady, _new, neverCooked, _private),
            // so stat-def keys must match that transformed shape.
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [{id: 1, name: 'R'}], count: 1, next: null, previous: null})
            apiMock.apiRecipeStatsRetrieve = vi.fn().mockResolvedValue({total: 5, makenowReady: 2, _new: 1, unrated: 3, neverCooked: 2, _private: 0})
            const {wrapper} = await mountSearchPage({}, 'grid', {search_showStats: true})
            await flushPromises()
            expect(apiMock.apiRecipeStatsRetrieve).toHaveBeenCalled()
            // The stats footer must actually render each count, not fall back to 0.
            const footerText = wrapper.text()
            expect(footerText).toMatch(/MakenowReady[^0-9]*2/)
            expect(footerText).toMatch(/New[^0-9]*1/)
            expect(footerText).toMatch(/NeverCooked[^0-9]*2/)
        })

        // the payload as the server sends it, through the generated client: a mock that answers in camelCase cannot show a wrong key
        it('shows the counts of a stats payload from the server', async () => {
            const {ApiApi: RealApi} = await vi.importActual<typeof import('@/openapi')>('@/openapi')
            vi.stubGlobal('fetch', vi.fn(async () => new Response(
                JSON.stringify({total: 20, makenow_ready: 4, new: 5, unrated: 6, never_cooked: 7, private: 8}),
                {status: 200, headers: {'Content-Type': 'application/json'}},
            )))
            apiMock.apiRecipeStatsRetrieve = vi.fn(() => new RealApi().apiRecipeStatsRetrieve())
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [{id: 1, name: 'R'}], count: 1, next: null, previous: null})

            const {wrapper} = await mountSearchPage({}, 'grid', {search_showStats: true})
            await flushPromises()

            const chips = wrapper.findAll('.v-chip').map(c => c.text())
            for (const chip of ['MakenowReady: 4', 'New: 5', 'Unrated: 6', 'NeverCooked: 7', 'Private: 8']) expect(chips).toContain(chip)
            wrapper.unmount()
        })

        // E-7: changing the items-per-page dropdown must not clear active filters.
        // The v-data-table-server emits @update:options with itemsPerPage on the
        // same tick as page reset to 1 — historically that pair could race the
        // useUrlFilters initFromRoute watcher and strip filter query params.
        it('preserves active filters when pageSize changes', async () => {
            vi.useFakeTimers({shouldAdvanceTime: true})
            const {wrapper, router} = await mountLogicOnly({internal: '1', hasImage: '1', onHand: '1'})
            const vm = wrapper.vm as any
            vm.onTableUpdate({itemsPerPage: 50, page: 1})
            await flushPromises()
            vi.advanceTimersByTime(350)
            await flushPromises()
            expect(router.currentRoute.value.query.internal).toBe('1')
            expect(router.currentRoute.value.query.hasImage).toBe('1')
            expect(router.currentRoute.value.query.onHand).toBe('1')
            expect(vm.filterParams.internal).toBe(1)
            wrapper.unmount()
            vi.useRealTimers()
        })
    })

    describe('empty state', () => {
        it('renders a visible empty-state message when the API returns zero results', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
            const {wrapper} = await mountSearchPage()
            await new Promise(r => setTimeout(r, 0))
            await flushPromises()
            // Assert using the data-test attribute which is a stable selector.
            expect(wrapper.find('[data-test="empty-state-reset"]').exists()).toBe(true)
        })

        it('empty-state exposes a reset-filters button that triggers a re-fetch', async () => {
            vi.useFakeTimers({shouldAdvanceTime: true})
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
            const {wrapper} = await mountSearchPage({query: 'zzznoresults'})
            vi.advanceTimersByTime(350)
            await flushPromises()
            const resetBtn = wrapper.find('[data-test="empty-state-reset"]')
            expect(resetBtn.exists()).toBe(true)
            const callsBefore = (apiMock.apiRecipeList as any).mock.calls.length
            await resetBtn.trigger('click')
            await flushPromises()
            vi.advanceTimersByTime(350)
            await flushPromises()
            expect((apiMock.apiRecipeList as any).mock.calls.length).toBeGreaterThan(callsBefore)
            vi.useRealTimers()
        })

        it('does NOT render the empty state when recipes are present', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({
                results: [{id: 1, name: 'R1', image: null, keywords: []}],
                count: 1, next: null, previous: null,
            })
            const {wrapper} = await mountSearchPage()
            await flushPromises()
            expect(wrapper.find('[data-test="empty-state-reset"]').exists()).toBe(false)
        })
    })

    // the head is one bar: Back (search is not a button in the bottom bar), the title, the search and filter toolbar and, once something is set, the chips with Reset
    describe('head', () => {
        it('is one bar with Back, the Search title and the toolbar', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid')
            const bar = wrapper.get('.chrome-bar--top')

            expect(bar.get('[data-test="page-title"]').text()).toBe('Search')
            expect(bar.find('[data-test="page-back"]').exists()).toBe(true)
            expect(bar.find('.model-list-toolbar-desktop, .model-list-toolbar-carousel').exists()).toBe(true)
            expect(bar.find('.stub-filter-chips').exists()).toBe(false)
            wrapper.unmount()
        })

        it('has the chips, with Reset, in the same bar once the search is changed, and no Reset in the toolbar', async () => {
            const {wrapper} = await mountSearchPage({query: 'butter'}, 'grid')
            const bar = wrapper.get('.chrome-bar--top')

            expect(bar.find('.stub-filter-chips').exists()).toBe(true)
            expect(bar.html()).toContain('show-reset="true"')
            expect(bar.findAll('button').some(b => b.text().trim() === 'Reset')).toBe(false)
            wrapper.unmount()
        })
    })

    describe('items per page', () => {
        // the paging bar has no items-per-page control, so the settings tab has it
        it('is set in the settings tab', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid')
            const vm = wrapper.vm as any
            vm.openSettingsPanel('settings')
            await flushPromises()

            const select: any = wrapper.findComponent('[data-test="page-size-select"]')
            expect(select.exists()).toBe(true)
            select.vm.$emit('update:modelValue', 50)
            await flushPromises()

            expect(vm.pageSize).toBe(50)
        })

        it('offers the same page sizes as the paging bars', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid')
            ;(wrapper.vm as any).openSettingsPanel('settings')
            await flushPromises()

            expect((wrapper.findComponent('[data-test="page-size-select"]') as any).props('items')).toEqual([10, 25, 50, 100])
        })
    })

    describe('settings panel default tab (UX Critical #1)', () => {
        it('opens Settings tab in grid view (includes children + filter visibility)', async () => {
            // Settings tab now has include-children and filter visibility controls
            // that apply in both grid and table modes.
            const {wrapper} = await mountLogicOnly({}, 'grid')
            const vm = wrapper.vm as any
            vm.openSettingsPanel('settings')
            await flushPromises()
            expect(vm.settingsActiveTab).toBe('settings')
            expect(vm.settingsPanelOpen).toBe(true)
        })

        it('allows Settings tab to be active when explicitly opened in table view', async () => {
            // In table view the Settings tab's column controls are meaningful,
            // so a user click on the gear should land on Settings as requested.
            const {wrapper} = await mountLogicOnly({}, 'table')
            const vm = wrapper.vm as any
            vm.openSettingsPanel('settings')
            await flushPromises()
            expect(vm.settingsActiveTab).toBe('settings')
        })

    })

    describe('settings panel injection contract', () => {
        it('mounts the real ModelListSettingsPanel without crashing', async () => {
            // Regression: ModelListSettingsPanel reads inject(MODEL_LIST_SETTINGS_KEY)
            // in its setup(). If SearchPage doesn't provide the key, the inject
            // returns null, the destructuring throws, and the panel crashes the
            // first time it opens. The HEAVY_STUBS map normally hides this by
            // stubbing the panel out — this test re-mounts with the real component.
            const errors: any[] = []
            const origError = console.error
            console.error = (...args: any[]) => { errors.push(args) }
            try {
                // Same setup as mountSearchPage but with the real ModelListSettingsPanel
                const prePopulatePlugin: PiniaPlugin = ({store}) => {
                    if (store.$id === 'user_preference_store') {
                        store.userSettings = makeUserPreference() as any
                        store.deviceSettings = {
                            search_itemsPerPage: 25,
                            search_viewMode: 'table',
                            search_visibleFilters: [],
                        } as any
                    }
                }
                const pinia = createPinia()
                pinia.use(prePopulatePlugin)

                const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
                const {router} = makeRouter()
                await router.push({path: '/advanced-search', query: {}})
                await router.isReady()

                // Stubs MINUS ModelListSettingsPanel — that's what we're exercising.
                const stubs = {...HEAVY_STUBS}
                delete (stubs as any).ModelListSettingsPanel

                const wrapper = mount(SearchPage, {
                    global: {plugins: [pinia, i18n, router], stubs},
                })
                await flushPromises()
                await new Promise(r => setTimeout(r, 0))
                await flushPromises()

                // The panel's setup() runs as soon as it's instantiated by SearchPage's
                // template render — even before it's opened — because Vue creates
                // child components eagerly. If the inject contract is missing, the
                // mount itself throws.
                expect(wrapper.exists()).toBe(true)
                // No "Cannot destructure property" or similar console.error.
                const fatalErrors = errors.filter(args =>
                    args.some((a: any) => typeof a === 'object' && a?.message?.includes('destructure'))
                )
                expect(fatalErrors).toEqual([])
            } finally {
                console.error = origError
            }
        })
    })

    describe('random sort pagination gating', () => {
        // Random used to reshuffle on every request, so paging was hidden and only a Shuffle
        // button was offered. With a seed, pages of one random order are stable, so the pager
        // is shown again and Shuffle stays as the re-roll.
        it('shows the paging bar and the Shuffle re-roll when ordering is random', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({
                results: [{id: 1, name: 'Test', image: null, keywords: []}],
                count: 100,
                next: null,
                previous: null,
            })
            const {wrapper} = await mountSearchPage({ordering: 'random'})
            await flushPromises()
            expect(wrapper.find('[data-test="pagination-bar"]').exists()).toBe(true)
            expect(wrapper.text()).toContain('Shuffle')
        })

        // a bar sticks only inside its parent: wrapped in a row of its own it had no room to stick, and sat below the fold
        it('has the paging bar beside the page column, so it can stay at the bottom of the screen', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [{id: 1, name: 'Test', image: null, keywords: []}], count: 100, next: null, previous: null})
            const {wrapper} = await mountSearchPage({ordering: '-lastcooked'})
            await flushPromises()
            const bar = wrapper.get('[data-test="pagination-bar"]').element.closest('.chrome-bar')!
            // outside the page's column too, so it runs edge to edge
            expect(bar.closest('.v-container')).toBeNull()
        })

        it('shows the paging bar for non-random ordering', async () => {
            // Need at least 1 result for pagination to render at all
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({
                results: [{id: 1, name: 'Test', image: null, keywords: []}],
                count: 100,
                next: null,
                previous: null,
            })
            const {wrapper} = await mountSearchPage({ordering: '-lastcooked'})
            await flushPromises()
            expect(wrapper.find('[data-test="pagination-bar"]').exists()).toBe(true)
        })

        // the paging bar is first, previous, the range of the items on the page and their total, next, last: no page numbers
        it('shows the range of the page and pages forward through the bar', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({
                results: [{id: 1, name: 'Test', image: null, keywords: []}],
                count: 100,
                next: null,
                previous: null,
            })
            const {wrapper} = await mountSearchPage({ordering: '-lastcooked'})
            await flushPromises()
            expect(wrapper.get('[data-test="page-range"]').text()).toBe('1-25 / 100')

            await wrapper.get('[data-test="page-next"]').trigger('click')
            await flushPromises()

            const calls = (apiMock.apiRecipeList as any).mock.calls
            expect(calls[calls.length - 1][0].page).toBe(2)
        })
    })

    // Seeded random: a seed in the URL fixes the order of a random listing so paging, Back and
    // "View more" see one shuffle. It is re-minted when the sort or any search param changes,
    // kept when only the page changes, and replaced on entry once it is older than the TTL.
    describe('seeded random ordering', () => {
        const lastParams = () => {
            const calls = (apiMock.apiRecipeList as any).mock.calls
            return calls[calls.length - 1][0]
        }
        const settle = async () => {
            await flushPromises()
            vi.advanceTimersByTime(350)
            await flushPromises()
            await flushPromises()
        }
        const SEED_SHAPE = /^[0-9a-z]+-[0-9a-z]+$/

        // A navigation finishes some event-loop turns after it starts; a loaded CI runner makes that longer than settle() waits.
        const ROUTER_DELAY_TURNS = [0, 8]

        beforeEach(() => vi.useFakeTimers({shouldAdvanceTime: true}))

        it.each(ROUTER_DELAY_TURNS)('mints a seed for a random deep link without one, sends it, and puts it in the URL (router takes %i turns)', async (delayTurns) => {
            const {wrapper, router} = await mountSearchPage({ordering: 'random'}, 'grid', {}, delayTurns)
            await settle()
            expect(lastParams().seed).toMatch(SEED_SHAPE)
            await vi.waitFor(() => expect(router.currentRoute.value.query.seed).toBe(lastParams().seed))
            wrapper.unmount()
        })

        it('keeps a fresh seed from the URL', async () => {
            const seed = mintSeed()
            const {wrapper, router} = await mountLogicOnly({ordering: 'random', seed})
            await settle()
            expect(lastParams().seed).toBe(seed)
            expect(router.currentRoute.value.query.seed).toBe(seed)
            wrapper.unmount()
        })

        it.each(ROUTER_DELAY_TURNS)('replaces a seed older than the TTL on entry (router takes %i turns)', async (delayTurns) => {
            const stale = mintSeed(Date.now() - (SEED_TTL_MS + 60_000))
            const {wrapper, router} = await mountSearchPage({ordering: 'random', seed: stale}, 'grid', {}, delayTurns)
            await settle()
            expect(lastParams().seed).toMatch(SEED_SHAPE)
            expect(lastParams().seed).not.toBe(stale)
            await vi.waitFor(() => expect(router.currentRoute.value.query.seed).toBe(lastParams().seed))
            wrapper.unmount()
        })

        it('does not send a seed when the sort is not random', async () => {
            const {wrapper} = await mountSearchPage({ordering: 'name', seed: mintSeed()})
            await settle()
            expect(lastParams().seed).toBeUndefined()
            wrapper.unmount()
        })

        it('keeps the seed when only the page changes', async () => {
            const seed = mintSeed()
            const {wrapper} = await mountLogicOnly({ordering: 'random', seed})
            await settle()
            ;(wrapper.vm as any).onTableUpdate({itemsPerPage: 25, page: 2})
            await settle()
            expect(lastParams().page).toBe(2)
            expect(lastParams().seed).toBe(seed)
            wrapper.unmount()
        })

        it('mints a new seed when the text query changes', async () => {
            const seed = mintSeed()
            const {wrapper, router} = await mountSearchPage({ordering: 'random', seed})
            await settle()
            await router.push({path: '/advanced-search', query: {ordering: 'random', seed, query: 'chicken'}})
            await settle()
            expect(lastParams().query).toBe('chicken')
            expect(lastParams().seed).toMatch(SEED_SHAPE)
            expect(lastParams().seed).not.toBe(seed)
            wrapper.unmount()
        })

        it('mints a new seed when the page size changes', async () => {
            const seed = mintSeed()
            const {wrapper} = await mountSearchPage({ordering: 'random', seed})
            await settle()
            ;(wrapper.vm as any).onTableUpdate({itemsPerPage: 50, page: 1})
            await settle()
            expect(lastParams().pageSize).toBe(50)
            expect(lastParams().seed).toMatch(SEED_SHAPE)
            expect(lastParams().seed).not.toBe(seed)
            wrapper.unmount()
        })

        it('re-selecting Random (the toggle flips random to -random) mints a new seed', async () => {
            const seed = mintSeed()
            const {wrapper, router} = await mountSearchPage({ordering: 'random', seed})
            await settle()
            await router.push({path: '/advanced-search', query: {ordering: '-random', seed}})
            await settle()
            expect(lastParams().sortOrder).toBe('-random')
            expect(lastParams().seed).toMatch(SEED_SHAPE)
            expect(lastParams().seed).not.toBe(seed)
            wrapper.unmount()
        })

        it.each(ROUTER_DELAY_TURNS)('switching to another sort stops sending the seed and drops it from the URL (router takes %i turns)', async (delayTurns) => {
            const seed = mintSeed()
            const {wrapper, router} = await mountSearchPage({ordering: 'random', seed}, 'grid', {}, delayTurns)
            await settle()
            await router.push({path: '/advanced-search', query: {ordering: 'name', seed}})
            await settle()
            expect(lastParams().sortOrder).toBe('name')
            expect(lastParams().seed).toBeUndefined()
            await vi.waitFor(() => expect(router.currentRoute.value.query.seed).toBeUndefined())
            wrapper.unmount()
        })

        it('Shuffle re-rolls: new seed, back to page 1', async () => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({
                results: [{id: 1, name: 'Test', image: null, keywords: []}], count: 100, next: null, previous: null,
            })
            const seed = mintSeed()
            const {wrapper} = await mountSearchPage({ordering: 'random', seed, page: '3'})
            await settle()
            const shuffle = wrapper.findAll('button').find(b => b.text().includes('Shuffle'))
            expect(shuffle).toBeTruthy()
            await shuffle!.trigger('click')
            await settle()
            expect(lastParams().page).toBe(1)
            expect(lastParams().seed).toMatch(SEED_SHAPE)
            expect(lastParams().seed).not.toBe(seed)
            wrapper.unmount()
        })
    })

    // Guard for the per-filter placement toggles: they must show an active-state
    // highlight. The v-btn-toggle is driven by model-value (placementValue), so
    // clicking Page/Panel flips the button's selected (active) state.
    describe('filter placement toggles', () => {
        it('toggles the active state on the per-filter Page button when clicked', async () => {
            // This test is about the mobile layout: there the settings drawer is a v-bottom-sheet whose content
            // teleports to document.body, so it queries the document.
            setTestDisplay({mobileBreakpoint: 9999})
            const {wrapper} = await mountSearchPage()
            ;(wrapper.vm as any).openSettingsPanel('settings')
            await flushPromises()

            const pageBtn = document.querySelector('[data-test^="placement-page-"]') as HTMLElement
            expect(pageBtn).not.toBeNull()
            const testId = pageBtn.getAttribute('data-test')!
            const before = pageBtn.classList.contains('v-btn--active')

            pageBtn.click()
            await flushPromises()

            const after = document.querySelector(`[data-test="${testId}"]`)!.classList.contains('v-btn--active')
            expect(after).toBe(!before)
            wrapper.unmount()
        })
    })

    // Regression: the page rendered inline/drawer filters from its own
    // empty->defaults fallback (and a merge-hack for the drawer), so unselecting
    // every Page filter left them all visible. Rendering must follow the
    // placement toggles (useFilterPlacement).
    describe('inline/drawer filter visibility follows the placement toggles', () => {
        it('renders no inline filters when the inline placement list is explicitly empty', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_inlineFilters: []})
            expect((wrapper.vm as any).inlineGroups).toEqual([])
            wrapper.unmount()
        })

        it('renders only the selected inline filter, not the unselected defaults', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_inlineFilters: ['_keywordsGroup']})
            const keys = (wrapper.vm as any).inlineGroups.flatMap((g: any) => g[1].map((d: any) => d.key))
            expect(keys).toContain('_keywordsGroup')
            expect(keys).not.toContain('_foodsGroup')
            expect(keys).not.toContain('_booksGroup')
            wrapper.unmount()
        })

        it('drops a drawer filter that was unselected from the panel', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_drawerFilters: ['_keywordsGroup']})
            const keys = [...(wrapper.vm as any).drawerFilterDefs.values()].flat().map((d: any) => d.key)
            expect(keys).toContain('_keywordsGroup')
            expect(keys).not.toContain('_foodsGroup')
            wrapper.unmount()
        })
    })

    // Editing a saved search must let the user see EVERY field it might use,
    // regardless of their per-filter placement config (they may hide all fields).
    // Edit mode overrides placement to show all non-hidden defs; hidden defs
    // (unrated, the tag-select variant keys) must never leak into view.
    describe('edit mode overrides placement to reveal all non-hidden fields', () => {
        it('drawer: a filter hidden from the panel appears only once edit mode is on', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_drawerFilters: []})
            const vm = wrapper.vm as any
            const before = [...vm.drawerFilterDefs.values()].flat().map((d: any) => d.key)
            expect(before).not.toContain('servings')  // grouped + not drawer-selected → hidden

            vm.editMode = true
            await flushPromises()
            const after = [...vm.drawerFilterDefs.values()].flat().map((d: any) => d.key)
            expect(after).toContain('servings')
            expect(after).toContain('hasPhoto')
            expect(after).not.toContain('unrated')   // hidden def never shown
            expect(after).not.toContain('keywords')  // hidden tag-select variant
            wrapper.unmount()
        })

        it('inline: edit mode shows all non-hidden grouped defs and respects !hidden', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_inlineFilters: []})
            const vm = wrapper.vm as any
            expect(vm.inlineGroups).toEqual([])  // placement empty, not editing

            vm.editMode = true
            await flushPromises()
            const keys = vm.inlineGroups.flatMap((g: any) => g[1].map((d: any) => d.key))
            expect(keys).toContain('servings')
            expect(keys).not.toContain('unrated')   // finding #3: inline branch must guard !hidden
            expect(keys).not.toContain('keywords')
            wrapper.unmount()
        })
    })

    // The drawer shows the filters the user placed there. A "show all filters" switch reveals the
    // rest for the moment only: it is a view state, so it never touches the saved placement and a
    // reload starts from the saved placement again.
    describe('show all filters (temporary)', () => {
        it('drawer: the filters not placed there appear while the switch is on and go when it is off', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_drawerFilters: ['_keywordsGroup']})
            const vm = wrapper.vm as any
            const keys = () => [...vm.drawerFilterDefs.values()].flat().map((d: any) => d.key)
            expect(keys()).not.toContain('servings')

            vm.showAllFilters = true
            await flushPromises()
            expect(keys()).toContain('servings')
            expect(keys()).not.toContain('unrated')   // a hidden def never shows
            expect(keys()).not.toContain('keywords')  // nor a tag-select variant key

            vm.showAllFilters = false
            await flushPromises()
            expect(keys()).not.toContain('servings')
            wrapper.unmount()
        })

        it('does not change the saved placement', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_drawerFilters: ['_keywordsGroup'], search_inlineFilters: []})
            const vm = wrapper.vm as any

            vm.showAllFilters = true
            await flushPromises()

            const settings = useUserPreferenceStore().deviceSettings
            expect(settings.search_drawerFilters).toEqual(['_keywordsGroup'])
            expect(settings.search_inlineFilters).toEqual([])
            wrapper.unmount()
        })

        it('leaves the filters shown inline on the page as they were', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_inlineFilters: []})
            const vm = wrapper.vm as any

            vm.showAllFilters = true
            await flushPromises()

            expect(vm.inlineGroups).toEqual([])
            wrapper.unmount()
        })

        it('is offered only while some filter is not in the drawer', async () => {
            const {wrapper} = await mountSearchPage({}, 'grid', {search_drawerFilters: []})
            const vm = wrapper.vm as any
            expect(vm.moreFiltersAvailable).toBe(true)

            vm.showAllFilters = true
            await flushPromises()
            const every = [...vm.drawerFilterDefs.values()].flat().map((d: any) => d.key)
            vm.showAllFilters = false
            useUserPreferenceStore().deviceSettings.search_drawerFilters = every
            await flushPromises()

            expect(vm.moreFiltersAvailable).toBe(false)
            wrapper.unmount()
        })
    })

    describe('edit-mode Save / Cancel / Delete', () => {
        async function mountEditing(logicOnly = false) {
            const {wrapper} = await mountSearchPage({}, 'grid', {}, 0, logicOnly)
            const vm = wrapper.vm as any
            vm.selectedCustomFilter = {id: 5, name: 'X', search: {}}
            vm.editMode = true
            await flushPromises()
            return {wrapper, vm}
        }

        it('Save persists via apiCustomFilterUpdate and exits edit mode', async () => {
            apiMock.apiCustomFilterUpdate = vi.fn().mockResolvedValue({id: 5, name: 'X', search: {}})
            const {wrapper, vm} = await mountEditing(true)
            await vm.saveCustomFilter()
            await flushPromises()
            expect(apiMock.apiCustomFilterUpdate).toHaveBeenCalled()
            expect(vm.editMode).toBe(false)
            wrapper.unmount()
        })

        it('Cancel exits edit mode without persisting', async () => {
            apiMock.apiCustomFilterUpdate = vi.fn()
            const {wrapper, vm} = await mountEditing()
            vm.cancelEdit()
            expect(vm.editMode).toBe(false)
            expect(apiMock.apiCustomFilterUpdate).not.toHaveBeenCalled()
            wrapper.unmount()
        })

        it('Delete confirms, destroys, clears the selection and exits edit mode', async () => {
            apiMock.apiCustomFilterDestroy = vi.fn().mockResolvedValue(undefined)
            const {wrapper, vm} = await mountEditing(true)
            vm.confirmDialogRef = {open: vi.fn().mockResolvedValue(true)}  // auto-confirm
            await vm.deleteCustomFilter()
            await flushPromises()
            expect(apiMock.apiCustomFilterDestroy).toHaveBeenCalledWith({id: 5})
            expect(vm.selectedCustomFilter).toBe(null)
            expect(vm.editMode).toBe(false)
            wrapper.unmount()
        })

        it('does NOT destroy when the delete confirm is declined', async () => {
            apiMock.apiCustomFilterDestroy = vi.fn()
            const {wrapper, vm} = await mountEditing()
            vm.confirmDialogRef = {open: vi.fn().mockResolvedValue(false)}
            await vm.deleteCustomFilter()
            await flushPromises()
            expect(apiMock.apiCustomFilterDestroy).not.toHaveBeenCalled()
            expect(vm.editMode).toBe(true)  // still editing
            wrapper.unmount()
        })

        it('deselecting the filter exits edit mode', async () => {
            const {wrapper, vm} = await mountEditing(true)
            vm.selectedCustomFilter = null
            await flushPromises()
            expect(vm.editMode).toBe(false)
            wrapper.unmount()
        })

        it('deselecting a filter clears unknownStash — a leftover stashed key must not leak into the next-created filter', async () => {
            const {wrapper, vm} = await mountEditing()
            // Simulate what loadSelectedCustomFilter() does when the loaded filter's search
            // blob contains an unrecognized (legacy/foreign) key.
            vm.unknownStash = {legacy_key: 'from-filter-A'}
            vm.selectedCustomFilter = null
            await flushPromises()
            expect(vm.unknownStash).toEqual({})

            // End-to-end: building a brand-new filter after deselecting must not carry the
            // stale stash through filtersToJson().
            apiMock.apiCustomFilterCreate = vi.fn().mockResolvedValue({id: 9, name: 'B', search: {}})
            await vm.createCustomFilter()
            await flushPromises()
            const createCall = (apiMock.apiCustomFilterCreate as any).mock.calls[0][0]
            expect(createCall.customFilter.search).not.toHaveProperty('legacy_key')
            wrapper.unmount()
        })

        it('resetAll clears unknownStash', async () => {
            const {wrapper, vm} = await mountEditing(true)
            vm.unknownStash = {legacy_key: 'stale'}
            vm.resetAll()
            await flushPromises()
            expect(vm.unknownStash).toEqual({})
            wrapper.unmount()
        })

        it('mounting with ?editFilter=<id> fetches the filter, loads it, and enters edit mode', async () => {
            apiMock.apiCustomFilterRetrieve = vi.fn().mockResolvedValue({id: 7, name: 'F', search: {keywords: [1]}})
            const {wrapper} = await mountLogicOnly({editFilter: '7'})
            const vm = wrapper.vm as any
            await flushPromises()
            expect(apiMock.apiCustomFilterRetrieve).toHaveBeenCalledWith({id: 7})
            expect(vm.selectedCustomFilter?.id).toBe(7)
            expect(vm.editMode).toBe(true)
            wrapper.unmount()
        })

        // Bug: the homepage's recipe-book "More" link (HorizontalRecipeWindow.vue) navigates to
        // ?filter=<id> for a book with a linked smart filter, but SearchPage never read that query
        // key at all - the URL showed the filter id, but the actual search criteria were never
        // applied, so "More" silently returned the unfiltered catalog. Read-only (unlike
        // ?editFilter=), since the user is browsing the book's filter, not editing a saved search.
        it('mounting with ?filter=<id> fetches the filter and applies its search criteria, without entering edit mode', async () => {
            apiMock.apiCustomFilterRetrieve = vi.fn().mockResolvedValue({id: 44, name: 'Quick Dinners', search: {keywords: [9]}})
            const {wrapper} = await mountLogicOnly({filter: '44'})
            const vm = wrapper.vm as any
            await flushPromises()
            expect(apiMock.apiCustomFilterRetrieve).toHaveBeenCalledWith({id: 44})
            expect(vm.selectedCustomFilter?.id).toBe(44)
            expect(vm.filterParams.keywords).toEqual([9])
            expect(vm.editMode).toBe(false)
            wrapper.unmount()
        })
    })

    describe('active-filter chips (D02)', () => {
        it('shows the active-filter chips even when the filter inputs are collapsed by default', async () => {
            // filtersCollapsed defaults to true; the chips must still be visible so an active filter
            // is always surfaced (and removable), not hidden inside the collapsed input panel.
            const {wrapper} = await mountSearchPage({keywords: '1,2'})
            const chips = wrapper.find('.stub-filter-chips')
            expect(chips.exists()).toBe(true)      // rendered because activeFilterCount > 0
            expect(chips.isVisible()).toBe(true)   // and NOT hidden by the collapsed v-show
            wrapper.unmount()
        })
    })
})

describe('SearchPage remembers the sort with the filters', () => {
    const KEY = 'url_filters:/advanced-search'
    const SEED_SHAPE = /^[0-9a-z]+-[0-9a-z]+$/
    // A navigation finishes some event-loop turns after it starts, see the seeded random ordering tests
    const ROUTER_DELAY_TURNS = [0, 8]

    const remember = (extras: Record<string, string>) =>
        window.sessionStorage.setItem(KEY, JSON.stringify({filters: {}, extras, ts: Date.now()}))
    const allCalls = () => (apiMock.apiRecipeList as any).mock.calls.map((c: any[]) => c[0])
    const lastParams = () => allCalls()[allCalls().length - 1]
    const settle = async () => {
        await flushPromises()
        vi.advanceTimersByTime(350)
        await flushPromises()
        await flushPromises()
    }

    beforeEach(() => {
        window.sessionStorage.clear()
        vi.useFakeTimers({shouldAdvanceTime: true})
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiCustomFilterList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiRecipeStatsRetrieve = vi.fn().mockResolvedValue({total: 0, makenow_ready: 0, new: 0, unrated: 0, never_cooked: 0, private: 0})
    })

    it.each(ROUTER_DELAY_TURNS)('the first fetch already uses the remembered sort and the URL gets it (router takes %i turns)', async (delayTurns) => {
        remember({ordering: 'name'})
        const {wrapper, router} = await mountSearchPage({}, 'grid', {}, delayTurns)
        await settle()
        expect(allCalls()[0].sortOrder).toBe('name')
        await vi.waitFor(() => expect(router.currentRoute.value.query.ordering).toBe('name'))
        wrapper.unmount()
    })

    it.each(ROUTER_DELAY_TURNS)('a remembered random sort comes back with the same seed, in the request and the URL (router takes %i turns)', async (delayTurns) => {
        const seed = mintSeed()
        remember({ordering: 'random', seed})
        const {wrapper, router} = await mountSearchPage({}, 'grid', {}, delayTurns)
        await settle()
        expect(lastParams().seed).toBe(seed)
        await vi.waitFor(() => expect(router.currentRoute.value.query.seed).toBe(seed))
        wrapper.unmount()
    })

    it.each(ROUTER_DELAY_TURNS)('an expired remembered seed is not brought back, the URL ends with the fresh one (router takes %i turns)', async (delayTurns) => {
        const stale = mintSeed(Date.now() - (SEED_TTL_MS + 60_000))
        remember({ordering: 'random', seed: stale})
        const {wrapper, router} = await mountSearchPage({}, 'grid', {}, delayTurns)
        await settle()
        expect(lastParams().seed).toMatch(SEED_SHAPE)
        expect(lastParams().seed).not.toBe(stale)
        await vi.waitFor(() => expect(router.currentRoute.value.query.seed).toBe(lastParams().seed))
        wrapper.unmount()
    })

    it.each(['filter', 'editFilter'])('a saved search opened with ?%s=<id> is not given the remembered sort', async (param) => {
        remember({ordering: '-rating'})
        apiMock.apiCustomFilterRetrieve = vi.fn().mockResolvedValue({id: 44, name: 'Quick Dinners', search: {keywords: [9]}})
        const {wrapper, router} = await mountSearchPage({[param]: '44'})
        await settle()
        expect(allCalls().some((p: any) => p.sortOrder === '-rating')).toBe(false)
        expect(router.currentRoute.value.query.ordering).toBeUndefined()
        wrapper.unmount()
    })

    it.each(ROUTER_DELAY_TURNS)('opening the page bare again while on it (side menu link) brings the remembered sort back (router takes %i turns)', async (delayTurns) => {
        remember({ordering: 'name'})
        const {wrapper, router} = await mountSearchPage({}, 'grid', {}, delayTurns)
        await settle()
        // the restore on entry has to have landed, a push now would cancel it
        await vi.waitFor(() => expect(router.currentRoute.value.query.ordering).toBe('name'))
        await router.push({path: '/advanced-search', query: {}})
        await settle()
        await vi.waitFor(() => expect(router.currentRoute.value.query.ordering).toBe('name'))
        expect(lastParams().sortOrder).toBe('name')
        wrapper.unmount()
    })

    it('Reset forgets the remembered sort, so it does not come back on the next visit', async () => {
        remember({ordering: 'name'})
        const {wrapper} = await mountSearchPage()
        await settle()
        ;(wrapper.vm as any).resetAll()
        await settle()
        expect(JSON.parse(window.sessionStorage.getItem(KEY) ?? '{}').extras).toBeUndefined()
        wrapper.unmount()
    })

    it.each(ROUTER_DELAY_TURNS)('a sort that is already in the URL does not get a remembered seed next to it (router takes %i turns)', async (delayTurns) => {
        remember({ordering: 'random', seed: mintSeed()})
        const {wrapper, router} = await mountSearchPage({ordering: 'name'}, 'grid', {}, delayTurns)
        // An absence can only be seen once everything that could add the seed has had its turn, and a slow router finishes some turns
        // after it starts; a check that is true straight away would also be true just before a late seed lands.
        for (let turn = 0; turn <= delayTurns; turn++) await settle()
        expect(lastParams().sortOrder).toBe('name')
        expect(allCalls().every((call: any) => call.seed == null)).toBe(true)
        expect(router.currentRoute.value.query.seed).toBeUndefined()
        wrapper.unmount()
    })
})

describe('SearchPage table results and paging', () => {
    const results = [{id: 31, name: 'Soup', keywords: []}, {id: 47, name: 'Bread', keywords: []}]

    beforeEach(() => {
        window.sessionStorage.clear()
        vi.useRealTimers()
        resetApiMock()
        window.scrollTo = vi.fn() as any
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results, count: 60, next: null, previous: null})
        apiMock.apiCustomFilterList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
    })

    const row = (wrapper: any, name: string) => wrapper.findAll('tbody tr').find((tr: any) => tr.text().includes(name))!

    it('opens the recipe of the table row that is clicked', async () => {
        const {wrapper, router} = await mountSearchPage({}, 'table')
        const push = vi.spyOn(router, 'push')

        await row(wrapper, 'Bread').trigger('click')

        expect(push.mock.calls).toEqual([[{name: 'RecipeViewPage', params: {id: 47}}]])
        wrapper.unmount()
    })

    it('gives the table rows checkboxes only in select mode', async () => {
        const {wrapper} = await mountSearchPage({}, 'table')
        expect(wrapper.findAll('tbody input[type="checkbox"]')).toHaveLength(0)

        ;(wrapper.vm as any).selectMode = true
        await flushPromises()

        expect(wrapper.findAll('tbody input[type="checkbox"]')).toHaveLength(2)
        wrapper.unmount()
    })

    it('aborts the request of the page before when another page is asked for', async () => {
        apiMock.apiRecipeList = vi.fn().mockReturnValue(new Promise(() => {}))
        const {wrapper} = await mountSearchPage()
        const signalOf = (call: number) => (apiMock.apiRecipeList as any).mock.calls[call][1].signal as AbortSignal
        expect(signalOf(0).aborted).toBe(false)

        wrapper.findComponent({name: 'PaginationBar'}).vm.$emit('update:page', 2)
        await flushPromises()

        expect((apiMock.apiRecipeList as any).mock.calls).toHaveLength(2)
        expect(signalOf(0).aborted).toBe(true)
        expect(signalOf(1).aborted).toBe(false)
        wrapper.unmount()
    })

    it('shows the progress bar while the next page is loading, and takes it away when it has come', async () => {
        const {wrapper} = await mountSearchPage()
        const progress = () => wrapper.find('.v-container > .v-progress-linear')
        expect(progress().exists()).toBe(false)
        let answer!: (r: unknown) => void
        apiMock.apiRecipeList = vi.fn().mockReturnValue(new Promise(resolve => answer = resolve))

        wrapper.findComponent({name: 'PaginationBar'}).vm.$emit('update:page', 2)
        await flushPromises()

        expect((apiMock.apiRecipeList as any).mock.calls[0][0].page).toBe(2)
        expect(progress().exists()).toBe(true)

        answer({results, count: 60})
        await flushPromises()

        expect(progress().exists()).toBe(false)
        wrapper.unmount()
    })
})

describe('SearchPage before its first search', () => {
    beforeEach(() => {
        window.sessionStorage.clear()
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
        apiMock.apiCustomFilterList = vi.fn().mockResolvedValue({results: [], count: 0, next: null, previous: null})
    })

    it('does not say nothing matches while the saved filter it opens with is still being read', async () => {
        apiMock.apiCustomFilterRetrieve = vi.fn().mockReturnValue(new Promise(() => {}))

        const {wrapper} = await mountSearchPage({filter: '4'})

        expect(wrapper.find('.state-block--empty').exists()).toBe(false)
        wrapper.unmount()
    })
})
