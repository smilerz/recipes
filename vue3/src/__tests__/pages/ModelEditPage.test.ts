/** The page that hosts a model's editor: where it goes after the editor has created or deleted the object. */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

const Editor = vi.hoisted(() => ({current: null as any}))
vi.mock('@/types/Models', async () => ({
    ...(await vi.importActual<any>('@/types/Models')),
    getGenericModelFromStringOrDefault: () => ({model: {editorComponent: Editor.current}}),
}))
vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue), useTitle: () => ref('')}
})

Editor.current = defineComponent({name: 'StubEditor', props: ['itemId'], emits: ['create', 'delete'], template: '<div class="stub-editor">{{ itemId }}</div>'})

import ModelEditPage from '@/pages/ModelEditPage.vue'

async function mountFor(model: string, id?: string) {
    const wrapper = mountPage(ModelEditPage, {props: {model, id}})
    await flushPromises()
    const router = wrapper.vm.$router
    return {wrapper, editor: wrapper.findComponent(Editor.current) as any, push: vi.spyOn(router, 'push'), go: vi.spyOn(router, 'go')}
}

const viewButton = (w: any) => w.findAll('button').find((b: any) => b.text().includes('View'))

describe('ModelEditPage', () => {
    beforeEach(() => document.body.innerHTML = '')

    it('gives the editor the id of the address', async () => {
        const {wrapper} = await mountFor('Food', '12')

        expect(wrapper.get('.stub-editor').text()).toBe('12')
    })

    it('moves to the edit address of an object the editor created', async () => {
        const {editor, push} = await mountFor('Food')

        editor.vm.$emit('create', {id: 33})

        expect(push.mock.calls).toEqual([[{name: 'ModelEditPage', params: {model: 'Food', id: 33}}]])
    })

    it('stays where it is when the created object has no id', async () => {
        const {editor, push} = await mountFor('Food')

        editor.vm.$emit('create', {name: 'x'})

        expect(push).not.toHaveBeenCalled()
    })

    it.each(['Recipe', 'recipe'])('goes to the start page after a %s is deleted', async (model) => {
        const {editor, push, go} = await mountFor(model, '12')

        editor.vm.$emit('delete')

        expect(push.mock.calls).toEqual([[{name: 'StartPage'}]])
        expect(go).not.toHaveBeenCalled()
    })

    it('goes back after anything else is deleted', async () => {
        const {editor, push, go} = await mountFor('Food', '12')

        editor.vm.$emit('delete')

        expect(go.mock.calls).toEqual([[-1]])
        expect(push).not.toHaveBeenCalled()
    })

    it('has a View button that opens the recipe being edited', async () => {
        const {wrapper, push} = await mountFor('Recipe', '12')

        await viewButton(wrapper).trigger('click')

        expect(push.mock.calls).toEqual([[{name: 'RecipeViewPage', params: {id: '12'}}]])
    })

    it.each([['a recipe that is not saved yet', 'Recipe', undefined], ['a food', 'Food', '12']])('has no View button for %s', async (_name, model, id) => {
        const {wrapper} = await mountFor(model, id)

        expect(viewButton(wrapper)).toBeUndefined()
    })
})
