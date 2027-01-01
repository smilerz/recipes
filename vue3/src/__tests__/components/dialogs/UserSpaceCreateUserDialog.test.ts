/**
 * UserSpaceCreateUserDialog: an admin creates a user with a username and password, without an invite.
 * The server owns the password rules; the dialog sends what was typed and reports the server's answer.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {VSelect, VTextField} from 'vuetify/components'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_key: string, defaultValue: any) => ({value: defaultValue})}))

const {addMessageMock, addErrorMock} = vi.hoisted(() => ({addMessageMock: vi.fn(), addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addMessage: addMessageMock, addError: addErrorMock})}))

import UserSpaceCreateUserDialog from '@/components/dialogs/UserSpaceCreateUserDialog.vue'

function mountDialog() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(UserSpaceCreateUserDialog, {
        attachTo: document.body,
        props: {modelValue: true},
        global: {
            plugins: [pinia, i18n],
            stubs: {VClosableCardTitle: {template: '<div class="title-stub" />'}},
        },
    })
}

async function type(selector: string, value: string) {
    const input = document.querySelector(`${selector} input`) as HTMLInputElement
    input.value = value
    input.dispatchEvent(new Event('input'))
    await flushPromises()
}

const submit = () => document.querySelector('[data-test="create-user-submit"]') as HTMLButtonElement

describe('UserSpaceCreateUserDialog', () => {
    beforeEach(() => {
        resetApiMock()
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        document.body.innerHTML = ''
    })

    it('cannot be submitted until a username and a password are entered', async () => {
        mountDialog()
        await flushPromises()
        expect(submit().disabled).toBe(true)

        await type('[data-test="create-user-username"]', 'newcook')
        expect(submit().disabled).toBe(true)

        await type('[data-test="create-user-password"]', 'Tr0ub4dor-and-3-horses')
        expect(submit().disabled).toBe(false)
    })

    it('sends the typed username and password with the default group, and no empty email', async () => {
        apiMock.apiUserSpaceCreateUserCreate.mockResolvedValue({id: 9})
        mountDialog()
        await type('[data-test="create-user-username"]', 'newcook')
        await type('[data-test="create-user-password"]', 'Tr0ub4dor-and-3-horses')

        submit().click()
        await flushPromises()

        expect(apiMock.apiUserSpaceCreateUserCreate).toHaveBeenCalledTimes(1)
        expect(apiMock.apiUserSpaceCreateUserCreate.mock.calls[0][0]).toEqual({
            userSpaceCreateUser: {username: 'newcook', password: 'Tr0ub4dor-and-3-horses', group: 'user'},
        })
    })

    it('tells the list a user was created and closes', async () => {
        apiMock.apiUserSpaceCreateUserCreate.mockResolvedValue({id: 9})
        const wrapper = mountDialog()
        await type('[data-test="create-user-username"]', 'newcook')
        await type('[data-test="create-user-password"]', 'Tr0ub4dor-and-3-horses')

        submit().click()
        await flushPromises()

        expect(wrapper.emitted('created')).toHaveLength(1)
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(addMessageMock).toHaveBeenCalled()
    })

    it("keeps the dialog open and reports the server's error when the password is refused", async () => {
        const failure = new Error('weak password')
        apiMock.apiUserSpaceCreateUserCreate.mockRejectedValue(failure)
        const wrapper = mountDialog()
        await type('[data-test="create-user-username"]', 'newcook')
        await type('[data-test="create-user-password"]', 'password')

        submit().click()
        await flushPromises()

        expect(addErrorMock).toHaveBeenCalledWith(expect.anything(), failure)
        expect(wrapper.emitted('created')).toBeUndefined()
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
        expect(submit().disabled).toBe(false)
    })
})

describe('UserSpaceCreateUserDialog: email, group and what is kept', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiUserSpaceCreateUserCreate.mockResolvedValue({id: 9})
        document.body.innerHTML = ''
    })

    const fill = async () => {
        await type('[data-test="create-user-username"]', '  newcook ')
        await type('[data-test="create-user-password"]', 'Tr0ub4dor-and-3-horses')
    }
    const sent = () => apiMock.apiUserSpaceCreateUserCreate.mock.calls[0]![0].userSpaceCreateUser
    const valueOf = (field: string) => (document.querySelector(`[data-test="create-user-${field}"] input`) as HTMLInputElement).value

    // an email field in a browser strips the spaces itself, so the value is handed to the field's model to see the dialog's own trim
    const typeEmail = async (wrapper: ReturnType<typeof mountDialog>, value: string) => {
        wrapper.findAllComponents(VTextField).find(f => f.props('label') === 'Email')!.vm.$emit('update:modelValue', value)
        await flushPromises()
    }

    // a browser submits a form of several fields on Enter only through a submit button inside it; jsdom does not press Enter for a user,
    // so the button that Enter presses is what is checked
    it('is submitted by Enter in a field: the form has a submit button of its own', async () => {
        mountDialog()
        await flushPromises()
        await fill()
        const form = document.querySelector('[data-test="create-user-username"]')!.closest('form')!

        form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
        await flushPromises()

        expect(apiMock.apiUserSpaceCreateUserCreate).toHaveBeenCalledTimes(1)
    })

    it('sends the username and the email without the spaces around them', async () => {
        const wrapper = mountDialog()
        await flushPromises()
        await fill()
        await typeEmail(wrapper, '  cook@example.org ')

        submit().click()
        await flushPromises()

        expect([sent().username, sent().email]).toEqual(['newcook', 'cook@example.org'])
    })

    it('leaves out an email of only spaces', async () => {
        const wrapper = mountDialog()
        await flushPromises()
        await fill()
        await typeEmail(wrapper, '   ')

        submit().click()
        await flushPromises()

        expect(sent()).not.toHaveProperty('email')
    })

    it('offers guest, user and admin, and sends the group that was chosen', async () => {
        const wrapper = mountDialog()
        await flushPromises()
        await fill()
        const select = wrapper.findComponent(VSelect)
        expect(select.props('items')).toEqual([{title: 'Guest', value: 'guest'}, {title: 'User', value: 'user'}, {title: 'Admin', value: 'admin'}])

        select.vm.$emit('update:modelValue', 'admin')
        await flushPromises()
        submit().click()
        await flushPromises()

        expect(sent().group).toBe('admin')
    })

    it('empties the password and the other fields when it is closed', async () => {
        const wrapper = mountDialog()
        await flushPromises()
        await fill()
        await type('[data-test="create-user-email"]', 'cook@example.org')
        wrapper.findComponent(VSelect).vm.$emit('update:modelValue', 'admin')

        await wrapper.setProps({modelValue: false})
        await flushPromises()
        await wrapper.setProps({modelValue: true})
        await flushPromises()

        expect([valueOf('password'), valueOf('username'), valueOf('email')]).toEqual(['', '', ''])
        expect(wrapper.findComponent(VSelect).props('modelValue')).toBe('user')
    })
})
