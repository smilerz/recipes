/** Help on request: a help button that opens a short note and closes it again; nothing is shown until it is asked for. */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import PrepHelp from '@/components/display/PrepHelp.vue'

function mountHelp(help = 'Help') {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Help: help, PrepHelp: 'Prep is a recipe you make yourself.'}}, missingWarn: false, fallbackWarn: false})
    return mount(PrepHelp, {global: {plugins: [i18n]}})
}

describe('PrepHelp', () => {
    it('shows only the button at first', () => {
        const wrapper = mountHelp()

        expect(wrapper.find('[data-test="prep-help"]').exists()).toBe(true)
        expect(wrapper.find('[data-test="prep-help-text"]').exists()).toBe(false)
    })

    it('opens the note when the button is pressed, and closes it when pressed again', async () => {
        const wrapper = mountHelp()

        await wrapper.find('[data-test="prep-help"]').trigger('click')
        expect(wrapper.find('[data-test="prep-help-text"]').text()).toContain('Prep is a recipe you make yourself.')
        expect(wrapper.find('[data-test="prep-help"]').attributes('aria-expanded')).toBe('true')

        await wrapper.find('[data-test="prep-help"]').trigger('click')
        expect(wrapper.find('[data-test="prep-help-text"]').exists()).toBe(false)
    })

    it('closes the note from the note\'s own close button', async () => {
        const wrapper = mountHelp()
        const button = wrapper.find('[data-test="prep-help"]')
        await button.trigger('click')

        await wrapper.find('[data-test="prep-help-text"] .v-alert__close button').trigger('click')

        expect(wrapper.find('[data-test="prep-help-text"]').exists()).toBe(false)
        expect(button.attributes('aria-expanded')).toBe('false')
    })

    it('labels the button for a screen reader', () => {
        expect(mountHelp().find('[data-test="prep-help"]').attributes('aria-label')).toBe('Help')

        const translated = mountHelp('Hilfe').find('[data-test="prep-help"]')
        expect(translated.attributes('aria-label')).toBe('Hilfe')
        expect(translated.attributes('title')).toBe('Hilfe')
        expect(translated.attributes('aria-expanded')).toBe('false')
    })
})
