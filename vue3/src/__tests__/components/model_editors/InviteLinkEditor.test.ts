import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeInviteLink} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

const addMessage = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError: vi.fn(), addMessage, addPreparedMessage: vi.fn()}),
}))

import InviteLinkEditor from '@/components/model_editors/InviteLinkEditor.vue'
import {createTestRouter} from '@/__tests__/testRouter'

// a base that only offers a save button: what the editor does when the base asks it to save is what is under test
const EditorBaseStub = defineComponent({emits: ['save'], template: '<div><button class="save" @click="$emit(\'save\')" /><slot /></div>'})

function mountEditor() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(InviteLinkEditor, {
        global: {plugins: [pinia, i18n, createTestRouter()], stubs: {ModelEditorBase: EditorBaseStub}},
    })
}

describe('InviteLinkEditor save', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiGroupList = vi.fn().mockResolvedValue([])
        addMessage.mockReset()
    })

    it('warns when a new invite was meant to be emailed and the email could not be sent', async () => {
        apiMock.apiInviteLinkCreate = vi.fn().mockResolvedValue(makeInviteLink({id: 5, emailSent: false}))
        const wrapper = mountEditor()
        await flushPromises()
        ;(wrapper.vm as any).editingObj.email = 'friend@example.com'

        await wrapper.find('.save').trigger('click')
        await flushPromises()

        expect(apiMock.apiInviteLinkCreate).toHaveBeenCalledTimes(1)
        expect(addMessage).toHaveBeenCalledWith(expect.anything(), 'InviteLinkCreatedEmailFailed', 8000)
    })

    it('does not warn when the email went out', async () => {
        apiMock.apiInviteLinkCreate = vi.fn().mockResolvedValue(makeInviteLink({id: 5, emailSent: true}))
        const wrapper = mountEditor()
        await flushPromises()
        ;(wrapper.vm as any).editingObj.email = 'friend@example.com'

        await wrapper.find('.save').trigger('click')
        await flushPromises()

        expect(addMessage).not.toHaveBeenCalledWith(expect.anything(), 'InviteLinkCreatedEmailFailed', 8000)
    })
})

describe('InviteLinkEditor save without a new email to send', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiGroupList = vi.fn().mockResolvedValue([])
        addMessage.mockReset()
    })

    it.each([['has no address', '', undefined], ['already exists', 'friend@example.com', 8]])('does not warn when the invite %s', async (_name, email, id) => {
        apiMock.apiInviteLinkCreate = vi.fn().mockResolvedValue(makeInviteLink({id: 5, emailSent: false}))
        ;(apiMock as any).apiInviteLinkUpdate = vi.fn().mockResolvedValue(makeInviteLink({id: 8, emailSent: false}))
        const wrapper = mountEditor()
        await flushPromises()
        Object.assign((wrapper.vm as any).editingObj, {email, id})

        await wrapper.find('.save').trigger('click')
        await flushPromises()

        expect(apiMock.apiInviteLinkCreate.mock.calls.length + (apiMock as any).apiInviteLinkUpdate.mock.calls.length).toBe(1)
        expect(addMessage).not.toHaveBeenCalled()
    })
})

describe('InviteLinkEditor default role', () => {
    // the first group of the list was preselected, in whatever order the server sent them
    it('preselects the guest role, the lowest one, for a new link', async () => {
        resetApiMock()
        apiMock.apiGroupList = vi.fn().mockResolvedValue([{id: 3, name: 'admin'}, {id: 2, name: 'user'}, {id: 1, name: 'guest'}])
        const wrapper = mountEditor()
        await flushPromises()

        expect((wrapper.vm as any).editingObj.group.name).toBe('guest')
    })
})
