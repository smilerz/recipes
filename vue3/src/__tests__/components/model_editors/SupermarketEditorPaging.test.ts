/**
 * The supermarket editor lets the user order the supermarket's categories, so it needs every category, not the first hundred.
 */
import {describe, expect, it, vi} from 'vitest'
import {computed} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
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

import SupermarketEditor from '@/components/model_editors/SupermarketEditor.vue'

async function mountInDialog(editor: any) {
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
        props: {item: {id: 1, name: 'Thing', categoryToSupermarket: []}, dialog: true},
        global: {
            plugins: [createPinia(), i18n, router],
            provide: {[matchedRouteKey as unknown as symbol]: computed(() => router.currentRoute.value.matched[0])},
            // what a tab holds is not under test, only where the tabs are
            stubs: {ModelSelect: true, ModelEditDialog: true, UserFileField: true, VueDraggable: true, ImageEditor: true, ModelListSelect: true},
        },
    })
}

describe('SupermarketEditor categories', () => {
    it('loads every category when they fill more than one page', async () => {
        const category = (id: number) => ({id, name: `Category ${id}`})
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn()
            .mockResolvedValueOnce({count: 201, results: Array.from({length: 200}, (_, i) => category(i + 1))})
            .mockResolvedValueOnce({count: 201, results: [category(201)]})
        const wrapper = await mountInDialog(SupermarketEditor)
        await flushPromises()

        expect((apiMock as any).apiSupermarketCategoryList.mock.calls.map((c: any[]) => c[0])).toEqual([{page: 1, pageSize: 200}, {page: 2, pageSize: 200}])
        wrapper.unmount()
    })

    it('asks once when every category fits on one page', async () => {
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 2, results: [{id: 1, name: 'Dairy'}, {id: 2, name: 'Bakery'}]})
        const wrapper = await mountInDialog(SupermarketEditor)
        await flushPromises()

        expect((apiMock as any).apiSupermarketCategoryList.mock.calls.map((c: any[]) => c[0])).toEqual([{page: 1, pageSize: 200}])
        wrapper.unmount()
    })
})
