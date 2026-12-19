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
