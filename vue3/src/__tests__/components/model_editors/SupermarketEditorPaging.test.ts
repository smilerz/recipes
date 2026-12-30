/**
 * The supermarket editor lets the user order the supermarket's categories, so it needs every category, not the first hundred.
 */
import {describe, expect, it, vi} from 'vitest'
import {computed} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter, matchedRouteKey} from 'vue-router'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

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

describe('SupermarketEditor category order', () => {
    const relation = (id: number, order: number) => ({id, supermarket: 1, category: {id, name: `Category ${id}`}, order})

    async function mountSorting() {
        resetApiMock()
        apiMock.apiSupermarketCategoryRelationUpdate = vi.fn()
        apiMock.apiSupermarketRetrieve = vi.fn()
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 0, results: []})
        const wrapper = await mountInDialog(SupermarketEditor)
        await flushPromises()
        ;(wrapper.vm as any).editingObjectSupermarketCategoriesRelations = [relation(1, 0), relation(2, 1), relation(3, 2)]
        return wrapper
    }

    it('saves one place at a time', async () => {
        const wrapper = await mountSorting()
        let finishFirst: () => void = () => {}
        apiMock.apiSupermarketCategoryRelationUpdate
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({})))
            .mockResolvedValue({})

        ;(wrapper.vm as any).sortCategoryRelations()
        await flushPromises()
        expect(apiMock.apiSupermarketCategoryRelationUpdate).toHaveBeenCalledTimes(1)

        finishFirst()
        await flushPromises()
        expect(apiMock.apiSupermarketCategoryRelationUpdate).toHaveBeenCalledTimes(3)
        wrapper.unmount()
    })

    it('stops at a failed save and shows the order the server has', async () => {
        const wrapper = await mountSorting()
        apiMock.apiSupermarketCategoryRelationUpdate.mockRejectedValue(new Error('boom'))
        apiMock.apiSupermarketRetrieve.mockResolvedValue({id: 1, name: 'Thing', categoryToSupermarket: [relation(2, 0)]})

        ;(wrapper.vm as any).sortCategoryRelations()
        await flushPromises()

        expect(apiMock.apiSupermarketCategoryRelationUpdate).toHaveBeenCalledTimes(1)
        expect((wrapper.vm as any).editingObjectSupermarketCategoriesRelations.map((r: any) => r.id)).toEqual([2])
        wrapper.unmount()
    })
})

describe('SupermarketEditor category order, dragged again while saving', () => {
    it('does not send the later order after a failed save', async () => {
        resetApiMock()
        const relation = (id: number, order: number) => ({id, supermarket: 1, category: {id, name: `Category ${id}`}, order})
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 0, results: []})
        apiMock.apiSupermarketCategoryRelationUpdate = vi.fn().mockRejectedValue(new Error('boom'))
        apiMock.apiSupermarketRetrieve = vi.fn().mockResolvedValue({id: 1, name: 'Thing', categoryToSupermarket: []})
        const wrapper = await mountInDialog(SupermarketEditor)
        await flushPromises()
        ;(wrapper.vm as any).editingObjectSupermarketCategoriesRelations = [relation(1, 0), relation(2, 1)]

        ;(wrapper.vm as any).sortCategoryRelations()
        ;(wrapper.vm as any).sortCategoryRelations()
        await flushPromises()

        expect(apiMock.apiSupermarketCategoryRelationUpdate).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })
})

describe('SupermarketEditor removing a category while the order is being saved', () => {
    const relation = (id: number, order: number) => ({id, supermarket: 1, category: {id, name: `Category ${id}`}, order})

    async function mountSorting() {
        resetApiMock()
        ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 0, results: []})
        apiMock.apiSupermarketCategoryRelationUpdate = vi.fn()
        apiMock.apiSupermarketCategoryRelationDestroy = vi.fn().mockResolvedValue(undefined)
        apiMock.apiSupermarketRetrieve = vi.fn().mockResolvedValue({id: 1, name: 'Thing', categoryToSupermarket: []})
        const wrapper = await mountInDialog(SupermarketEditor)
        await flushPromises()
        const relations = [relation(1, 0), relation(2, 1)]
        ;(wrapper.vm as any).editingObjectSupermarketCategoriesRelations = [...relations]
        return {wrapper, relations}
    }

    it('deletes after the saves that are on their way', async () => {
        const {wrapper, relations} = await mountSorting()
        let finishFirst: () => void = () => {}
        apiMock.apiSupermarketCategoryRelationUpdate
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({})))
            .mockResolvedValue({})
        ;(wrapper.vm as any).sortCategoryRelations()
        await flushPromises()

        ;(wrapper.vm as any).removeCategoryRelation(relations[1])
        await flushPromises()
        expect(apiMock.apiSupermarketCategoryRelationDestroy).not.toHaveBeenCalled()

        finishFirst()
        await flushPromises()
        expect(apiMock.apiSupermarketCategoryRelationDestroy).toHaveBeenCalledWith({id: 2})
        wrapper.unmount()
    })

    it('reads the server order after the delete when a save fails', async () => {
        const {wrapper, relations} = await mountSorting()
        apiMock.apiSupermarketCategoryRelationUpdate.mockRejectedValue(new Error('boom'))

        ;(wrapper.vm as any).sortCategoryRelations()
        ;(wrapper.vm as any).removeCategoryRelation(relations[1])
        await flushPromises()

        const [deleted] = apiMock.apiSupermarketCategoryRelationDestroy.mock.invocationCallOrder
        const [reloaded] = apiMock.apiSupermarketRetrieve.mock.invocationCallOrder
        expect(deleted).toBeLessThan(reloaded)
        wrapper.unmount()
    })
})
