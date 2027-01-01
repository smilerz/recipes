import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const {addErrorMock} = vi.hoisted(() => ({addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError: addErrorMock, addPreparedMessage: vi.fn()})}))

import BatchEditRecipeDialog from '@/components/dialogs/BatchEditRecipeDialog.vue'
import {defineComponent, h} from 'vue'
import {VCheckbox, VNumberInput, VSelect, VTextField} from 'vuetify/components'
import {ErrorMessageType} from '@/stores/MessageStore'

const RECIPE_1 = {id: 1, name: 'Soup'}
const BOOK = {id: 9, name: 'Weeknight Dinners'}

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchEditRecipeDialog, {
        attachTo: document.body,
        props: {items: [RECIPE_1] as any, modelValue: false},
        global: {
            plugins: [i18n],
            stubs: {ModelSelect: {template: '<div class="model-select-stub" />'}},
        },
    })
}

function clickUpdate() {
    const btn = [...document.querySelectorAll('.v-btn')]
        .find(b => b.textContent?.includes('Update')) as HTMLElement | undefined
    btn?.click()
}

describe('BatchEditRecipeDialog', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeBatchUpdateUpdate.mockResolvedValue({})
    })

    it('includes bookAdd in the batch update request when a book is selected', async () => {
        const wrapper = mountDialog()
        await wrapper.setProps({modelValue: true})
        ;(wrapper.vm as any).selectedBook = BOOK
        await wrapper.vm.$nextTick()

        clickUpdate()
        await flushPromises()

        expect(apiMock.apiRecipeBatchUpdateUpdate).toHaveBeenCalledWith(
            expect.objectContaining({recipeBatchUpdate: expect.objectContaining({bookAdd: BOOK.id})})
        )
    })
})

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})

// the dialog rendered in place and opened, filled in through its own fields
async function openDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(BatchEditRecipeDialog, {
        props: {items: [RECIPE_1] as any, modelValue: false},
        global: {plugins: [i18n], stubs: {VDialog: OpenDialog, ModelSelect: {name: 'ModelSelectStub', emits: ['update:modelValue'], template: '<div class="model-select-stub" />'}}},
    })
    await wrapper.setProps({modelValue: true})
    await flushPromises()
    const servingsField = () => wrapper.findAllComponents(VTextField).find(f => f.props('label') === 'ServingsText')!
    const type = (text: string) => servingsField().find('input[type="text"]').setValue(text)
    const tick = (on: boolean) => servingsField().find('input[type="checkbox"]').setValue(on)
    const ticked = () => (servingsField().find('input[type="checkbox"]').element as HTMLInputElement).checked
    const select = (label: string) => wrapper.findAllComponents(VSelect).find(s => s.props('label') === label)!
    const submit = async () => {
        await wrapper.findAll('button').find(b => b.text() === 'Update')!.trigger('click')
        await flushPromises()
        return apiMock.apiRecipeBatchUpdateUpdate.mock.calls[0]![0].recipeBatchUpdate
    }
    return {wrapper, type, tick, ticked, select, submit}
}

// the model selects in the order the dialog shows them; the fourth is the book to add to
const PICKERS = ['keywordsAdd', 'keywordsRemove', 'keywordsSet', 'bookAdd', 'sharedAdd', 'sharedRemove', 'sharedSet']
const NUMBERS = ['workingTime', 'waitingTime', 'servings']
// the checkbox of the servings text has no label of its own
const BOXES = ['keywordsRemoveAll', 'sharedRemoveAll', 'clearDescription']

