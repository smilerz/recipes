/**
 * SettingsPage: on a desktop the menu and the chosen page sit side by side. On a phone they are two screens: /settings is the menu,
 * and a page is shown alone with a way back to the menu. Stacked, the page used to start about 880px down, below the whole menu.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createRouter, createMemoryHistory} from 'vue-router'
import {createI18n} from 'vue-i18n'

vi.mock('@/plugin_registry.ts', () => ({TANDOOR_PLUGINS: []}))
vi.mock('@/composables/useDjangoUrls', () => ({useDjangoUrls: () => ({getDjangoUrl: (name: string) => `/${name}/`})}))

import SettingsPage from '@/pages/SettingsPage.vue'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'

const PAGE_NAMES = [
    ['account', 'AccountSettings'], ['cosmetic', 'CosmeticSettings'], ['shopping', 'ShoppingSettings'], ['meal-plan', 'MealPlanSettings'],
    ['search', 'SearchSettings'], ['start-page', 'StartPageSettingsPage'], ['space', 'SpaceSettings'], ['open-data-import', 'OpenDataImportSettings'],
    ['export', 'ExportDataSettings'], ['portable-data-import', 'PortableDataImportSettings'], ['space-backup', 'SpaceBackupSettings'], ['api', 'ApiSettings'],
]

async function mountAt(path: string, phone: boolean) {
    // Vuetify reads the window width when it is created: 500 is a phone (md breakpoint), 1400 a desktop
    window.innerWidth = phone ? 500 : 1400
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{
            path: '/settings', component: SettingsPage, name: 'SettingsPage',
            children: PAGE_NAMES.map(([p, name]) => ({path: p, name, component: {template: `<div class="page-${p}" />`}})),
        }],
    })
    await router.push(path)
    await router.isReady()
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Settings: 'Settings'}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount({template: '<router-view />'}, {attachTo: document.body, global: {plugins: [router, i18n]}})
    await flushPromises()
    return {wrapper, router}
}

const menu = (w: any) => w.find('[data-test="settings-menu"]')
const content = (w: any) => w.find('[data-test="settings-content"]')
const back = (w: any) => w.find('[data-test="settings-back"]')

describe('SettingsPage', () => {
    beforeEach(() => {
        document.body.innerHTML = ''
    })

    it('has the way back on a phone in a bar that follows the scroll', async () => {
        const {wrapper: w} = await mountAt('/settings/account', true)
        expect(w.find('.chrome-bar--top [data-test="settings-back"]').exists()).toBe(true)
        // the way back is not reason enough to hide anything by itself
        expect(w.findComponent(ScrollChromeBar).props('counts')).toBe(false)
    })

    // the page has a title and Back like the others, on a phone and on a desktop
    it.each([true, false])('has the Settings title and Back (phone: %s)', async (phone) => {
        const {wrapper} = await mountAt('/settings', phone)
        expect(wrapper.get('[data-test="page-title"]').text()).toBe('Settings')
        expect(wrapper.find('[data-test="page-back"]').exists()).toBe(true)
    })

    // the head is in the columns of the menu and the page under it (the page says so once)
    it('has its head in the same columns as the menu and the section', async () => {
        const {wrapper} = await mountAt('/settings', false)
        const column = (wrapper.get('[data-test="page-title"]').element as HTMLElement).closest('.v-col')!

        // (the bar's row is centred: 10 of 12 columns centred are the columns from the second to the eleventh, those of the menu and the section)
        expect(column.classList.contains('v-col--cols-md-10')).toBe(true)
        expect(column.className).not.toContain('offset')
    })

    // a section on a phone has its own way back, to the menu: the title row must not offer a second one
    it('has only the way back to the menu on a section on a phone', async () => {
        const {wrapper} = await mountAt('/settings/account', true)
        expect(wrapper.find('[data-test="page-back"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="settings-back"]').exists()).toBe(true)
    })

    it('has no Backup entry in the menu (the space backup feature is removed)', async () => {
        const {wrapper} = await mountAt('/settings', false)
        expect(menu(wrapper).text()).not.toContain('Backup')
    })

    it('shows only the menu on a phone at /settings', async () => {
        const {wrapper} = await mountAt('/settings', true)
        expect(menu(wrapper).exists()).toBe(true)
        expect(content(wrapper).exists()).toBe(false)
        expect(back(wrapper).exists()).toBe(false)
    })

    it('shows only the chosen page, with a way back, on a phone', async () => {
        const {wrapper} = await mountAt('/settings/cosmetic', true)
        expect(menu(wrapper).exists()).toBe(false)
        expect(content(wrapper).find('.page-cosmetic').exists()).toBe(true)
        expect(back(wrapper).exists()).toBe(true)
    })

    it('goes back from a page to the menu on a phone', async () => {
        const {wrapper, router} = await mountAt('/settings/cosmetic', true)

        await back(wrapper).trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.name).toBe('SettingsPage')
        expect(menu(wrapper).exists()).toBe(true)
        expect(content(wrapper).exists()).toBe(false)
    })

    it('opens a page alone when a menu entry is tapped on a phone', async () => {
        const {wrapper, router} = await mountAt('/settings', true)

        await wrapper.find('a[href="/settings/meal-plan"]').trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.name).toBe('MealPlanSettings')
        expect(menu(wrapper).exists()).toBe(false)
        expect(content(wrapper).find('.page-meal-plan').exists()).toBe(true)
    })

    it('lands on Profile at /settings on a desktop, with the menu beside it', async () => {
        const {wrapper, router} = await mountAt('/settings', false)
        expect(router.currentRoute.value.name).toBe('AccountSettings')
        expect(menu(wrapper).exists()).toBe(true)
        expect(content(wrapper).find('.page-account').exists()).toBe(true)
    })

    it('shows the menu and the page together on a desktop, with no back button', async () => {
        const {wrapper} = await mountAt('/settings/cosmetic', false)
        expect(menu(wrapper).exists()).toBe(true)
        expect(content(wrapper).find('.page-cosmetic').exists()).toBe(true)
        expect(back(wrapper).exists()).toBe(false)
    })
})
