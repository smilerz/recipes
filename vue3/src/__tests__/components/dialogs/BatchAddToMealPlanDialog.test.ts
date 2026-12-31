import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const {addErrorMock} = vi.hoisted(() => ({addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError: addErrorMock, addPreparedMessage: vi.fn()})}))

import BatchAddToMealPlanDialog from '@/components/dialogs/BatchAddToMealPlanDialog.vue'
import DateInput from '@/components/inputs/DateInput.vue'
import ModelSelect from '@/components/inputs/ModelSelect.vue'
import {ErrorMessageType} from '@/stores/MessageStore'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import {defineComponent, h} from 'vue'
import {createPinia} from 'pinia'

const RECIPE_1 = {id: 1, name: 'Soup', servings: 4}
const RECIPE_2 = {id: 2, name: 'Salad', servings: 2}
const DINNER = {id: 3, name: 'Dinner', time: '18:00:00'}

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchAddToMealPlanDialog, {
        attachTo: document.body,
        props: {items: [RECIPE_1, RECIPE_2] as any, modelValue: false},
        global: {
            plugins: [createPinia(), i18n],
            stubs: {ModelSelect:{template: '<div class="model-select-stub" />'}},
        },
    })
}

function clickButton(text: string) {
    const btn = [...document.querySelectorAll('.v-btn')].find(b => b.textContent?.includes(text)) as HTMLElement | undefined
    btn?.click()
}

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})

// the dialog rendered in place, filled in through its fields as the user does
function mountOpen() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(BatchAddToMealPlanDialog, {
        props: {items: [RECIPE_1, RECIPE_2] as any, modelValue: true},
        global: {plugins: [createPinia(), i18n], stubs: {VDialog: OpenDialog,ModelSelect: {template: '<div class="model-select-stub" />'}, VDateInput: {template: '<div/>'}}},
    })
    const submit = () => wrapper.findAll('button').find(b => b.text() === 'Add')!
    const pickDate = async (date: Date | null) => { wrapper.findComponent(DateInput).vm.$emit('update:modelValue', date); await flushPromises() }
    const pickMealType = async (mealType: unknown) => { wrapper.findComponent(ModelSelect).vm.$emit('update:modelValue', mealType); await flushPromises() }
    return {wrapper, submit, pickDate, pickMealType}
}

describe('BatchAddToMealPlanDialog, submit rule and failure', () => {
    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        apiMock.apiMealPlanCreate.mockResolvedValue({})
    })

    it('cannot be submitted without both a date and a meal type', async () => {
        const {submit, pickDate, pickMealType} = mountOpen()
        const disabled = () => submit().attributes('disabled') !== undefined
        expect(disabled()).toBe(true)

        await pickDate(new Date(2026, 8, 1))
        expect(disabled()).toBe(true)

        await pickDate(null)
        await pickMealType(DINNER)
        expect(disabled()).toBe(true)

        await pickDate(new Date(2026, 8, 1))
        expect(disabled()).toBe(false)
    })

    it('reports a failed add as a create error, stays open and reports no change', async () => {
        const failure = new Error('boom')
        apiMock.apiMealPlanCreate.mockRejectedValue(failure)
        const {wrapper, submit, pickDate, pickMealType} = mountOpen()
        await pickDate(new Date(2026, 8, 1))
        await pickMealType(DINNER)

        await submit().trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, failure]])
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
        expect(wrapper.emitted('change')).toBeUndefined()
        // the first recipe failed, so the second was not tried
        expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(1)
    })

    it('when only some were added it stays open and reports no change, but drops the stored days so the added ones show', async () => {
        const failure = new Error('boom')
        apiMock.apiMealPlanCreate.mockResolvedValueOnce({}).mockRejectedValueOnce(failure)
        const {wrapper, submit, pickDate, pickMealType} = mountOpen()
        const invalidate = vi.spyOn(useMealPlanStore(), 'invalidateCache')
        await pickDate(new Date(2026, 8, 1))
        await pickMealType(DINNER)

        await submit().trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, failure]])
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
        expect(wrapper.emitted('change')).toBeUndefined()
        expect(invalidate).toHaveBeenCalledTimes(1)

        // the retry finishes the job: it closes and says the plan changed
        await submit().trigger('click')
        await flushPromises()
        expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
        expect(wrapper.emitted('change')).toHaveLength(1)
    })
})

describe('BatchAddToMealPlanDialog', () => {
    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        apiMock.apiMealPlanCreate.mockResolvedValue({})
    })

    it('creates one MealPlan per selected recipe, all sharing the chosen date and meal type', async () => {
        const wrapper = mountDialog()
        await wrapper.setProps({modelValue: true})
        ;(wrapper.vm as any).date = new Date('2026-09-01T00:00:00')
        ;(wrapper.vm as any).mealType = DINNER
        await wrapper.vm.$nextTick()

        clickButton('Add')
        await flushPromises()

        expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(2)
        expect(addErrorMock).not.toHaveBeenCalled()
        const calls = (apiMock.apiMealPlanCreate as any).mock.calls
        expect(calls[0][0].mealPlan.recipe).toEqual(RECIPE_1)
        expect(calls[0][0].mealPlan.servings).toBe(4)
        expect(calls[1][0].mealPlan.recipe).toEqual(RECIPE_2)
        expect(calls[1][0].mealPlan.servings).toBe(2)
        for (const call of calls) {
            expect(call[0].mealPlan.mealType).toEqual(DINNER)
            const fromDate: Date = call[0].mealPlan.fromDate
            expect(fromDate.getHours()).toBe(18)
            expect(fromDate.getMinutes()).toBe(0)
        }
    })

    // one create failing left the others made, and Retry sent all of them again
    it('retries only the recipes that were not added', async () => {
        apiMock.apiMealPlanCreate.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('boom'))
        const wrapper = mountDialog()
        await wrapper.setProps({modelValue: true})
        ;(wrapper.vm as any).date = new Date('2026-09-01T00:00:00')
        ;(wrapper.vm as any).mealType = DINNER
        await wrapper.vm.$nextTick()

        clickButton('Add')
        await flushPromises()
        clickButton('Add')
        await flushPromises()

        const recipes = (apiMock.apiMealPlanCreate as any).mock.calls.map((c: any) => c[0].mealPlan.recipe.id)
        expect(recipes).toEqual([1, 2, 2])
        wrapper.unmount()
    })
})
