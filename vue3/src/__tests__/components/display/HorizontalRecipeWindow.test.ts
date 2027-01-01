import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory, type Router } from 'vue-router'
import { DateTime } from 'luxon'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import type { StartPageSectionMode } from '@/types/settings'
import { mintSeed, SEED_TTL_MS } from '@/utils/randomSeed'

// Spread the real module so branch-specific exports pulled in transitively
// (e.g. AutomationTypeEnum via Models.ts on food-filters+) stay defined; only
// ApiApi is swapped for the shared test double.
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/openapi')>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const { addError } = vi.hoisted(() => ({ addError: vi.fn() }))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/stores/MessageStore')>()),
    useMessageStore: () => ({ addError, addMessage: vi.fn(), addPreparedMessage: vi.fn() }),
}))

import HorizontalRecipeWindow from '@/components/display/HorizontalRecipeWindow.vue'
import { ErrorMessageType } from '@/stores/MessageStore'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'

// Regression coverage for issue #4646 — the homepage "New" section and its
// "More" link surfaced different recipes. Root cause lived entirely in this
// component's `new`-mode query: the "More" link emitted `createdonGte`
// (camelCase, silently dropped by SearchPage's useUrlFilters, which hydrates
// the snake_case `createdon_gte`) over a 14-day window, while the section
// itself shows the backend `_new` flag = created within 7 days. So "More"
// returned the entire catalog instead of the same 7-day set.
describe('HorizontalRecipeWindow — New section "More" link (#4646)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    async function mountNew() {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({ count: 1, results: [{ id: 2, name: 'Fresh', _new: true }] })

        const pinia = createPinia()
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router: Router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', component: { template: '<div/>' } },
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })
        const push = vi.spyOn(router, 'push')

        const wrapper = mount(HorizontalRecipeWindow, {
            props: { mode: 'new' },
            global: {
                plugins: [pinia, i18n, router],
                stubs: { RecipeCard: { template: '<div class="stub-card"/>' } },
            },
        })
        await flushPromises()
        return { wrapper, push }
    }

    it('filters "More" by created-in-last-7-days via the snake_case key SearchPage hydrates', async () => {
        const { wrapper, push } = await mountNew()

        await wrapper.find('h4').trigger('click')

        const expectedDate = DateTime.now().minus({ days: 7 }).toISODate()
        expect(push).toHaveBeenCalledWith({
            name: 'SearchPage',
            query: { ordering: '-created_at', createdon_gte: expectedDate },
        })
    })
})

