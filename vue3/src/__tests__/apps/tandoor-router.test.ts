/**
 * The app's own router, as main.ts builds it: which addresses end on the 404 page, and where the start page sends a user who chose
 * another page as their default. main.ts is imported for real; only what would draw the app is replaced.
 */
import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest'
import type {Router} from 'vue-router'
import {nextTick} from 'vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

// the store watches the address for print mode; the app that would provide the router to it is not mounted here
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: (_key: string, value: any) => ref(value)}
})

const app = vi.hoisted(() => ({used: [] as any[], mount: vi.fn()}))

vi.mock('vue', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    createApp: () => ({use: (plugin: any) => app.used.push(plugin), mount: app.mount}),
}))
vi.mock('@/apps/tandoor/Tandoor.vue', () => ({default: {template: '<div/>'}}))
vi.mock('@/pages/MealPlanPage.vue', () => ({default: {template: '<div/>'}}))
vi.mock('mavon-editor', () => ({default: {}}))
vi.mock('mavon-editor/dist/css/index.css', () => ({}))
vi.mock('@/i18n', () => ({setupI18n: () => ({})}))
vi.mock('@/utils/chunk_reload_utils.ts', () => ({setupChunkReloadRecovery: () => {}}))
vi.mock('@/utils/selection_click_guard.ts', () => ({installSelectionClickGuard: () => {}}))

const PREFERENCE = 'TANDOOR_USER_PREFERENCE'

let router: Router

beforeAll(async () => {
    await import('@/apps/tandoor/main')
    router = app.used.find(plugin => plugin && typeof plugin.beforeEach === 'function')
    // the pages themselves are not under test, and loading one would pull in half the app
    for (const route of router.getRoutes()) {
        route.components = {default: {template: '<div/>'}}
        for (const child of route.children) (child as any).component = {template: '<div/>'}
    }
})

/** what the cached copy holds, as the store hears of it: the event a write from another tab sends */
function cachePreference(value: string | null) {
    if (value === null) localStorage.removeItem(PREFERENCE)
    else localStorage.setItem(PREFERENCE, value)
    window.dispatchEvent(new StorageEvent('storage', {key: PREFERENCE, newValue: value, storageArea: localStorage}))
}

afterEach(async () => {
    cachePreference(null)
    await router.push('/help')
})

async function go(path: string) {
    await router.push(path)
    return router.currentRoute.value
}

describe('the generic model addresses', () => {
    // MealPlan can be edited but has no list; ViewLog has a list but no editor
    it.each([
        ['/list/food', 'ModelListPage'],
        ['/list/viewlog', 'ModelListPage'],
        ['/list/mealplan', '404Page'],
        ['/edit/mealplan/3', 'ModelEditPage'],
        ['/edit/mealplan', 'ModelEditPage'],
        ['/edit/viewlog/3', '404Page'],
        ['/delete/viewlog/3', 'ModelDeletePage'],
        ['/delete/mealplan/3', 'ModelDeletePage'],
        ['/delete/nothing/3', '404Page'],
        ['/list/nothing', '404Page'],
        ['/edit/nothing', '404Page'],
    ])('%s shows %s', async (path, page) => {
        expect((await go(path)).name).toBe(page)
    })

    it('shows the list page itself when no model is named', async () => {
        expect((await go('/list')).name).toBe('ModelListPage')
    })
})

describe('the start page for a user with a default page', () => {
    it.each([
        ['SEARCH', 'SearchPage'],
        ['PLAN', 'MealPlanPage'],
        ['BOOKS', 'BooksPage'],
        ['SHOPPING', 'ShoppingListPage'],
        ['HOME', 'StartPage'],
    ])('with %s opens %s', async (defaultPage, page) => {
        cachePreference(JSON.stringify({defaultPage}))

        expect((await go('/')).name).toBe(page)
    })

    it('follows what the settings store holds, not a read of its own from browser storage', async () => {
        const pinia = app.used.find(plugin => plugin && '_s' in plugin)
        useUserPreferenceStore(pinia).userSettings = {defaultPage: 'BOOKS'} as any
        await nextTick()
        localStorage.removeItem(PREFERENCE)

        expect((await go('/')).name).toBe('BooksPage')
    })

    it('leaves every other address alone', async () => {
        cachePreference(JSON.stringify({defaultPage: 'BOOKS'}))

        expect((await go('/shopping')).name).toBe('ShoppingListPage')
    })

    it('stays on the start page with nothing stored', async () => {
        cachePreference(null)

        expect((await go('/')).name).toBe('StartPage')
    })
})

describe('the addresses the app has', () => {
    it.each([
        ['/search', 'StartPage'],
        ['/view/recipe/4', 'RecipeViewPage'],
        ['/settings/account', 'AccountSettings'],
        // the empty space setup page is gone: a space is set up on the welcome page
        ['/space-setup', '404Page'],
    ])('%s shows %s', async (path, page) => {
        expect((await go(path)).name).toBe(page)
    })

    it('mounts the app on the page\'s #app', () => {
        expect(app.mount.mock.calls).toEqual([['#app']])
    })
})

// the store has to find the broken value when it is made, so the app is built anew over it
describe('the start page over a broken cached copy', () => {
    it('stays on the start page with a broken value', async () => {
        localStorage.setItem(PREFERENCE, '{not json')
        vi.resetModules()
        app.used.length = 0
        await import('@/apps/tandoor/main')
        const fresh: Router = app.used.find(plugin => plugin && typeof plugin.beforeEach === 'function')
        for (const route of fresh.getRoutes()) route.components = {default: {template: '<div/>'}}
        await fresh.push('/help')

        await fresh.push('/')

        expect(fresh.currentRoute.value.name).toBe('StartPage')
    })
})

describe('the developer test page', () => {
    afterEach(() => vi.unstubAllEnvs())

    /** the router main.ts builds in a development or a production build */
    async function routerOf(dev: boolean): Promise<Router> {
        vi.stubEnv('DEV', dev)
        vi.resetModules()
        app.used.length = 0
        await import('@/apps/tandoor/main')
        return app.used.find(plugin => plugin && typeof plugin.beforeEach === 'function')
    }

    it('has an address in a development build', async () => {
        expect((await routerOf(true)).resolve('/test').name).toBe('view_test')
    })

    it('has no address in a production build', async () => {
        expect((await routerOf(false)).resolve('/test').name).toBe('404Page')
    })
})
