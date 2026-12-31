/** The household setup page: a gate for the space's creator. Name a household and join it, or skip; Back is not offered. */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeHousehold, makeSpace, makeUserSpace} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: (_key: string, value: any) => ref(value)}
})

// the message store can only be created inside a component's setup, and this page first uses it when a request ends
const {addError, addPreparedMessage} = vi.hoisted(() => ({addError: vi.fn(), addPreparedMessage: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addPreparedMessage, addMessage: vi.fn()}),
}))

import HouseholdPage from '@/pages/HouseholdPage.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {ErrorMessageType} from '@/stores/MessageStore'

async function mountPage() {
    const pinia = createPinia()
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', name: 'StartPage', component: {template: '<div/>'}},
            {path: '/household-setup', name: 'HouseholdPage', component: {template: '<div/>'}},
        ],
    })
    await router.push({name: 'HouseholdPage'})
    const wrapper = mount(HouseholdPage, {
        global: {plugins: [pinia, i18n, router], stubs: {DatabaseModelCol: {template: '<div class="stub-members"/>'}}},
    })
    const store = useUserPreferenceStore()
    store.activeSpace = makeSpace({id: 1, householdSetupCompleted: false}) as any
    store.userSpaces = [makeUserSpace({id: 5, space: 1, household: null as any})]
    await flushPromises()
    return {wrapper, router, store}
}

const footer = (w: any) => w.get('.chrome-bar--bottom')
const button = (w: any, text: string) => footer(w).findAll('button').find((b: any) => b.text().includes(text))

describe('HouseholdPage', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiHouseholdCreate.mockResolvedValue(makeHousehold({id: 9, name: 'Home'}))
        apiMock.apiUserSpaceUpdate.mockResolvedValue(makeUserSpace())
        apiMock.apiSpacePartialUpdate.mockImplementation(async ({patchedSpace}: any) => patchedSpace)
    })

    it('has no Back button, and says what a household is in one help block', async () => {
        const {wrapper} = await mountPage()

        expect(wrapper.find('[data-test="page-back"]').exists()).toBe(false)
        expect(wrapper.text()).toContain('HouseholdHelp')
    })

    it('has Skip and Create and join in the footer, and Create and join waits for a name', async () => {
        const {wrapper} = await mountPage()

        expect(button(wrapper, 'Skip')).toBeTruthy()
        expect(button(wrapper, 'CreateAndJoin')!.attributes('disabled')).toBeDefined()

        await wrapper.get('input').setValue('Home')

        expect(button(wrapper, 'CreateAndJoin')!.attributes('disabled')).toBeUndefined()
    })

    it('creates the household, joins it and marks the setup done, then offers Done and the members', async () => {
        const {wrapper, router} = await mountPage()
        await wrapper.get('input').setValue('Home')

        await button(wrapper, 'CreateAndJoin')!.trigger('click')
        await flushPromises()

        expect(apiMock.apiHouseholdCreate).toHaveBeenCalledWith({household: {name: 'Home'}})
        expect(apiMock.apiUserSpaceUpdate.mock.calls[0][0].userSpace.household.id).toBe(9)
        expect(apiMock.apiSpacePartialUpdate.mock.calls[0][0].patchedSpace.householdSetupCompleted).toBe(true)
        expect(button(wrapper, 'CreateAndJoin')).toBeUndefined()
        expect(wrapper.find('.stub-members').exists()).toBe(true)

        await button(wrapper, 'Done')!.trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.name).toBe('StartPage')
    })

    it('Skip marks the setup done and goes to the start page', async () => {
        const {wrapper, router} = await mountPage()

        await button(wrapper, 'Skip')!.trigger('click')
        await flushPromises()

        expect(apiMock.apiSpacePartialUpdate.mock.calls[0][0].patchedSpace.householdSetupCompleted).toBe(true)
        expect(apiMock.apiHouseholdCreate).not.toHaveBeenCalled()
        expect(router.currentRoute.value.name).toBe('StartPage')
    })
})

describe('HouseholdPage when a request fails', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
        apiMock.apiHouseholdCreate.mockResolvedValue(makeHousehold({id: 9, name: 'Home'}))
        apiMock.apiHouseholdDestroy = vi.fn().mockResolvedValue(undefined)
    })

    it('removes the new household again when it cannot be joined, and stays on the form', async () => {
        apiMock.apiUserSpaceUpdate.mockRejectedValue(new Error('boom'))
        const {wrapper, store} = await mountPage()
        await wrapper.get('input').setValue('Home')

        await button(wrapper, 'CreateAndJoin')!.trigger('click')
        await flushPromises()

        expect(apiMock.apiHouseholdDestroy).toHaveBeenCalledWith({id: 9})
        expect(store.activeUserSpace!.household).toBeNull()
        expect(button(wrapper, 'CreateAndJoin')).toBeTruthy()
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, expect.objectContaining({message: 'boom'}))
        expect(button(wrapper, 'CreateAndJoin')!.classes()).not.toContain('v-btn--loading')
        expect(apiMock.apiSpacePartialUpdate).not.toHaveBeenCalled()
    })

    it('does not mark the setup done when Skip cannot be saved', async () => {
        apiMock.apiSpacePartialUpdate.mockRejectedValue(new Error('boom'))
        const {wrapper, router, store} = await mountPage()

        await button(wrapper, 'Skip')!.trigger('click')
        await flushPromises()

        expect(store.activeSpace.householdSetupCompleted).toBe(false)
        expect(router.currentRoute.value.name).toBe('HouseholdPage')
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, expect.objectContaining({message: 'boom'}))
        expect(button(wrapper, 'Skip')!.classes()).not.toContain('v-btn--loading')
    })

    it('leaves nothing behind when the household cannot be created', async () => {
        const failure = new Error('no create')
        apiMock.apiHouseholdCreate.mockRejectedValue(failure)
        const {wrapper, store} = await mountPage()
        await wrapper.get('input').setValue('Home')

        await button(wrapper, 'CreateAndJoin')!.trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(apiMock.apiUserSpaceUpdate).not.toHaveBeenCalled()
        expect(apiMock.apiHouseholdDestroy).not.toHaveBeenCalled()
        expect(apiMock.apiSpacePartialUpdate).not.toHaveBeenCalled()
        expect(store.activeUserSpace!.household).toBeNull()
        expect(button(wrapper, 'CreateAndJoin')!.classes()).not.toContain('v-btn--loading')
    })

    it('does not start loading, or create anything, when there is no user space', async () => {
        const {wrapper, store} = await mountPage()
        store.userSpaces = []
        await wrapper.get('input').setValue('Home')

        await button(wrapper, 'CreateAndJoin')!.trigger('click')
        await flushPromises()

        expect(apiMock.apiHouseholdCreate).not.toHaveBeenCalled()
        expect(button(wrapper, 'CreateAndJoin')!.classes()).not.toContain('v-btn--loading')
    })

    it('does not offer Create and join for a name that is only spaces', async () => {
        const {wrapper} = await mountPage()

        await wrapper.get('input').setValue('   ')

        expect(button(wrapper, 'CreateAndJoin')!.attributes('disabled')).toBeDefined()
    })
})