// The Recently viewed and Random sections' "More" links must carry their sort order
// to SearchPage, which hydrates it from the `ordering` URL key. They used to emit
// `sortOrder` (silently dropped), and `recent` asked for `-created_at` instead of
// last-viewed order, so "More" lost the section's ordering.
describe('HorizontalRecipeWindow — "More" link keeps the section sort order', () => {
    beforeEach(() => {
        resetApiMock()
        sessionStorage.clear()
    })

    async function mountMode(mode: StartPageSectionMode, extraProps: Record<string, unknown> = {}) {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({ count: 1, results: [{ id: 2, name: 'Viewed', recent: '5' }] })

        const pinia = createPinia()
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router: Router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', component: { template: '<div/>' } },
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })
        const push = vi.spyOn(router, 'push')

        const wrapper = mount(HorizontalRecipeWindow, {
            props: { mode, ...extraProps },
            global: {
                plugins: [pinia, i18n, router],
                stubs: { RecipeCard: { template: '<div class="stub-card"/>' } },
            },
        })
        await flushPromises()
        return { wrapper, push }
    }

    // The Random section keeps a seed (per section, in sessionStorage) until it expires, so a
    // refresh keeps the same shuffle and "More" opens the search on exactly the set shown here.
    describe('Random section seed', () => {
        const SEED_SHAPE = /^[0-9a-z]+-[0-9a-z]+$/
        const requestSeed = () => (apiMock.apiRecipeList as any).mock.calls[0][0].seed
        const moreQuery = (push: any) => (push.mock.calls[0][0] as { query: Record<string, unknown> }).query

        it('requests its recipes with a seed and passes the same seed in "More"', async () => {
            const { wrapper, push } = await mountMode('random')
            expect(requestSeed()).toMatch(SEED_SHAPE)

            await wrapper.find('h4').trigger('click')

            expect(moreQuery(push)).toEqual({ ordering: 'random', seed: requestSeed() })
        })

        it('keeps the same seed across a remount (page refresh) while it has not expired', async () => {
            await mountMode('random')
            const first = requestSeed()
            expect(first).toMatch(SEED_SHAPE)

            await mountMode('random')
            const calls = (apiMock.apiRecipeList as any).mock.calls

            expect(calls[calls.length - 1][0].seed).toBe(first)
        })

        it('gives each Random section its own seed (the default layout has two)', async () => {
            await mountMode('random', { seedKey: '4' })
            const a = requestSeed()
            await mountMode('random', { seedKey: '8' })
            const calls = (apiMock.apiRecipeList as any).mock.calls

            expect(calls[calls.length - 1][0].seed).not.toBe(a)
        })

        it('replaces a stored seed older than the TTL', async () => {
            const stale = mintSeed(Date.now() - (SEED_TTL_MS + 60_000))
            sessionStorage.setItem('random_seed:home:random', stale)

            await mountMode('random')

            expect(requestSeed()).toMatch(SEED_SHAPE)
            expect(requestSeed()).not.toBe(stale)
        })

        it('does not seed the Recently viewed section', async () => {
            const { wrapper, push } = await mountMode('recent')
            expect((apiMock.apiRecipeList as any).mock.calls[0][0].seed).toBeUndefined()

            await wrapper.find('h4').trigger('click')

            expect(moreQuery(push)).not.toHaveProperty('seed')
        })
    })

    it('recent mode asks for the recently viewed, and "More" passes ordering=-lastviewed, not the ignored sortOrder key', async () => {
        const { wrapper, push } = await mountMode('recent')

        await wrapper.find('h4').trigger('click')

        expect((apiMock.apiRecipeList as any).mock.calls[0][0].numRecent).toBe(16)
        const query = (push.mock.calls[0][0] as { query: Record<string, unknown> }).query
        expect(query.ordering).toBe('-lastviewed')
        expect(query).not.toHaveProperty('sortOrder')
    })
})

// A window with fewer recipes than the column count must NOT let a card stretch
// across the whole row (a single matching recipe used to span the full width).
// Cards may grow to fill a partial row but are capped at 2x their normal column
// width, so a lone card stays a sensible size instead of spanning everything.
describe('HorizontalRecipeWindow — cards pinned to one column width (no stretch, no wrap)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    async function mountWith(results: Array<Record<string, unknown>>) {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({ count: results.length, results })
        const pinia = createPinia()
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router: Router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', component: { template: '<div/>' } },
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })
        const wrapper = mount(HorizontalRecipeWindow, {
            props: { mode: 'random' },
            global: {
                plugins: [pinia, i18n, router],
                stubs: { RecipeCard: { template: '<div class="stub-card"/>' } },
            },
        })
        await flushPromises()
        return wrapper
    }

    it('pins a lone card to one column width (basis-0 fill, capped, no stretch)', async () => {
        const wrapper = await mountWith([{ id: 1, name: 'Only One' }])

        // The card columns are the innermost ones (pr-0 pl-0); the outer window
        // wrapper col also contains the stub as a descendant, so match by class.
        const cardCols = wrapper.findAll('.v-col.pr-0.pl-0')
        expect(cardCols.length).toBe(1)

        const style = cardCols[0].attributes('style') ?? ''
        // flex-basis MUST be 0 — a non-zero basis + inter-card gaps overflows and
        // wraps the last card; basis 0 distributes the row evenly (no wrap).
        expect(style).toMatch(/flex:\s*1 1 0/)
        // max-width caps each card at one column width: a positive % well under
        // 100% (so a lone card leaves trailing space instead of stretching). At the
        // test breakpoint (md, 4 cols) this is 25% — assert < 40 to exclude the old
        // 2x cap (50%) and full-row stretch.
        const maxW = Number(/max-width:\s*([\d.]+)%/.exec(style)?.[1])
        expect(maxW).toBeGreaterThan(0)
        expect(maxW).toBeLessThan(40)
    })
})

