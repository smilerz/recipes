/**
 * Regression coverage (written after the tabs moved into the editor's toolbar, not test-first).
 * The editors with tabs put them in the toolbar of ModelEditorBase, so in a dialog they stay in the pinned header with the title
 * instead of scrolling away with the content.
 */
import {describe, expect, it, vi} from 'vitest'
import {computed} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter, matchedRouteKey} from 'vue-router'
import {apiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

// the editors reach HelpView -> @/i18n.ts -> virtual:locale-coverage, a Vite plugin that is not loaded in the vitest env
vi.mock('@/i18n', () => ({SUPPORT_LOCALES: [{code: 'en', label: 'English'}], resolveLocale: (c: string) => c, localeCoverage: {en: 100}, LOCALE_MIN_COVERAGE: 0}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addMessage: vi.fn(), addError: vi.fn(), addPreparedMessage: vi.fn()}),
}))
vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {...(await importOriginal<any>()), useStorage: (_key: string, defaultValue: any) => ref(defaultValue), useTitle: () => ref('')}
})

import KeywordEditor from '@/components/model_editors/KeywordEditor.vue'
import RecipeBookEditor from '@/components/model_editors/RecipeBookEditor.vue'
import SpaceEditor from '@/components/model_editors/SpaceEditor.vue'
import SupermarketEditor from '@/components/model_editors/SupermarketEditor.vue'

const EDITORS: [string, any, number][] = [
    ['KeywordEditor', KeywordEditor, 2],
    ['RecipeBookEditor', RecipeBookEditor, 2],
    ['SpaceEditor', SpaceEditor, 3],
    ['SupermarketEditor', SupermarketEditor, 2],
]

async function mountInDialog(editor: any, item: Record<string, unknown> = {id: 1, name: 'Thing'}) {
    ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({results: [], count: 0})
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [
        {path: '/', component: {template: '<div/>'}},
        {path: '/delete/:model/:id', name: 'ModelDeletePage', component: {template: '<div/>'}},
        {path: '/edit/:model/:id?', name: 'ModelEditPage', component: {template: '<div/>'}},
        {path: '/search', name: 'SearchPage', component: {template: '<div/>'}},
        {path: '/list/:model', name: 'ModelListPage', component: {template: '<div/>'}},
    ]})
    await router.push('/')
    await router.isReady()
    return mount(editor, {
        props: {item: {categoryToSupermarket: [], ...item}, dialog: true},
        global: {
            plugins: [createPinia(), i18n, router],
            provide: {[matchedRouteKey as unknown as symbol]: computed(() => router.currentRoute.value.matched[0])},
            // what a tab holds is not under test, only where the tabs are
            stubs: {ModelSelect: true, ModelEditDialog: true, UserFileField: true, VueDraggable: true, ImageEditor: true, ModelListSelect: true, HierarchyEditor: {template: '<div class="stub-hierarchy" />'}},
        },
    })
}

describe('editors with tabs, in a dialog', () => {
    it.each(EDITORS)('%s has its tabs in the header bar with the title', async (_name, editor, tabs) => {
        const wrapper = await mountInDialog(editor)

        expect(wrapper.get('.chrome-bar--top').findAll('.v-tab')).toHaveLength(tabs)
        expect(wrapper.find('.chrome-bar--top .v-card-title').exists()).toBe(true)
        wrapper.unmount()
    })
})

// clicking a tab of the header shows that tab's part of the editor
describe('editors with tabs, switching', () => {
    const CONTENT: [string, any, [string, string][]][] = [
        ['KeywordEditor', KeywordEditor, [['Keyword', 'Description'], ['Hierarchy', 'hierarchy-editor']]],
        ['RecipeBookEditor', RecipeBookEditor, [['Book', 'BookHelp'], ['Recipes', 'v-table']]],
        ['SpaceEditor', SpaceEditor, [['Space', 'Message'], ['Cosmetic', 'Nav_Color'], ['AI', 'SettingsOnlySuperuser']]],
        ['SupermarketEditor', SupermarketEditor, [['Supermarket', 'Description'], ['Categories', 'SelectedCategories']]],
    ]

    it.each(CONTENT)('%s shows the part of the tab clicked', async (_name, editor, parts) => {
        ;(apiMock as any).apiRecipeBookEntryList = vi.fn().mockResolvedValue({results: [], count: 0})
        const wrapper = await mountInDialog(editor)
        useUserPreferenceStore().userSettings = makeUserPreference() as any
        await flushPromises()
        const tabs = () => wrapper.get('.chrome-bar--top').findAll('.v-tab')
        const active = () => wrapper.get('.v-window-item--active')
        const holds = (marker: string) => marker === 'v-table' ? active().find('.v-table').exists()
            : marker === 'hierarchy-editor' ? active().find('.stub-hierarchy').exists()
                : active().text().includes(marker)

        expect(tabs().map(t => t.text())).toEqual(parts.map(([label]) => label))
        // back to the first at the end, so every switch is a real one
        for (const index of [...parts.keys()].slice(1).concat(0)) {
            await tabs()[index]!.trigger('click')
            await flushPromises()
            expect(tabs().map(t => t.attributes('aria-selected'))).toEqual(parts.map((_p, i) => String(i === index)))
            expect(wrapper.findAll('.v-window-item--active')).toHaveLength(1)
            expect(holds(parts[index]![1])).toBe(true)
        }
        wrapper.unmount()
    })

    it.each([['RecipeBookEditor', RecipeBookEditor], ['SupermarketEditor', SupermarketEditor]])('%s cannot open its list tab before the object exists', async (_name, editor) => {
        const wrapper = await mountInDialog(editor, {})
        await flushPromises()

        const [first, second] = wrapper.get('.chrome-bar--top').findAll('.v-tab')
        expect(first!.attributes('disabled')).toBeUndefined()
        expect(second!.attributes('disabled')).toBeDefined()
        wrapper.unmount()
    })
})
