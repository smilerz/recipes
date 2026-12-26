/**
 * toVuetifyLocale turns a Django language code into the key of a Vuetify locale pack, and falls back to English for a language
 * Vuetify has no pack for. Regression coverage written after the code, not test-first.
 */
import {describe, expect, it} from 'vitest'
import {toVuetifyLocale} from '@/vuetify'

describe('toVuetifyLocale', () => {
    it.each(['en', 'de', 'fr', 'es'])('keeps %s, which Vuetify has a pack for', (code) => {
        expect(toVuetifyLocale(code)).toBe(code)
    })

    it('ignores the case of the Django code', () => {
        expect(toVuetifyLocale('DE')).toBe('de')
        expect(toVuetifyLocale('Fr')).toBe('fr')
    })

    it.each([
        ['nb', 'no'],
        ['nb-no', 'no'],
        ['pt-br', 'pt'],
        ['zh-hans', 'zhHans'],
        ['zh-hant', 'zhHant'],
        ['sr-cyrl', 'srCyrl'],
        ['sr-latn', 'srLatn'],
    ])('maps the Django code %s to the Vuetify key %s', (django, vuetify) => {
        expect(toVuetifyLocale(django)).toBe(vuetify)
    })

    it('maps a Django code however it is capitalised', () => {
        expect(toVuetifyLocale('PT-BR')).toBe('pt')
        expect(toVuetifyLocale('zh-Hans')).toBe('zhHans')
    })

    it('falls back to English for a language Vuetify has no pack for', () => {
        expect(toVuetifyLocale('xx')).toBe('en')
        expect(toVuetifyLocale('')).toBe('en')
    })
})
