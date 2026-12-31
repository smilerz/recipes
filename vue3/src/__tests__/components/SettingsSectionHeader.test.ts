/**
 * SettingsSectionHeader is the heading of one settings page (under the Settings page's own header): the section's title, a divider, and a slot
 * for what belongs beside the title (a help button). Every settings page has the same one, so none can differ in size or spacing.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'

describe('SettingsSectionHeader', () => {
    it('shows the title and a divider', () => {
        const w = mount(SettingsSectionHeader, {props: {title: 'Profile'}})

        expect(w.get('[data-test="section-title"]').text()).toBe('Profile')
        expect(w.find('.v-divider').exists()).toBe(true)
    })

    it('has the same heading size for every page', () => {
        const w = mount(SettingsSectionHeader, {props: {title: 'Profile'}})

        expect(w.get('[data-test="section-title"]').classes()).toContain('text-title-large')
    })

    it('has room beside the title for the actions of the page', () => {
        const w = mount(SettingsSectionHeader, {props: {title: 'API'}, slots: {actions: '<button class="help">?</button>'}})

        expect(w.get('.help').text()).toBe('?')
    })
})

describe('SettingsSectionHeader heading', () => {
    it('is a second level heading that follows the title it is given, with the actions beside it', async () => {
        const w = mount(SettingsSectionHeader, {props: {title: 'API'}, slots: {actions: '<button class="help">?</button>'}})

        await w.setProps({title: 'Profile'})

        const heading = w.get('h2')
        expect(heading.text()).toBe('Profile')
        expect(w.get('.help').element.parentElement).toBe(heading.element.parentElement)
    })
})
