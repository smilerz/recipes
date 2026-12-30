import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/openapi')>()
    return {...actual, ApiApi: class {constructor() { return apiMock }}}
})
vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {...(await importOriginal<typeof import('@vueuse/core')>()), useStorage: (_k: string, d: any) => ref(d)}
})
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn()})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
vi.mock('vuetify', async (importOriginal) => ({...(await importOriginal<typeof import('vuetify')>()), useTheme: () => ({change: vi.fn()})}))

vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError: vi.fn(), addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import CustomFilterEditor from '@/components/model_editors/CustomFilterEditor.vue'
import ModelEditorBase from '@/components/model_editors/ModelEditorBase.vue'

function mountEditor(search: any) {
    const pinia = createPinia(); setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(CustomFilterEditor, {
        props: {item: {id: 3, name: 'F', type: 'RECIPE', search, shared: []} as any},
        global: {
            plugins: [pinia, i18n],
            stubs: {ModelEditorBase: {template: '<div><slot/></div>'}, ModelSelect: {template: '<div/>'}},
        },
    })
}

describe('CustomFilterEditor — sort + unknown-key notice', () => {
    beforeEach(() => resetApiMock())

    it('reads and writes search.sort_order via the sort dropdown, clearing on empty', async () => {
        const w = mountEditor({keywords: [1], sort_order: '-rating'})
        await flushPromises()
        const vm = w.vm as any
        expect(vm.sortOrder).toBe('-rating')
        vm.sortOrder = 'name'
        expect(vm.sortOrder).toBe('name')
        vm.sortOrder = ''
        expect(vm.sortOrder).toBe('')  // cleared (sort_order removed)
        w.unmount()
    })

    it('stores the chosen sort in the saved search beside the other criteria, and removes it when cleared', async () => {
        const search: any = {keywords: [1], sort_order: '-rating'}
        const item = {id: 3, name: 'F', type: 'RECIPE', search, shared: []}
        ;(apiMock as any).apiCustomFilterUpdate = vi.fn().mockImplementation(async (p: any) => p.customFilter)
        const w = mountEditor(search)
        await w.setProps({item} as any)
        await flushPromises()
        const sort = w.findAllComponents({name: 'VSelect'}).find(s => s.props('label') === 'SortOrder')!
        expect(sort.props('modelValue')).toBe('-rating')
        // press the editor's Save and read what goes to the server
        const saved = async () => {
            ;(w.findComponent(ModelEditorBase).vm.$attrs.onSave as () => void)()
            await flushPromises()
            return (apiMock as any).apiCustomFilterUpdate.mock.calls.at(-1)[0].customFilter.search
        }

        sort.vm.$emit('update:modelValue', 'name')
        await flushPromises()
        expect(await saved()).toEqual({keywords: [1], sort_order: 'name'})

        sort.vm.$emit('update:modelValue', null)
        await flushPromises()
        expect(await saved()).toStrictEqual({keywords: [1]})
        w.unmount()
    })

    it('flags a search with unrecognized foreign keys but not derived/recognized ones', async () => {
        const foreign = mountEditor({keywords: [1], foo: 'legacy'})
        await flushPromises()
        expect((foreign.vm as any).hasUnknownKeys).toBe(true)
        foreign.unmount()

        const derived = mountEditor({keywords: [1], servings_gte: 5, sort_order: 'name'})
        await flushPromises()
        expect((derived.vm as any).hasUnknownKeys).toBe(false)
        derived.unmount()
    })
})
