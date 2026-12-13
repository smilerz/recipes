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
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'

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

// The bottom navigation is the frame of the app, but on a phone it moves with the scroll like the action bars: it follows the page by exactly
// the distance scrolled, up to its own height, and is back as the page scrolls up (and whenever focus reaches it). It keeps its place in the
// layout, so the page does not change height while it moves.
describe('Tandoor bottom navigation on a phone', () => {
    beforeEach(() => {
        resetApiMock()
        mobileRef.value = true
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
    })

    afterEach(removeScroller)

    const offset = (wrapper: ReturnType<typeof mountApp>) => wrapper.find('.v-bottom-navigation').attributes('style') ?? ''

    it('follows the page down by the distance scrolled, and is back in full as soon as it turns up', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        expect(offset(wrapper)).not.toMatch(/translateY\([1-9]\d*px\)/)

        await scrollTo(20)
        await scrollTo(30)
        expect(offset(wrapper)).toContain('translateY(30px)')

        // turning back up brings all of it
        await scrollTo(10)
        expect(offset(wrapper)).not.toMatch(/translateY\([1-9]\d*px\)/)
        wrapper.unmount()
    })

    it('is out of sight after scrolling its own height, and keeps its place in the layout', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()

        await scrollTo(300)

        expect(offset(wrapper)).toContain('translateY(56px)')
        expect(wrapper.get('.v-bottom-navigation').classes()).toContain('v-bottom-navigation--active')
        wrapper.unmount()
    })

    // a page's bottom bar sits above the navigation's place, so as the navigation leaves, the bar (and its peek button) moves down into it
    it('takes the bars above it down with it', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        const bar = mount(ScrollChromeBar, {
            props: { edge: 'bottom' },
            slots: { default: '<button>Next</button>' },
            attachTo: document.body,
            global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: { More: 'More' } }, missingWarn: false, fallbackWarn: false })] },
        })
        await flushPromises()
        const taken = () => bar.get('.chrome-bar').attributes('style') ?? ''

        await scrollTo(20)
        await scrollTo(30)
        expect(taken()).toContain('--chrome-bar-nav-offset: 30px')

        await scrollTo(300)
        expect(taken()).toContain('--chrome-bar-nav-offset: 56px')
        bar.unmount()
        wrapper.unmount()
    })

    // a page's bottom bar sits above the navigation's place: opened while the navigation is away, it floated with the page showing under it
    it('comes back when a bar above it is opened from its peek button', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        const bar = mount(ScrollChromeBar, {
            props: { edge: 'bottom' },
            slots: { default: '<button>Next</button>' },
            attachTo: document.body,
            global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: { More: 'More' } }, missingWarn: false, fallbackWarn: false })] },
        })
        await flushPromises()
        await scrollTo(300)
        expect(offset(wrapper)).toContain('translateY(56px)')

        await bar.get('.chrome-bar__compact').trigger('click')

        expect(offset(wrapper)).not.toContain('translateY(56px)')
        bar.unmount()
        wrapper.unmount()
    })

    // a page with no bar of its own at the bottom (the pantry, the shopping list) still needs a way to call the navigation back
    it('has its own peek button on a page with no bottom bar, which brings it back', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        const peek = () => wrapper.get('[data-test="nav-peek"]')
        expect(peek().classes()).not.toContain('scroll-peek--shown')

        await scrollTo(300)
        expect(peek().classes()).toContain('scroll-peek--shown')

        await peek().trigger('click')
        expect(offset(wrapper)).not.toContain('translateY(56px)')
        expect(peek().classes()).not.toContain('scroll-peek--shown')
        wrapper.unmount()
    })

    it('leaves the button to a page bar at the bottom, so there is only one', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        const bar = mount(ScrollChromeBar, {
            props: { edge: 'bottom' },
            slots: { default: '<button>Next</button>' },
            attachTo: document.body,
            global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: { More: 'More' } }, missingWarn: false, fallbackWarn: false })] },
        })
        await flushPromises()

        await scrollTo(300)

        expect(wrapper.get('[data-test="nav-peek"]').classes()).not.toContain('scroll-peek--shown')
        bar.unmount()
        wrapper.unmount()
    })

    it('comes back when keyboard focus reaches it', async () => {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        await flushPromises()
        await scrollTo(300)
        expect(offset(wrapper)).toContain('translateY(56px)')

        await wrapper.get('.v-bottom-navigation .v-btn').trigger('focusin')

        expect(offset(wrapper)).not.toContain('translateY(56px)')
        wrapper.unmount()
    })
})