describe('BatchEditRecipeDialog, servings text and yes/no options', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeBatchUpdateUpdate.mockResolvedValue({})
    })

    it('leaves the servings text out when its box is not ticked', async () => {
        const {ticked, submit} = await openDialog()
        expect(ticked()).toBe(false)

        const sent = await submit()

        expect(sent.servingsText).toBeUndefined()
        expect(sent.recipes).toEqual([1])
    })

    it('ticks the box as soon as a servings text is typed, and sends the text', async () => {
        const {type, ticked, submit} = await openDialog()

        await type('loaves')

        expect(ticked()).toBe(true)
        expect((await submit()).servingsText).toBe('loaves')
    })

    it('leaves a typed servings text out once the box is unticked again', async () => {
        const {type, tick, submit} = await openDialog()
        await type('loaves')

        await tick(false)

        expect((await submit()).servingsText).toBeUndefined()
    })

    it('sends an empty servings text, to clear it, when the box is ticked and nothing typed', async () => {
        const {tick, submit} = await openDialog()

        await tick(true)

        expect((await submit()).servingsText).toBe('')
    })

    it('offers Yes and No for both yes/no options and sends each choice under its own field', async () => {
        const {select, submit} = await openDialog()
        for (const label of ['Private_Recipe', 'show_ingredient_overview']) {
            expect(select(label).props('items')).toEqual([{value: true, title: 'Yes'}, {value: false, title: 'No'}])
        }

        select('Private_Recipe').vm.$emit('update:modelValue', false)
        select('show_ingredient_overview').vm.$emit('update:modelValue', true)
        const sent = await submit()

        expect([sent._private, sent.showIngredientOverview]).toEqual([false, true])
    })
})

describe('BatchEditRecipeDialog, each field, failure and reopening', () => {
    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        apiMock.apiRecipeBatchUpdateUpdate.mockResolvedValue({})
    })

    it('sends what each picker and number was set to under its own name', async () => {
        const {wrapper, submit} = await openDialog()
        const pickers = wrapper.findAllComponents({name: 'ModelSelectStub'})
        expect(pickers).toHaveLength(PICKERS.length)
        pickers.forEach((picker, i) => picker.vm.$emit('update:modelValue', PICKERS[i] === 'bookAdd' ? {id: 100 + i} : 100 + i))
        const numbers = wrapper.findAllComponents(VNumberInput)
        expect(numbers).toHaveLength(NUMBERS.length)
        numbers.forEach((number, i) => number.vm.$emit('update:modelValue', 200 + i))

        const sent = await submit()

        expect(Object.fromEntries([...PICKERS, ...NUMBERS].map(name => [name, sent[name]]))).toEqual({
            ...Object.fromEntries(PICKERS.map((name, i) => [name, 100 + i])),
            ...Object.fromEntries(NUMBERS.map((name, i) => [name, 200 + i])),
        })
    })

    it.each(BOXES.map((field, i) => [field, i]))('sends %s for its own checkbox alone', async (field, index) => {
        const {wrapper, submit} = await openDialog()
        const boxes = wrapper.findAllComponents(VCheckbox).filter(b => b.props('label'))
        expect(boxes).toHaveLength(BOXES.length)

        await boxes[index as number]!.find('input').setValue(true)
        const sent = await submit()

        expect(BOXES.filter(name => sent[name] === true)).toEqual([field])
    })

    it('stays open and reports an update that failed', async () => {
        const failure = new Error('nope')
        apiMock.apiRecipeBatchUpdateUpdate.mockRejectedValue(failure)
        const {wrapper, submit} = await openDialog()

        await submit()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure]])
        expect(wrapper.emitted('change')).toBeUndefined()
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    })

    it('sends the recipes selected now when it is opened again on another selection', async () => {
        const {wrapper, submit} = await openDialog()
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({items: [{id: 8}, {id: 9}] as any})
        await wrapper.setProps({modelValue: true})

        expect((await submit()).recipes).toEqual([8, 9])
    })

    it('starts with an empty request when it is opened again', async () => {
        const {wrapper, type, ticked, submit} = await openDialog()
        await type('portions')
        const vm = wrapper.vm as any
        vm.batchUpdateRequest.recipeBatchUpdate.keywordsAdd = [4]
        vm.selectedBook = BOOK
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        await flushPromises()

        expect(ticked()).toBe(false)
        const sent = await submit()
        expect(sent.recipes).toEqual([1])
        expect(sent.keywordsAdd).toBeUndefined()
        expect(sent.bookAdd).toBeUndefined()
        expect(sent.servingsText).toBeUndefined()
    })
})
