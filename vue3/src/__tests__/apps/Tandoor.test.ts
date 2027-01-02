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
import { VDivider, VListItem } from 'vuetify/components'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeUserPreference, makeSpace } from '@/__tests__/factories'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { makePageScroller, removeScroller, scrollTo } from '@/__tests__/scrollContainer'
import { setTestDisplay } from '@/__tests__/testDisplay'
import { BOTTOM_NAV_PAGES, currentPageName } from '@/utils/bottom_nav'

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
// what the user menu is given; a test fills it
const userItems: any[] = []
const bottomItem = { component: VListItem, title: 'Plugin Bottom Action', prependIcon: 'fa-solid fa-bolt', onClick: bottomOnClick }

vi.mock('@/composables/useNavigation', () => ({
    useNavigation: () => ({
        getNavigationDrawer: () => [drawerItem],
        getBottomNavigation: () => [bottomItem],
        getUserNavigation: () => userItems,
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
            { path: '/quiet', component: { template: '<div/>' }, meta: { peek: false } },
            { path: '/forced', component: { template: '<div/>' }, meta: { peek: true } },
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

// The bottom navigation is the frame of the app, but on a phone it goes and comes with the header and footer of the page: all of them
// together, never part way. It does not count by itself: with nothing in the page's header or footer it stays.
describe('Tandoor bottom navigation on a phone', () => {
    const mounted: {unmount: () => void}[] = []

    beforeEach(() => {
        resetApiMock()
        mobileRef.value = true
        setTestDisplay({mobileBreakpoint: 9999})
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
    })

    afterEach(() => {
        mounted.splice(0).reverse().forEach(w => w.unmount())
        removeScroller()
    })

    const offset = (wrapper: ReturnType<typeof mountApp>) => wrapper.find('.v-bottom-navigation').attributes('style') ?? ''
    const AWAY = 'translateY(56px)'

    async function mountPage() {
        makePageScroller()
        const wrapper = mountApp({ attachTo: document.body })
        mounted.push(wrapper)
        await flushPromises()
        return wrapper
    }

    /** a header or footer of the page */
    async function mountPageBar(edge: 'top' | 'bottom') {
        const bar = mount(ScrollChromeBar, {
            props: { edge },
            slots: { default: '<button>Next</button>' },
            attachTo: document.body,
            global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: { More: 'More' } }, missingWarn: false, fallbackWarn: false })] },
        })
        mounted.push(bar)
        await flushPromises()
        return bar
    }

    // one list draws the bar and says which pages have no Back
    it('has a button for each page of its list, then the menu', async () => {
        const wrapper = await mountPage()
        const links = wrapper.findAll('.v-bottom-navigation a').map(a => a.attributes('href'))
        expect(links).toEqual(['/', '/mealplan', '/shopping'])
        expect(wrapper.findAll('.v-bottom-navigation .v-btn')).toHaveLength(BOTTOM_NAV_PAGES.length + 1)
    })

    it('stays on a page with nothing in its header or footer', async () => {
        const wrapper = await mountPage()
        await scrollTo(300)
        expect(offset(wrapper)).not.toContain(AWAY)
        expect(wrapper.get('[data-test="nav-peek"]').classes()).not.toContain('scroll-peek--shown')
    })

    it('goes all at once with a bar of the page, keeps its place in the layout, and is back as the page turns up', async () => {
        const wrapper = await mountPage()
        await mountPageBar('top')

        await scrollTo(30)
        expect(offset(wrapper)).toContain(AWAY)
        expect(wrapper.get('.v-bottom-navigation').classes()).toContain('v-bottom-navigation--active')

        await scrollTo(20)
        await scrollTo(10)
        expect(offset(wrapper)).not.toContain(AWAY)
    })

    // a page's bottom bar sits above the navigation's place, so as the navigation leaves, the bar (and its peek button) moves down into it
    it('takes the bars above it down with it', async () => {
        await mountPage()
        const bar = await mountPageBar('bottom')

        await scrollTo(30)
        expect(bar.get('.chrome-bar').attributes('style') ?? '').toContain('--chrome-bar-nav-offset: 56px')
    })

    it('comes back when a bar of the page is opened from its peek button', async () => {
        const wrapper = await mountPage()
        const bar = await mountPageBar('bottom')
        await scrollTo(300)
        expect(offset(wrapper)).toContain(AWAY)

        await bar.get('.chrome-bar__compact').trigger('click')

        expect(offset(wrapper)).not.toContain(AWAY)
    })

    // the two buttons come together: a page with only a header still has the one at the bottom, and it brings the header back too
    it('has its own peek button on a page with no bottom bar, which brings everything back', async () => {
        const wrapper = await mountPage()
        const header = await mountPageBar('top')
        const peek = () => wrapper.get('[data-test="nav-peek"]')
        expect(peek().classes()).not.toContain('scroll-peek--shown')

        await scrollTo(300)
        expect(peek().classes()).toContain('scroll-peek--shown')

        await peek().trigger('click')
        expect(offset(wrapper)).not.toContain(AWAY)
        expect(peek().classes()).not.toContain('scroll-peek--shown')
        expect(header.get('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
    })

    it('leaves the button to a page bar at the bottom, so there is only one', async () => {
        const wrapper = await mountPage()
        await mountPageBar('bottom')

        await scrollTo(300)

        expect(wrapper.get('[data-test="nav-peek"]').classes()).not.toContain('scroll-peek--shown')
    })

    it('comes back when keyboard focus reaches it', async () => {
        const wrapper = await mountPage()
        await mountPageBar('top')
        await scrollTo(300)
        expect(offset(wrapper)).toContain(AWAY)

        await wrapper.get('.v-bottom-navigation .v-btn').trigger('focusin')

        expect(offset(wrapper)).not.toContain(AWAY)
    })

    it('is shown again on the page you go to', async () => {
        const wrapper = await mountPage()
        await mountPageBar('top')
        await scrollTo(300)

        await wrapper.vm.$router.push('/mealplan')
        await flushPromises()

        expect(offset(wrapper)).not.toContain(AWAY)
    })

    it('does what the page says, when the page says', async () => {
        const wrapper = await mountPage()

        await wrapper.vm.$router.push('/forced')
        await flushPromises()
        await scrollTo(100)
        expect(offset(wrapper)).toContain(AWAY)

        await wrapper.vm.$router.push('/quiet')
        await flushPromises()
        await mountPageBar('top')
        await scrollTo(200)
        expect(offset(wrapper)).not.toContain(AWAY)
    })
})

// an iPhone's status bar and notch: the layout reserves the strip once, as its first row, and everything else stacks below it.
// jsdom knows no env(), so the probe's computed padding is what the test sets
describe('Tandoor frame on a screen that keeps strips for itself', () => {
    const mounted: {unmount: () => void}[] = []

    beforeEach(() => {
        resetApiMock()
        mobileRef.value = false
        setTestDisplay({mobileBreakpoint: 0})
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
    })

    afterEach(() => {
        mounted.splice(0).forEach(w => w.unmount())
        vi.restoreAllMocks()
        document.body.innerHTML = ''
    })

    function mockInsets(insets: Record<string, number>) {
        const real = window.getComputedStyle.bind(window)
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
            const side = el.getAttribute('data-safe-area')
            if (!side) return real(el, pseudo)
            const padding = `${insets[side] ?? 0}px`
            return {paddingTop: padding, paddingLeft: padding} as CSSStyleDeclaration
        })
    }

    async function mountFrame() {
        const wrapper = mountApp({ attachTo: document.body })
        mounted.push(wrapper)
        await flushPromises()
        return wrapper
    }

    const style = (wrapper: ReturnType<typeof mountApp>, selector: string) => (wrapper.get(selector).element as HTMLElement).style

    it('reserves the top strip once, above the app bar', async () => {
        mockInsets({top: 47})
        const wrapper = await mountFrame()

        expect(wrapper.findAll('.app-safe-top')).toHaveLength(1)
        expect(style(wrapper, '.app-safe-top').height).toBe('47px')
        expect(style(wrapper, '.app-safe-top').top).toBe('0px')
        expect(style(wrapper, '.v-app-bar').top).toBe('47px')
    })

    it('adds nothing to the layout where there is no strip', async () => {
        const wrapper = await mountFrame()

        expect(wrapper.find('.app-safe-top').exists()).toBe(false)
        expect(style(wrapper, '.v-app-bar').top).toBe('0px')
        expect(style(wrapper, '.v-navigation-drawer').width).toBe('256px')
    })

    it('widens the drawer by the strip on its side, so its entries keep their room beside a notch', async () => {
        mockInsets({left: 47})
        const wrapper = await mountFrame()

        expect(style(wrapper, '.v-navigation-drawer').width).toBe('303px')
    })
})

