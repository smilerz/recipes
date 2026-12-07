/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * the detail dialog of a food-derived property: title with total and unit, one row per food, the chips for what is
 * missing, the link to the property editor and the close button.
 */
import {describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

import PropertyView from '@/components/display/PropertyView.vue'

// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})
const EditStub = defineComponent({emits: ['create'], setup(_, {emit}) { return () => h('button', {class: 'edit-stub', onClick: () => emit('create')}) }})

const recipe = (over: Record<string, any> = {}) => ({
    id: 7,
    servings: 2,
    properties: [],
    foodProperties: {
        1: {
            id: 1, name: 'Calories', unit: 'kcal', order: 0, total_value: 200, missing_value: true,
            food_values: [
                {id: 11, value: 50, food: {id: 1, name: 'Butter'}},
                {id: 12, value: null, food: {id: 2, name: 'Flour'}, missing_conversion: {base_unit: {name: 'cup'}, converted_unit: {name: 'gram'}}},
                {id: 13, value: null, food: {id: 3, name: 'Egg'}, missing_unit: true},
                {id: 14, value: null, food: {id: 4, name: 'Salt'}},
                {id: 15, value: 30, food: {id: 5, name: 'Sugar'}},
            ],
        },
        2: {id: 2, name: 'Fat', unit: 'g', order: 1, total_value: 10, missing_value: false, food_values: []},
    },
    ...over,
})

function mountView(editStub: any = true) {
    return mountPage(PropertyView, {props: {modelValue: recipe(), ingredientFactor: 1}, global: {stubs: {VDialog: DialogStub, ModelEditDialog: editStub}}})
}

async function openDialog(editStub: any = true) {
    const wrapper = mountView(editStub)
    await flushPromises()
    // the first row (Calories) has a missing value, so its button is the warning one
    await wrapper.find('tbody tr td:last-child button').trigger('click')
    await flushPromises()
    return wrapper
}

describe('PropertyView detail dialog', () => {
    it('is closed until a property row asks for its details', async () => {
        const wrapper = mountView()
        await flushPromises()

        expect(wrapper.find('.dialog-stub').text()).toBe('')
    })

    it('titles the dialog with the rounded total, unit and name of the clicked property', async () => {
        const wrapper = await openDialog()

        const title = wrapper.find('.dialog-stub .v-card-title')
        expect(title.text()).toContain('200 kcal Calories')
        expect(title.text()).toContain('total')
    })

    it('shows each food with its share of the total or its amount', async () => {
        const wrapper = await openDialog()

        const rows = wrapper.findAll('.dialog-stub .v-list-item')
        expect(rows).toHaveLength(5)
        expect(rows[0].text()).toContain('Butter')
        expect(rows[0].text()).toContain('25%')
        expect(rows[0].text()).toContain('50 kcal')
        expect(rows[4].text()).toContain('Sugar')
        expect(rows[4].text()).toContain('15%')
        expect(rows[4].text()).toContain('30 kcal')
    })

    it('flags a food that lacks a unit conversion, a unit or its properties', async () => {
        const wrapper = await openDialog()

        const rows = wrapper.findAll('.dialog-stub .v-list-item')
        expect(rows[1].text()).toContain('Flour')
        expect(rows[1].text()).toContain('Conversion: cup')
        expect(rows[1].text()).toContain('gram')
        expect(rows[1].text()).toContain('?')
        expect(rows[2].text()).toContain('Egg')
        expect(rows[2].text()).toContain('NoUnit')
        expect(rows[3].text()).toContain('Salt')
        expect(rows[3].text()).toContain('MissingProperties')
    })

    it('links to the property editor of the recipe from its footer', async () => {
        const wrapper = await openDialog()

        const link = wrapper.find('.dialog-stub .v-card-actions a')
        expect(link.text()).toContain('Property_Editor')
        expect(link.attributes('href')).toContain('/property-editor')
        expect(link.attributes('href')).toContain('recipe=7')
    })

    it('closes from the X of its header', async () => {
        const wrapper = await openDialog()

        const buttons = wrapper.findAll('.dialog-stub .v-card-title .v-btn')
        await buttons[buttons.length - 1].trigger('click')

        expect(wrapper.find('.dialog-stub').text()).toBe('')
    })

    it('reloads the recipe when a missing conversion has been created', async () => {
        resetApiMock()
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe({servings: 4}))
        const wrapper = await openDialog(EditStub)

        await wrapper.find('.edit-stub').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith({id: 7})
    })

    it('does not write to the console while it works out what the recipe lacks', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})

        mountView()
        await flushPromises()

        expect(log).not.toHaveBeenCalled()
        log.mockRestore()
    })
})