// D04: a home-page `books` section whose RecipeBook is backed by a saved search
// (RecipeBook.filter) must include the filter's recipes. The backend `books` filter
// only matches manual RecipeBookEntry rows, so a filter-only book was empty here.
describe('HorizontalRecipeWindow — books section backed by a saved search (D04)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    async function mountBooks() {
        // book has a saved-search filter but NO manual entries
        apiMock.apiRecipeBookRetrieve = vi.fn().mockResolvedValue({ id: 5, name: 'Saved Book', filter: { id: 9, name: 'F' } })
        apiMock.apiRecipeList = vi.fn().mockImplementation((params: any) => {
            if (params.filter === 9) {
                return Promise.resolve({ count: 1, results: [{ id: 100, name: 'FilterRecipe' }] })
            }
            return Promise.resolve({ count: 0, results: [] }) // no manual RecipeBookEntry recipes
        })

        const pinia = createPinia()
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router: Router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', component: { template: '<div/>' } },
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })

        const wrapper = mount(HorizontalRecipeWindow, {
            props: { mode: 'books', filterId: 5 },
            global: {
                plugins: [pinia, i18n, router],
                stubs: { RecipeCard: { template: '<div class="stub-card"/>' } },
            },
        })
        await flushPromises()
        return { wrapper }
    }

    it('renders the book filter\'s recipes when the book has no manual entries', async () => {
        const { wrapper } = await mountBooks()
        expect((wrapper.vm as any).recipes.map((r: any) => r.id)).toContain(100)
        expect(wrapper.findAll('.stub-card').length).toBeGreaterThan(0)
    })
})

// D09: sample sections (rating/keyword/books/food/saved_search/created_by) take a per-section
// `randomize` toggle, ON by default (undefined → on), so the home preview shows a random slice
// instead of a fixed one. When on, the recipe fetch carries random=true.
describe('HorizontalRecipeWindow — randomize (D09)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    async function mountMode(props: Record<string, unknown>) {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({ count: 1, results: [{ id: 1, name: 'R' }] })
        apiMock.apiRecipeBookRetrieve = vi.fn().mockResolvedValue({ id: 5, name: 'Book', filter: null })
        const pinia = createPinia()
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router: Router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', component: { template: '<div/>' } },
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })
        const wrapper = mount(HorizontalRecipeWindow, {
            props: props as any,
            global: { plugins: [pinia, i18n, router], stubs: { RecipeCard: { template: '<div class="stub-card"/>' } } },
        })
        await flushPromises()
        return { wrapper }
    }

    it('adds random=true to a rating section fetch by default (randomize undefined → on)', async () => {
        await mountMode({ mode: 'rating' })
        const call = apiMock.apiRecipeList.mock.calls.find((c: any[]) => c[0]?.rating != null)
        expect(call, 'rating fetch should have happened').toBeTruthy()
        expect(call![0].random).toBe('true')
    })

    it('omits random from the rating fetch when randomize is off', async () => {
        await mountMode({ mode: 'rating', randomize: false })
        const call = apiMock.apiRecipeList.mock.calls.find((c: any[]) => c[0]?.rating != null)
        expect(call, 'rating fetch should have happened').toBeTruthy()
        expect(call![0].random).toBeUndefined()
        expect(call![0].seed).toBeUndefined()
    })

    it('adds random=true to a books section fetch by default', async () => {
        await mountMode({ mode: 'books', filterId: 5 })
        const call = apiMock.apiRecipeList.mock.calls.find((c: any[]) => Array.isArray(c[0]?.books))
        expect(call, 'books fetch should have happened').toBeTruthy()
        expect(call![0].random).toBe('true')
    })
})

