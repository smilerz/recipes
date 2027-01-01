/**
 * The property editor's table: one row per food of the recipe, one cell per property type, holding the food's own values.
 * The Update dialog of the page is covered in PropertyEditorPage.dialog.test.ts.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

import BtnCopy from '@/components/buttons/BtnCopy.vue'
import PropertyEditorPage from '@/pages/PropertyEditorPage.vue'

const PROTEIN = {id: 11, name: 'Protein', order: 1}
const FAT = {id: 12, name: 'Fat', order: 2}
const SALT = {id: 13, name: 'Salt', order: 3}

// Butter has a fat and a protein value, listed the other way round than the columns, and no salt value
const recipe = () => ({
    id: 3,
    steps: [{
        ingredients: [{
            id: 1,
            food: {id: 1, name: 'Butter', propertiesFoodAmount: 100, properties: [{id: 72, propertyType: FAT, propertyAmount: 81}, {id: 71, propertyType: PROTEIN, propertyAmount: 9}]},
        }],
    }],
})

function mountEditor() {
    window.history.replaceState({}, '', '/?recipe=3')
    return mountPage(PropertyEditorPage, {global: {stubs: {ModelSelect: true, ModelEditDialog: true, FdcSearchDialog: true}}})
}

// the cells after Food, FDC id, amount and unit, one per property type: the value shown, or 'add' where the food has none
function propertyCells(wrapper: any) {
    return wrapper.findAll('tbody tr td').slice(4, -1).map((cell: any) => cell.find('input').exists() ? (cell.find('input').element as HTMLInputElement).value : cell.find('button').exists() ? 'add' : '')
}

describe('PropertyEditorPage property values', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiPropertyTypeList = vi.fn().mockResolvedValue({results: [PROTEIN, FAT, SALT]})
        apiMock.apiPropertyDestroy = vi.fn().mockResolvedValue(undefined)
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe())
        apiMock.apiFoodPartialUpdate.mockResolvedValue({})
    })
    afterEach(() => window.history.replaceState({}, '', '/'))

    it('puts each value the food already has under its own property type, and offers to add the missing one', async () => {
        const wrapper = mountEditor()
        await flushPromises()

        expect(propertyCells(wrapper)).toEqual(['9.00', '81.00', 'add'])
    })

    it('deletes the property whose value is cleared and offers to add it again', async () => {
        const wrapper = mountEditor()
        await flushPromises()

        await wrapper.findAll('tbody tr td')[5].get('[aria-label*="Clear"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiPropertyDestroy.mock.calls).toEqual([[{id: 72}]])
        expect(propertyCells(wrapper)).toEqual(['9.00', 'add', 'add'])
    })
})

describe('PropertyEditorPage loading, property types and recipe', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiPropertyTypeList = vi.fn().mockResolvedValue({results: [PROTEIN, FAT]})
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe())
    })
    afterEach(() => window.history.replaceState({}, '', '/'))

    it('keeps the food\'s values when the recipe answers before the property types do', async () => {
        let answer: (r: unknown) => void = () => {}
        apiMock.apiPropertyTypeList = vi.fn().mockReturnValue(new Promise(resolve => { answer = resolve }))
        const wrapper = mountEditor()
        await flushPromises()

        answer({results: [PROTEIN, FAT]})
        await flushPromises()

        expect(propertyCells(wrapper)).toEqual(['9.00', '81.00'])
    })

    it('gives every food a cell for a property type that is then created', async () => {
        const wrapper = mountEditor()
        await flushPromises()
        const create = wrapper.findAllComponents({name: 'ModelEditDialog'}).find(d => !d.props('item'))!

        create.vm.$emit('create', SALT)
        await flushPromises()

        expect(propertyCells(wrapper)).toEqual(['9.00', '81.00', 'add'])
    })

    it('takes a new property type while the picked recipe is still loading', async () => {
        let answer: (r: unknown) => void = () => {}
        apiMock.apiRecipeRetrieve.mockReturnValue(new Promise(resolve => { answer = resolve }))
        window.history.replaceState({}, '', '/')
        const wrapper = mountPage(PropertyEditorPage, {global: {stubs: {ModelSelect: true, ModelEditDialog: true, FdcSearchDialog: true}}})
        await flushPromises()
        // what the picker hands over is the short form of a recipe, without its steps
        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', {id: 3})
        const create = wrapper.findAllComponents({name: 'ModelEditDialog'}).find(d => !d.props('item'))!

        expect(() => create.vm.$emit('create', SALT)).not.toThrow()
        answer(recipe())
        await flushPromises()

        expect(propertyCells(wrapper)).toEqual(['9.00', '81.00', 'add'])
    })

    it('empties the table when the recipe is cleared', async () => {
        const wrapper = mountEditor()
        await flushPromises()
        expect(wrapper.findAll('tbody tr')).toHaveLength(1)

        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', null)
        await flushPromises()

        expect(wrapper.findAll('tbody tr')).toHaveLength(0)
    })
})

describe('PropertyEditorPage calculator', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiPropertyTypeList = vi.fn().mockResolvedValue({results: []})
    })

    // the four fields in reading order: from amount, from total, the result, to total
    const calculator = (wrapper: any): HTMLInputElement[] => wrapper.findAll('input[type="number"]').map((i: any) => i.element as HTMLInputElement)

    it.each([
        ['zero', '250', '0'],
        ['empty', '250', ''],
        ['zero with nothing to convert', '0', '0'],
    ])('shows no result while the amount divided by is %s', async (_case, from, divisor) => {
        window.history.replaceState({}, '', '/')
        const wrapper = mountPage(PropertyEditorPage, {global: {stubs: {ModelSelect: true, ModelEditDialog: true, FdcSearchDialog: true}}})
        await flushPromises()
        const inputs = wrapper.findAll('input[type="number"]')
        expect(calculator(wrapper).map(i => i.value)).toEqual(['250', '500', '50.00', '100'])

        await inputs[0].setValue(from)
        await inputs[1].setValue(divisor)

        // the number field drops text such as Infinity itself, the copy button beside it does not
        expect(calculator(wrapper)[2].value).toBe('')
        expect(wrapper.findComponent(BtnCopy).props('copyValue')).toBe('')

        await inputs[1].setValue('1000')
        expect(calculator(wrapper)[2].value).toBe((Number(from) / 10).toFixed(2))
        expect(wrapper.findComponent(BtnCopy).props('copyValue')).toBe((Number(from) / 10).toFixed(2))
    })
})
