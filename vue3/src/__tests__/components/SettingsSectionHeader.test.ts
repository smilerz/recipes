/**
 * SettingsSectionHeader is the heading of one settings page (under the Settings page's own header): the section's title, a divider, and a slot
 * for what belongs beside the title (a help button). Every settings page has the same one, so none can differ in size or spacing.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'

describe('SettingsSectionHeader', () => {
    it('is a second level heading of one size over a divider, follows the title it is given and has the actions beside it', async () => {
        const w = mount(SettingsSectionHeader, {props: {title: 'API'}, slots: {actions: '<button class="help">?</button>'}})

        await w.setProps({title: 'Profile'})

        const heading = w.get('h2')
        expect(heading.text()).toBe('Profile')
        expect(w.get('[data-test="section-title"]').element).toBe(heading.element)
        expect(heading.classes()).toContain('text-title-large')
        expect(w.find('.v-divider').exists()).toBe(true)
        expect(w.get('.help').text()).toBe('?')
        expect(w.get('.help').element.parentElement).toBe(heading.element.parentElement)
    })
})