// the pages with no Back are told from the current route, whichever it is
describe('Tandoor current page', () => {
    beforeEach(() => {
        resetApiMock()
        mobileRef.value = false
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
    })

    it('follows the route, also to a page with no button in the bottom bar', async () => {
        const wrapper = mountApp()
        const router = wrapper.vm.$router
        // the start page's redirect for a space not set up yet must not happen while it starts
        router.addRoute({ path: '/household-setup', name: 'HouseholdPage', component: { template: '<div/>' } })
        await flushPromises()
        // a space that is set up, so the start page stays the start page
        Object.assign(useUserPreferenceStore().activeSpace, { householdSetupCompleted: true })
        for (const [path, name] of [['/mealplan', 'MealPlanPage'], ['/settings', 'SettingsPage'], ['/shopping', 'ShoppingListPage'], ['/', 'StartPage']] as const) {
            await router.push(path)
            await flushPromises()
            expect(currentPageName.value).toBe(name)
        }
        wrapper.unmount()
    })
})

describe('Tandoor frame: user menu, banners and print view', () => {
    const mounted: {unmount: () => void}[] = []

    beforeEach(() => {
        resetApiMock()
        mobileRef.value = false
        setTestDisplay({mobileBreakpoint: 0})
        apiMock.apiUserPreferenceList.mockResolvedValue({ results: [] })
    })

    afterEach(() => {
        mounted.splice(0).forEach(w => w.unmount())
        userItems.splice(0)
        document.body.innerHTML = ''
    })

    async function mountFrame(change: (store: any) => void = () => {}) {
        const wrapper = mountApp({ attachTo: document.body })
        mounted.push(wrapper)
        // what the banners link to; the billing page is one a plugin brings
        wrapper.vm.$router.addRoute({ path: '/billing', name: 'EnterpriseSettingsBillingSubscription', component: { template: '<div/>' } })
        wrapper.vm.$router.addRoute({ path: '/space-settings', name: 'SpaceSettings', component: { template: '<div/>' } })
        await flushPromises()
        change(useUserPreferenceStore())
        await flushPromises()
        return wrapper
    }

    const bars = (wrapper: ReturnType<typeof mountApp>) => wrapper.findAll('.v-app-bar').map(bar => bar.text())

    it('names the add button', async () => {
        const wrapper = await mountFrame()
        const add = wrapper.get('[aria-label="Add"]')
        expect(add.attributes('title')).toBe('Add')
        expect(add.find('.v-icon').exists()).toBe(true)
    })

    it('opens the user menu from the avatar, which shows the first letter of the name', async () => {
        const onClick = vi.fn()
        userItems.push(
            { component: VListItem, title: 'Profile page', href: '/profile' },
            { component: VDivider },
            { component: VListItem, title: 'Do something', onClick },
        )
        const wrapper = await mountFrame(store => { store.userSettings.user.displayName = 'Zoe' })
        const avatar = wrapper.get('.v-avatar')
        expect(avatar.text()).toBe('Z')
        expect(document.body.textContent).not.toContain('Profile page')

        await avatar.trigger('click')
        await flushPromises()

        const menu = document.body.querySelector('.v-overlay--active .v-list')!
        const items = Array.from(menu.querySelectorAll('.v-list-item'))
        expect(items.map(i => i.textContent?.trim())).toEqual(['Profile page', 'Do something'])
        expect(items[0]!.getAttribute('href')).toBe('/profile')
        // the line above the entries, and the one between them
        expect(menu.querySelectorAll('.v-divider')).toHaveLength(2)

        ;(items[1] as HTMLElement).click()
        expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('tells a signed-in user of a hosted free space to upgrade, and nobody else', async () => {
        const hostedFree = (store: any) => {
            store.serverSettings = { ...store.serverSettings, hosted: true }
            store.activeSpace.maxRecipes = 10
        }
        expect(bars(await mountFrame(hostedFree)).some(t => t.includes('HostedFreeVersion'))).toBe(true)

        for (const change of [
            (s: any) => { hostedFree(s); s.serverSettings.hosted = false },
            (s: any) => { hostedFree(s); s.activeSpace.maxRecipes = 11 },
            (s: any) => { hostedFree(s); s.isAuthenticated = false },
        ]) {
            mounted.splice(0).forEach(w => w.unmount())
            expect(bars(await mountFrame(change)).some(t => t.includes('HostedFreeVersion'))).toBe(false)
        }
    })

    it('says when the space is over a limit, with a button for the space settings', async () => {
        const within = await mountFrame(store => Object.assign(store.activeSpace, { maxUsers: 2, userCount: 2 }))
        expect(bars(within).some(t => t.includes('SpaceLimitExceeded'))).toBe(false)
        mounted.splice(0).forEach(w => w.unmount())

        const over = await mountFrame(store => Object.assign(store.activeSpace, { maxUsers: 2, userCount: 3 }))
        const banner = over.findAll('.v-app-bar').find(bar => bar.text().includes('SpaceLimitExceeded'))!
        expect(banner.text()).toContain('SpaceSettings')
    })

    it('shows the message of the space', async () => {
        const wrapper = await mountFrame(store => { store.activeSpace.message = 'Closed on Sunday' })
        expect(bars(wrapper).filter(t => t === 'Closed on Sunday')).toHaveLength(1)
    })

    it.each([['a desktop', false], ['a phone', true]])('hides the menu bar, the space message, the drawer and the bottom bar in print view on %s', async (_name, phone) => {
        mobileRef.value = phone
        const frame = (w: ReturnType<typeof mountApp>) => ({
            bars: w.findAll('.v-app-bar').length,
            drawer: w.find('.v-navigation-drawer').exists(),
            bottom: w.find('.v-bottom-navigation').exists(),
            peek: w.find('[data-test="nav-peek"]').exists(),
        })
        const wrapper = await mountFrame(store => { store.activeSpace.message = 'Closed on Sunday' })
        expect(frame(wrapper)).toEqual({ bars: 2, drawer: !phone, bottom: phone, peek: phone })

        useUserPreferenceStore().isPrintMode = true
        await flushPromises()

        expect(frame(wrapper)).toEqual({ bars: 0, drawer: false, bottom: false, peek: false })
    })
})
