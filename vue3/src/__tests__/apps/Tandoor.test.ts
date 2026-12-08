/**
 * The v-navigation-drawer and v-bottom-navigation nav-item renderers only forwarded
 * {prependIcon, title, to} via v-bind, silently dropping href/onClick even though the
 * same item shape supports them (and the sibling getUserNavigation() template already
 * forwards all four explicitly). Any plugin/future nav entry using href or onClick
 * rendered inert. This test proves both renderers now forward href and onClick.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { ref } from 'vue'
import { VListItem } from 'vuetify/components'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeUserPreference, makeSpace } from '@/__tests__/factories'
import { makePageScroller, removeScroller, scrollTo } from '@/__tests__/scrollContainer'

// Must be a real Vue ref so the template's `!mobile`/`mobile` auto-unwrap works -
// a plain {value} object stays truthy regardless of its value.
const mobileRef = ref(false)
vi.mock('vuetify', async (importOriginal) => {
    const orig = await importOriginal<any>()
    return { ...orig, useDisplay: () => ({ mobile: mobileRef }) }
})

// component: VListItem matches what useNavigation.ts actually returns - a plain
// string tag like 'a' would render href/title as invisible DOM attributes instead
// of visible list-item text, which isn't representative of the real bug surface.
const drawerItem = { component: VListItem, title: 'Plugin Drawer Link', prependIcon: 'fa-solid fa-star', href: 'https://plugin.example.com/drawer' }
const bottomOnClick = vi.fn()
const bottomItem = { component: VListItem, title: 'Plugin Bottom Action', prependIcon: 'fa-solid fa-bolt', onClick: bottomOnClick }

vi.mock('@/composables/useNavigation', () => ({
    useNavigation: () => ({
        getNavigationDrawer: () => [drawerItem],
        getBottomNavigation: () => [bottomItem],
        getUserNavigation: () => [],
    }),
}))

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

vi.mock('@vueuse/core', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useTitle: () => ref(''),
    useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ref(false),
}))

// HelpDialog transitively imports HelpView, which imports @/i18n - a module that
// pulls in a virtual Vite plugin module only available in real dev/build, not under
// vitest. vue-test-utils `stubs` only swaps the render tree, not the static ES import
// inside Tandoor.vue's <script setup>, so this must be mocked at module resolution.
vi.mock('@/components/dialogs/HelpDialog.vue', () => ({ default: { template: '<div/>' } }))
vi.mock('@/components/inputs/GlobalSearchDialog.vue', () => ({ default: { template: '<div/>' } }))
vi.mock('@/components/inputs/RecipeViewSettingsDrawer.vue', () => ({ default: { template: '<div/>' } }))
vi.mock('@/components/display/VSnackbarQueued.vue', () => ({ default: { template: '<div/>' } }))
vi.mock('@/components/display/MenuUserInfo.vue', () => ({ default: { template: '<div/>' } }))

import Tandoor from '@/apps/tandoor/Tandoor.vue'

function mountApp(options: Record<string, any> = {}) {
    const prePopulate: PiniaPlugin = ({ store }) => {
        if (store.$id === 'user_preference_store') {
            store.initCompleted = true
            store.userSettings = makeUserPreference() as any
            store.activeSpace = makeSpace({ spaceSetupCompleted: true }) as any
            store.isAuthenticated = true
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/', name: 'StartPage', component: { template: '<div/>' } },
            { path: '/settings', name: 'SettingsPage', component: { template: '<div/>' } },
            { path: '/welcome', name: 'WelcomePage', component: { template: '<div/>' } },
            { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
            { path: '/import', name: 'RecipeImportPage', component: { template: '<div/>' } },
            { path: '/mealplan', name: 'MealPlanPage', component: { template: '<div/>' } },
            { path: '/shopping', name: 'ShoppingListPage', component: { template: '<div/>' } },
        ],
    })

    return mount(Tandoor, {
        ...options,
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                GlobalSearchDialog: { template: '<div/>' },
                RecipeViewSettingsDrawer: { template: '<div/>' },
                VSnackbarQueued: { template: '<div/>' },
                HelpDialog: { template: '<div/>' },
                MenuUserInfo: { template: '<div/>' },
            },
        },
    })
}

describe('Tandoor nav-item forwarding', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('forwards href to plugin items in the desktop navigation drawer', async () => {
        mobileRef.value = false
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
        const wrapper = mountApp()
        await flushPromises()

        const link = wrapper.findAll('a').find(a => a.text().includes('Plugin Drawer Link'))
        expect(link).toBeTruthy()
        expect(link!.attributes('href')).toBe('https://plugin.example.com/drawer')

        wrapper.unmount()
    })

    it('forwards onClick to plugin items in the mobile bottom navigation', async () => {
        mobileRef.value = true
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
        const wrapper = mountApp()
        await flushPromises()

        // The plugin item list lives inside a v-bottom-sheet (activator="parent") that only
        // renders its content once opened - open it by clicking its activator button first.
        const menuButton = wrapper.findAll('button').find(b => b.find('.fa-bars').exists())
        expect(menuButton).toBeTruthy()
        await menuButton!.trigger('click')
        await flushPromises()

        // v-bottom-sheet teleports its content to document.body, outside wrapper's own root.
        const item = Array.from(document.body.querySelectorAll('[role="listitem"]')).find(el => el.textContent?.trim() === 'Plugin Bottom Action')
        expect(item).toBeTruthy()
        ;(item as HTMLElement).click()

        expect(bottomOnClick).toHaveBeenCalled()

        wrapper.unmount()
    })
})

// The bottom navigation is the frame of the app, but on a phone it gives its room to the content like the action bars: it steps aside
// while the page scrolls down and is back on the first scroll up (and whenever focus reaches it)
describe('Tandoor bottom navigation on a phone', () => {
    beforeEach(() => {
        resetApiMock()
        mobileRef.value = true
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
    })

    afterEach(removeScroller)

    const active = (wrapper: ReturnType<typeof mountApp>) => wrapper.find('.v-bottom-navigation').classes().includes('v-bottom-navigation--active')

    it('hides while the page scrolls down and returns on the first scroll up', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        expect(active(wrapper)).toBe(true)

        await scrollTo(300)
        expect(active(wrapper)).toBe(false)

        await scrollTo(240)
        expect(active(wrapper)).toBe(true)
        wrapper.unmount()
    })

    it('appears without sliding when the page is scrolled to its end, where it already has its place', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        await scrollTo(100)
        await scrollTo(500)
        expect(active(wrapper)).toBe(true)
        expect(wrapper.get('.v-bottom-navigation').classes()).toContain('app-bottom-nav--at-edge')

        await scrollTo(300)
        expect(wrapper.get('.v-bottom-navigation').classes()).not.toContain('app-bottom-nav--at-edge')
        wrapper.unmount()
    })

    it('comes back when keyboard focus reaches it', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        await scrollTo(300)
        expect(active(wrapper)).toBe(false)

        await wrapper.get('.v-bottom-navigation .v-btn').trigger('focusin')

        expect(active(wrapper)).toBe(true)
        wrapper.unmount()
    })
})
