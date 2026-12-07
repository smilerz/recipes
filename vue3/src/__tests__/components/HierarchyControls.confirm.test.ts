/**
 * Removing a parent and merging both ask first, with the app's one confirmation dialog (ActionConfirmDialog), and only a yes does it.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter} from 'vue-router'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class {}, ResponseError: class extends Error {}}))
vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue)}
})
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import HierarchyControls from '@/components/hierarchy/HierarchyControls.vue'

const open = vi.fn()
const ConfirmStub = defineComponent({setup(_, {expose}) { expose({open}); return () => h('div', {class: 'stub-confirm'}) }})
// a target is picked with a button of this stub (the merge select is the last of the three), and its append slot holds the button, like the real select
const ModelSelectStub = defineComponent({
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(_, {emit, slots}) {
        return () => h('div', {class: 'stub-model-select'}, [h('button', {class: 'pick', onClick: () => emit('update:modelValue', {id: 9, name: 'Parsley'})}), slots.append?.()])
    },
})

function mountControls() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Merge: 'Merge', RemoveParent: 'Remove parent', confirm_remove_parent: 'Really?', confirm_merge: 'Merge them?'}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}, {path: '/search', name: 'SearchPage', component: {template: '<div/>'}}, {path: '/edit/:model/:id', name: 'ModelEditPage', component: {template: '<div/>'}}]})
    return mount(HierarchyControls, {
        props: {selectedItem: {id: 5, name: 'Garlic'} as any, editingItem: {id: 1, name: 'Produce'} as any, model: 'Food' as const, operating: false},
        global: {plugins: [createPinia(), i18n, router], stubs: {ActionConfirmDialog: ConfirmStub, ModelSelect: ModelSelectStub}},
    })
}

describe('HierarchyControls confirmations', () => {
    beforeEach(() => { setActivePinia(createPinia()); open.mockReset() })

    it('asks before removing the parent, and removes it only on a yes', async () => {
        open.mockResolvedValueOnce(true)
        const wrapper = mountControls()

        await wrapper.get('[data-testid="remove-parent-btn"]').trigger('click')
        await flushPromises()

        expect(open).toHaveBeenCalledWith(expect.objectContaining({title: 'Remove parent', message: 'Really?', confirmLabel: 'Remove parent'}))
        expect(wrapper.emitted('removeParent')).toHaveLength(1)
    })

    it('does not remove the parent when the answer is no', async () => {
        open.mockResolvedValueOnce(false)
        const wrapper = mountControls()

        await wrapper.get('[data-testid="remove-parent-btn"]').trigger('click')
        await flushPromises()

        expect(open).toHaveBeenCalledTimes(1)
        expect(wrapper.emitted('removeParent')).toBeUndefined()
    })

    it('asks before merging into the chosen item, and merges only on a yes', async () => {
        open.mockResolvedValueOnce(true)
        const wrapper = mountControls()
        await wrapper.findAll('.pick').at(-1)!.trigger('click')

        await wrapper.get('button[aria-label="Merge"]').trigger('click')
        await flushPromises()

        expect(open).toHaveBeenCalledWith(expect.objectContaining({title: 'Merge', message: 'Merge them?', confirmLabel: 'Merge'}))
        expect(wrapper.emitted('merge')?.[0]).toEqual([{id: 9, name: 'Parsley'}])
    })

    it('does not merge when the answer is no', async () => {
        open.mockResolvedValueOnce(false)
        const wrapper = mountControls()
        await wrapper.findAll('.pick').at(-1)!.trigger('click')

        await wrapper.get('button[aria-label="Merge"]').trigger('click')
        await flushPromises()

        expect(wrapper.emitted('merge')).toBeUndefined()
    })
})
