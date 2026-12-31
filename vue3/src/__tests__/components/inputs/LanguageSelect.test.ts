/**
 * The language picker: each language is listed with how much of it is translated.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

const {localizations, coverage} = vi.hoisted(() => ({localizations: vi.fn(), coverage: {} as Record<string, {fe: number}>}))
const addError = vi.fn()
vi.mock('@/stores/MessageStore.ts', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError})}))

// src/i18n.ts reads a build-time virtual module; here the coverage is simply given
vi.mock('@/i18n.ts', () => ({
    SUPPORT_LOCALES: ['en', 'de'],
    resolveLocale: (code: string) => code === 'xx' ? null : code,
    localeCoverage: coverage,
    LOCALE_MIN_COVERAGE: 50,
}))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class {
        apiLocalizationList = localizations
    },
}))

import LanguageSelect from '@/components/inputs/LanguageSelect.vue'

function mountSelect(locale = 'en') {
    const i18n = createI18n({legacy: false, locale, messages: {en: {Language: 'Language', translated: 'translated', Help: 'Help'}}, missingWarn: false, fallbackWarn: false})
    return mount(LanguageSelect, {global: {plugins: [i18n]}, attachTo: document.body})
}

async function mountOpened() {
    const w = mountSelect()
    await flushPromises()
    await w.find('.v-field').trigger('mousedown')
    await vi.waitFor(() => expect(document.querySelectorAll('.v-list-item').length).toBeGreaterThan(0))
    return w
}

describe('LanguageSelect', () => {
    beforeEach(() => {
        for (const key of Object.keys(coverage)) delete coverage[key]
        coverage.de = {fe: 62}
        localizations.mockReset().mockResolvedValue([{code: 'en', language: 'English'}, {code: 'de', language: 'German'}])
        addError.mockReset()
    })
    afterEach(() => {
        document.body.innerHTML = ''
        document.cookie = 'django_language=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
        vi.unstubAllGlobals()
    })

    it('lists each language with its translation coverage', async () => {
        const w = await mountOpened()
        const rows = [...document.querySelectorAll('.v-list-item')].map(r => r.textContent ?? '')

        const english = rows.find(r => r.includes('English'))!
        const german = rows.find(r => r.includes('German'))!
        expect(english).toMatch(/100%/)
        expect(german).toMatch(/62%/)
        w.unmount()
    })

    it('colours the coverage green from 80, amber from 50 and red below', async () => {
        coverage.fr = {fe: 80}; coverage.it = {fe: 79}; coverage.nl = {fe: 50}; coverage.pl = {fe: 49}
        localizations.mockResolvedValue(['fr', 'it', 'nl', 'pl'].map(code => ({code, language: code})))
        await mountOpened()

        const colours = [...document.querySelectorAll<HTMLElement>('.v-list-item .v-list-item__append span')].map(s => [s.textContent!.trim(), s.style.color])
        expect(colours).toEqual([
            ['80%', 'rgb(76, 175, 80)'],
            ['79%', 'rgb(251, 140, 0)'],
            ['50%', 'rgb(251, 140, 0)'],
            ['49%', 'rgb(229, 57, 53)'],
        ])
    })

    it('leaves out a language the frontend cannot resolve', async () => {
        localizations.mockResolvedValue([{code: 'xx', language: 'Unknown'}, {code: 'de', language: 'German'}])
        await mountOpened()

        const rows = [...document.querySelectorAll('.v-list-item')].map(r => r.textContent!.trim())
        expect(rows).toEqual(['German62%'])
    })

    it('says how much is translated under a partly translated language, and nothing under English', async () => {
        const german = mountSelect('de')
        await flushPromises()
        expect(german.get('.v-messages').text()).toBe('62% translated')

        const english = mountSelect('en')
        await flushPromises()
        expect(english.text()).not.toContain('translated')
    })

    it('reports a failed fetch of the languages', async () => {
        const failure = new Error('offline')
        localizations.mockRejectedValue(failure)
        mountSelect()
        await flushPromises()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
    })

    it('stores the chosen language in the cookie the server reads', async () => {
        vi.stubGlobal('location', {reload: vi.fn()})
        await mountOpened()

        const german = [...document.querySelectorAll<HTMLElement>('.v-list-item')].find(r => r.textContent!.includes('German'))!
        german.click()
        await flushPromises()

        expect(document.cookie.split('; ')).toContain('django_language=de')
    })
})
