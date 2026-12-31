/**
 * StateBlock is how a screen says it has nothing to show: loading, empty, error or not found. One look and one place for the wording
 * of the errors, with an optional hint and the way out (a button) in its default slot.
 */
import {describe, expect, it} from 'vitest'
import {h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import StateBlock from '@/components/common/StateBlock.vue'

function mountBlock(props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {NotFound: 'Not found', err_fetching_resource: 'Error fetching'}}, missingWarn: false, fallbackWarn: false})
    return mount(StateBlock, {props: {state: 'empty', ...props} as any, slots: slots as any, global: {plugins: [i18n]}})
}

describe('StateBlock', () => {
    it('shows a spinner while loading, and no message unless given one', () => {
        const w = mountBlock({state: 'loading'})
        expect(w.find('.v-progress-circular').exists()).toBe(true)
        expect(w.text()).toBe('')
    })

    it('shows the message it is given when there is nothing to show', () => {
        const w = mountBlock({state: 'empty', message: 'Your pantry is empty.'})
        expect(w.text()).toContain('Your pantry is empty.')
        expect(w.find('.v-progress-circular').exists()).toBe(false)
    })

    it('says not found, and says the fetch failed for an error, unless given words of its own', () => {
        expect(mountBlock({state: 'notfound'}).text()).toBe('Not found')
        expect(mountBlock({state: 'error'}).text()).toBe('Error fetching')
        expect(mountBlock({state: 'error', message: 'Could not reach the server'}).text()).toBe('Could not reach the server')
    })

    // words alone on a bare page do not read as a state: a not found and an error always have their picture
    it('draws an icon for a not found and an error that are given none', () => {
        expect(mountBlock({state: 'notfound'}).find('.v-icon').exists()).toBe(true)
        expect(mountBlock({state: 'error'}).find('.v-icon').exists()).toBe(true)
    })

    it('adds a hint under the message, an icon above it, and the way out in the slot', () => {
        const w = mountBlock({state: 'empty', message: 'No recipes match', hint: 'Try fewer filters', icon: 'fa-solid fa-utensils'}, {default: () => h('button', {class: 'way-out'}, 'Reset')})
        expect(w.text()).toContain('Try fewer filters')
        expect(w.find('.v-icon').exists()).toBe(true)
        expect(w.get('.way-out').text()).toBe('Reset')
    })

    it('is smaller inline, for a list or a dialog body', () => {
        expect(mountBlock({message: 'x'}).classes()).not.toContain('state-block--inline')
        expect(mountBlock({message: 'x', inline: true}).classes()).toContain('state-block--inline')
        // less room around it, and a smaller spinner
        expect(mountBlock({message: 'x', inline: true}).classes()).toContain('pa-3')
        expect(mountBlock({message: 'x', inline: true}).classes()).not.toContain('pa-8')
        expect(mountBlock({message: 'x'}).classes()).toContain('pa-8')
        expect(mountBlock({state: 'loading', inline: true}).findComponent({name: 'VProgressCircular'}).props('size')).toBe(24)
        expect(mountBlock({state: 'loading'}).findComponent({name: 'VProgressCircular'}).props('size')).toBe('default')
    })

    it('hands attributes such as data-test to its root', () => {
        const w = mount(StateBlock, {props: {state: 'empty', message: 'x'}, attrs: {'data-test': 'pantry-empty'}, global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}})]}})
        expect(w.attributes('data-test')).toBe('pantry-empty')
        // on the block itself, not on a wrapper around it
        expect(w.classes()).toContain('state-block')
        expect(w.element.firstElementChild!.textContent).toBe('x')
    })
})