describe('HorizontalRecipeWindow — make now badge', () => {
    beforeEach(() => {
        resetApiMock()
    })

    async function mountWindow(makenowBadge: boolean, mode: StartPageSectionMode = 'new', extraProps: Record<string, unknown> = {}, impl?: (...args: any[]) => Promise<any>) {
        apiMock.apiRecipeList = impl ? vi.fn(impl) : vi.fn().mockResolvedValue({ count: 0, results: [] })
        const pinia = createPinia()
        pinia.use(({ store }) => {
            if (store.$id === 'user_preference_store') store.deviceSettings.card_showMakeNowBadge = makenowBadge
        })
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router: Router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }] })
        const wrapper = mount(HorizontalRecipeWindow, { props: { mode, ...extraProps }, global: { plugins: [pinia, i18n, router], stubs: { RecipeCard: { template: '<div class="stub-card"/>' } } } })
        await flushPromises()
        return { wrapper, list: apiMock.apiRecipeList as any }
    }

    const switchBadge = async (wrapper: any, on: boolean) => {
        const store = (wrapper.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.card_showMakeNowBadge = on
        await flushPromises()
    }

    // whether make now is asked for is decided for every request by the API client (makenowBadge.ts), not per window
    it('does not ask for make now itself', async () => {
        const { list } = await mountWindow(true)
        expect(list).toHaveBeenCalled()
        list.mock.calls.forEach((call: any[]) => expect(call[0]).not.toHaveProperty('makenowBadge'))
    })

    it.each([true, false])('loads the recipes again when the make now badge is turned %s, so the cards on screen follow the setting', async (on) => {
        const { wrapper, list } = await mountWindow(!on)
        const before = list.mock.calls.length
        const store = (wrapper.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.card_showMakeNowBadge = on
        await flushPromises()
        expect(list.mock.calls.length).toBeGreaterThan(before)
    })
    describe('when the make now badge is switched', () => {
        it('keeps the random sample of a randomized section instead of drawing a new one', async () => {
            const { wrapper, list } = await mountWindow(false, 'rating', { randomize: true })
            const seeds = () => list.mock.calls.map((c: any[]) => c[0].seed)
            expect(seeds()[0]).toBeTruthy()
            await switchBadge(wrapper, true)
            expect(list.mock.calls.length).toBe(2)
            expect(seeds()[1]).toBe(seeds()[0])
            expect(list.mock.calls[1][0].random).toBe('true')
        })

        it('keeps the random sample of a books section too', async () => {
            apiMock.apiRecipeBookRetrieve = vi.fn().mockResolvedValue({ id: 3, name: 'Book', filter: null })
            const { wrapper, list } = await mountWindow(false, 'books', { randomize: true, filterId: 3 })
            expect(list.mock.calls[0][0].seed).toBeTruthy()
            await switchBadge(wrapper, true)
            expect(list.mock.calls[1][0].seed).toBe(list.mock.calls[0][0].seed)
        })

        it('shows the answer of the latest request when an older one answers after it', async () => {
            const pending: Array<(v: any) => void> = []
            const { wrapper, list } = await mountWindow(false, 'new', {}, () => new Promise(resolve => { pending.push(resolve) }))
            await switchBadge(wrapper, true)
            expect(list.mock.calls.length).toBe(2)
            const recipe = (id: number) => ({ id, name: `Recipe ${id}`, _new: true })
            pending[1]({ count: 1, results: [recipe(20)] })
            await flushPromises()
            expect(wrapper.findAll('.stub-card')).toHaveLength(1)
            pending[0]({ count: 3, results: [recipe(1), recipe(2), recipe(3)] })
            await flushPromises()
            expect(wrapper.findAll('.stub-card')).toHaveLength(1)
        })
    })
})

