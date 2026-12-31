import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeSpace, makeUserPreference } from '@/__tests__/factories'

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

const messages = vi.hoisted(() => ({addError: vi.fn(), addMessage: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => messages,
}))

import WelcomePage from '@/pages/WelcomePage.vue'
import { ErrorMessageType, MessageType } from '@/stores/MessageStore'

describe('WelcomePage', () => {
    beforeEach(() => {
        resetApiMock()
        messages.addError.mockReset()
        messages.addMessage.mockReset()
    })

    function mountWelcome() {
        const prePopulatePlugin: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
            }
        }

        const pinia = createPinia()
        pinia.use(prePopulatePlugin)

        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', name: 'StartPage', component: { template: '<div/>' } },
                { path: '/welcome', name: 'WelcomePage', component: { template: '<div/>' } },
                { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
                { path: '/import', name: 'RecipeImportPage', component: { template: '<div/>' } },
            ],
        })

        return mount(WelcomePage, {
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    OpenDataImportSettings: { template: '<div class="stub-open-data"/>' },
                    ModelEditDialog: { template: '<div class="stub-model-edit-dialog"/>' },
                },
            },
        })
    }

    it('loads space on mount', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace())
        mountWelcome()
        await flushPromises()
        expect(apiMock.apiSpaceCurrentRetrieve).toHaveBeenCalled()
    })

    it('has the welcome message as its title, without a Back button', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace())
        const wrapper = mountWelcome()
        await flushPromises()
        expect(wrapper.get('[data-test="page-title"]').text()).toBe('WelcometoTandoor')
        expect(wrapper.find('[data-test="page-back"]').exists()).toBe(false)
    })

    it('displays welcome message', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace())
        const wrapper = mountWelcome()
        await flushPromises()
        expect(wrapper.text()).toContain('WelcometoTandoor')
    })

    it('shows user display name', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace())
        const wrapper = mountWelcome()
        await flushPromises()
        expect(wrapper.text()).toContain('testuser')
    })

    // feat-welcome-tc07/tc08/tc09/tc10: clicking step-1 "Next" with no fields
    // changed unconditionally PATCHed /api/space/{id}/, which 403s for non-admin
    // accounts and logs a console error on every normal wizard interaction - even
    // when there was nothing to save. Only PATCH when the space name actually changed.
    it('does not PATCH the space when clicking Next with the name unchanged', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace({ name: 'My Space' }))
        apiMock.apiUserPreferencePartialUpdate.mockResolvedValue(makeUserPreference())
        const wrapper = mountWelcome()
        await flushPromises()

        const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
        await nextButton!.trigger('click')
        await flushPromises()

        expect(apiMock.apiSpacePartialUpdate).not.toHaveBeenCalled()
    })

    it('PATCHes the space when the name was changed', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace({ name: 'My Space' }))
        apiMock.apiSpacePartialUpdate.mockResolvedValue(makeSpace({ name: 'New Name' }))
        apiMock.apiUserPreferencePartialUpdate.mockResolvedValue(makeUserPreference())
        const wrapper = mountWelcome()
        await flushPromises()

        await wrapper.find('input[type="text"]').setValue('New Name')
        const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
        await nextButton!.trigger('click')
        await flushPromises()

        expect(apiMock.apiSpacePartialUpdate).toHaveBeenCalled()
    })

    const currentStep = (wrapper: any) => wrapper.findComponent({ name: 'VStepper' }).props('modelValue')

    // presses a button of the step that is showing: every step that has been visited keeps its own buttons
    async function press(wrapper: any, label: string) {
        const step = wrapper.findAllComponents({ name: 'VStepperWindowItem' }).find((i: any) => i.props('value') === currentStep(wrapper))
        const button = step.findAll('button').find((b: any) => b.text() === label)
        await button.trigger('click')
        await flushPromises()
    }

    async function mountLoaded() {
        apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace({ id: 42, name: 'My Space', spaceSetupCompleted: false }))
        apiMock.apiSpacePartialUpdate.mockResolvedValue(makeSpace({ id: 42, name: 'My Space', spaceSetupCompleted: true }))
        apiMock.apiUserPreferencePartialUpdate.mockResolvedValue(makeUserPreference())
        const wrapper = mountWelcome()
        await flushPromises()
        const push = vi.spyOn(wrapper.vm.$router, 'push')
        return { wrapper, push }
    }

    const completed = [[{ id: 42, patchedSpace: expect.objectContaining({ spaceSetupCompleted: true }) }]]

    it('goes forward through steps 2, 3 and 4 with Next, and from 3 and 2 one step back with Back', async () => {
        const { wrapper } = await mountLoaded()
        expect(currentStep(wrapper)).toBe('1')
        await press(wrapper, 'Next')
        expect(currentStep(wrapper)).toBe('2')
        await press(wrapper, 'Next')
        expect(currentStep(wrapper)).toBe('3')
        await press(wrapper, 'Next')
        expect(currentStep(wrapper)).toBe('4')

        const second = (await mountLoaded()).wrapper
        await press(second, 'Next')
        await press(second, 'Next')
        await press(second, 'Back')
        expect(currentStep(second)).toBe('2')
        await press(second, 'Back')
        expect(currentStep(second)).toBe('1')
    })

    it('marks the space setup completed on Finish and then goes to the start page', async () => {
        const { wrapper, push } = await mountLoaded()
        await press(wrapper, 'Next')
        await press(wrapper, 'Next')
        await press(wrapper, 'Next')
        let saved!: (space: unknown) => void
        apiMock.apiSpacePartialUpdate.mockReturnValue(new Promise(resolve => saved = resolve))

        await press(wrapper, 'Finish')

        expect(apiMock.apiSpacePartialUpdate.mock.calls).toEqual(completed)
        expect(push).not.toHaveBeenCalled()

        saved(makeSpace({ id: 42, spaceSetupCompleted: true }))
        await flushPromises()

        expect(push.mock.calls).toEqual([[{ name: 'StartPage' }]])
    })

    it('marks the space setup completed on Skip and goes to the start page', async () => {
        const { wrapper, push } = await mountLoaded()

        await press(wrapper, 'Skip')

        expect(apiMock.apiSpacePartialUpdate.mock.calls).toEqual(completed)
        expect(push.mock.calls).toEqual([[{ name: 'StartPage' }]])
    })

    it('reports a failed space load as a fetch error', async () => {
        const failure = new Error('server down')
        apiMock.apiSpaceCurrentRetrieve.mockRejectedValue(failure)
        mountWelcome()

        await flushPromises()

        expect(messages.addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
    })

    it('neither saves nor navigates on Skip while the space has not loaded', async () => {
        apiMock.apiSpaceCurrentRetrieve.mockReturnValue(new Promise(() => {}))
        const wrapper = mountWelcome()
        await flushPromises()
        const push = vi.spyOn(wrapper.vm.$router, 'push')

        await press(wrapper, 'Skip')

        expect(apiMock.apiSpacePartialUpdate).not.toHaveBeenCalled()
        expect(push).not.toHaveBeenCalled()
        expect(messages.addMessage.mock.calls[0][0]).toBe(MessageType.ERROR)
    })
})
