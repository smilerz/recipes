import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeUserPreference } from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

const { addErrorMock, addPreparedMock } = vi.hoisted(() => ({ addErrorMock: vi.fn(), addPreparedMock: vi.fn() }))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({ addError: addErrorMock, addPreparedMessage: addPreparedMock, addMessage: vi.fn() }),
}))

import AutoPlanDialog from '@/components/dialogs/AutoPlanDialog.vue'
import { ErrorMessageType, PreparedMessage } from '@/stores/MessageStore'
import { useMealPlanStore } from '@/stores/MealPlanStore'

describe('AutoPlanDialog', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiAutoPlanCreate = vi.fn()
        apiMock.apiMealPlanList.mockResolvedValue({ results: [], count: 0, next: null })
    })

    function mountDialog() {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)

        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: '/', component: { template: '<div/>' } }],
        })

        return mount(AutoPlanDialog, {
            props: { activator: 'parent' },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    ModelSelect: { template: '<div class="stub-model-select"/>' },
                    VClosableCardTitle: { template: '<div class="stub-title"/>' },
                    VDateInput: { template: '<div class="stub-date-input"/>' },
                },
            },
        })
    }

    async function openDialog() {
        const wrapper = mountDialog()
        await wrapper.setProps({ modelValue: true } as any)
        await flushPromises()
        return wrapper
    }

    it('initializes with default servings of 1', async () => {
        const wrapper = await openDialog()
        expect(wrapper.findComponent({ name: 'VNumberInput' }).props('modelValue')).toBe(1)
    })

    it('initializes date range spanning 7 days', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(2026, 4, 10, 12))
        apiMock.apiAutoPlanCreate.mockReturnValue(new Promise(() => {}))
        await openDialog()

        const create = [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Create')!
        create.click()

        const request = apiMock.apiAutoPlanCreate.mock.calls[0][0].autoMealPlan
        expect(request.startDate).toEqual(new Date(2026, 4, 11, 12))
        expect(request.endDate).toEqual(new Date(2026, 4, 17, 12))
        // one serving unless the user says otherwise, any of the keywords joined with AND
        expect(request.servings).toBe(1)
        expect(request.keywordMode).toBe('and')
        vi.useRealTimers()
    })

    async function pressCreate() {
        ;[...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Create')!.click()
        await flushPromises()
    }

    it('closes, says it was created and refreshes the meal plan once the plan is made', async () => {
        document.body.innerHTML = ''
        apiMock.apiAutoPlanCreate.mockResolvedValue({})
        const wrapper = await openDialog()
        addPreparedMock.mockClear()
        const refresh = vi.spyOn(useMealPlanStore(), 'refreshLastUpdatedPeriod').mockImplementation(() => {})

        await pressCreate()

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(addPreparedMock).toHaveBeenCalledWith(PreparedMessage.CREATE_SUCCESS)
        expect(refresh).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })

    it('stays open and reports a plan that could not be made', async () => {
        document.body.innerHTML = ''
        const failure = new Error('nope')
        apiMock.apiAutoPlanCreate.mockRejectedValue(failure)
        const wrapper = await openDialog()
        addErrorMock.mockClear()

        await pressCreate()

        expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect((wrapper.emitted('update:modelValue') ?? []).filter(e => e[0] === false)).toHaveLength(0)
        wrapper.unmount()
    })
})