describe('HorizontalRecipeWindow — sections built from one thing, a saved search or a book', () => {
    let wrappers: any[] = []

    beforeEach(() => {
        resetApiMock()
        sessionStorage.clear()
        wrappers = []
    })

    afterEach(() => wrappers.forEach(w => w.unmount()))

    const recipes = (...ids: number[]) => ({count: ids.length, results: ids.map(id => ({id, name: `Recipe ${id}`}))})

    async function mountSection(props: Record<string, unknown>) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {CreatedBy: 'Created by'}}, missingWarn: false, fallbackWarn: false})
        const router: Router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}, {path: '/advanced-search', name: 'SearchPage', component: {template: '<div/>'}}]})
        const push = vi.spyOn(router, 'push')
        const wrapper = mount(HorizontalRecipeWindow, {
            props: props as any,
            global: {plugins: [createPinia(), i18n, router], stubs: {RecipeCard: {props: ['recipe'], template: '<div class="stub-card" :data-id="recipe.id"/>'}}},
        })
        wrappers.push(wrapper)
        await flushPromises()
        const more = async () => {
            await wrapper.find('h4').trigger('click')
            return (push.mock.calls.at(-1)![0] as any).query
        }
        const shown = () => wrapper.findAll('.stub-card').map(c => Number(c.attributes('data-id')))
        return {wrapper, more, shown}
    }
    const request = () => (apiMock.apiRecipeList as any).mock.calls[0][0]

    beforeEach(() => {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue(recipes(1))
    })

    it.each<[StartPageSectionMode, string, string, string, unknown]>([
        ['keyword', 'apiKeywordRetrieve', 'label', 'keywords', [7]],
        ['food', 'apiFoodRetrieve', 'name', 'foods', [7]],
        ['created_by', 'apiUserRetrieve', 'displayName', 'createdby', 7],
    ])('%s: titles the section with its %s result, asks for its recipes and passes it to "More"', async (mode, retrieve, field, param, sent) => {
        ;(apiMock as any)[retrieve] = vi.fn().mockResolvedValue({id: 7, [field]: 'Chosen'})

        const {wrapper, more} = await mountSection({mode, filterId: 7})

        expect((apiMock as any)[retrieve].mock.calls).toEqual([[{id: 7}]])
        expect(request()[param]).toEqual(sent)
        expect(wrapper.get('h4').text()).toMatch(/^Chosen/)
        expect(await more()).toEqual({[param]: 7})
    })

    it('keyword without a chosen one: takes one at random', async () => {
        apiMock.apiKeywordList = vi.fn().mockResolvedValue({count: 1, results: [{id: 3, label: 'Vegan'}]})

        const {wrapper, more} = await mountSection({mode: 'keyword'})

        expect(apiMock.apiKeywordList.mock.calls).toEqual([[{random: 'true', limit: '1'}]])
        expect(request().keywords).toEqual([3])
        expect(wrapper.get('h4').text()).toMatch(/^Vegan/)
        expect(await more()).toEqual({keywords: 3})
    })

    it('keyword without any keyword to take: shows nothing and asks for no recipes', async () => {
        apiMock.apiKeywordList = vi.fn().mockResolvedValue({count: 0, results: []})

        const {wrapper} = await mountSection({mode: 'keyword', skeletons: 2})

        expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
        expect(wrapper.find('h4').exists()).toBe(false)
    })

    it('saved_search: asks with the filter, under its name, in a random order', async () => {
        ;(apiMock as any).apiCustomFilterRetrieve = vi.fn().mockResolvedValue({id: 4, name: 'Weeknight'})

        const {wrapper} = await mountSection({mode: 'saved_search', filterId: 4})

        expect((apiMock as any).apiCustomFilterRetrieve.mock.calls).toEqual([[{id: 4}]])
        expect(request()).toMatchObject({filter: 4, pageSize: 16, random: 'true'})
        expect(request().seed).toBeTruthy()
        expect(wrapper.get('h4').text()).toMatch(/^Weeknight/)
    })

    it.each<StartPageSectionMode>(['saved_search', 'books'])('%s without a filterId: shows nothing and asks for no recipes', async (mode) => {
        const {wrapper} = await mountSection({mode, skeletons: 2})

        expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
        expect(wrapper.find('h4').exists()).toBe(false)
        expect(wrapper.find('.v-skeleton-loader').exists()).toBe(false)
    })

    it.each([[undefined, 4], [2, 2]])('rating (filterId %s): asks for that rating or better', async (filterId, rating) => {
        const {more} = await mountSection({mode: 'rating', filterId})

        expect(request().rating).toBe(rating)
        expect(await more()).toEqual({ratingGte: rating})
    })

    it.each<[StartPageSectionMode, string]>([
        ['food', 'apiFoodRetrieve'],
        ['saved_search', 'apiCustomFilterRetrieve'],
        ['books', 'apiRecipeBookRetrieve'],
    ])('%s: takes the skeletons away when what it is built from cannot be fetched', async (mode, retrieve) => {
        let fail: (e: Error) => void = () => {}
        ;(apiMock as any)[retrieve] = vi.fn(() => new Promise((_resolve, reject) => { fail = reject }))
        const {wrapper} = await mountSection({mode, filterId: 9, skeletons: 2})
        expect(wrapper.findAll('.v-skeleton-loader')).toHaveLength(2)

        fail(new Error('offline'))
        await flushPromises()

        expect(wrapper.find('.v-skeleton-loader').exists()).toBe(false)
        expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
    })

    it('books: lists a recipe that is both entered and found by the filter once, and stops at 16', async () => {
        ;(apiMock as any).apiRecipeBookRetrieve = vi.fn().mockResolvedValue({id: 5, name: 'Book', filter: {id: 9}})
        const range = (from: number, to: number) => Array.from({length: to - from + 1}, (_v, i) => from + i)
        apiMock.apiRecipeList = vi.fn().mockImplementation(({filter}: any) => Promise.resolve(filter ? recipes(...range(8, 20)) : recipes(...range(1, 10))))

        const {wrapper, more} = await mountSection({mode: 'books', filterId: 5})

        // the carousel only renders the window on screen, so the whole list is read from the component
        expect((wrapper.vm as any).recipes.map((r: any) => r.id)).toEqual(range(1, 16))
        expect(await more()).toEqual({filter: 9})
    })

    it('books without a saved search: "More" lists the entries of the book', async () => {
        ;(apiMock as any).apiRecipeBookRetrieve = vi.fn().mockResolvedValue({id: 5, name: 'Book', filter: null})

        const {more} = await mountSection({mode: 'books', filterId: 5})

        expect(apiMock.apiRecipeList).toHaveBeenCalledTimes(1)
        expect(await more()).toEqual({books: 5})
    })

    it('created_by without a chosen one: takes one of the users at random', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.99)
        ;(apiMock as any).apiUserList = vi.fn().mockResolvedValue([{id: 2, displayName: 'Ann'}, {id: 3, displayName: 'Bo'}])

        const {wrapper, more} = await mountSection({mode: 'created_by'})
        vi.mocked(Math.random).mockRestore()

        expect(request().createdby).toBe(3)
        expect(wrapper.get('h4').text()).toMatch(/^Created by Bo/)
        expect(await more()).toEqual({createdby: 3})
    })

    it('shows as many cards at a time as there are columns, the rest in the next window', async () => {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue(recipes(1, 2, 3, 4, 5))

        const {wrapper, shown} = await mountSection({mode: 'rating'})
        expect(shown()).toEqual([1, 2, 3, 4])

        await wrapper.get('.v-window__right').trigger('click')
        await flushPromises()

        expect(shown()).toContain(5)
    })

    it('meal_plan: asks for no recipes, the start page shows that section with its own component', async () => {
        await mountSection({mode: 'meal_plan', filterId: 3})

        expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
    })

    it.each<[StartPageSectionMode, string, Record<string, unknown>]>([
        ['new', 'not flagged as new', {_new: false}],
        ['recent', 'marked as never viewed', {_new: true, recent: '0'}],
    ])('%s: leaves out a recipe %s', async (mode, _why, unwanted) => {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({count: 2, results: [{id: 1, name: 'Kept', _new: true}, {id: 2, name: 'Left out', ...unwanted}]})

        const {shown} = await mountSection({mode})

        expect(shown()).toEqual([1])
    })

    it('books: an older answer that comes late does not replace a newer one', async () => {
        ;(apiMock as any).apiRecipeBookRetrieve = vi.fn().mockResolvedValue({id: 5, name: 'Book', filter: null})
        const pending: Array<(v: unknown) => void> = []
        apiMock.apiRecipeList = vi.fn(() => new Promise(resolve => { pending.push(resolve) })) as any
        const {wrapper, shown} = await mountSection({mode: 'books', filterId: 5})

        ;(wrapper.vm.$pinia as any)._s.get('user_preference_store').deviceSettings.card_showMakeNowBadge =
            !(wrapper.vm.$pinia as any)._s.get('user_preference_store').deviceSettings.card_showMakeNowBadge
        await flushPromises()
        expect(pending).toHaveLength(2)

        pending[1](recipes(2))
        await flushPromises()
        pending[0](recipes(1))
        await flushPromises()

        expect(shown()).toEqual([2])
    })
})

