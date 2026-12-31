/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * the "Update" dialog of the property editor: it sets the unit or the amount of the properties of every food of the recipe.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn()}),
}))

import PropertyEditorPage from '@/pages/PropertyEditorPage.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const GRAM = {id: 5, name: 'gram'}

// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})
// a picker that renders its append slot (where the save button is) and picks a unit when its button is pressed
const ModelSelectStub = defineComponent({
    props: ['modelValue', 'model', 'label'],
    emits: ['update:modelValue'],
    setup(props, {slots, emit}) {
        return () => h('div', {class: 'select-stub', 'data-model': props.model}, [
            h('span', props.label),
            h('button', {class: 'pick', onClick: () => emit('update:modelValue', GRAM)}),
            slots.append?.(),
        ])
    },
})

const ingredient = (id: number, name: string) => ({id, food: {id, name, properties: [], propertiesFoodAmount: 100}})

async function openUpdateDialog() {
    window.history.replaceState({}, '', '/?recipe=3')
    const wrapper = mountPage(PropertyEditorPage, {global: {stubs: {VDialog: DialogStub, ModelSelect: ModelSelectStub, ModelEditDialog: true, FdcSearchDialog: true}}})
    await flushPromises()
    const amountHeader = wrapper.findAll('thead th button').find(b => b.text() == 'Amount')!
    await amountHeader.trigger('click')
    await flushPromises()
    const dialog = wrapper.findAll('.dialog-stub').find(d => d.text().includes('Update'))!
    return {wrapper, dialog}
}

describe('PropertyEditorPage Update dialog', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
        apiMock.apiPropertyTypeList = vi.fn()
        apiMock.apiPropertyTypeList.mockResolvedValue({results: []})
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 3, steps: [{ingredients: [ingredient(1, 'Butter'), ingredient(2, 'Flour')]}]})
        apiMock.apiFoodPartialUpdate.mockResolvedValue({})
    })

    it('is closed until the Amount column header is pressed, then explains what it updates', async () => {
        window.history.replaceState({}, '', '/?recipe=3')
        const closed = mountPage(PropertyEditorPage, {global: {stubs: {VDialog: DialogStub, ModelSelect: ModelSelectStub, ModelEditDialog: true, FdcSearchDialog: true}}})
        await flushPromises()
        expect(closed.findAll('.dialog-stub').some(d => d.text().includes('Update'))).toBe(false)

        const {dialog} = await openUpdateDialog()

        expect(dialog.find('.v-card-title').text()).toContain('Update')
        expect(dialog.text()).toContain('Update_Existing_Data')
        expect(dialog.text()).toContain('Properties_Food_Unit')
        expect(dialog.find('input[type="number"]').element).toHaveProperty('value', '100')
    })

    it('keeps the unit save button disabled until a unit is picked, then sets that unit on every food of the recipe', async () => {
        const {dialog} = await openUpdateDialog()
        const save = dialog.find('.select-stub .v-btn')
        expect(save.attributes('disabled')).toBeDefined()

        await dialog.find('.select-stub .pick').trigger('click')
        await save.trigger('click')
        await flushPromises()

        expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledTimes(2)
        expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledWith({id: 1, patchedFood: expect.objectContaining({propertiesFoodUnit: GRAM})})
        expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledWith({id: 2, patchedFood: expect.objectContaining({propertiesFoodUnit: GRAM})})
    })

    it('sets the typed amount on every food of the recipe', async () => {
        const {dialog} = await openUpdateDialog()

        await dialog.find('input[type="number"]').setValue('250')
        await dialog.find('.v-text-field .v-btn').trigger('click')
        await flushPromises()

        expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledTimes(2)
        expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledWith({id: 1, patchedFood: expect.objectContaining({propertiesFoodAmount: '250'})})
        expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledWith({id: 2, patchedFood: expect.objectContaining({propertiesFoodAmount: '250'})})
    })

    it('closes from the X of its header', async () => {
        const {wrapper, dialog} = await openUpdateDialog()

        const buttons = dialog.findAll('.v-card-title .v-btn')
        expect(buttons).toHaveLength(1)
        await buttons[buttons.length - 1].trigger('click')

        expect(wrapper.findAll('.dialog-stub').some(d => d.text().includes('Update_Existing_Data'))).toBe(false)
        expect((wrapper.vm as any).dialog).toBe(false)
        expect(apiMock.apiFoodPartialUpdate).not.toHaveBeenCalled()
    })

    it('reports each food the server refuses to update and stops showing them as loading', async () => {
        const failure = new Error('refused')
        apiMock.apiFoodPartialUpdate.mockRejectedValue(failure)
        const {wrapper, dialog} = await openUpdateDialog()

        await dialog.find('input[type="number"]').setValue('250')
        await dialog.find('.v-text-field .v-btn').trigger('click')
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure], [ErrorMessageType.UPDATE_ERROR, failure]])
        expect([...(wrapper.vm as any).ingredients.values()].map((i: any) => i.loading)).toEqual([false, false])
    })
})
