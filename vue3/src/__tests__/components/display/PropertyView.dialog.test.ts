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

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError}),
}))

import PropertyView from '@/components/display/PropertyView.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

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
    it('is closed until a property row asks for its details, and working the rows out writes nothing to the console', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})
        const wrapper = mountView()
        await flushPromises()

        expect(wrapper.findAll('tbody tr')).toHaveLength(2)
        expect(wrapper.find('.dialog-stub').text()).toBe('')
        expect(log).not.toHaveBeenCalled()
        log.mockRestore()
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

    it('reports a recipe that cannot be reloaded', async () => {
        resetApiMock()
        const failure = new Error('offline')
        apiMock.apiRecipeRetrieve.mockRejectedValue(failure)
        const wrapper = await openDialog(EditStub)

        await wrapper.find('.edit-stub').trigger('click')
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
    })

    it('stops loading when the reload fails', async () => {
        resetApiMock()
        apiMock.apiRecipeRetrieve.mockRejectedValue(new Error('offline'))
        const wrapper = await openDialog(EditStub)

        await wrapper.find('.edit-stub').trigger('click')
        await flushPromises()

        expect(wrapper.findComponent({name: 'DialogShell'}).props('loading')).toBe(false)
    })

    it('keeps the newer reload when an earlier one answers after it', async () => {
        resetApiMock()
        const answers: Array<(r: unknown) => void> = []
        apiMock.apiRecipeRetrieve.mockImplementation(() => new Promise(resolve => answers.push(resolve)))
        const wrapper = await openDialog(EditStub)
        await wrapper.find('.edit-stub').trigger('click')
        await wrapper.find('.edit-stub').trigger('click')

        answers[1]!(recipe({servings: 4}))
        await flushPromises()
        answers[0]!(recipe({servings: 8}))
        await flushPromises()

        expect(wrapper.emitted('update:modelValue')?.map((e: any) => e[0].servings)).toEqual([4])
    })

    // nothing is drawn where the reload failed, so a recipe that is gone has to be said
    it('says so when the recipe to reload is not found', async () => {
        resetApiMock()
        addError.mockReset()
        apiMock.apiRecipeRetrieve.mockRejectedValue({response: {status: 404, clone: () => ({json: async () => ({})})}})
        const wrapper = await openDialog(EditStub)
        await wrapper.find('.edit-stub').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })

    it('reloads the recipe when a missing conversion has been created', async () => {
        resetApiMock()
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe({servings: 4}))
        const wrapper = await openDialog(EditStub)

        await wrapper.find('.edit-stub').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith({id: 7})
    })
})

describe('PropertyView table: source, order and colours', () => {
    const type = (id: number, name: string, order: number) => ({id, name, unit: 'g', order})
    const calculated = (id: number, name: string, order: number, total: number) => ({id, name, unit: 'g', order, total_value: total, missing_value: false, food_values: []})
    const both = () => recipe({
        servings: 2,
        foodProperties: {1: calculated(1, 'Zinc', 2, 8), 2: calculated(2, 'Iron', 1, 4)},
        properties: [{propertyType: type(3, 'Salt', 2), propertyAmount: 5}, {propertyType: type(4, 'Carbs', 1), propertyAmount: 7}],
    })

    async function mountWith(model: any, ingredientFactor = 1) {
        const wrapper = mountPage(PropertyView, {props: {modelValue: model, ingredientFactor}, global: {stubs: {VDialog: DialogStub, ModelEditDialog: true}}})
        await flushPromises()
        return wrapper
    }
    const table = (w: any) => w.findAll('tbody tr').map((tr: any) => tr.findAll('td').slice(0, 3).map((td: any) => td.text()))
    const toggle = async (w: any, label: string) => {
        await w.findAll('.v-btn-toggle .v-btn').find((b: any) => b.text() === label)!.trigger('click')
        await flushPromises()
    }

    it('shows the calculated values first, in the order of their property types, and the recipe\'s own on the toggle', async () => {
        const wrapper = await mountWith(both(), 3)
        expect(table(wrapper)).toEqual([['Iron', '2 g', '12 g'], ['Zinc', '4 g', '24 g']])

        await toggle(wrapper, 'Recipe')

        expect(table(wrapper)).toEqual([['Carbs', '7 g', '42 g'], ['Salt', '5 g', '30 g']])
        expect(wrapper.find('tbody button').exists()).toBe(false)

        await toggle(wrapper, 'Food')
        expect(table(wrapper)[0][0]).toBe('Iron')
        wrapper.unmount()
    })

    it('shows no card for a recipe with neither calculated values nor values of its own', async () => {
        const wrapper = await mountWith(recipe({properties: [], foodProperties: {1: calculated(1, 'Zinc', 2, 0)}}))

        expect(wrapper.find('.v-card').exists()).toBe(false)
        wrapper.unmount()
    })

    it('starts on the recipe\'s own values when nothing can be calculated from the foods', async () => {
        const model = both()
        ;(model as any).foodProperties = {1: calculated(1, 'Zinc', 2, 0)}

        const wrapper = await mountWith(model)

        expect(table(wrapper).map((row: string[]) => row[0])).toEqual(['Carbs', 'Salt'])
        wrapper.unmount()
    })

    it('colours a food\'s share by how large it is: above 80, above 50, above 30, else', async () => {
        const shares = [81, 80, 51, 50, 31, 30]
        const model = recipe({foodProperties: {1: {...calculated(1, 'Calories', 0, 100),
            food_values: shares.map((value, i) => ({id: i, value, food: {id: i, name: `Food ${i}`}}))}}})
        const wrapper = await mountWith(model)

        await wrapper.find('tbody tr td:last-child button').trigger('click')
        await flushPromises()

        const rings = wrapper.findAllComponents({name: 'VProgressCircular'})
        expect(rings.map(r => r.props('color'))).toEqual(['error', 'warning', 'warning', 'info', 'info', 'success'])
        wrapper.unmount()
    })
})
