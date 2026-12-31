/**
 * Picks what an API token may do, from the scopes the server defines, each with what it means. The token stores them as one
 * space-separated string.
 */
import {describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import en from '@/locales/en.json'
import AccessTokenScopeSelect from '@/components/inputs/AccessTokenScopeSelect.vue'

function mountSelect(modelValue: string) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false})
    return mount(AccessTokenScopeSelect, {props: {modelValue}, global: {plugins: [i18n]}})
}

describe('AccessTokenScopeSelect', () => {
    it('shows the chosen scopes by name', () => {
        const w = mountSelect('read write')

        expect(w.text()).toContain('Read')
        expect(w.text()).toContain('Write')
    })

    it('offers all four scopes, each with what it allows', () => {
        const w = mountSelect('read')
        const items = (w.findComponent({name: 'VSelect'}).props('items') as any[])

        expect(items.map(i => i.value)).toEqual(['read', 'write', 'bookmarklet', 'mealplan'])
        for (const item of items) expect(item.subtitle).toBeTruthy()
    })

    it('shows what each scope allows in the open list', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false})
        const w = mount(AccessTokenScopeSelect, {props: {modelValue: 'read'}, global: {plugins: [i18n]}, attachTo: document.body})

        await w.find('.v-field').trigger('mousedown')
        await vi.waitFor(() => expect(document.querySelectorAll('.v-list-item-subtitle').length).toBeGreaterThan(0))

        const shown = document.body.textContent ?? ''
        expect(shown).toContain(en.TokenScopeMealplanHelp)
        expect(shown).toContain(en.TokenScopeBookmarkletHelp)
        w.unmount()
    })

    it('keeps a scope it has no definition for, so editing a token does not drop it', () => {
        const w = mountSelect('read write app')

        const items = (w.findComponent({name: 'VSelect'}).props('items') as any[])
        expect(items.map(i => i.value)).toContain('app')
    })

    it('stores the choice as one space-separated string', async () => {
        const w = mountSelect('read')

        await w.findComponent({name: 'VSelect'}).vm.$emit('update:modelValue', ['read', 'write'])

        expect(w.emitted('update:modelValue')).toEqual([['read write']])
    })
})

describe('AccessTokenScopeSelect names and descriptions', () => {
    it('gives each scope its own name and its own description', () => {
        const items = mountSelect('').findComponent({name: 'VSelect'}).props('items') as any[]
        expect(items).toEqual([
            {value: 'read', title: en.TokenScopeRead, subtitle: en.TokenScopeReadHelp},
            {value: 'write', title: en.TokenScopeWrite, subtitle: en.TokenScopeWriteHelp},
            {value: 'bookmarklet', title: en.TokenScopeBookmarklet, subtitle: en.TokenScopeBookmarkletHelp},
            {value: 'mealplan', title: en.TokenScopeMealplan, subtitle: en.TokenScopeMealplanHelp},
        ])
    })
})
