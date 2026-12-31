/**
 * ModelListToolbar tests focused on mobile touch-target sizing.
 *
 * UX review Critical #5: mobile toolbar buttons rendered at 24px, failing
 * the WCAG 2.5.5 AAA 44×44 minimum recommendation and making buttons hard
 * to hit on a 390-wide phone. The fix bumps button size to `large` (44px)
 * and drops `density="compact"` on the mobile carousel action buttons.
 */
import {describe, it, expect, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {ref} from 'vue'

// Mock useDisplay to force mobile vs desktop mode. Must be a real Vue ref
// so the template auto-unwrap works; a plain {value} object stays truthy
// on the `!mobile` check because Vue doesn't auto-unwrap arbitrary objects.
const mobileRef = ref(true)
vi.mock('vuetify', async (importOriginal) => {
    const orig = await importOriginal<any>()
    return {
        ...orig,
        useDisplay: () => ({mobile: mobileRef}),
    }
})

import ModelListToolbar from '@/components/model_list/ListToolbar.vue'

function mountToolbar(props: Record<string, any> = {}) {
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {Filters: 'Filters', Select: 'Select', Reset: 'Reset', Settings: 'Settings', Search: 'Search', sort_by: 'Sort by', Actions: 'Actions'}},
        missingWarn: false, fallbackWarn: false,
    })
    return mount(ModelListToolbar, {
        props: {
            hasFilters: true,
            hasMultiSelect: true,
            sortOptions: [{key: 'name', labelKey: 'Name'}],
            ...props,
        },
        global: {plugins: [i18n]},
    })
}

describe('ModelListToolbar — mobile touch targets', () => {
    it('mobile action buttons use size=large (WCAG 44px target)', async () => {
        mobileRef.value = true
        const wrapper = mountToolbar()
        const carousel = wrapper.find('.model-list-toolbar-carousel')
        expect(carousel.exists()).toBe(true)
        const buttons = carousel.findAll('.v-btn')
        expect(buttons.length).toBeGreaterThan(0)
        for (const btn of buttons) {
            expect(btn.classes()).toContain('v-btn--size-large')
        }
    })

    it('mobile action buttons do NOT use density=compact (which shrinks below 44px)', async () => {
        mobileRef.value = true
        const wrapper = mountToolbar()
        const carousel = wrapper.find('.model-list-toolbar-carousel')
        const buttons = carousel.findAll('.v-btn')
        for (const btn of buttons) {
            expect(btn.classes()).not.toContain('v-btn--density-compact')
        }
    })

    it('desktop layout retains size=small action buttons', async () => {
        mobileRef.value = false
        const wrapper = mountToolbar()
        expect(wrapper.find('.model-list-toolbar-carousel').exists()).toBe(false)
        const iconButtons = wrapper.findAll('.v-btn--size-small')
        expect(iconButtons.length).toBeGreaterThan(0)
    })
})

// size classes say nothing about whether the large buttons do anything
describe('ModelListToolbar — the large mobile buttons work', () => {
    it('has Filters, Select, sort and Settings, and each plain button reports once', async () => {
        mobileRef.value = true
        const wrapper = mountToolbar()
        const buttons = wrapper.findAll('.model-list-toolbar-carousel .v-btn')

        expect(buttons.map(b => b.text().replace(/\d+$/, ''))).toEqual(['Filters', 'Select', 'Name', 'Settings'])
        for (const i of [0, 1, 3]) await buttons[i].trigger('click')

        expect(wrapper.emitted('open-filters')).toHaveLength(1)
        expect(wrapper.emitted('toggle-select')).toHaveLength(1)
        expect(wrapper.emitted('open-settings')).toHaveLength(1)
        wrapper.unmount()
    })
})
