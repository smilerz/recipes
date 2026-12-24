/**
 * A menu closes on an outside click and that click stops there. Vuetify lets it through unless the menu has a scrim, so every menu has an
 * invisible one by default; the dropdowns of a field keep none, since their own field is outside the menu and must stay clickable.
 */
import {describe, expect, it} from 'vitest'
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
