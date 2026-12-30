import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return { useStorage: (_k: string, d: any) => ref(d) }
})
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn().mockResolvedValue(undefined) }), onBeforeRouteLeave: vi.fn(), onBeforeRouteUpdate: vi.fn() }))
vi.mock('@vueuse/router', () => ({ useRouteQuery: () => ({ value: false }) }))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useI18n: () => ({ t: (k: string) => k }),
}))

import AccountSettings from '@/components/settings/AccountSettings.vue'
import { ErrorMessageType, useMessageStore } from '@/stores/MessageStore'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'

function mountSettings() {
    const prePopulate: PiniaPlugin = ({ store }) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = {
                user: { id: 1, displayName: 'Test User' },
                image: null,
            } as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    return mount(AccountSettings, {
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ThankYouNote: { template: '<div/>' },
                UserFileField: { template: '<div/>' },
                MessageListDialog: { template: '<div/>' },
            },
        },
    })
}

describe('AccountSettings', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        ;(apiMock as any).apiUserRetrieve = vi.fn().mockResolvedValue({ id: 1, username: 'test', firstName: '', lastName: '' })
        ;(apiMock as any).apiUserPartialUpdate = vi.fn().mockResolvedValue({ id: 1, username: 'test', firstName: 'New', lastName: '' })
        apiMock.apiUserPreferencePartialUpdate.mockResolvedValue({ user: { id: 1 } })
    })

    // save() fires its own PreparedMessage.UPDATE_SUCCESS AND calls updateUserSettings() with
    // its default (non-silent) argument, which fires the SAME message a second time - a
    // duplicate success toast on every save.
    it('shows only one success toast per save (no duplicate from updateUserSettings)', async () => {
        const wrapper = mountSettings()
        await flushPromises()

        const spy = vi.spyOn(useMessageStore(), 'addPreparedMessage')

        ;(wrapper.vm as any).save()
        await flushPromises()

        expect(spy).toHaveBeenCalledTimes(1)

        wrapper.unmount()
    })

    async function typeName(wrapper: ReturnType<typeof mountSettings>) {
        const fields = wrapper.findAllComponents({name: 'VTextField'})
        await fields[1]!.find('input').setValue('New')
        await fields[2]!.find('input').setValue('Name')
    }

    it('saves the typed name to the user, then the preferences', async () => {
        const wrapper = mountSettings()
        await flushPromises()
        await typeName(wrapper)

        wrapper.findComponent({name: 'SettingsSaveBar'}).vm.$emit('save')
        await flushPromises()

        expect((apiMock as any).apiUserPartialUpdate).toHaveBeenCalledWith({id: 1, patchedUser: expect.objectContaining({firstName: 'New', lastName: 'Name'})})
        expect(apiMock.apiUserPreferencePartialUpdate).toHaveBeenCalled()
        wrapper.unmount()
    })

    it('saves a newly picked avatar without waiting for Save', async () => {
        const wrapper = mountSettings()
        await flushPromises()

        useUserPreferenceStore().userSettings.image = {id: 12, name: 'me.png'} as any
        await flushPromises()

        expect(apiMock.apiUserPreferencePartialUpdate).toHaveBeenCalledWith(expect.objectContaining({
            patchedUserPreference: expect.objectContaining({image: expect.objectContaining({id: 12})}),
        }))
        wrapper.unmount()
    })

    it('reports a failed save and says nothing about success', async () => {
        const failure = new Error('nope')
        ;(apiMock as any).apiUserPartialUpdate = vi.fn().mockRejectedValue(failure)
        const wrapper = mountSettings()
        await flushPromises()
        const success = vi.spyOn(useMessageStore(), 'addPreparedMessage')
        const error = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        wrapper.findComponent({name: 'SettingsSaveBar'}).vm.$emit('save')
        await flushPromises()

        expect(error).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(success).not.toHaveBeenCalled()
        wrapper.unmount()
    })
})
