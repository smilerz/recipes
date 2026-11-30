/**
 * The app's dismissable help box: its head is always the info icon, with the title beside it when there is one.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
// the preference store reads the route query when it is created, which needs a router that this component test does not have
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue)}
})

import {createTestRouter} from '@/__tests__/testRouter'
import ClosableHelpAlert from '@/components/display/ClosableHelpAlert.vue'

describe('ClosableHelpAlert', () => {
    let wrappers: ReturnType<typeof mount>[] = []

    beforeEach(() => {
        wrappers = []
    })

    afterEach(() => wrappers.forEach(w => w.unmount()))

    function mountAlert(props: {text: string, title?: string}) {
        const pinia = createPinia()
        pinia.use(({store}) => {
            if (store.$id === 'user_preference_store') store.deviceSettings.general_closedHelpAlerts = []
        })
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(ClosableHelpAlert, {attachTo: document.body, props, global: {plugins: [pinia, i18n, createTestRouter()]}})
        wrappers.push(wrapper)
        return wrapper
    }

    it('shows the info icon head even when there is no title', () => {
        const wrapper = mountAlert({text: 'Some help'})

        expect(wrapper.find('[data-test="help-alert-head"]').exists()).toBe(true)
        expect(wrapper.find('[data-test="help-alert-head"] .v-icon').exists()).toBe(true)
        expect(wrapper.find('[data-test="help-alert-title"]').exists()).toBe(false)
        expect(wrapper.text()).toContain('Some help')
    })

    it('puts the title beside the icon when there is one', () => {
        const wrapper = mountAlert({text: 'Some help', title: 'Household'})

        expect(wrapper.find('[data-test="help-alert-head"] .v-icon').exists()).toBe(true)
        expect(wrapper.find('[data-test="help-alert-title"]').text()).toBe('Household')
    })
})
