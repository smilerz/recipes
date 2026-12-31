/**
 * Regression + resurrection-guard for DatabaseModelCol's `disabled` prop (C4).
 *
 * The prop and its :disabled binding on the v-card were removed, but
 * HouseholdPage.vue still passes :disabled — so the UserSpace management card
 * stayed clickable even with no household (the state it must block). These tests
 * fail if the prop is dropped again (the card no longer reflects `disabled`).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({ ...(await imp<any>()), ApiApi: class { constructor() { return apiMock } } }))

import DatabaseModelCol from '@/components/display/DatabaseModelCol.vue'

function mountCol(disabled: boolean) {
    setActivePinia(createPinia())
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/list/:model', name: 'ModelListPage', component: { template: '<div/>' } }] })
    return mount(DatabaseModelCol, {
        props: { model: 'UserSpace', disabled } as any,
        global: { plugins: [i18n, router] },
    })
}

describe('DatabaseModelCol — disabled prop (C4)', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('disables the card when disabled=true', () => {
        const wrapper = mountCol(true)
        expect(wrapper.find('.v-card').classes()).toContain('v-card--disabled')
        wrapper.unmount()
    })

    it('leaves the card enabled when disabled=false', () => {
        const wrapper = mountCol(false)
        expect(wrapper.find('.v-card').classes()).not.toContain('v-card--disabled')
        wrapper.unmount()
    })
})

describe('DatabaseModelCol — link to the model list', () => {
    it('links an enabled card to the list of its model', () => {
        const wrapper = mountCol(false)
        expect(wrapper.get('.v-card').attributes('href')).toBe('/list/UserSpace')
        wrapper.unmount()
    })

    it('gives a disabled card no link to follow', () => {
        const wrapper = mountCol(true)
        expect(wrapper.get('.v-card').attributes('href')).toBeUndefined()
        expect(wrapper.find('a').exists()).toBe(false)
        wrapper.unmount()
    })
})

describe('DatabaseModelCol — changing the model', () => {
    it('shows and links the new model when the prop changes', async () => {
        const wrapper = mountCol(false)
        await wrapper.setProps({model: 'Food'} as any)
        expect(wrapper.get('.v-card').attributes('href')).toBe('/list/Food')
        expect(wrapper.text()).toContain('Food')
        wrapper.unmount()
    })
})
