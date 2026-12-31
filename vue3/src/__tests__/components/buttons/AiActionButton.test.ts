import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {nextTick} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError})}))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import AiActionButton from '@/components/buttons/AiActionButton.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {createI18n} from 'vue-i18n'

describe('AiActionButton providers', () => {
    let wrapper: ReturnType<typeof mount> | undefined

    beforeEach(() => {
        localStorage.clear()
        resetApiMock()
        apiMock.apiAiProviderList.mockResolvedValue({results: [{id: 7, name: 'Claude'}]})
        addError.mockReset()
    })
    afterEach(() => {
        wrapper?.unmount()
        document.body.innerHTML = ''
    })

    async function mountButton(aiEnabled: boolean) {
        const pinia = createPinia()
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        useUserPreferenceStore(pinia).activeSpace = {aiEnabled} as any
        wrapper = mount(AiActionButton, {attachTo: document.body, global: {plugins: [pinia, i18n]}})
        await flushPromises()
        return wrapper
    }

    async function turnAi(on: boolean) {
        useUserPreferenceStore().activeSpace = {aiEnabled: on} as any
        await nextTick()
        await flushPromises()
    }

    it('asks for no providers while the space has AI switched off', async () => {
        const w = await mountButton(false)

        expect(w.find('button').exists()).toBe(false)
        expect(apiMock.apiAiProviderList).not.toHaveBeenCalled()
    })

    it('lists the providers in its menu and reports the one chosen', async () => {
        const w = await mountButton(true)
        await w.get('button').trigger('click')
        await flushPromises()

        const item = [...document.querySelectorAll<HTMLElement>('.v-list-item')].find(i => i.textContent!.includes('Claude'))!
        item.click()

        expect(w.emitted('selected')).toEqual([[7]])
        expect(apiMock.apiAiProviderList).toHaveBeenCalledTimes(1)
    })

    // the space is read after the page is up, so AI can turn out to be on once the button is already there
    it('asks for them once AI turns out to be on after it was mounted', async () => {
        await mountButton(false)

        await turnAi(true)

        expect(apiMock.apiAiProviderList).toHaveBeenCalledTimes(1)
    })

    it('reports a failed read of the providers', async () => {
        const failure = new Error('down')
        apiMock.apiAiProviderList.mockRejectedValue(failure)

        await mountButton(true)

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
    })
})
