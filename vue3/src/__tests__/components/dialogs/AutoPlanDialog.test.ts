/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * AutoPlanDialog: asks the server to fill the meal plan for a date range from recipes matching keywords.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter} from 'vue-router'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const {addError, addPreparedMessage, refreshLastUpdatedPeriod} = vi.hoisted(() => ({addError: vi.fn(), addPreparedMessage: vi.fn(), refreshLastUpdatedPeriod: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError, addPreparedMessage})}))
vi.mock('@/stores/MealPlanStore', () => ({useMealPlanStore: () => ({refreshLastUpdatedPeriod})}))

import AutoPlanDialog from '@/components/dialogs/AutoPlanDialog.vue'
import {ErrorMessageType, PreparedMessage} from '@/stores/MessageStore'

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
// stands in for the model selects: one button per select that picks a fixed value
const ModelSelectStub = defineComponent({
    props: ['model', 'modelValue'], emits: ['update:modelValue'],
    setup(props, {emit}) { return () => h('button', {'data-test': `pick-${props.model}`, onClick: () => emit('update:modelValue', props.model === 'MealType' ? 2 : [5, 6])}) },
})

function mountDialog() {
    const prefs: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference({mealplanAutoaddShopping: true}) as any
    }
    const pinia = createPinia()
    pinia.use(prefs)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(AutoPlanDialog, {
        props: {modelValue: true},
        global: {plugins: [pinia, i18n, router], stubs: {VDialog: OpenDialog, ModelSelect: ModelSelectStub, VDateInput: {template: '<div class="date-input-stub"/>'}}},
    })
}

const button = (wrapper: ReturnType<typeof mountDialog>, text: string) => wrapper.findAll('button').find(b => b.text() === text)!

describe('AutoPlanDialog', () => {
    beforeEach(() => {
        resetApiMock(); addError.mockClear(); addPreparedMessage.mockClear(); refreshLastUpdatedPeriod.mockClear()
        apiMock.apiAutoPlanCreate = vi.fn()
        vi.spyOn(console, 'log').mockImplementation(() => {})
    })

    it('plans the coming week for one serving, matching all keywords, and never asks the server to add to shopping', async () => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 4, 10, 12))
        apiMock.apiAutoPlanCreate.mockResolvedValue({})
        const wrapper = mountDialog()

        await flushPromises()
        expect(wrapper.findComponent({name: 'VNumberInput'}).props('modelValue')).toBe(1)
        await button(wrapper, 'Create').trigger('click')
        await flushPromises()
        vi.useRealTimers()

        const request = apiMock.apiAutoPlanCreate.mock.calls[0][0].autoMealPlan
        expect(request).toMatchObject({servings: 1, keywords: [], keywordMode: 'and'})
        expect(request.addshopping).toBeUndefined()
        // from tomorrow, seven days
        expect(request.startDate).toEqual(new Date(2026, 4, 11, 12))
        expect(request.endDate).toEqual(new Date(2026, 4, 17, 12))
    })

    it('sends the chosen meal type, keywords and the OR mode', async () => {
        apiMock.apiAutoPlanCreate.mockResolvedValue({})
        const wrapper = mountDialog()
        await wrapper.find('[data-test="pick-MealType"]').trigger('click')
        await wrapper.find('[data-test="pick-Keyword"]').trigger('click')
        await button(wrapper, 'OR').trigger('click')

        await button(wrapper, 'Create').trigger('click')
        await flushPromises()

        expect(apiMock.apiAutoPlanCreate.mock.calls[0][0].autoMealPlan).toMatchObject({mealTypeId: 2, keywords: [5, 6], keywordMode: 'or'})
    })

    it('closes, refreshes the meal plan and confirms once planned', async () => {
        apiMock.apiAutoPlanCreate.mockResolvedValue({})
        const wrapper = mountDialog()

        await button(wrapper, 'Create').trigger('click')
        await flushPromises()

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(refreshLastUpdatedPeriod).toHaveBeenCalledTimes(1)
        expect(addPreparedMessage).toHaveBeenCalledWith(PreparedMessage.CREATE_SUCCESS)
    })

    it('reports the error and stays open when planning fails', async () => {
        const failure = new Error('nope')
        apiMock.apiAutoPlanCreate.mockRejectedValue(failure)
        const wrapper = mountDialog()

        await button(wrapper, 'Create').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
        expect(refreshLastUpdatedPeriod).not.toHaveBeenCalled()
        expect(button(wrapper, 'Create').classes()).not.toContain('v-btn--loading')
    })

    it('shows Create as busy while planning, and Cancel closes without planning', async () => {
        apiMock.apiAutoPlanCreate.mockReturnValue(new Promise(() => {}))
        const wrapper = mountDialog()

        await button(wrapper, 'Create').trigger('click')
        expect(button(wrapper, 'Create').classes()).toContain('v-btn--loading')

        await button(wrapper, 'Cancel').trigger('click')
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(apiMock.apiAutoPlanCreate).toHaveBeenCalledTimes(1)
    })

    it('plans without writing to the console', async () => {
        apiMock.apiAutoPlanCreate.mockResolvedValue({})
        vi.mocked(console.log).mockClear()
        const wrapper = mountDialog()

        await button(wrapper, 'Create').trigger('click')
        await flushPromises()

        expect(console.log).not.toHaveBeenCalled()
        // it did plan: a Create that did nothing would be silent too
        expect(apiMock.apiAutoPlanCreate).toHaveBeenCalledTimes(1)
        expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    })

    it('starts from today again when it is opened on a later day', async () => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 4, 10, 12))
        apiMock.apiAutoPlanCreate.mockResolvedValue({})
        const wrapper = mountDialog()
        await flushPromises()
        await wrapper.setProps({modelValue: false})

        vi.setSystemTime(new Date(2026, 5, 1, 12))
        await wrapper.setProps({modelValue: true})
        await flushPromises()
        await button(wrapper, 'Create').trigger('click')
        await flushPromises()
        vi.useRealTimers()

        expect(apiMock.apiAutoPlanCreate.mock.calls[0][0].autoMealPlan.startDate).toEqual(new Date(2026, 5, 2, 12))
    })

    it('cannot create while no dates are chosen', async () => {
        const wrapper = mountDialog()
        await flushPromises()

        wrapper.findComponent({name: 'DateInput'}).vm.$emit('update:modelValue', [])
        await flushPromises()

        expect(button(wrapper, 'Create').attributes('disabled')).toBeDefined()
    })
})
