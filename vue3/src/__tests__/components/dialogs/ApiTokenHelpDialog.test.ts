/**
 * The help behind the API settings: how to authenticate, what each scope allows, and how a token is rotated. It is a button
 * next to the page heading that opens a dialog, so the page itself stays short.
 */
import {afterEach, describe, expect, it} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import en from '@/locales/en.json'
import ApiTokenHelpDialog from '@/components/dialogs/ApiTokenHelpDialog.vue'

function mountHelp() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false})
    return mount(ApiTokenHelpDialog, {global: {plugins: [i18n]}, attachTo: document.body})
}

describe('ApiTokenHelpDialog', () => {
    afterEach(() => { document.body.innerHTML = '' })

    it('is only a help button until it is pressed', () => {
        const w = mountHelp()

        expect(w.find('[data-test="api-help"]').exists()).toBe(true)
        expect(document.body.textContent).not.toContain(en.TokenScopeMealplanHelp)
        w.unmount()
    })

    it('has an accessible name', () => {
        const w = mountHelp()

        expect(w.find('[data-test="api-help"]').attributes('aria-label')).toBe(en.Help)
        w.unmount()
    })

    it('explains how to send a token', async () => {
        const w = mountHelp()

        await w.find('[data-test="api-help"]').trigger('click')
        await flushPromises()

        expect(document.body.textContent).toContain('Authorization: Bearer TOKEN')
        // the bare header first, then a whole request that carries it
        expect([...document.querySelectorAll('pre code')].map(c => c.textContent)).toEqual([
            'Authorization: Bearer TOKEN',
            "curl -X GET http://your.domain.com/api/recipe/ -H 'Authorization: Bearer TOKEN'",
        ])
        w.unmount()
    })

    it('defines all four scopes, the meal plan one included', async () => {
        const w = mountHelp()

        await w.find('[data-test="api-help"]').trigger('click')
        await flushPromises()
        const shown = document.body.textContent ?? ''

        for (const key of ['TokenScopeRead', 'TokenScopeWrite', 'TokenScopeBookmarklet', 'TokenScopeMealplan'] as const) {
            expect(shown).toContain(en[key])
            expect(shown).toContain(en[`${key}Help` as keyof typeof en])
        }
        // each scope sits in one row with its own explanation, not with another's
        const rows = [...document.querySelectorAll('.v-list-item')].map(row => [
            row.querySelector('.v-list-item-title')!.textContent!.trim(),
            row.querySelector('.text-wrap')!.textContent!.trim(),
        ])
        expect(rows).toEqual([
            [en.TokenScopeRead, en.TokenScopeReadHelp],
            [en.TokenScopeWrite, en.TokenScopeWriteHelp],
            [en.TokenScopeBookmarklet, en.TokenScopeBookmarkletHelp],
            [en.TokenScopeMealplan, en.TokenScopeMealplanHelp],
        ])
        w.unmount()
    })

    it('explains how rotating a token works', async () => {
        const w = mountHelp()

        await w.find('[data-test="api-help"]').trigger('click')
        await flushPromises()

        expect(document.body.textContent).toContain(en.TokenRotateHelp)
        // it follows the list of scopes, as its own paragraph
        const afterScopes = document.querySelector('.v-list')!.nextElementSibling!
        expect([afterScopes.tagName, afterScopes.textContent]).toEqual(['P', en.TokenRotateHelp])
        w.unmount()
    })
})
