/**
 * Regression coverage (written after the tabs moved into the editor's toolbar, not test-first).
 * The editors with tabs put them in the toolbar of ModelEditorBase, so in a dialog they stay in the pinned header with the title
 * instead of scrolling away with the content.
 */
import {describe, expect, it, vi} from 'vitest'
import {computed} from 'vue'
import {mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter, matchedRouteKey} from 'vue-router'
import {apiMock} from '@/__tests__/api-mock'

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

async function mountInDialog(editor: any) {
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
        props: {item: {id: 1, name: 'Thing'}, dialog: true},
        global: {
            plugins: [createPinia(), i18n, router],
            provide: {[matchedRouteKey as unknown as symbol]: computed(() => router.currentRoute.value.matched[0])},
            // what a tab holds is not under test, only where the tabs are
            stubs: {ModelSelect: true, ModelEditDialog: true, UserFileField: true, VueDraggable: true, ImageEditor: true, ModelListSelect: true},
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