describe('HorizontalRecipeWindow — a request that fails', () => {
    let wrappers: any[] = []
    const offline = new Error('offline')

    beforeEach(() => {
        resetApiMock()
        sessionStorage.clear()
        addError.mockClear()
        wrappers = []
    })

    afterEach(() => wrappers.forEach(w => w.unmount()))

    function mountSection(props: Record<string, unknown>) {
        const pinia = createPinia()
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const router: Router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
        const wrapper = mount(HorizontalRecipeWindow, {
            props: {skeletons: 2, ...props} as any,
            global: {plugins: [pinia, i18n, router], stubs: {RecipeCard: {template: '<div class="stub-card"/>'}}},
        })
        wrappers.push(wrapper)
        return {wrapper, pinia}
    }
    const skeletons = (wrapper: any) => wrapper.findAllComponents({name: 'VSkeletonLoader'})

    it.each<[StartPageSectionMode, string]>([
        ['keyword', 'apiKeywordList'],
        ['created_by', 'apiUserList'],
        ['rating', 'apiRecipeList'],
        ['books', 'apiRecipeList'],
    ])('%s, %s fails: reports it, and the skeleton and the section go', async (mode, call) => {
        apiMock.apiRecipeBookRetrieve = vi.fn().mockResolvedValue({id: 5, name: 'Book', filter: null})
        let fail!: (e: Error) => void
        ;(apiMock as any)[call] = vi.fn().mockReturnValue(new Promise((_, reject) => fail = reject))
        const {wrapper} = mountSection({mode, filterId: mode === 'books' ? 5 : undefined})
        await flushPromises()
        expect(skeletons(wrapper)).toHaveLength(2)

        fail(offline)
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, offline]])
        expect(skeletons(wrapper)).toHaveLength(0)
        expect(wrapper.find('h4').exists()).toBe(false)
    })

    it.each<[StartPageSectionMode, string]>([
        ['food', 'apiFoodRetrieve'],
        ['saved_search', 'apiCustomFilterRetrieve'],
        ['books', 'apiRecipeBookRetrieve'],
    ])('%s: reports that %s failed', async (mode, call) => {
        ;(apiMock as any)[call] = vi.fn().mockRejectedValue(offline)
        mountSection({mode, filterId: 9})
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, offline]])
    })

    it('a reload that fails keeps the recipes already shown', async () => {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({count: 1, results: [{id: 1, name: 'R'}]})
        const {wrapper, pinia} = mountSection({mode: 'rating'})
        await flushPromises()

        apiMock.apiRecipeList = vi.fn().mockRejectedValue(offline)
        const settings = useUserPreferenceStore(pinia).deviceSettings
        settings.card_showMakeNowBadge = !settings.card_showMakeNowBadge
        await flushPromises()

        expect(addError).toHaveBeenCalledTimes(1)
        expect(wrapper.findAll('.stub-card')).toHaveLength(1)
    })

    it('an older request that fails after a newer one has started is not reported, and leaves the skeleton up', async () => {
        let failFirst!: (e: Error) => void
        apiMock.apiRecipeList = vi.fn()
            .mockReturnValueOnce(new Promise((_, reject) => failFirst = reject))
            .mockReturnValue(new Promise(() => {}))
        const {wrapper, pinia} = mountSection({mode: 'rating'})
        const settings = useUserPreferenceStore(pinia).deviceSettings
        settings.card_showMakeNowBadge = !settings.card_showMakeNowBadge
        await flushPromises()
        expect(apiMock.apiRecipeList).toHaveBeenCalledTimes(2)

        failFirst(offline)
        await flushPromises()

        expect(addError).not.toHaveBeenCalled()
        expect(skeletons(wrapper)).toHaveLength(2)
    })
})
