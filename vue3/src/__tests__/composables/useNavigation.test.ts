import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const translation = vi.hoisted(() => ({ prefix: '' }))
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key: string) => translation.prefix + key }),
}))

// no plugin unless a test adds one
const plugins = vi.hoisted(() => [] as any[])
vi.mock('@/plugin_registry', () => ({ TANDOOR_PLUGINS: plugins }))

vi.mock('vuetify', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vuetify')>()),
    useTheme: () => ({ change: vi.fn() }),
}))

vi.mock('vuetify/components', () => ({
    VDivider: { name: 'VDivider' },
    VListItem: { name: 'VListItem' },
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({ push: vi.fn().mockResolvedValue(undefined) }),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class {},
    ResponseError: class extends Error {},
}))

import { useNavigation } from '@/composables/useNavigation'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { makeSpace, makeUser } from '@/__tests__/factories'

describe('useNavigation', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        translation.prefix = ''
        plugins.length = 0
    })

    const pages = (nav: any[]) => nav.map(n => [n.title, n.to?.name])

    describe('getNavigationDrawer', () => {
        it('returns default navigation items', () => {
            const { getNavigationDrawer } = useNavigation()
            const nav = getNavigationDrawer()

            expect(nav.length).toBeGreaterThanOrEqual(8)
            expect(nav[0].title).toBe('Home')
            expect(nav[0].to).toEqual({ name: 'StartPage', params: {} })
            expect(pages(nav)).toEqual([
                ['Home', 'StartPage'], ['Search', 'SearchPage'], ['Meal_Plan', 'MealPlanPage'], ['Shopping', 'ShoppingListPage'],
                ['Import', 'RecipeImportPage'], ['Pantry', 'PantryPage'], ['Books', 'BooksPage'], ['Database', 'DatabasePage'],
            ])
        })

        it('includes standard pages', () => {
            const { getNavigationDrawer } = useNavigation()
            const nav = getNavigationDrawer()
            const titles = nav.map(n => n.title)

            expect(titles).toContain('Home')
            expect(titles).toContain('Search')
            expect(titles).toContain('Meal_Plan')
            expect(titles).toContain('Shopping')
            expect(titles).toContain('Import')
            expect(titles).toContain('Pantry')
            expect(titles).toContain('Books')
            expect(titles).toContain('Database')

            // the first entry, Home, is left out: it is not translated, which the audit records as a defect
            translation.prefix = 't:'
            expect(useNavigation().getNavigationDrawer().map(n => n.title).slice(1)).toEqual(
                ['t:Search', 't:Meal_Plan', 't:Shopping', 't:Import', 't:Pantry', 't:Books', 't:Database'])
        })
    })

    describe('getBottomNavigation', () => {
        it('returns bottom nav items including settings', () => {
            const { getBottomNavigation } = useNavigation()
            const nav = getBottomNavigation()

            expect(nav.length).toBeGreaterThanOrEqual(6)
            expect(nav.map(n => n.title)).toContain('Settings')
            expect(pages(nav)).toEqual([
                ['Settings', 'SettingsPage'], ['Import', 'RecipeImportPage'], ['Database', 'DatabasePage'],
                ['Search', 'SearchPage'], ['Pantry', 'PantryPage'], ['Books', 'BooksPage'],
            ])
        })
    })

    describe('getUserNavigation', () => {
        it('includes settings and help', () => {
            const store = useUserPreferenceStore()
            store.userSettings = { user: makeUser() } as any

            const { getUserNavigation } = useNavigation()
            const nav = getUserNavigation()
            const titles = nav.map((n: any) => n.title).filter(Boolean)

            expect(titles).toContain('Settings')
            expect(titles).toContain('Help')
            expect(titles).toContain('Logout')
            expect(pages(nav.slice(0, 2))).toEqual([['Settings', 'SettingsPage'], ['Help', 'HelpPage']])
            expect(nav.at(-1)).toMatchObject({ title: 'Logout', href: '/accounts/logout/' })
        })

        it('shows admin link only for superusers', () => {
            const store = useUserPreferenceStore()
            const { getUserNavigation } = useNavigation()

            store.userSettings = { user: makeUser({ isSuperuser: true }) } as any
            expect(getUserNavigation().map((n: any) => n.title).filter(Boolean)).toContain('Admin')

            store.userSettings = { user: makeUser({ isSuperuser: false }) } as any
            expect(getUserNavigation().map((n: any) => n.title).filter(Boolean)).not.toContain('Admin')
        })

        it('shows space switcher when multiple spaces exist', () => {
            const store = useUserPreferenceStore()
            store.userSettings = { user: makeUser() } as any
            store.spaces = [
                makeSpace({ id: 1, name: 'Home' }),
                makeSpace({ id: 2, name: 'Work' }),
            ]
            store.activeSpace = makeSpace({ id: 1 })

            const { getUserNavigation } = useNavigation()
            const nav = getUserNavigation()
            const titles = nav.map((n: any) => n.title).filter(Boolean)

            expect(titles).toContain('Home')
            expect(titles).toContain('Work')

            const entry = (name: string) => nav.find((n: any) => n.title === name) as any
            expect(entry('Home').prependIcon).toBe('fa-solid fa-circle-dot')
            expect(entry('Work').prependIcon).toBe('fa-solid fa-circle')

            const switchSpace = vi.spyOn(store, 'switchSpace').mockImplementation(() => undefined as any)
            entry('Work').onClick()
            expect(switchSpace).toHaveBeenCalledTimes(1)
            expect(switchSpace).toHaveBeenCalledWith(store.spaces[1])
        })
    })

    describe('links that leave the app', () => {
        it('are under the sub path the app is served from', () => {
            const base = document.createElement('base')
            base.href = `${window.location.origin}/tandoor/`
            document.head.appendChild(base)
            try {
                const store = useUserPreferenceStore()
                store.userSettings = { user: makeUser({ isSuperuser: true }) } as any
                const nav = useNavigation().getUserNavigation() as any[]

                expect(nav.find(n => n.title === 'Admin').href).toBe('/tandoor/admin/')
                expect(nav.find(n => n.title === 'Logout').href).toBe('/tandoor/accounts/logout/')
            } finally {
                base.remove()
            }
        })
    })

    describe('plugin entries', () => {
        it('are added to each menu with their titles translated, without changing what the plugin declared', () => {
            const declared = (name: string) => ({ component: 'x', title: name })
            const plugin = { navigationDrawer: [declared('Drawer'), { component: 'divider' }], bottomNavigation: [declared('Bottom')], userNavigation: [declared('User')] }
            plugins.push(plugin)
            translation.prefix = 't:'
            useUserPreferenceStore().userSettings = { user: makeUser() } as any
            const { getNavigationDrawer, getBottomNavigation, getUserNavigation } = useNavigation()

            const drawer = getNavigationDrawer()
            expect(drawer.slice(-2)).toEqual([{ component: 'x', title: 't:Drawer' }, { component: 'divider' }])
            expect(getBottomNavigation().at(-1)).toEqual({ component: 'x', title: 't:Bottom' })
            // before Logout, which stays last
            expect(getUserNavigation().slice(-2).map(n => n.title)).toEqual(['t:User', 't:Logout'])
            expect(plugin.navigationDrawer[0]).toEqual(declared('Drawer'))
            expect(plugin.bottomNavigation[0]).toEqual(declared('Bottom'))
            expect(plugin.userNavigation[0]).toEqual(declared('User'))
        })
    })
})
