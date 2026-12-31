/**
 * A menu closes on an outside click and that click stops there. Vuetify lets it through unless the menu has a scrim, so every menu has an
 * invisible one by default; the dropdowns of a field keep none, since their own field is outside the menu and must stay clickable.
 */
import {afterEach, describe, expect, it} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {h} from 'vue'
import {VAutocomplete, VCombobox, VList, VListItem, VMenu, VSelect} from 'vuetify/components'
import {vuetifyOptions} from '@/vuetify'

describe('Vuetify defaults for menus', () => {
    const defaults = vuetifyOptions.defaults as Record<string, any>

    it('gives every menu an invisible scrim', () => {
        expect(defaults.VMenu.scrim).toBe('transparent')
    })

    it.each(['VSelect', 'VAutocomplete', 'VCombobox'])('keeps %s dropdowns free of a scrim, so the field stays clickable while open', (name) => {
        expect(defaults[name].menuProps.scrim).toBe(false)
    })
})

// jsdom does not hit-test, so what an outside click lands on is checked by what lies over the page: a scrim or nothing
describe('the menus as they open', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    const scrim = () => document.body.querySelector<HTMLElement>('.v-overlay--active .v-overlay__scrim')

    afterEach(() => {
        wrapper?.unmount()
        wrapper = undefined
        document.body.innerHTML = ''
    })

    it('puts a see-through scrim under a menu, and a click on it closes the menu', async () => {
        // the scrim is the clicked element only without the test stand-in for transitions
        wrapper = mount(VMenu, {attachTo: document.body, global: {stubs: {transition: false}}, props: {modelValue: true}, slots: {default: () => h(VList, () => h(VListItem, {title: 'item'}))}})
        await flushPromises()

        expect(scrim()).not.toBeNull()
        expect(scrim()!.classList).toContain('bg-transparent')
        // Vuetify closes on a press and release outside the content, which it handles a moment later
        scrim()!.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}))
        scrim()!.click()
        await new Promise(resolve => setTimeout(resolve, 0))
        await flushPromises()

        expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    })

    it.each([['VSelect', VSelect], ['VAutocomplete', VAutocomplete], ['VCombobox', VCombobox]] as const)('opens the %s dropdown with no scrim over the field', async (_name, field) => {
        wrapper = mount(field as typeof VSelect, {attachTo: document.body, props: {items: ['a', 'b'], menu: true}})
        await flushPromises()

        expect(document.body.querySelector('.v-overlay--active .v-list-item')).not.toBeNull()
        expect(scrim()).toBeNull()
    })
})
