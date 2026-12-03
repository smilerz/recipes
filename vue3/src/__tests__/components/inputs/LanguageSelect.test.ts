/**
 * The language picker: each language is listed with how much of it is translated.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

// src/i18n.ts reads a build-time virtual module; here the coverage is simply given
vi.mock('@/i18n.ts', () => ({
    SUPPORT_LOCALES: ['en', 'de'],
    resolveLocale: (code: string) => code,
    localeCoverage: {de: {fe: 62}},
    LOCALE_MIN_COVERAGE: 50,
}))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class {
        apiLocalizationList = () => Promise.resolve([{code: 'en', language: 'English'}, {code: 'de', language: 'German'}])
    },
}))

import LanguageSelect from '@/components/inputs/LanguageSelect.vue'

async function mountOpened() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Language: 'Language', translated: 'translated', Help: 'Help'}}, missingWarn: false, fallbackWarn: false})
    const w = mount(LanguageSelect, {global: {plugins: [i18n]}, attachTo: document.body})
    await flushPromises()
    await w.find('.v-field').trigger('mousedown')
    await vi.waitFor(() => expect(document.querySelectorAll('.v-list-item').length).toBeGreaterThan(0))
    return w
}

describe('LanguageSelect', () => {
    afterEach(() => { document.body.innerHTML = '' })

    it('lists each language with its translation coverage', async () => {
        const w = await mountOpened()
        const rows = [...document.querySelectorAll('.v-list-item')].map(r => r.textContent ?? '')

        const english = rows.find(r => r.includes('English'))!
        const german = rows.find(r => r.includes('German'))!
        expect(english).toMatch(/100%/)
        expect(german).toMatch(/62%/)
        w.unmount()
    })
})
