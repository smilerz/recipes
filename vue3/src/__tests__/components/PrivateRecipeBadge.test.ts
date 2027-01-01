/**
 * The badge that says a recipe is private and, when it is shared, with whom. Its `users` prop is an array of users.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia} from 'pinia'
import {createTestRouter} from '@/__tests__/testRouter'
import PrivateRecipeBadge from '@/components/display/PrivateRecipeBadge.vue'

describe('PrivateRecipeBadge', () => {
    afterEach(() => vi.restoreAllMocks())

    function mountBadge(props: Record<string, any> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Private_Recipe: 'Private recipe'}}, missingWarn: false, fallbackWarn: false})
        return mount(PrivateRecipeBadge, {props, global: {plugins: [createPinia(), i18n, createTestRouter()]}})
    }

    it('says the recipe is private and names each user it is shared with on their own chip, in the order given', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        const w = mountBadge({users: [{id: 1, displayName: 'Ana'}, {id: 2, displayName: 'Bo'}]})

        expect(w.findAll('.v-chip').map(c => c.text())).toEqual(['Ana', 'Bo'])
        expect(w.text()).toContain('Private recipe')
        // the list is what the prop is declared to take
        expect(warn.mock.calls.filter(call => String(call[0]).includes('Prop type'))).toEqual([])
    })

    it('leaves the words out and keeps the lock and the chips when showText is false', () => {
        const w = mountBadge({showText: false, users: [{id: 1, displayName: 'Ana'}]})

        expect(w.text()).not.toContain('Private recipe')
        expect(w.find('.fa-lock').exists()).toBe(true)
        expect(w.findAll('.v-chip')).toHaveLength(1)
    })

    it('shows the lock and the words, with no chip, when no users are given', () => {
        const w = mountBadge()

        expect(w.text()).toBe('Private recipe')
        expect(w.find('.fa-lock').exists()).toBe(true)
        expect(w.find('.v-chip').exists()).toBe(false)
    })
})
