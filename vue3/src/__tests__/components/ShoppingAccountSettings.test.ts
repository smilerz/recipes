/**
 * The settings of the account that belong to the shopping list (how often it syncs, the hours a postponed item waits, the days a bought item
 * stays, the hand) are changed from the shopping page's own settings, and saved when the person stops changing them.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {nextTick, ref} from 'vue'

vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)})}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class {}}))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

import {makeUserPreference} from '@/__tests__/factories'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import ShoppingAccountSettings from '@/components/display/ShoppingAccountSettings.vue'
import {ApiApi} from '@/openapi'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

function mountSettings() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useUserPreferenceStore(pinia)
    store.userSettings = makeUserPreference({shoppingAutoSync: 30, defaultDelay: 4, shoppingRecentDays: 2, leftHanded: false}) as any
    store.serverSettings = {shoppingMinAutosyncInterval: 5} as any
    const save = vi.spyOn(store, 'updateUserSettings').mockResolvedValue(undefined as any)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(ShoppingAccountSettings, {attachTo: document.body, global: {plugins: [pinia, i18n]}})
    return {wrapper, store, save}
}

describe('ShoppingAccountSettings', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.useFakeTimers()
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    it('has the sync interval, the delay, the recent days and the hand', () => {
        const {wrapper} = mountSettings()

        for (const field of ['auto-sync', 'default-delay', 'recent-days', 'left-handed']) {
            expect(wrapper.find(`[data-test="setting-${field}"]`).exists(), field).toBe(true)
        }
        const label = (field: string) => wrapper.get(`[data-test="setting-${field}"] label`).text()
        expect(label('auto-sync')).toBe('shopping_auto_sync')
        expect(label('default-delay')).toBe('default_delay')
        expect(label('recent-days')).toBe('shopping_recent_days')
        expect(label('left-handed')).toBe('left_handed')
        wrapper.unmount()
    })

    it('shows what is set now', () => {
        const {wrapper} = mountSettings()

        expect((wrapper.get('[data-test="setting-auto-sync"] input').element as HTMLInputElement).value).toBe('30')
        expect((wrapper.get('[data-test="setting-default-delay"] input').element as HTMLInputElement).value).toBe('4')
        expect((wrapper.get('[data-test="setting-recent-days"] input').element as HTMLInputElement).value).toBe('2')
        expect((wrapper.get('[data-test="setting-left-handed"] input').element as HTMLInputElement).checked).toBe(false)
        wrapper.unmount()
    })

    it('saves quietly once a setting has changed and stopped changing, in one request', async () => {
        const {wrapper, store, save} = mountSettings()

        store.userSettings.defaultDelay = 5
        await nextTick()
        store.userSettings.defaultDelay = 6
        await nextTick()
        expect(save).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(1500)
        expect(save).toHaveBeenCalledTimes(1)
        expect(save).toHaveBeenCalledWith(true)
        wrapper.unmount()
    })

    it('saves when the hand is switched', async () => {
        const {wrapper, store, save} = mountSettings()

        store.userSettings.leftHanded = true
        await nextTick()
        await vi.advanceTimersByTimeAsync(1500)

        expect(save).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })

    // (a save replaces the settings with what the server answered: that is not a change to save again, or it would save for ever)
    it('does not save when the settings are replaced by equal ones', async () => {
        const {wrapper, store, save} = mountSettings()

        store.userSettings = makeUserPreference({shoppingAutoSync: 30, defaultDelay: 4, shoppingRecentDays: 2, leftHanded: false}) as any
        await nextTick()
        await vi.advanceTimersByTimeAsync(1500)

        expect(save).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('does not save a setting it did not change', async () => {
        const {wrapper, store, save} = mountSettings()

        store.userSettings.theme = 'DARK' as any
        await nextTick()
        await vi.advanceTimersByTimeAsync(1500)

        expect(save).not.toHaveBeenCalled()
        wrapper.unmount()
    })
})

// the server refuses intervals below its minimum (5 here), so the field does not offer them; 0 means off and stays allowed
describe('ShoppingAccountSettings minimum sync interval', () => {
    async function type(wrapper: ReturnType<typeof mountSettings>['wrapper'], value: string) {
        const input = wrapper.get('[data-test="setting-auto-sync"] input')
        await input.trigger('focus')
        await input.setValue(value)
        await input.trigger('blur')
        await nextTick()
    }

    it('raises a typed interval below the server minimum to the minimum', async () => {
        const {wrapper, store} = mountSettings()

        await type(wrapper, '2')

        expect(store.userSettings.shoppingAutoSync).toBe(5)
        wrapper.unmount()
    })

    it('leaves sync off when it is off, and Disable turns it off', async () => {
        const {wrapper, store} = mountSettings()

        await wrapper.get('[data-test="setting-auto-sync"] button[title="Disable"]').trigger('click')
        expect(store.userSettings.shoppingAutoSync).toBe(0)

        await type(wrapper, '0')
        expect(store.userSettings.shoppingAutoSync).toBe(0)
        wrapper.unmount()
    })
})

describe('ShoppingAccountSettings when saving fails', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => {
        vi.useRealTimers()
        delete (ApiApi.prototype as any).apiUserPreferencePartialUpdate
    })

    it('reports the error, keeps what was set, and saves again on the next change', async () => {
        const failure = new Error('boom')
        const update = vi.fn().mockRejectedValue(failure)
        ;(ApiApi.prototype as any).apiUserPreferencePartialUpdate = update
        const {wrapper, store, save} = mountSettings()
        save.mockRestore()
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        store.userSettings.defaultDelay = 7
        await nextTick()
        await vi.advanceTimersByTimeAsync(1500)

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(store.userSettings.defaultDelay).toBe(7)

        store.userSettings.defaultDelay = 8
        await nextTick()
        await vi.advanceTimersByTimeAsync(1500)

        expect(update).toHaveBeenCalledTimes(2)
        expect(update.mock.calls[1][0].patchedUserPreference.defaultDelay).toBe(8)
        wrapper.unmount()
    })
})
